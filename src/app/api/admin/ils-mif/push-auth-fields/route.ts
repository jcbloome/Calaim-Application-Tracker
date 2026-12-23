import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { caspioWriteBlockedResponse, isCaspioWriteReadOnly } from '@/lib/caspio-write-guard';
import { getCaspioServerAccessToken, getCaspioServerConfig } from '@/lib/caspio-server-auth';
import {
  pushIlsMifAuthFieldsToCaspio,
  type IlsMifCaspioAuthorizePushMemberInput,
} from '@/lib/ils-mif-caspio-authorize-push';
import { ILS_MIF_TARGET_T2038_RECEIVED_STATUS } from '@/lib/ils-mif-parse';
import { writeChangeEvents } from '@/lib/global-change-log-server';
import { realStaffAssignmentName } from '@/lib/kaiser-staff-unassigned';
import {
  describeMifAuthPush,
  mifMemberRecordUrl,
  notifyKaiserUserAssignmentOfMifUpdate,
  type MifStaffNotifyResult,
} from '@/lib/ils-mif-staff-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const clean = (value: unknown) => String(value ?? '').trim();

/** Notified on every successful MIF auth push (incl. Pending→Authorized) so claims submission can start. */
const CLAIMS_NOTIFY_EMAIL = 'alberto@carehomefinders.com';

const normalizeMemberInput = (raw: unknown): IlsMifCaspioAuthorizePushMemberInput | null => {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const rowId = clean(row.rowId);
  if (!rowId) return null;
  return {
    rowId,
    memberFirstName: clean(row.memberFirstName),
    memberLastName: clean(row.memberLastName),
    memberMrn: clean(row.memberMrn),
    memberMediCalNum: clean(row.memberMediCalNum),
    clientId2: clean(row.clientId2),
    caspioMatchedClientId2: clean(row.caspioMatchedClientId2),
    caspioMatchedBy: clean(row.caspioMatchedBy) as IlsMifCaspioAuthorizePushMemberInput['caspioMatchedBy'],
    authorizationNumberT2038: clean(row.authorizationNumberT2038),
    authorizationStartT2038: clean(row.authorizationStartT2038),
    authorizationEndT2038: clean(row.authorizationEndT2038),
    caspioCalAIMStatus: clean(row.caspioCalAIMStatus),
    caspioKaiserStatus: clean(row.caspioKaiserStatus),
    caspioKaiserUserAssignment: clean(row.caspioKaiserUserAssignment),
    sourceFileName: clean(row.sourceFileName),
    setAuthorizedWhenPending: Boolean(row.setAuthorizedWhenPending),
    kaiserUserAssignment: clean(row.kaiserUserAssignment),
  } as IlsMifCaspioAuthorizePushMemberInput;
};

