import { Resend } from 'resend';
import { caspioWriteBlockedResponse, isCaspioWriteReadOnly } from '@/lib/caspio-write-guard';
import { getCaspioServerAccessToken, getCaspioServerConfig } from '@/lib/caspio-server-auth';
import { resolveStaffContactByAssignmentName } from '@/lib/kaiser-staff-contact';
import { resolveAppPathUrl } from '@/lib/app-urls';
import { RN_VISIT_COMPLETE_STATUS, shouldSetRnVisitComplete } from '@/lib/kaiser-rn-visit-complete-rules';

/**
 * Server-only. Runs when an admin finishes the ISP/ALFT final approval (tier approved):
 *  1. Caspio `Kaiser_Status` -> "RN Visit Complete" (never moves a member backwards or revives an inactive case),
 *  2. email + in-app notification to the staff member in Caspio `Kaiser_User_Assignment`.
 * Best-effort: failures are returned, never thrown, so the approval itself is not blocked.
 */

const MEMBERS_TABLE = 'CalAIM_tbl_Members';
/** Caspio column that receives the admin-approved tier (plain "1"–"5"). */
export const TIER_LEVEL_REQUESTED_FIELD = 'Tier_Level_Requested';

const clean = (value: unknown) => String(value ?? '').trim();
const esc = (value: unknown) => clean(value).replace(/'/g, "''");

export type KaiserRnVisitCompleteResult = {
  /** Caspio Kaiser_Status was changed by this run. */
  caspioUpdated: boolean;
  previousKaiserStatus: string;
  kaiserStatus: string;
  /** Why Caspio was left alone (already complete, later status, inactive, read-only, not Kaiser, …). */
  caspioSkippedReason?: string;
  /** Caspio Tier_Level_Requested was written by this run. */
  tierRequestedPushed?: boolean;
  /** The tier (1–5) that was pushed. */
  tierRequested?: string;
  assignmentName: string;
  staffEmail?: string;
  staffEmailed: boolean;
  staffNotifiedInApp: boolean;
  errors: string[];
};

const memberLink = (clientId2: string) =>
  resolveAppPathUrl(clientId2 ? `/admin/members/${encodeURIComponent(clientId2)}` : '/admin/tools/isp-workflow');

const escHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function findCaspioMember(restBaseUrl: string, token: string, clientId2: string) {
  const where = /^\d+$/.test(clientId2) && !/^0\d+$/.test(clientId2)
    ? `Client_ID2=${clientId2}`
    : `Client_ID2='${esc(clientId2)}'`;
  const select = ['PK_ID', 'Client_ID2', 'Senior_First', 'Senior_Last', 'CalAIM_MCO', 'Kaiser_Status', 'Kaiser_User_Assignment'].join(',');
  const url =
    `${restBaseUrl}/tables/${MEMBERS_TABLE}/records` +
    `?q.where=${encodeURIComponent(where)}&q.select=${encodeURIComponent(select)}&q.limit=1`;
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`Caspio lookup failed (HTTP ${response.status})${text ? `: ${clean(text).slice(0, 160)}` : ''}`);
  }
  const json = await response.json().catch(() => ({} as any));
  const rows = Array.isArray(json?.Result) ? (json.Result as Array<Record<string, any>>) : [];
  return rows[0] || null;
}

