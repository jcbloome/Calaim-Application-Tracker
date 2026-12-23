import { Resend } from 'resend';
import { resolveAppPathUrl } from '@/lib/app-urls';
import { resolveStaffContactByAssignmentName } from '@/lib/kaiser-staff-contact';

/**
 * Server-only: notify the staff member named in Caspio `Kaiser_User_Assignment` (in-app Action Item +
 * email) whenever the ILS MIF Consolidator updates that member in Caspio.
 */

const clean = (value: unknown) => String(value ?? '').trim();

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Absolute Member 360 / consolidator link for staff emails (never calaimtracker.com). */
export const mifMemberRecordUrl = (clientId2: string) =>
  resolveAppPathUrl(
    clientId2
      ? `/admin/members/${encodeURIComponent(clientId2)}`
      : '/admin/tools/ils-mif-consolidator'
  );

export type MifStaffNotifyResult = {
  emailed: boolean;
  notifiedInApp: boolean;
  email?: string;
  error?: string;
};

export async function notifyKaiserUserAssignmentOfMifUpdate(params: {
  adminDb: any;
  actorEmail: string;
  actorName: string;
  memberName: string;
  clientId2: string;
  /** Caspio Kaiser_User_Assignment value (a staff name or email). */
  assignmentName: string;
  title: string;
  message: string;
  notificationType: string;
}): Promise<MifStaffNotifyResult> {
  const assignmentName = clean(params.assignmentName);
  if (!assignmentName) {
    return { emailed: false, notifiedInApp: false, error: 'No Kaiser_User_Assignment in Caspio' };
  }
  const contact = await resolveStaffContactByAssignmentName(params.adminDb, assignmentName);
  if (!contact?.email) {
    return {
      emailed: false,
      notifiedInApp: false,
      error: `No email found for Kaiser_User_Assignment "${assignmentName}"`,
    };
  }

  const memberHref = params.clientId2
    ? `/admin/members/${encodeURIComponent(params.clientId2)}`
    : '/admin/tools/ils-mif-consolidator';
  const memberLink = mifMemberRecordUrl(params.clientId2);
  const actor = params.actorName || params.actorEmail || 'staff';

  let notifiedInApp = false;
  try {
    const uid =
      contact.uid ||
      (
        await params.adminDb
          .collection('users')
          .where('email', '==', contact.email)
          .limit(1)
          .get()
      ).docs[0]?.id;
    if (uid) {
      await params.adminDb.collection('staff_notifications').add({
        userId: uid,
        recipientName: contact.name,
        title: params.title,
        message: params.message,
        memberName: params.memberName,
        clientId2: params.clientId2 || null,
        type: params.notificationType,
        priority: 'Priority',
        status: 'Open',
        isRead: false,
        requiresStaffAction: true,
        followUpRequired: true,
        senderName: params.actorName || params.actorEmail || 'MIF Consolidator',
        assignedByEmail: params.actorEmail || null,
        actionUrl: memberHref,
        source: 'ils-mif-consolidator',
        timestamp: new Date(),
      });
      notifiedInApp = true;
    }
  } catch (error) {
    console.warn('[ils-mif staff notify] in-app notification failed:', error);
  }

  let emailed = false;
  let emailError: string | undefined;
  const resendKey = clean(process.env.RESEND_API_KEY);
  if (!resendKey) {
    emailError = 'Resend API key is not configured';
  } else {
    try {
      const resend = new Resend(resendKey);
      const from =
        clean(process.env.EMAIL_FROM) || 'Connections CalAIM <noreply@carehomefinders.com>';
      const { error } = await resend.emails.send({
        from,
        to: [contact.email],
        subject: params.title,
        text: [
          `Hi ${contact.name},`,
          '',
          params.message,
          '',
          `Updated by: ${actor}`,
          `Open member: ${memberLink}`,
          '',
          '— CalAIM Application Tracker · ILS MIF Consolidator',
        ].join('\n'),
        html: `
          <p>Hi ${escapeHtml(contact.name)},</p>
          <p>${escapeHtml(params.message)}</p>
          <p><strong>Updated by:</strong> ${escapeHtml(actor)}</p>
          <p><a href="${memberLink}">Open member record</a></p>
          <p style="color:#64748b;font-size:12px;">CalAIM Application Tracker · ILS MIF Consolidator</p>
        `,
      });
      if (error) {
        emailError = error.message || 'Resend send failed';
      } else {
        emailed = true;
      }
    } catch (error: any) {
      emailError = String(error?.message || 'Failed to send email');
    }
  }

  return {
    emailed,
    notifiedInApp,
    email: contact.email,
    ...(emailError ? { error: emailError } : {}),
  };
}

const authLine = (authNumber: string, authStart: string, authEnd: string) =>
  [
    authNumber ? `Auth #${authNumber}` : '',
    authStart || authEnd ? `(${authStart || '—'} – ${authEnd || '—'})` : '',
  ]
    .filter(Boolean)
    .join(' ');

/** Title + message describing what the MIF consolidator changed in Caspio for an auth push. */
export function describeMifAuthPush(params: {
  memberName: string;
  authNumber: string;
  authStart: string;
  authEnd: string;
  calaimStatusUpdated: boolean;
  kaiserStatusUpdated: boolean;
  kaiserStatusLabel: string;
  assignmentUpdated: boolean;
}): { title: string; message: string } {
  const auth = authLine(params.authNumber, params.authStart, params.authEnd);
  const changes: string[] = [];
  if (params.calaimStatusUpdated) changes.push('CalAIM_Status → Authorized');
  if (params.kaiserStatusUpdated) changes.push(`Kaiser_Status → ${params.kaiserStatusLabel}`);
  if (auth) changes.push(`T2038 authorization ${auth}`);
  if (params.assignmentUpdated) changes.push('Kaiser_User_Assignment updated');

  const title = params.calaimStatusUpdated
    ? `CalAIM Authorized: ${params.memberName}`
    : params.kaiserStatusUpdated
      ? `Kaiser status updated (T2038 received): ${params.memberName}`
      : `MIF auth updated: ${params.memberName}`;
  const message =
    `${params.memberName} was updated in Caspio from the ILS MIF Consolidator` +
    (changes.length ? `: ${changes.join(' · ')}` : '.') +
    ' You are assigned as Kaiser_User_Assignment.';
  return { title, message };
}
