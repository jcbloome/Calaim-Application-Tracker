import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth } from '@/lib/admin-api-auth';
import { caspioWriteBlockedResponse, isCaspioWriteReadOnly } from '@/lib/caspio-write-guard';
import { getCaspioServerAccessToken, getCaspioServerConfig } from '@/lib/caspio-server-auth';
import {
  setIlsMifMembersCalAimInactiveInCaspio,
  type IlsMifCaspioSetInactiveMemberInput,
} from '@/lib/ils-mif-caspio-authorize-push';
import { writeChangeEvents } from '@/lib/global-change-log-server';
import {
  notifyKaiserUserAssignmentOfMifUpdate,
  type MifStaffNotifyResult,
} from '@/lib/ils-mif-staff-notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const clean = (value: unknown) => String(value ?? '').trim();

const normalizeMemberInput = (raw: unknown): IlsMifCaspioSetInactiveMemberInput | null => {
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
    caspioCalAIMStatus: clean(row.caspioCalAIMStatus),
    sourceFileName: clean(row.sourceFileName),
    reason: clean(row.reason).slice(0, 300),
  } as IlsMifCaspioSetInactiveMemberInput;
};

/** Set CalAIM_Status to Inactive (Caspio "Non-Active") for members in the ILS MIF consolidator. */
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
      .filter(Boolean) as IlsMifCaspioSetInactiveMemberInput[];
    if (!members.length) {
      return NextResponse.json(
        { success: false, error: 'No members were provided.' },
        { status: 400 }
      );
    }

    const config = getCaspioServerConfig();
    const token = await getCaspioServerAccessToken(config);
    const staff = {
      staffEmail: authz.email || '',
      staffName: authz.name || authz.email || '',
    };
    const outcome = await setIlsMifMembersCalAimInactiveInCaspio({
      baseUrl: config.restBaseUrl,
      token,
      members,
      actorName: staff.staffName,
    });

    // Email the staff member named in Caspio Kaiser_User_Assignment about the status change.
    const notifications: Array<
      { rowId: string; memberName: string; assignmentName: string } & MifStaffNotifyResult
    > = [];
    for (const entry of outcome.updated) {
      const assignmentName = clean(entry.kaiserUserAssignment);
      const reason = clean(members.find((m) => m.rowId === entry.rowId)?.reason);
      let notify: MifStaffNotifyResult = {
        emailed: false,
        notifiedInApp: false,
        ...(assignmentName ? {} : { error: 'No Kaiser_User_Assignment in Caspio — no staff email sent' }),
      };
      if (assignmentName) {
        notify = await notifyKaiserUserAssignmentOfMifUpdate({
          adminDb: authz.adminDb as any,
          actorEmail: staff.staffEmail,
          actorName: staff.staffName,
          memberName: entry.memberName,
          clientId2: entry.clientId2,
          assignmentName,
          title: `CalAIM Inactive: ${entry.memberName}`,
          message:
            `${entry.memberName} was set to CalAIM_Status Inactive (${entry.newCalAimStatus}) in Caspio from the ILS MIF Consolidator` +
            ` (was ${entry.previousCalAimStatus || 'unknown'}).` +
            (reason ? ` Reason: ${reason}.` : '') +
            ' You are assigned as Kaiser_User_Assignment.',
          notificationType: 'mif_consolidator_inactive',
        });
      }
      notifications.push({ rowId: entry.rowId, memberName: entry.memberName, assignmentName, ...notify });
    }

    const memberById = new Map(members.map((m) => [m.rowId, m]));
    const ctx = (rowId: string, fallbackClientId2 = '') => {
      const member = memberById.get(rowId);
      const clientId2 = fallbackClientId2 || clean(member?.caspioMatchedClientId2) || clean(member?.clientId2);
      return {
        clientId2,
        memberMrn: member?.memberMrn || '',
        reason: clean(member?.reason),
        href: clientId2 ? `/admin/members/${clientId2}` : '/admin/tools/ils-mif-consolidator',
      };
    };

    await writeChangeEvents(
      [
        ...outcome.updated.map((entry) => {
          const c = ctx(entry.rowId, entry.clientId2);
          return {
            source: 'ils_mif_audit_log',
            category: 'mif_consolidator' as const,
            action: 'mif_calaim_status_set_inactive',
            summary: `CalAIM_Status ${entry.previousCalAimStatus || 'unknown'} → Inactive (${entry.newCalAimStatus}) from MIF consolidator`,
            ...staff,
            memberName: entry.memberName,
            clientId2: c.clientId2,
            memberMrn: c.memberMrn,
            href: c.href,
            details: {
              outcome: 'updated',
              previousCalAimStatus: entry.previousCalAimStatus,
              newCalAimStatus: entry.newCalAimStatus,
              reason: c.reason,
              memberNoteStatus: entry.noteStatus || '',
              memberNoteError: entry.noteError || '',
              kaiserUserAssignment: entry.kaiserUserAssignment || '',
              staffEmailNotified: notifications.find((n) => n.rowId === entry.rowId)?.email || '',
              staffEmailSent: Boolean(notifications.find((n) => n.rowId === entry.rowId)?.emailed),
              staffNotifyError: notifications.find((n) => n.rowId === entry.rowId)?.error || '',
              caspioPkId: entry.caspioPkId || '',
            },
          };
        }),
        ...(['skipped', 'failed'] as const).flatMap((kind) =>
          outcome[kind].map((entry) => {
            const c = ctx(entry.rowId);
            return {
              source: 'ils_mif_audit_log',
              category: 'mif_consolidator' as const,
              action:
                kind === 'skipped'
                  ? 'mif_calaim_status_set_inactive_skipped'
                  : 'mif_calaim_status_set_inactive_failed',
              summary: `Set CalAIM_Status Inactive ${kind}: ${entry.reason}`,
              ...staff,
              memberName: entry.memberName,
              clientId2: c.clientId2,
              memberMrn: c.memberMrn,
              href: c.href,
              details: { outcome: kind, reason: entry.reason },
            };
          })
        ),
      ],
      { adminDb: authz.adminDb as any }
    );

    return NextResponse.json({
      success: true,
      actor: authz.email,
      updatedCount: outcome.updated.length,
      skippedCount: outcome.skipped.length,
      failedCount: outcome.failed.length,
      updated: outcome.updated,
      skipped: outcome.skipped,
      failed: outcome.failed,
      notifications,
    });
  } catch (error: any) {
    console.error('ILS MIF set CalAIM inactive failed:', error);
    return NextResponse.json(
      { success: false, error: String(error?.message || 'Failed to set CalAIM_Status Inactive') },
      { status: 500 }
    );
  }
}
