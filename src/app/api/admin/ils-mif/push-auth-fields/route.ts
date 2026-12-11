import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { FieldPath } from 'firebase-admin/firestore';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { caspioWriteBlockedResponse, isCaspioWriteReadOnly } from '@/lib/caspio-write-guard';
import { getCaspioServerAccessToken, getCaspioServerConfig } from '@/lib/caspio-server-auth';
import {
  pushIlsMifAuthFieldsToCaspio,
  type IlsMifCaspioAuthorizePushMemberInput,
} from '@/lib/ils-mif-caspio-authorize-push';
import { writeChangeEvents } from '@/lib/global-change-log-server';
import { resolveAppPathUrl } from '@/lib/app-urls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const clean = (value: unknown) => String(value ?? '').trim();

/** Always notified on Pending→Authorized so claims submission can start. */
const CLAIMS_NOTIFY_EMAIL = 'alberto@carehomefinders.com';

/** Absolute Member 360 / consolidator link for staff emails (never calaimtracker.com). */
const memberRecordUrl = (clientId2: string) =>
  resolveAppPathUrl(
    clientId2
      ? `/admin/members/${encodeURIComponent(clientId2)}`
      : '/admin/tools/ils-mif-consolidator'
  );

const normalizeNameKey = (value: unknown) =>
  clean(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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

async function resolveStaffContactByAssignmentName(
  adminDb: any,
  assignmentName: string
): Promise<{ email: string; name: string; uid?: string } | null> {
  const targetKey = normalizeNameKey(assignmentName);
  if (!targetKey) return null;

  const emailDirect = clean(assignmentName);
  if (emailDirect.includes('@')) {
    return { email: emailDirect.toLowerCase(), name: emailDirect.split('@')[0] || emailDirect };
  }

  try {
    const [adminRolesSnap, superAdminRolesSnap] = await Promise.all([
      adminDb.collection('roles_admin').get(),
      adminDb.collection('roles_super_admin').get(),
    ]);
    const allAdminIds = Array.from(
      new Set([
        ...adminRolesSnap.docs.map((d: { id: string }) => d.id),
        ...superAdminRolesSnap.docs.map((d: { id: string }) => d.id),
      ])
    );
    for (let i = 0; i < allAdminIds.length; i += 30) {
      const chunk = allAdminIds.slice(i, i + 30);
      if (!chunk.length) continue;
      const usersSnap = await adminDb
        .collection('users')
        .where(FieldPath.documentId(), 'in', chunk)
        .get();
      for (const docSnap of usersSnap.docs) {
        const data = docSnap.data() as Record<string, unknown>;
        const email = clean(data.email).toLowerCase();
        if (!email) continue;
        const fullName = [clean(data.firstName), clean(data.lastName)].filter(Boolean).join(' ');
        const displayName = clean(data.displayName) || fullName || email;
        const candidates = [displayName, fullName, email, clean(data.firstName), clean(data.lastName)]
          .map(normalizeNameKey)
          .filter(Boolean);
        if (candidates.includes(targetKey) || candidates.some((c) => c.includes(targetKey) || targetKey.includes(c))) {
          return { email, name: displayName || fullName || email, uid: docSnap.id };
        }
      }
    }
  } catch (error) {
    console.warn('[ils-mif push-auth] staff lookup failed:', error);
  }
  return null;
}

async function notifyAssignedStaff(params: {
  adminDb: any;
  actorEmail: string;
  actorName: string;
  memberName: string;
  clientId2: string;
  assignmentName: string;
  authNumber: string;
  authStart: string;
  authEnd: string;
  calaimStatusUpdated: boolean;
}): Promise<{ emailed: boolean; notifiedInApp: boolean; email?: string; error?: string }> {
  const contact = await resolveStaffContactByAssignmentName(params.adminDb, params.assignmentName);
  if (!contact?.email) {
    return {
      emailed: false,
      notifiedInApp: false,
      error: `No email found for Kaiser_User_Assignment "${params.assignmentName}"`,
    };
  }

  const memberHref = params.clientId2
    ? `/admin/members/${encodeURIComponent(params.clientId2)}`
    : '/admin/tools/ils-mif-consolidator';
  const memberLink = memberRecordUrl(params.clientId2);
  const authLine = [
    params.authNumber ? `Auth #${params.authNumber}` : '',
    params.authStart || params.authEnd ? `(${params.authStart || '—'} – ${params.authEnd || '—'})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const title = params.calaimStatusUpdated
    ? `CalAIM Authorized: ${params.memberName}`
    : `MIF auth updated: ${params.memberName}`;
  const message = params.calaimStatusUpdated
    ? `${params.memberName} was set to Authorized from the ILS MIF consolidator${authLine ? ` · ${authLine}` : ''}. You are assigned as Kaiser_User_Assignment.`
    : `${params.memberName} MIF auth fields were pushed to Caspio${authLine ? ` · ${authLine}` : ''}.`;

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
        title,
        message,
        memberName: params.memberName,
        clientId2: params.clientId2 || null,
        type: 'mif_consolidator_authorized',
        priority: 'Priority',
        status: 'Open',
        isRead: false,
        requiresStaffAction: true,
        followUpRequired: true,
        senderName: params.actorName || params.actorEmail || 'MIF Consolidator',
        assignedByEmail: params.actorEmail || null,
        actionUrl: memberHref,
        source: 'ils-mif-push-auth-fields',
        timestamp: new Date(),
      });
      notifiedInApp = true;
    }
  } catch (error) {
    console.warn('[ils-mif push-auth] in-app notification failed:', error);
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
        subject: title,
        text: [
          `Hi ${contact.name},`,
          '',
          message,
          '',
          `Updated by: ${params.actorName || params.actorEmail || 'staff'}`,
          `Open member: ${memberLink}`,
          '',
          '— CalAIM Application Tracker · ILS MIF Consolidator',
        ].join('\n'),
        html: `
          <p>Hi ${contact.name},</p>
          <p>${message}</p>
          <p><strong>Updated by:</strong> ${params.actorName || params.actorEmail || 'staff'}</p>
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

async function notifyClaimsSubmitter(params: {
  actorEmail: string;
  actorName: string;
  memberName: string;
  clientId2: string;
  assignmentName: string;
  authNumber: string;
  authStart: string;
  authEnd: string;
}): Promise<{ emailed: boolean; email: string; error?: string }> {
  const memberLink = memberRecordUrl(params.clientId2);
  const authLine = [
    params.authNumber ? `Auth #${params.authNumber}` : '',
    params.authStart || params.authEnd ? `(${params.authStart || '—'} – ${params.authEnd || '—'})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const subject = `Begin submitting claims: ${params.memberName}`;
  const message = [
    `${params.memberName} was set to CalAIM Authorized from the ILS MIF consolidator.`,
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

    for (const entry of outcome.authorized) {
      const ctx = memberContext(entry.rowId);
      const assignmentName = clean(entry.kaiserUserAssignment);
      if (!entry.calaimStatusUpdated) continue;

      let notify: {
        emailed: boolean;
        notifiedInApp: boolean;
        email?: string;
        error?: string;
      } = { emailed: false, notifiedInApp: false };
      if (assignmentName) {
        notify = await notifyAssignedStaff({
          adminDb: authz.adminDb as any,
          actorEmail: staff.staffEmail,
          actorName: staff.staffName,
          memberName: entry.memberName,
          clientId2: entry.clientId2 || ctx.clientId2,
          assignmentName,
          authNumber: entry.authorizationNumberT2038,
          authStart: entry.authorizationStartT2038,
          authEnd: entry.authorizationEndT2038,
          calaimStatusUpdated: Boolean(entry.calaimStatusUpdated),
        });
      }

      const claimsNotify = await notifyClaimsSubmitter({
        actorEmail: staff.staffEmail,
        actorName: staff.staffName,
        memberName: entry.memberName,
        clientId2: entry.clientId2 || ctx.clientId2,
        assignmentName,
        authNumber: entry.authorizationNumberT2038,
        authStart: entry.authorizationStartT2038,
        authEnd: entry.authorizationEndT2038,
      });

      notifications.push({
        rowId: entry.rowId,
        memberName: entry.memberName,
        assignmentName,
        ...notify,
        claimsEmailed: claimsNotify.emailed,
        claimsEmail: claimsNotify.email,
        ...(claimsNotify.error ? { claimsEmailError: claimsNotify.error } : {}),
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
              claimsEmailNotified: notify?.claimsEmail || CLAIMS_NOTIFY_EMAIL,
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