export async function markKaiserRnVisitCompleteAndNotify(params: {
  adminDb: any;
  clientId2: string;
  memberName: string;
  mrn?: string;
  intakeId: string;
  approvedTier?: string;
  actorName: string;
  actorEmail?: string;
  actorUid?: string;
}): Promise<KaiserRnVisitCompleteResult> {
  const result: KaiserRnVisitCompleteResult = {
    caspioUpdated: false,
    previousKaiserStatus: '',
    kaiserStatus: '',
    assignmentName: '',
    staffEmailed: false,
    staffNotifiedInApp: false,
    errors: [],
  };
  const clientId2 = clean(params.clientId2);
  if (!clientId2) {
    result.errors.push('No Client_ID2 on this intake — Caspio status and staff email skipped.');
    return result;
  }

  let memberName = clean(params.memberName) || 'Member';
  try {
    if (isCaspioWriteReadOnly()) {
      result.caspioSkippedReason = caspioWriteBlockedResponse().error;
    }
    const config = getCaspioServerConfig();
    const token = await getCaspioServerAccessToken(config);
    const row = await findCaspioMember(config.restBaseUrl, token, clientId2);
    if (!row) {
      result.errors.push(`Caspio member Client_ID2 ${clientId2} not found.`);
      return result;
    }

    const first = clean(row.Senior_First);
    const last = clean(row.Senior_Last);
    memberName = [first, last].filter(Boolean).join(' ') || memberName;
    result.previousKaiserStatus = clean(row.Kaiser_Status);
    result.kaiserStatus = result.previousKaiserStatus;
    result.assignmentName = clean(row.Kaiser_User_Assignment);

    const mco = clean(row.CalAIM_MCO).toLowerCase();
    if (mco && !mco.includes('kaiser')) {
      result.caspioSkippedReason = `Member is ${clean(row.CalAIM_MCO)}, not Kaiser — status and email skipped`;
      return result;
    }

    if (!result.caspioSkippedReason) {
      const pkId = clean(row.PK_ID);
      const updateWhere = pkId
        ? `PK_ID=${esc(pkId)}`
        : /^\d+$/.test(clientId2) && !/^0\d+$/.test(clientId2)
          ? `Client_ID2=${clientId2}`
          : `Client_ID2='${esc(clientId2)}'`;
      const putUrl = `${config.restBaseUrl}/tables/${MEMBERS_TABLE}/records?q.where=${encodeURIComponent(updateWhere)}`;

      /** PUT one set of fields; returns an error string or '' on success. Also keeps the Firestore member cache in step. */
      const putFields = async (fields: Record<string, string>, label: string) => {
        const put = await fetch(putUrl, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(fields),
        });
        if (!put.ok) {
          const text = await put.text().catch(() => '');
          return `Caspio ${label} update failed (HTTP ${put.status})${text ? `: ${clean(text).slice(0, 160)}` : ''}`;
        }
        try {
          await params.adminDb.collection('caspio_members_cache').doc(clientId2).set(fields, { merge: true });
        } catch (cacheError: any) {
          console.warn('[kaiser-rn-visit-complete] cache patch failed:', cacheError?.message || cacheError);
        }
        return '';
      };

      const decision = shouldSetRnVisitComplete(result.previousKaiserStatus);
      if (!decision.set) {
        result.caspioSkippedReason = decision.reason;
      } else {
        const statusError = await putFields({ Kaiser_Status: RN_VISIT_COMPLETE_STATUS }, 'Kaiser_Status');
        if (statusError) {
          result.errors.push(statusError);
        } else {
          result.caspioUpdated = true;
          result.kaiserStatus = RN_VISIT_COMPLETE_STATUS;
        }
      }

      // Admin-chosen tier (agreed with the RN, or the admin's own Tier 1–5) -> Caspio Tier_Level_Requested.
      // Separate PUT so a problem with this column can never block the status change (and vice versa).
      const tier = clean(params.approvedTier);
      if (/^[1-5]$/.test(tier)) {
        const tierError = await putFields({ [TIER_LEVEL_REQUESTED_FIELD]: tier }, TIER_LEVEL_REQUESTED_FIELD);
        if (tierError) {
          result.errors.push(tierError);
        } else {
          result.tierRequestedPushed = true;
          result.tierRequested = tier;
        }
      }
    }
  } catch (error: any) {
    result.errors.push(String(error?.message || 'Caspio update failed'));
  }

  // Notify the assigned staff member (Caspio Kaiser_User_Assignment).
  if (!result.assignmentName) {
    result.errors.push('No Kaiser_User_Assignment in Caspio — no staff email sent.');
    return result;
  }

  const contact = await resolveStaffContactByAssignmentName(params.adminDb, result.assignmentName);
  if (!contact?.email) {
    result.errors.push(`No staff email found for Kaiser_User_Assignment "${result.assignmentName}".`);
    return result;
  }
  result.staffEmail = contact.email;

  const title = `RN visit complete: ${memberName}`;
  const tierBit = clean(params.approvedTier) ? ` Approved tier: ${clean(params.approvedTier)}.` : '';
  const message =
    `${memberName}${clean(params.mrn) ? ` (MRN ${clean(params.mrn)})` : ''}: the RN visit is complete and the ISP was approved by ` +
    `${params.actorName || 'an admin'}.${tierBit} Ready for the next step.` +
    (result.caspioUpdated ? ` Kaiser_Status is now "${RN_VISIT_COMPLETE_STATUS}".` : '') +
    (result.tierRequestedPushed ? ` Tier_Level_Requested is now ${result.tierRequested}.` : '');
  const link = memberLink(clientId2);

  try {
    const uid =
      contact.uid ||
      (await params.adminDb.collection('users').where('email', '==', contact.email).limit(1).get()).docs[0]?.id;
    if (uid) {
      await params.adminDb.collection('staff_notifications').add({
        userId: uid,
        recipientName: contact.name,
        title,
        message,
        memberName,
        clientId2,
        type: 'isp_rn_visit_complete',
        priority: 'Priority',
        status: 'Open',
        isRead: false,
        requiresStaffAction: true,
        followUpRequired: true,
        senderName: params.actorName || params.actorEmail || 'ISP Workflow',
        assignedByEmail: params.actorEmail || null,
        actionUrl: `/admin/members/${encodeURIComponent(clientId2)}`,
        source: 'isp-final-review',
        intakeId: params.intakeId,
        timestamp: new Date(),
      });
      result.staffNotifiedInApp = true;
    }
  } catch (error: any) {
    console.warn('[kaiser-rn-visit-complete] in-app notification failed:', error?.message || error);
  }

  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) {
    result.errors.push('Resend API key is not configured — staff email not sent.');
    return result;
  }
  try {
    const resend = new Resend(resendKey);
    const from = clean(process.env.EMAIL_FROM) || 'Connections CalAIM <noreply@carehomefinders.com>';
    const { error } = await resend.emails.send({
      from,
      to: [contact.email],
      subject: title,
      text: [
        `Hi ${contact.name},`,
        '',
        message,
        '',
        `Open member: ${link}`,
        '',
        '— CalAIM Application Tracker · ISP Workflow',
      ].join('\n'),
      html: `
        <p>Hi ${escHtml(contact.name)},</p>
        <p>${escHtml(message)}</p>
        <p><a href="${link}">Open member record</a></p>
        <p style="color:#64748b;font-size:12px;">CalAIM Application Tracker · ISP Workflow</p>
      `,
    });
    if (error) {
      result.errors.push(error.message || 'Resend send failed');
    } else {
      result.staffEmailed = true;
    }
  } catch (error: any) {
    result.errors.push(String(error?.message || 'Failed to send staff email'));
  }
  return result;
}