async function notifyClaimsSubmitter(params: {
  actorEmail: string;
  actorName: string;
  memberName: string;
  clientId2: string;
  assignmentName: string;
  authNumber: string;
  authStart: string;
  authEnd: string;
  /** True when this push flipped CalAIM_Status Pending → Authorized; false when already Authorized. */
  calaimStatusUpdated?: boolean;
}): Promise<{ emailed: boolean; email: string; error?: string }> {
  const memberLink = mifMemberRecordUrl(params.clientId2);
  const authLine = [
    params.authNumber ? `Auth #${params.authNumber}` : '',
    params.authStart || params.authEnd ? `(${params.authStart || '—'} – ${params.authEnd || '—'})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const subject = `Begin submitting claims: ${params.memberName}`;
  const message = [
    params.calaimStatusUpdated === false
      ? `${params.memberName} has a new T2038 authorization pushed to Caspio from the ILS MIF consolidator (CalAIM Authorized).`
      : `${params.memberName} was set to CalAIM Authorized from the ILS MIF consolidator.`,
    authLine ? authLine : '',
    params.assignmentName ? `Kaiser_User_Assignment: ${params.assignmentName}` : '',
    'Please begin submitting claims for this member.',
  ]
    .filter(Boolean)
    .join(' ');

  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) {
    return {
      emailed: false,
      email: CLAIMS_NOTIFY_EMAIL,
      error: 'Resend API key is not configured',
    };
  }

  try {
    const resend = new Resend(resendKey);
    const from =
      clean(process.env.EMAIL_FROM) || 'Connections CalAIM <noreply@carehomefinders.com>';
    const { error } = await resend.emails.send({
      from,
      to: [CLAIMS_NOTIFY_EMAIL],
      subject,
      text: [
        'Hi Alberto,',
        '',
        message,
        '',
        `Updated by: ${params.actorName || params.actorEmail || 'staff'}`,
        `Open member: ${memberLink}`,
        '',
        '— CalAIM Application Tracker · ILS MIF Consolidator',
      ].join('\n'),
      html: `
        <p>Hi Alberto,</p>
        <p>${message}</p>
        <p><strong>Updated by:</strong> ${params.actorName || params.actorEmail || 'staff'}</p>
        <p><a href="${memberLink}">Open member record</a></p>
        <p style="color:#64748b;font-size:12px;">CalAIM Application Tracker · ILS MIF Consolidator</p>
      `,
    });
    if (error) {
      return {
        emailed: false,
        email: CLAIMS_NOTIFY_EMAIL,
        error: error.message || 'Resend send failed',
      };
    }
    return { emailed: true, email: CLAIMS_NOTIFY_EMAIL };
  } catch (error: any) {
    return {
      emailed: false,
      email: CLAIMS_NOTIFY_EMAIL,
      error: String(error?.message || 'Failed to send claims notification email'),
    };
  }
}

export async function POST(request: NextRequest) {
  try {
    const authz = await requireAdminApiAuth(request, { requireTwoFactor: true });
    if (!authz.ok) {
      return NextResponse.json({ success: false, error: authz.error }, { status: authz.status });
    }
    if (isCaspioWriteReadOnly()) {
      return NextResponse.json(caspioWriteBlockedResponse(), { status: 403 });
    }

    const body = await request.json().catch(() => ({} as any));
    const rawMembers = Array.isArray(body?.members) ? body.members : [];
    const members = rawMembers
      .map((entry: unknown) => normalizeMemberInput(entry))
      .filter(Boolean) as IlsMifCaspioAuthorizePushMemberInput[];

    if (!members.length) {
      return NextResponse.json(
        { success: false, error: 'No members were provided for the Caspio auth update.' },
        { status: 400 }
      );
    }

    const config = getCaspioServerConfig();
    const token = await getCaspioServerAccessToken(config);
    const outcome = await pushIlsMifAuthFieldsToCaspio({
      baseUrl: config.restBaseUrl,
      token,
      members,
    });

    const memberById = new Map(members.map((m) => [m.rowId, m]));
    const staff = {
      staffEmail: authz.email || '',
      staffName: authz.name || authz.email || '',
    };
    const memberContext = (rowId: string) => {
      const member = memberById.get(rowId);
      const clientId2 = clean(member?.caspioMatchedClientId2) || clean(member?.clientId2);
      return {
        member,
        clientId2,
        memberMrn: member?.memberMrn || '',
        href: clientId2 ? `/admin/members/${clientId2}` : '/admin/tools/ils-mif-consolidator',
      };
    };
    const attemptedValues = (member?: IlsMifCaspioAuthorizePushMemberInput) => ({
      mifAuthorizationNumberT2038: clean(member?.authorizationNumberT2038),
      mifAuthorizationStartT2038: clean(member?.authorizationStartT2038),
      mifAuthorizationEndT2038: clean(member?.authorizationEndT2038),
      caspioCalAIMStatus: clean(member?.caspioCalAIMStatus),
      caspioKaiserStatus: clean(member?.caspioKaiserStatus),
      setAuthorizedWhenPending: Boolean(member?.setAuthorizedWhenPending),
      kaiserUserAssignment: clean(member?.kaiserUserAssignment || member?.caspioKaiserUserAssignment),
      sourceFileName: clean(member?.sourceFileName),
    });

    const notifications: Array<{
      rowId: string;
      memberName: string;
      assignmentName: string;
      emailed: boolean;
      notifiedInApp: boolean;
      email?: string;
      error?: string;
      claimsEmailed?: boolean;
      claimsEmail?: string;
      claimsEmailError?: string;
    }> = [];

    // Every successful Caspio update emails the staff member named in Kaiser_User_Assignment.
    // The claims-team notice (alberto@) still goes out only when CalAIM_Status flips to Authorized.
    for (const entry of outcome.authorized) {
      const ctx = memberContext(entry.rowId);
      const assignmentName = realStaffAssignmentName(entry.kaiserUserAssignment);
      const clientId2 = entry.clientId2 || ctx.clientId2;

      let notify: MifStaffNotifyResult = {
        emailed: false,
        notifiedInApp: false,
        ...(assignmentName ? {} : { error: 'No Kaiser_User_Assignment in Caspio — no staff email sent' }),
      };
      if (assignmentName) {
        const description = describeMifAuthPush({
          memberName: entry.memberName,
          authNumber: entry.authorizationNumberT2038,
          authStart: entry.authorizationStartT2038,
          authEnd: entry.authorizationEndT2038,
          calaimStatusUpdated: Boolean(entry.calaimStatusUpdated),
          kaiserStatusUpdated: Boolean(entry.kaiserStatusUpdated),
          kaiserStatusLabel: ILS_MIF_TARGET_T2038_RECEIVED_STATUS,
          assignmentUpdated: Boolean(entry.assignmentUpdated),
        });
        notify = await notifyKaiserUserAssignmentOfMifUpdate({
          adminDb: authz.adminDb as any,
          actorEmail: staff.staffEmail,
          actorName: staff.staffName,
          memberName: entry.memberName,
          clientId2,
          assignmentName,
          title: description.title,
          message: description.message,
          notificationType: entry.calaimStatusUpdated
            ? 'mif_consolidator_authorized'
            : 'mif_consolidator_updated',
        });
      }

      let claimsNotify: { emailed: boolean; email: string; error?: string } | null = null;
      // Alberto is told to begin submitting claims on every successful MIF auth push (new auth / dates),
      // not only when CalAIM_Status flips Pending → Authorized.
      {
        claimsNotify = await notifyClaimsSubmitter({
          calaimStatusUpdated: Boolean(entry.calaimStatusUpdated),
          actorEmail: staff.staffEmail,
          actorName: staff.staffName,
          memberName: entry.memberName,
          clientId2,
          assignmentName,
          authNumber: entry.authorizationNumberT2038,
          authStart: entry.authorizationStartT2038,
          authEnd: entry.authorizationEndT2038,
        });
      }

      notifications.push({
        rowId: entry.rowId,
        memberName: entry.memberName,
        assignmentName,
        ...notify,
        ...(claimsNotify
          ? {
              claimsEmailed: claimsNotify.emailed,
              claimsEmail: claimsNotify.email,
              ...(claimsNotify.error ? { claimsEmailError: claimsNotify.error } : {}),
            }
          : {}),
      });
    }

    await writeChangeEvents(
      [
        ...outcome.authorized.map((entry) => {
          const ctx = memberContext(entry.rowId);
          const notify = notifications.find((n) => n.rowId === entry.rowId);
          const statusBit = entry.calaimStatusUpdated
            ? ` · CalAIM_Status ${entry.previousCalAimStatus || 'Pending'} → Authorized`
            : '';
          const kaiserBit = entry.kaiserStatusUpdated
            ? ` · Kaiser_Status → T2038 received, doc collection (${entry.kaiserT2038ReceivedDate || ''})`
            : '';
          return {
            source: 'ils_mif_audit_log',
            category: 'mif_consolidator' as const,
            action: 'mif_auth_fields_pushed',
            summary: `T2038 auth pushed to Caspio: ${entry.authorizationNumberT2038 ? `#${entry.authorizationNumberT2038} ` : ''}(${entry.authorizationStartT2038} – ${entry.authorizationEndT2038})${statusBit}${kaiserBit}`,
            ...staff,
            memberName: entry.memberName,
            clientId2: entry.clientId2 || ctx.clientId2,
            memberMrn: ctx.memberMrn,
            href: entry.clientId2 ? `/admin/members/${entry.clientId2}` : ctx.href,
            details: {
              outcome: 'updated',
              ...attemptedValues(ctx.member),
              previousAuthorizationNumberT2038: entry.previousAuthorizationNumberT2038 || '',
              previousAuthorizationStartT2038: entry.previousAuthorizationStartT2038 || '',
              previousAuthorizationEndT2038: entry.previousAuthorizationEndT2038 || '',
              newAuthorizationNumberT2038: entry.authorizationNumberT2038,
              newAuthorizationStartT2038: entry.authorizationStartT2038,
              newAuthorizationEndT2038: entry.authorizationEndT2038,
              previousCalAimStatus: entry.previousCalAimStatus || '',
              calaimStatusUpdated: Boolean(entry.calaimStatusUpdated),
              previousKaiserStatus: entry.previousKaiserStatus || '',
              kaiserStatusUpdated: Boolean(entry.kaiserStatusUpdated),
              kaiserT2038ReceivedDate: entry.kaiserT2038ReceivedDate || '',
              kaiserUserAssignment: entry.kaiserUserAssignment || '',
              assignmentUpdated: Boolean(entry.assignmentUpdated),
              memberNoteStatus: entry.noteStatus || '',
              memberNoteError: entry.noteError || '',
              staffEmailNotified: notify?.email || '',
              staffEmailSent: Boolean(notify?.emailed),
              staffInAppNotified: Boolean(notify?.notifiedInApp),
              staffNotifyError: notify?.error || '',
              claimsEmailNotified: notify?.claimsEmail || (entry.calaimStatusUpdated ? CLAIMS_NOTIFY_EMAIL : ''),
              claimsEmailSent: Boolean(notify?.claimsEmailed),
              claimsEmailError: notify?.claimsEmailError || '',
              caspioPkId: entry.caspioPkId || '',
              ...(entry.noteError ? { warning: entry.noteError } : {}),
            },
          };
        }),
        ...(['skipped', 'failed'] as const).flatMap((kind) =>
          outcome[kind].map((entry) => {
            const ctx = memberContext(entry.rowId);
            return {
              source: 'ils_mif_audit_log',
              category: 'mif_consolidator' as const,
              action: kind === 'skipped' ? 'mif_auth_fields_push_skipped' : 'mif_auth_fields_push_failed',
              summary: `Caspio auth update ${kind === 'skipped' ? 'skipped' : 'failed'}: ${entry.reason}`,
              ...staff,
              memberName: entry.memberName,
              clientId2: ctx.clientId2,
              memberMrn: ctx.memberMrn,
              href: ctx.href,
              details: { outcome: kind, reason: entry.reason, ...attemptedValues(ctx.member) },
            };
          })
        ),
      ],
      { adminDb: authz.adminDb as any }
    );

    return NextResponse.json({
      success: true,
      actor: authz.email,
      pushedCount: outcome.authorized.length,
      skippedCount: outcome.skipped.length,
      failedCount: outcome.failed.length,
      updated: outcome.authorized,
      skipped: outcome.skipped,
      failed: outcome.failed,
      notifications,
    });
  } catch (error: any) {
    console.error('ILS MIF auth field push failed:', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to push MIF auth to Caspio') },
      { status: 500 }
    );
  }
}
