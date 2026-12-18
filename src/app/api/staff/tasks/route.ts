import { NextRequest, NextResponse } from 'next/server';
import { requireAdminApiAuth, internalServiceAuthHeaders } from '@/lib/admin-api-auth';
import { adminDb } from '@/firebase-admin';
import { normalizePriorityLabel } from '@/lib/notification-utils';
import { FieldPath } from 'firebase-admin/firestore';

const H2022_VISIT_ALERT_WINDOW_DAYS = 30;
const FIRST_CONTACT_STATUS_TOKENS = new Set(['t2038 received need first contact', 't2038 received needs first contact']);
const RN_VISIT_SET_WEEKLY_STATUS = 'rn visit set with weekly reminder to look for assessment tool from rn';
const ISP_SUBMITTED_STATUS = 'isp submitted';
// Temporary operational pause:
// Suspend webhook-driven Caspio note assignments from Action Items / Daily Tasks.
const SUSPEND_WEBHOOK_NOTE_TASKS = true;

export async function GET(request: NextRequest) {
  const apiAuth = await requireAdminApiAuth(request, { requireTwoFactor: false, allowIlsPackagePortal: true });
  if (!apiAuth.ok) {
    return NextResponse.json({ success: false, error: apiAuth.error }, { status: apiAuth.status });
  }
  try {
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get('userId');
    const only = String(searchParams.get('only') || '').trim().toLowerCase();
    const start = searchParams.get('start');
    const end = searchParams.get('end');
    const onlyFollowUp = only === 'follow_up';

    if (!userId) {
      return NextResponse.json(
        { error: 'User ID required' },
        { status: 400 }
      );
    }

    const userSnap = await adminDb.collection('users').doc(userId).get().catch(() => null);
    const userData = userSnap?.exists ? userSnap.data() : null;
    const staffName = String(
      (userData as any)?.firstName
        ? `${(userData as any)?.firstName || ''} ${(userData as any)?.lastName || ''}`.trim()
        : (userData as any)?.displayName || ''
    ).trim() || 'Staff';
    const staffEmail = String((userData as any)?.email || '').trim().toLowerCase();
    const staffFirstNameLower = String((userData as any)?.firstName || '').trim().toLowerCase();

    const parseMs = (value: any) => {
      if (!value) return null;
      try {
        const d = new Date(String(value));
        const ms = d.getTime();
        return Number.isNaN(ms) ? null : ms;
      } catch {
        return null;
      }
    };
    const isClosedLike = (value: any) => {
      const raw = String(value || '').trim().toLowerCase();
      if (!raw) return false;
      return raw === 'closed' || raw.includes('closed') || raw === 'resolved' || raw === 'done';
    };
    const isOpenLike = (value: any) => {
      const raw = String(value || '').trim().toLowerCase();
      if (!raw) return true;
      return raw === 'open' || raw === 'pending' || raw === 'in progress' || raw === 'in_progress';
    };
    const normalizeStatus = (value: any) =>
      String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const isTargetFirstContactStatus = (value: any) =>
      FIRST_CONTACT_STATUS_TOKENS.has(normalizeStatus(value));
    const parseIso = (value: any): string => {
      if (!value) return '';
      try {
        const d = value?.toDate?.() || new Date(String(value));
        const ms = d?.getTime?.();
        if (!ms || Number.isNaN(ms)) return '';
        return new Date(ms).toISOString();
      } catch {
        return '';
      }
    };
    const startOfYesterdayIso = (() => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - 1);
      return d.toISOString();
    })();
    const startMs = parseMs(start);
    const endMs = parseMs(end);
    const isWithinRange = (iso: string) => {
      if (!startMs && !endMs) return true;
      const ms = parseMs(iso);
      if (!ms) return false;
      if (startMs && ms < startMs) return false;
      if (endMs && ms > endMs) return false;
      return true;
    };

    const loadReviewNotificationRecipient = async () => {
      try {
        const settingsSnap = await adminDb
          .collection('system_settings')
          .doc('review_notifications')
          .get();
        const settings = settingsSnap.exists ? settingsSnap.data() : null;
        // Match the web poller defaults: enabled unless explicitly disabled.
        const enabled = (settings as any)?.enabled === undefined ? true : Boolean((settings as any)?.enabled);
        const pollIntervalSeconds = Number((settings as any)?.pollIntervalSeconds || 180);
        const recipients = ((settings as any)?.recipients || {}) as Record<string, any>;
        const byUid = recipients?.[userId] || null;
        const byEmailKey = staffEmail ? recipients?.[staffEmail] || null : null;
        const byEmailField =
          !byUid && !byEmailKey && staffEmail
            ? (Object.values(recipients).find((r: any) => String(r?.email || '').trim().toLowerCase() === staffEmail) || null)
            : null;
        const recipient = byUid || byEmailKey || byEmailField || null;
        const recipientEnabled = Boolean(recipient?.enabled);
        const allowCs = Boolean(recipient?.csSummary);
        const allowDocs = Boolean(recipient?.documents);
        const allowEligibility = Boolean(recipient?.eligibility);
        const allowStandalone = Boolean(recipient?.standalone);
        const allowAlft = Boolean(recipient?.alftReviewer ?? recipient?.alft);
        const allowAlftRnReviewer = Boolean(recipient?.alftRnReviewer);
        const allowRnVisitAssigner = Boolean(recipient?.kaiserRnVisitAssigner);
        return {
          enabled,
          pollIntervalSeconds,
          recipientEnabled,
          allowCs,
          allowDocs,
          allowEligibility,
          allowStandalone,
          allowAlft,
          allowAlftRnReviewer,
          allowRnVisitAssigner,
        };
      } catch {
        return {
          enabled: true,
          pollIntervalSeconds: 180,
          recipientEnabled: false,
          allowCs: false,
          allowDocs: false,
          allowEligibility: false,
          allowStandalone: false,
          allowAlft: false,
          allowAlftRnReviewer: false,
          allowRnVisitAssigner: false,
        };
      }
    };

    const reviewPrefs = onlyFollowUp
      ? { enabled: false, pollIntervalSeconds: 180, recipientEnabled: false, allowCs: false, allowDocs: false, allowEligibility: false, allowStandalone: false, allowAlft: false, allowAlftRnReviewer: false, allowRnVisitAssigner: false }
      : await loadReviewNotificationRecipient();

    const fetchAllDocs = async (
      baseQuery: FirebaseFirestore.Query,
      opts?: { pageSize?: number; maxItems?: number }
    ) => {
      const pageSize = Math.max(1, Math.min(1000, Number(opts?.pageSize || 500)));
      const maxItems = Math.max(1, Number(opts?.maxItems || 10000));

      const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
      let last: FirebaseFirestore.QueryDocumentSnapshot | null = null;

      while (docs.length < maxItems) {
        let q = baseQuery.limit(pageSize);
        if (last) q = q.startAfter(last);
        const snap = await q.get();
        docs.push(...snap.docs);
        if (snap.size < pageSize) break;
        last = snap.docs[snap.docs.length - 1] || null;
        if (!last) break;
      }

      return docs.slice(0, maxItems);
    };

    // Kaiser tasks can be expensive; skip entirely for follow-up-only calendar queries.
    // We also build a lookup map (clientId2 -> current Kaiser status) so other task types
    // can display current Kaiser status consistently.
    const kaiserStatusByClientId2 = new Map<string, string>();
    let tasks: any[] = [];
    if (!onlyFollowUp) {
      try {
        const shouldIncludeKaiserTasks = true; // (separate from upload prefs)
        const kaiserResponse = shouldIncludeKaiserTasks
          ? await fetch(`${process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000'}/api/kaiser-members`, {
              headers: internalServiceAuthHeaders(),
            })
          : null;

        if (kaiserResponse && !kaiserResponse.ok) {
          console.warn('Failed to fetch Kaiser members, continuing without Kaiser tasks');
        }

        const kaiserData = kaiserResponse && kaiserResponse.ok ? await kaiserResponse.json() : { members: [] };
        const allMembers = (kaiserData as any).members || [];

        // Populate lookup for later (follow-ups, reviews, etc.)
        allMembers.forEach((m: any) => {
          const clientId2 = String(m?.client_ID2 || m?.clientId2 || '').trim();
          const status = String(m?.Kaiser_Status || m?.kaiser_status || '').trim();
          if (clientId2 && status) {
            kaiserStatusByClientId2.set(clientId2, status);
          }
        });

        // Filter members assigned to this staff member (Caspio: Kaiser_User_Assignment)
        const staffNameLower = staffName.toLowerCase();
        const staffDisplayLower = String((userData as any)?.displayName || '').trim().toLowerCase();
        const assignedMembers = allMembers.filter((member: any) => {
          const assignedStaffRaw =
            member.Kaiser_User_Assignment ||
            member.Staff_Assignment ||
            member.Staff_Assigned ||
            member.kaiser_user_assignment ||
            member.SW_ID ||
            member.Assigned_Staff ||
            '';
          const assigned = String(assignedStaffRaw || '').trim();
          const assignedLower = assigned.toLowerCase();
          if (!assignedLower) return false;

          // If Caspio stores an email, match by email.
          if (assignedLower.includes('@')) {
            return Boolean(staffEmail) && assignedLower === staffEmail;
          }

          // Otherwise treat as a name (often just first name).
          if (assignedLower === staffNameLower) return true;
          if (staffFirstNameLower && assignedLower === staffFirstNameLower) return true;
          if (staffDisplayLower && assignedLower === staffDisplayLower) return true;
          return false;
        });

        // Create tasks from assigned members (use Kaiser_Next_Step_Date as primary due date)
        tasks = assignedMembers.map((member: any) => {
          const dueRaw = member.Kaiser_Next_Step_Date || member.Next_Step_Due_Date || '';
          const dueDateIso = dueRaw
            ? (() => {
                try {
                  const d = new Date(dueRaw);
                  const ms = d.getTime();
                  if (!ms || Number.isNaN(ms)) return '';
                  return new Date(ms).toISOString();
                } catch {
                  return '';
                }
              })()
            : '';

          const isOverdue = dueDateIso ? new Date(dueDateIso) < new Date() : false;
          const isUrgent = dueDateIso
            ? new Date(dueDateIso) <= new Date(Date.now() + 2 * 24 * 60 * 60 * 1000) // 2 days
            : false;

          return {
            id: `kaiser-${member.id}`,
            title: `Kaiser: ${member.memberFirstName} ${member.memberLastName}`,
            description: `Status: ${member.Kaiser_Status || '—'}. Next: ${member.workflow_step || 'Review next step in Caspio.'}`,
            memberName: `${member.memberFirstName} ${member.memberLastName}`,
            memberClientId: member.client_ID2,
            healthPlan: 'Kaiser',
            taskType: 'kaiser_status',
            priority: isOverdue ? 'Urgent' : isUrgent ? 'Priority' : 'General',
            status: isOverdue ? 'overdue' : 'pending',
            dueDate: dueDateIso || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
            assignedBy: 'system',
            assignedByName: 'System',
            assignedTo: userId,
            assignedToName: staffName,
            createdAt: member.created_at || new Date().toISOString(),
            updatedAt: member.last_updated || new Date().toISOString(),
            notes: member.workflow_notes,
            source: 'applications',
            kaiserStatus: member.Kaiser_Status,
            currentKaiserStatus: member.Kaiser_Status
          };
        });

        // Daily tracker notification: newly added members (since yesterday) in
        // "T2038 received, Need(s) First Contact" for assigned Kaiser staff.
        const todayIso = new Date().toISOString();
        const firstContactAlerts = assignedMembers
          .filter((member: any) => {
            const status = member?.Kaiser_Status || member?.Kaiser_ID_Status || '';
            if (!isTargetFirstContactStatus(status)) return false;
            const createdIso = parseIso(member?.created_at || member?.Date_Created || member?.last_updated || member?.Date_Modified);
            return Boolean(createdIso) && createdIso >= startOfYesterdayIso;
          })
          .map((member: any) => {
            const memberName = `${member.memberFirstName || ''} ${member.memberLastName || ''}`.trim() || 'Kaiser member';
            const memberClientId = String(member?.client_ID2 || '').trim();
            const createdIso = parseIso(member?.created_at || member?.Date_Created || member?.last_updated || member?.Date_Modified) || todayIso;
            return {
              id: `kaiser-new-first-contact-${memberClientId || member.id || memberName}-${startOfYesterdayIso.slice(0, 10)}`,
              title: `New Kaiser first-contact member: ${memberName}`,
              description: 'New since yesterday in T2038 received, Need(s) First Contact. Add to morning daily tracker follow-up.',
              memberName,
              memberClientId: memberClientId || undefined,
              healthPlan: 'Kaiser',
              taskType: 'follow_up',
              priority: 'Priority',
              status: 'pending',
              dueDate: todayIso,
              assignedBy: 'system',
              assignedByName: 'System',
              assignedTo: userId,
              assignedToName: staffName,
              createdAt: createdIso,
              updatedAt: todayIso,
              notes: 'Auto-flagged because member entered T2038 received, Need(s) First Contact since yesterday.',
              source: 'applications',
              actionUrl: memberClientId
                ? `/admin/kaiser-tracker?clientId2=${encodeURIComponent(memberClientId)}`
                : '/admin/kaiser-tracker',
              kaiserStatus: member?.Kaiser_Status || member?.Kaiser_ID_Status || '',
              currentKaiserStatus: member?.Kaiser_Status || member?.Kaiser_ID_Status || '',
            };
          });
        tasks = [...tasks, ...firstContactAlerts];
      } catch (kaiserError) {
        console.warn('Failed to load Kaiser tasks:', kaiserError);
        tasks = [];
      }
    }

      const normalizePriority = (value: any) => normalizePriorityLabel(value);

      let followUpTasks: any[] = [];
      const reviewTasks: any[] = [];
      const nextStepTasks: any[] = [];
      const now = new Date();

      const buildActionUrl = (applicationId: string, ownerUid?: string | null) => {
        if (ownerUid) {
          return `/admin/applications/${applicationId}?userId=${encodeURIComponent(ownerUid)}`;
        }
        return `/admin/applications/${applicationId}`;
      };
      const buildClientNotesUrl = (clientId2?: string, noteId?: string) => {
        const params = new URLSearchParams();
        if (clientId2) params.set('clientId2', String(clientId2));
        if (noteId) params.set('noteId', String(noteId));
        const qs = params.toString();
        return qs ? `/admin/client-notes?${qs}` : '/admin/client-notes';
      };

      const parseOwnerUidFromActionUrl = (value: any): string => {
        const raw = String(value || '').trim();
        if (!raw) return '';
        try {
          const parsed = new URL(raw, 'http://localhost');
          return String(parsed.searchParams.get('userId') || '').trim();
        } catch {
          return '';
        }
      };
      const normalizeName = (value: any) =>
        String(value || '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ');
      const assignmentKey = (applicationId: string, ownerUid: string) => `${applicationId}::${ownerUid}`;
      const assignmentCache = new Map<string, { assignedStaffId: string; assignedStaffName: string }>();
      const loadCurrentAssignment = async (applicationId: string, ownerUid?: string) => {
        const appId = String(applicationId || '').trim();
        const owner = String(ownerUid || '').trim();
        if (!appId) return { assignedStaffId: '', assignedStaffName: '' };
        const cacheKey = assignmentKey(appId, owner);
        if (assignmentCache.has(cacheKey)) {
          return assignmentCache.get(cacheKey)!;
        }

        const extractAssignment = (data: Record<string, any> | undefined | null) => ({
          assignedStaffId: String(data?.assignedStaffId || '').trim(),
          assignedStaffName: String(data?.assignedStaffName || '').trim(),
        });
        const empty = { assignedStaffId: '', assignedStaffName: '' };

        try {
          if (owner) {
            const ownerSnap = await adminDb.doc(`users/${owner}/applications/${appId}`).get();
            if (ownerSnap.exists) {
              const resolved = extractAssignment(ownerSnap.data() as any);
              assignmentCache.set(cacheKey, resolved);
              return resolved;
            }
          }

          const rootSnap = await adminDb.collection('applications').doc(appId).get();
          if (rootSnap.exists) {
            const resolved = extractAssignment(rootSnap.data() as any);
            assignmentCache.set(cacheKey, resolved);
            return resolved;
          }

          const groupSnap = await adminDb
            .collectionGroup('applications')
            .where(FieldPath.documentId(), '==', appId)
            .limit(1)
            .get();
          if (!groupSnap.empty) {
            const resolved = extractAssignment(groupSnap.docs[0].data() as any);
            assignmentCache.set(cacheKey, resolved);
            return resolved;
          }
        } catch {
          // Best effort only; if lookup fails we keep the existing task behavior.
        }

        assignmentCache.set(cacheKey, empty);
        return empty;
      };

      try {
        const staffDocs = await fetchAllDocs(
          adminDb
            .collection('staff_notifications')
            .where('userId', '==', userId)
            .orderBy(FieldPath.documentId()),
          { pageSize: 500, maxItems: 20000 }
        );

        // Preload current assignment for assignment notifications so stale tasks can be suppressed.
        const assignmentTargets = Array.from(
          new Map(
            staffDocs
              .map((docSnap) => {
                const data = docSnap.data() as any;
                const type = String(data?.type || '').trim().toLowerCase();
                if (type !== 'assignment') return null;
                const appId = String(data?.applicationId || '').trim();
                if (!appId) return null;
                const ownerUid = parseOwnerUidFromActionUrl((data as any)?.actionUrl);
                return [assignmentKey(appId, ownerUid), { appId, ownerUid }] as const;
              })
              .filter(Boolean) as Array<readonly [string, { appId: string; ownerUid: string }]>
          ).values()
        );
        await Promise.all(assignmentTargets.map((target) => loadCurrentAssignment(target.appId, target.ownerUid)));

        staffDocs.forEach((docSnap) => {
          const data = docSnap.data();
          const notificationType = String((data as any)?.type || '').trim().toLowerCase();
          const notificationSource = String((data as any)?.source || '').trim().toLowerCase();
          const webhookDrivenNote = notificationSource === 'caspio' || notificationType.includes('note_assignment');
          if (SUSPEND_WEBHOOK_NOTE_TASKS && webhookDrivenNote) return;
          const applicationId = String((data as any)?.applicationId || '').trim();
          const ownerUid = parseOwnerUidFromActionUrl((data as any)?.actionUrl);
          const isAssignmentNotification = notificationType === 'assignment';

          if (isAssignmentNotification && applicationId) {
            const current = assignmentCache.get(assignmentKey(applicationId, ownerUid)) || {
              assignedStaffId: '',
              assignedStaffName: '',
            };
            const assignedId = String(current.assignedStaffId || '').trim();
            const assignedNameNorm = normalizeName(current.assignedStaffName);
            const matchesViewerByName =
              assignedNameNorm &&
              (assignedNameNorm === normalizeName(staffName) ||
                (staffFirstNameLower && assignedNameNorm === normalizeName(staffFirstNameLower)));

            // Only hide when we can confidently prove reassignment to someone else.
            // If assignment fields are missing/unknown, keep the task visible.
            const hasKnownAssignment = Boolean(assignedId || assignedNameNorm);
            const reassignedAway =
              (assignedId && assignedId !== userId) ||
              (!assignedId && assignedNameNorm && !matchesViewerByName);

            if (hasKnownAssignment && reassignedAway) return;
          }

          const isKaiserProcessReminder =
            notificationType === 'kaiser_process_inactivity' &&
            Boolean((data as any)?.requiresStaffAction) &&
            !isClosedLike((data as any)?.status);
          const followUpRequired = Boolean(data.followUpRequired) || Boolean(data.followUpDate) || isKaiserProcessReminder;
          if (!followUpRequired) return;
          const closed =
            isClosedLike(data.status) ||
            isClosedLike((data as any)?.followUpStatus) ||
            Boolean((data as any)?.resolvedAt);
          if (onlyFollowUp && closed) return;
          const followUpDate = (() => {
            const explicitDate = data.followUpDate?.toDate?.()?.toISOString?.()
              || data.followUpDate
              || (data as any)?.reminderDueAt;
            if (explicitDate) return String(explicitDate);
            const createdIso = data.timestamp?.toDate?.()?.toISOString?.()
              || data.createdAt
              || new Date().toISOString();
            // Keep process reminders visible as pending for 24h before overdue.
            if (isKaiserProcessReminder) {
              return new Date(new Date(createdIso).getTime() + 24 * 60 * 60 * 1000).toISOString();
            }
            return String(createdIso);
          })();
          const isOverdue = followUpDate ? new Date(followUpDate) < now : false;
          followUpTasks.push({
            id: `staff-followup-${docSnap.id}`,
            title: data.title
              ? (isKaiserProcessReminder ? `Kaiser reminder: ${data.title}` : `Follow-up: ${data.title}`)
              : (isKaiserProcessReminder ? 'Kaiser process reminder' : 'Follow-up required'),
            description: data.message || data.content || '',
            memberName: data.memberName,
            memberClientId: data.clientId2,
            healthPlan: data.healthPlan,
            taskType: 'follow_up',
            priority: normalizePriority(data.priority),
            status: closed
              ? 'completed'
              : (!isKaiserProcessReminder && !isOpenLike((data as any)?.status))
                ? 'completed'
                : isOverdue
                  ? 'overdue'
                  : 'pending',
            dueDate: followUpDate,
            assignedBy: data.createdBy || 'system',
            assignedByName: data.senderName || data.createdByName || 'Staff',
            assignedTo: userId,
            assignedToName: staffName,
            createdAt: data.timestamp?.toDate?.()?.toISOString?.() || data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || data.timestamp?.toDate?.()?.toISOString?.() || new Date().toISOString(),
            notes: data.message || data.content || '',
            source: 'notes',
            followUpStatus: closed ? 'Closed' : String(data.status || '').trim() || 'Open',
            actionUrl: String((data as any)?.actionUrl || '').trim() || undefined,
            reminderType: notificationType || undefined,
          });
        });
      } catch (followupError) {
        console.warn('Failed to load staff follow-up notes:', followupError);
      }

      try {
        const assignmentCandidates = Array.from(new Set([
          userId,
          staffEmail,
          String((userData as any)?.firstName || '').trim(),
          staffName,
        ].filter(Boolean).map((v) => String(v))));

        const seen = new Set<string>();
        for (const value of assignmentCandidates) {
          const docs = await fetchAllDocs(
            adminDb
              .collection('client_notes')
              .where('followUpAssignment', '==', value)
              .orderBy(FieldPath.documentId()),
            { pageSize: 500, maxItems: 20000 }
          ).catch(() => []);

          docs.forEach((docSnap) => {
            if (seen.has(docSnap.id)) return;
            seen.add(docSnap.id);
            const data = docSnap.data();
            if (Boolean((data as any)?.deleted)) return;
            const noteClosed = isClosedLike(data.followUpStatus);
            if (onlyFollowUp && noteClosed) return;
            // Only treat notes as follow-up tasks if they have an explicit follow-up date.
            const followUpDate = data.followUpDate;
            if (!followUpDate) return;
            const dueDate = followUpDate?.toDate?.()?.toISOString?.() || String(followUpDate || '');
            if (!dueDate || typeof dueDate !== 'string') return;
            const isOverdue = dueDate ? new Date(dueDate) < now : false;
            const noteId = String(data.noteId || docSnap.id).trim() || docSnap.id;
            const clientId2 = String(data.clientId2 || '').trim();
            const memberName = String(
              data.memberName ||
              data.member_name ||
              data.memberFullName ||
              data.seniorFullName ||
              `${data.memberFirstName || ''} ${data.memberLastName || ''}`
            )
              .trim()
              .replace(/\s+/g, ' ');
            const kaiserStatus = clientId2 ? (kaiserStatusByClientId2.get(clientId2) || '') : '';
            followUpTasks.push({
              id: `client-followup-${noteId}`,
              noteId,
              clientId2,
              title: `Client follow-up: ${memberName || clientId2 || 'Client'}`,
              description: data.comments || '',
              memberName: memberName || `Client ${clientId2 || ''}`.trim(),
              memberClientId: clientId2,
              healthPlan: data.healthPlan || (kaiserStatus ? 'Kaiser' : undefined),
              taskType: 'follow_up',
              priority: normalizePriority(data.priority),
              status: noteClosed ? 'completed' : isOverdue ? 'overdue' : 'pending',
              dueDate: dueDate,
              assignedBy: data.createdBy || 'system',
              assignedByName: data.createdByName || data.userFullName || 'Staff',
              assignedTo: userId,
              assignedToName: staffName,
              createdAt: data.timeStamp || data.createdAt || new Date().toISOString(),
              updatedAt: data.syncedAt?.toDate?.()?.toISOString?.() || data.timeStamp || new Date().toISOString(),
              notes: data.comments || '',
              source: 'notes',
              actionUrl: buildClientNotesUrl(clientId2, noteId),
              followUpStatus: data.followUpStatus,
              followUpAssignment: data.followUpAssignment,
              ...(kaiserStatus ? { currentKaiserStatus: kaiserStatus } : {}),
            });
          });
        }
      } catch (clientError) {
        console.warn('Failed to load client follow-up notes:', clientError);
      }

      try {
        const memberDocs = await fetchAllDocs(
          adminDb
            .collection('member-notes')
            .where('assignedTo', '==', userId)
            .orderBy(FieldPath.documentId()),
          { pageSize: 500, maxItems: 20000 }
        );
        memberDocs.forEach((docSnap) => {
          const data = docSnap.data();
          const followUpDate = data.followUpDate;
          if (!followUpDate) return;
          const dueDate = followUpDate?.toDate?.()?.toISOString?.() || followUpDate;
          const isOverdue = dueDate ? new Date(dueDate) < now : false;
          const clientId2 = String(data.clientId2 || '').trim();
          const kaiserStatus = clientId2 ? (kaiserStatusByClientId2.get(clientId2) || '') : '';
          followUpTasks.push({
            id: `member-followup-${docSnap.id}`,
            title: `Member follow-up: ${data.memberName || data.clientId2 || 'Member'}`,
            description: data.noteText || '',
            memberName: data.memberName,
            memberClientId: data.clientId2,
            healthPlan: data.healthPlan || (kaiserStatus ? 'Kaiser' : undefined),
            taskType: 'follow_up',
            priority: normalizePriority(data.priority),
            status: isOverdue ? 'overdue' : 'pending',
            dueDate: dueDate,
            assignedBy: data.createdBy || 'system',
            assignedByName: data.createdByName || 'Staff',
            assignedTo: userId,
            assignedToName: staffName,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || data.createdAt || new Date().toISOString(),
            notes: data.noteText || '',
            source: 'notes',
            ...(kaiserStatus ? { currentKaiserStatus: kaiserStatus } : {}),
          });
        });
      } catch (memberError) {
        console.warn('Failed to load member follow-up notes:', memberError);
      }

      // System follow-up alerts for Kaiser H2022 ending within 30 days for
      // RN Visit Assigner (Kaiser). Workflow is driven by Caspio field:
      // Kaiser_H2022_Needs_RN_Reauth.
      try {
        if (reviewPrefs.allowRnVisitAssigner) {
          const nowMs = Date.now();
          const twoDaysMs = 2 * 24 * 60 * 60 * 1000;

          try {
            const alftAssignmentsSnap = await adminDb.collection('alft_assignments').limit(3000).get().catch(() => null);
            alftAssignmentsSnap?.docs?.forEach((docSnap) => {
              const data = docSnap.data() || {};
              const status = String(data?.status || '').trim().toLowerCase();
              if (status === 'completed') return;
              const expectedVisitDate = String(data?.expectedVisitDate || data?.alftExpectedVisitDate || '').trim();
              if (expectedVisitDate) return;
              const assignedAtMs =
                parseMs(data?.assignedAt?.toDate?.()?.toISOString?.() || data?.assignedAt || data?.updatedAt || '') || nowMs;
              const dueMs = assignedAtMs + twoDaysMs;
              followUpTasks.push({
                id: `alft-visit-date-missing-${docSnap.id}`,
                title: `ALFT visit date missing: ${String(data?.memberName || 'Member').trim() || 'Member'}`,
                description: 'Expected visit date is not entered by SW. Follow up with social worker.',
                memberName: String(data?.memberName || '').trim() || 'Member',
                memberClientId: String(data?.memberId || '').trim() || undefined,
                healthPlan: 'Kaiser',
                taskType: 'follow_up',
                priority: nowMs > dueMs ? 'Urgent' : 'Priority',
                status: nowMs > dueMs ? 'overdue' : 'pending',
                dueDate: new Date(dueMs).toISOString(),
                assignedBy: 'system',
                assignedByName: 'System',
                assignedTo: userId,
                assignedToName: staffName,
                createdAt: new Date(assignedAtMs).toISOString(),
                updatedAt: new Date().toISOString(),
                notes: 'ALFT assignment is missing expected visit date from SW.',
                source: 'applications',
                actionUrl: `/admin/alft-assignment?member=${encodeURIComponent(String(data?.memberName || '').trim() || 'Member')}`,
                reminderType: 'alft_expected_visit_date_missing',
              });
            });
          } catch (alftVisitDateError) {
            console.warn('Failed to build ALFT missing-visit-date reminders:', alftVisitDateError);
          }

          try {
            const alftIntakesSnap = await adminDb
              .collection('standalone_upload_submissions')
              .where('toolCode', '==', 'ALFT')
              .limit(3000)
              .get()
              .catch(() => null);
            alftIntakesSnap?.docs?.forEach((docSnap) => {
              const data = docSnap.data() || {};
              const workflowStatus = String(data?.workflowStatus || '').trim().toLowerCase();
              const awaitingRn =
                workflowStatus.includes('awaiting_rn_revision_and_signatures') ||
                workflowStatus.includes('awaiting_rn_final_signature');
              if (!awaitingRn) return;
              const rnSignedAtMs =
                parseMs(data?.alftSignature?.rnSignedAt?.toDate?.()?.toISOString?.() || data?.alftSignature?.rnSignedAt || '') || 0;
              if (rnSignedAtMs > 0) return;
              const rnRequestedAtMs =
                parseMs(
                  data?.alftSignature?.rnRequestedAt?.toDate?.()?.toISOString?.() ||
                    data?.alftSignature?.rnRequestedAt ||
                    data?.updatedAt?.toDate?.()?.toISOString?.() ||
                    data?.updatedAt ||
                    ''
                ) || 0;
              if (!rnRequestedAtMs) return;
              const dueMs = rnRequestedAtMs + twoDaysMs;
              if (nowMs < dueMs) return;
              const memberName = String(data?.memberName || '').trim() || 'Member';
              const mrn = String(data?.medicalRecordNumber || data?.kaiserMrn || '').trim();
              followUpTasks.push({
                id: `alft-rn-no-response-${docSnap.id}`,
                title: `ALFT RN no response (2+ days): ${memberName}`,
                description: `RN response pending for more than 2 days${mrn ? ` • MRN ${mrn}` : ''}.`,
                memberName,
                memberClientId: String(data?.memberId || '').trim() || undefined,
                healthPlan: 'Kaiser',
                taskType: 'follow_up',
                priority: 'Urgent',
                status: 'overdue',
                dueDate: new Date(dueMs).toISOString(),
                assignedBy: 'system',
                assignedByName: 'System',
                assignedTo: userId,
                assignedToName: staffName,
                createdAt: new Date(rnRequestedAtMs).toISOString(),
                updatedAt: new Date().toISOString(),
                notes: 'ALFT is waiting on RN review/signature; escalate with RN visit assigner.',
                source: 'applications',
                actionUrl: `/admin/alft-tracker?focus=${encodeURIComponent(docSnap.id)}`,
                reminderType: 'alft_rn_no_response_2_days',
              });
            });
          } catch (alftRnResponseError) {
            console.warn('Failed to build ALFT RN no-response reminders:', alftRnResponseError);
          }

          const normalizeIso = (value: any) => {
            if (!value) return '';
            try {
              const parsed = value?.toDate?.() || new Date(String(value));
              const ms = parsed?.getTime?.();
              if (!ms || Number.isNaN(ms)) return '';
              return new Date(ms).toISOString();
            } catch {
              return '';
            }
          };
          const normalize = (value: any) =>
            String(value || '')
              .trim()
              .toLowerCase()
              .replace(/\s+/g, ' ');

          const startOfToday = new Date();
          startOfToday.setHours(0, 0, 0, 0);

          const kaiserMembersSnap = await adminDb
            .collection('caspio_members_cache')
            .where('CalAIM_MCO', '==', 'Kaiser')
            .limit(5000)
            .get();

          kaiserMembersSnap.docs.forEach((docSnap) => {
            const data = docSnap.data() as Record<string, any>;
            const memberClientId = String(data?.Client_ID2 || data?.client_ID2 || '').trim();
            const firstName = String(data?.Senior_First || '').trim();
            const lastName = String(data?.Senior_Last || '').trim();
            const memberName = `${firstName} ${lastName}`.trim() || String(data?.Senior_Last_First_ID || '').trim() || 'Kaiser member';
            const h2022EndIso = normalizeIso(data?.Authorization_End_Date_H2022);
            if (!h2022EndIso) return;

            const h2022EndDate = new Date(h2022EndIso);
            const diffDays = Math.floor((h2022EndDate.getTime() - startOfToday.getTime()) / (24 * 60 * 60 * 1000));
            if (diffDays < 0 || diffDays > H2022_VISIT_ALERT_WINDOW_DAYS) return;

            const reauthRaw = String(data?.Kaiser_H2022_Needs_RN_Reauth || '').trim();
            const reauthNorm = normalize(reauthRaw);
            // Fully clear once ISP is submitted.
            if (reauthNorm === ISP_SUBMITTED_STATUS) return;

            const weeklyReminderMode = reauthNorm === RN_VISIT_SET_WEEKLY_STATUS;
            const weeklyDue = new Date(startOfToday);
            weeklyDue.setDate(weeklyDue.getDate() + 7);
            const dueIso = weeklyReminderMode ? weeklyDue.toISOString() : h2022EndIso;
            const title = weeklyReminderMode
              ? `Weekly reminder: check RN assessment tool (${memberName})`
              : `Kaiser H2022 ending soon: ${memberName}`;
            const description = weeklyReminderMode
              ? 'RN visit already set. Weekly reminder to check for assessment tool from RN. Set Kaiser_H2022_Needs_RN_Reauth to "ISP Submitted" to fully clear.'
              : `H2022 ends in ${diffDays} day${diffDays === 1 ? '' : 's'}. Set up RN tier level visit.`;
            const notes = weeklyReminderMode
              ? 'Current state: RN Visit Set with weekly reminder to look for Assessment tool from RN.'
              : 'Auto-flagged because Kaiser H2022 authorization end date is within 30 days. Clear by setting Kaiser_H2022_Needs_RN_Reauth to RN Visit Set... and fully clear when ISP Submitted.';
            const reminderType = weeklyReminderMode
              ? 'kaiser_h2022_rn_reauth_weekly'
              : 'kaiser_h2022_rn_reauth';

            followUpTasks.push({
              id: `h2022-expiring-${memberClientId || docSnap.id}-${h2022EndIso.slice(0, 10)}-${weeklyReminderMode ? 'weekly' : 'initial'}`,
              title,
              description,
              memberName,
              memberClientId: memberClientId || undefined,
              healthPlan: 'Kaiser',
              taskType: 'follow_up',
              priority: weeklyReminderMode ? 'Priority' : (diffDays <= 7 ? 'Urgent' : 'Priority'),
              status: 'pending',
              dueDate: dueIso,
              assignedBy: 'system',
              assignedByName: 'System',
              assignedTo: userId,
              assignedToName: staffName,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              notes,
              source: 'applications',
              actionUrl: memberClientId
                ? `/admin/member-notes?clientId2=${encodeURIComponent(memberClientId)}`
                : '/admin/kaiser-tracker',
              currentKaiserStatus: String(data?.Kaiser_Status || '').trim() || undefined,
              reminderType,
            });
          });
        }
      } catch (h2022Error) {
        console.warn('Failed to build H2022 expiring follow-up alerts:', h2022Error);
      }

      // Optional date range filtering for calendar requests.
      if (startMs || endMs) {
        followUpTasks = followUpTasks.filter((t) => isWithinRange(String(t?.dueDate || '')));
      }

      if (onlyFollowUp) {
        return NextResponse.json({
          success: true,
          tasks: [...followUpTasks],
          reviewPrefs,
          message: `Found ${followUpTasks.length} follow-up tasks for ${staffName}`
        });
      }

      // Review-needed tasks (CS Summary + Documents), controlled by Super Admin toggles.
      try {
        if (
          reviewPrefs.enabled &&
          reviewPrefs.recipientEnabled &&
          (reviewPrefs.allowCs || reviewPrefs.allowDocs || reviewPrefs.allowEligibility || reviewPrefs.allowStandalone || reviewPrefs.allowAlft || reviewPrefs.allowAlftRnReviewer)
        ) {
          const maxItems = 60;

          const buildMemberClientId = (data: any) => {
            return (
              data?.client_ID2 ||
              data?.memberClientId ||
              data?.memberMediCalNum ||
              data?.memberMrn ||
              ''
            );
          };

          const formatIso = (value: any) => {
            try {
              const date = value?.toDate?.() || new Date(value);
              const ms = date?.getTime?.();
              return Number.isNaN(ms) ? new Date().toISOString() : new Date(ms).toISOString();
            } catch {
              return new Date().toISOString();
            }
          };

          if (reviewPrefs.allowCs) {
            const [rootCsSnap, groupCsSnap] = await Promise.all([
              adminDb.collection('applications')
                .where('pendingCsReview', '==', true)
                .limit(maxItems)
                .get()
                .catch(() => null),
              adminDb.collectionGroup('applications')
                .where('pendingCsReview', '==', true)
                .limit(maxItems)
                .get()
                .catch(() => null)
            ]);

            const pushCsTask = (docSnap: any, ownerUid?: string | null) => {
              const data = docSnap.data() || {};
              const plan = String(data.healthPlan || '').trim();
              const memberName = `${data.memberFirstName || 'Unknown'} ${data.memberLastName || 'Member'}`.trim();
              const dueDate = formatIso(data.csSummaryCompletedAt || data.lastUpdated || data.createdAt);
              reviewTasks.push({
                id: `review-cs-${docSnap.id}-${ownerUid || 'admin'}`,
                title: 'Review CS Summary',
                description: 'A CS Summary form has been completed and needs review.',
                memberName,
                memberClientId: buildMemberClientId(data),
                healthPlan: plan || data.healthPlan,
                taskType: 'review',
                reviewKind: 'cs',
                priority: 'High',
                status: 'pending',
                dueDate,
                assignedBy: 'system',
                assignedByName: 'System',
                assignedTo: userId,
                assignedToName: staffName,
                createdAt: dueDate,
                updatedAt: dueDate,
                notes: '',
                source: 'applications',
                applicationId: docSnap.id,
                actionUrl: buildActionUrl(docSnap.id, ownerUid || data.userId || null)
              });
            };

            rootCsSnap?.docs?.forEach((docSnap: any) => pushCsTask(docSnap, null));
            groupCsSnap?.docs?.forEach((docSnap: any) => {
              const ownerUid = docSnap.ref?.parent?.parent?.id || null;
              pushCsTask(docSnap, ownerUid);
            });
          }

          if (reviewPrefs.allowDocs) {
            const [rootDocSnap, groupDocSnap, rootFlagSnap, groupFlagSnap] = await Promise.all([
              adminDb.collection('applications')
                .where('pendingDocReviewCount', '>', 0)
                .limit(maxItems)
                .get()
                .catch(() => null),
              adminDb.collectionGroup('applications')
                .where('pendingDocReviewCount', '>', 0)
                .limit(maxItems)
                .get()
                .catch(() => null)
              ,
              adminDb.collection('applications')
                .where('hasNewDocuments', '==', true)
                .limit(maxItems)
                .get()
                .catch(() => null),
              adminDb.collectionGroup('applications')
                .where('hasNewDocuments', '==', true)
                .limit(maxItems)
                .get()
                .catch(() => null)
            ]);

            const pushDocTask = (docSnap: any, ownerUid?: string | null) => {
              const data = docSnap.data() || {};
              const plan = String(data.healthPlan || '').trim();
              const memberName = `${data.memberFirstName || 'Unknown'} ${data.memberLastName || 'Member'}`.trim();
              const count = Number(data.pendingDocReviewCount || 0);
              const newCount = Number(data.newDocumentCount || 0);
              const dueDate = formatIso(data.lastDocumentUpload || data.pendingDocReviewUpdatedAt || data.lastUpdated || data.createdAt);
              reviewTasks.push({
                id: `review-docs-${docSnap.id}-${ownerUid || 'admin'}`,
                title: 'Review Uploaded Documents',
                description: (newCount > 0 ? newCount : count) > 0
                  ? `${newCount > 0 ? newCount : count} uploaded document${(newCount > 0 ? newCount : count) === 1 ? '' : 's'} need acknowledgement.`
                  : 'Uploaded documents need acknowledgement.',
                memberName,
                memberClientId: buildMemberClientId(data),
                healthPlan: plan || data.healthPlan,
                taskType: 'review',
                reviewKind: 'docs',
                priority: 'High',
                status: 'pending',
                dueDate,
                assignedBy: 'system',
                assignedByName: 'System',
                assignedTo: userId,
                assignedToName: staffName,
                createdAt: dueDate,
                updatedAt: dueDate,
                notes: '',
                source: 'applications',
                applicationId: docSnap.id,
                actionUrl: buildActionUrl(docSnap.id, ownerUid || data.userId || null)
              });
            };

            rootDocSnap?.docs?.forEach((docSnap: any) => pushDocTask(docSnap, null));
            groupDocSnap?.docs?.forEach((docSnap: any) => {
              const ownerUid = docSnap.ref?.parent?.parent?.id || null;
              pushDocTask(docSnap, ownerUid);
            });
            rootFlagSnap?.docs?.forEach((docSnap: any) => pushDocTask(docSnap, null));
            groupFlagSnap?.docs?.forEach((docSnap: any) => {
              const ownerUid = docSnap.ref?.parent?.parent?.id || null;
              pushDocTask(docSnap, ownerUid);
            });
          }

          if (reviewPrefs.allowEligibility) {
            const eligSnap = await adminDb
              .collection('eligibilityChecks')
              .where('status', 'in', ['pending', 'in_progress'])
              .limit(maxItems)
              .get()
              .catch(() => null);

            eligSnap?.docs?.forEach((docSnap: any) => {
              const data = docSnap.data() || {};
              const memberName = String(data.memberName || `${data.memberFirstName || ''} ${data.memberLastName || ''}`).trim() || 'Member';
              const memberMrn = String(data.memberMrn || '').trim() || '—';
              const memberDob = String(data.memberBirthday || data.memberDob || '').trim() || '—';
              const memberCounty = String(data.county || '').trim() || '—';
              const mcpName = String(data.mcpName || data.healthPlan || '').trim() || '—';
              const pathway = String(data.pathway || '').trim() || 'Eligibility Check';
              const dueDate = formatIso(data.timestamp || data.updatedAt || data.createdAt || new Date());
              reviewTasks.push({
                id: `review-elig-${docSnap.id}`,
                title: 'Eligibility Check Needs Review',
                description:
                  `${String(data.healthPlan || '').trim() || '—'} • ${memberCounty}\n` +
                  `MRN: ${memberMrn} • DOB: ${memberDob} • County: ${memberCounty}\n` +
                  `MCP: ${mcpName} • Pathway: ${pathway}`,
                memberName,
                memberClientId: String(data.memberMrn || '').trim(),
                healthPlan: String(data.healthPlan || '').trim(),
                taskType: 'review',
                reviewKind: 'elig',
                priority: 'High',
                status: 'pending',
                dueDate,
                assignedBy: 'system',
                assignedByName: 'System',
                assignedTo: userId,
                assignedToName: staffName,
                createdAt: dueDate,
                updatedAt: dueDate,
                notes: '',
                source: 'eligibilityChecks',
                eligibilityCheckId: docSnap.id,
                actionUrl: `/admin/eligibility-checks?checkId=${encodeURIComponent(docSnap.id)}`
              });
            });
          }

          if (reviewPrefs.allowStandalone || reviewPrefs.allowAlft || reviewPrefs.allowAlftRnReviewer) {
            const standaloneSnap = await adminDb
              .collection('standalone_upload_submissions')
              .where('status', '==', 'pending')
              .limit(maxItems)
              .get()
              .catch(() => null);

            const isAlftDoc = (data: any) => {
              const toolCode = String(data?.toolCode || '').trim().toUpperCase();
              const docType = String(data?.documentType || '').trim().toLowerCase();
              return toolCode === 'ALFT' || docType.includes('alft');
            };

            standaloneSnap?.docs?.forEach((docSnap: any) => {
              const data = docSnap.data() || {};
              const alft = isAlftDoc(data);
              const workflowStatus = String(data?.workflowStatus || '').trim().toLowerCase();
              const isRnStage =
                workflowStatus.includes('awaiting_rn_revision_and_signatures') ||
                workflowStatus.includes('awaiting_rn_final_signature');
              const isFinalManagerStage =
                workflowStatus.includes('awaiting_kaiser_manager_final_review') ||
                workflowStatus.includes('manager_review_complete_ready_to_send');
              const rnUid = String(data?.alftRnUid || '').trim();
              const rnEmail = String(data?.alftRnEmail || '').trim().toLowerCase();
              const isAssignedRn = (rnUid && rnUid === userId) || (rnEmail && staffEmail && rnEmail === staffEmail);
              if (alft && isRnStage && reviewPrefs.allowAlftRnReviewer && !isAssignedRn) return;
              if (alft && !isRnStage && !reviewPrefs.allowAlft) return;
              if (alft && isRnStage && !reviewPrefs.allowAlftRnReviewer && !reviewPrefs.allowAlft) return;
              if (!alft && !reviewPrefs.allowStandalone) return;

              const memberName = String(data.memberName || '').trim() || 'Member';
              const docType = String(data.documentType || '').trim() || (alft ? 'ALFT Tool' : 'Standalone upload');
              const memberMrn = String(data.medicalRecordNumber || data.kaiserMrn || data.mediCalNumber || '').trim() || '—';
              const memberDob = String(data.memberBirthdate || '').trim() || '—';
              const memberCounty = String(data.memberCounty || '').trim() || '—';
              const mcpName = String(data.mcpName || data.healthPlan || '').trim() || '—';
              const pathway = String(data.pathway || '').trim() || '—';
              const dueDate = formatIso(data.createdAt || data.updatedAt || new Date());
              const alftRnTask = Boolean(alft && isRnStage && reviewPrefs.allowAlftRnReviewer);
              const alftManagerDocsTask = Boolean(alft && isFinalManagerStage && reviewPrefs.allowAlft);
              reviewTasks.push({
                id: `${alftRnTask ? 'review-alft-rn' : alftManagerDocsTask ? 'review-alft-manager-docs' : alft ? 'review-alft' : 'review-standalone'}-${docSnap.id}`,
                title: alftRnTask
                  ? 'ALFT RN Review/Signature'
                  : alftManagerDocsTask
                    ? 'ALFT Kaiser Manager Documents'
                    : alft
                      ? 'ALFT Upload Intake'
                      : 'Standalone Upload Intake',
                description:
                  `${alftManagerDocsTask ? 'Final manager review documents are ready.' : docType}\n` +
                  `MRN: ${memberMrn} • DOB: ${memberDob} • County: ${memberCounty}\n` +
                  `MCP: ${mcpName} • Pathway: ${pathway}`,
                memberName,
                memberClientId: String(data.medicalRecordNumber || data.kaiserMrn || data.mediCalNumber || '').trim(),
                healthPlan: String(data.healthPlan || '').trim(),
                taskType: 'review',
                reviewKind: alftRnTask ? 'alft_rn' : alftManagerDocsTask ? 'alft_manager_documents' : alft ? 'alft' : 'standalone',
                priority: 'High',
                status: 'pending',
                dueDate,
                assignedBy: 'system',
                assignedByName: 'System',
                assignedTo: userId,
                assignedToName: staffName,
                createdAt: dueDate,
                updatedAt: dueDate,
                notes: '',
                source: 'standalone_uploads',
                standaloneUploadId: docSnap.id,
                actionUrl: alft
                  ? `/admin/tools/isp-workflow?intakeId=${encodeURIComponent(docSnap.id)}`
                  : `/admin/standalone-uploads?focus=${encodeURIComponent(docSnap.id)}`
              });
            });
          }

          // De-dupe review tasks by id (in case of any overlap).
          const seenIds = new Set<string>();
          const deduped = reviewTasks.filter((t) => {
            if (seenIds.has(t.id)) return false;
            seenIds.add(t.id);
            return true;
          });
          reviewTasks.length = 0;
          reviewTasks.push(...deduped);
        }
      } catch (reviewError) {
        console.warn('Failed to load review tasks:', reviewError);
      }

      // Next-step tasks (from staffTrackers), shown on staff Daily Task Tracker calendar.
      try {
        const trackerDocs = await fetchAllDocs(
          adminDb
            .collectionGroup('staffTrackers')
            .where('assignedStaffId', '==', userId)
            .orderBy(FieldPath.documentId()),
          { pageSize: 500, maxItems: 20000 }
        ).catch(() => []);

        trackerDocs.forEach((docSnap: any) => {
          const data = docSnap.data() || {};
          const applicationId = String(data.applicationId || docSnap.id || '').trim();
          const ownerUid = String(data.userId || docSnap.ref?.parent?.parent?.parent?.parent?.id || '').trim() || null;
          const memberName = String(data.memberName || '').trim();
          const memberClientId = String(data.memberClientId || data.client_ID2 || '').trim();
          const plan = String(data.healthPlan || '').trim();
          const nextStep = String(data.nextStep || '').trim();

          const dueDate = (() => {
            try {
              const d = data.nextStepDate?.toDate?.() || (data.nextStepDate ? new Date(data.nextStepDate) : null);
              const ms = d?.getTime?.();
              if (!ms || Number.isNaN(ms)) return '';
              return new Date(ms).toISOString();
            } catch {
              return '';
            }
          })();
          if (!dueDate) return;

          const due = new Date(dueDate);
          const isOverdue = due < now;
          const isUrgent = due <= new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);

          nextStepTasks.push({
            id: `next-step-${applicationId}-${ownerUid || 'admin'}`,
            title: memberName ? `Next step: ${memberName}` : 'Next step due',
            description: nextStep || 'Follow the assigned next step.',
            memberName: memberName || undefined,
            memberClientId: memberClientId || undefined,
            healthPlan: plan || undefined,
            taskType: 'next_step',
            priority: normalizePriority(isOverdue ? 'Urgent' : isUrgent ? 'High' : 'Medium'),
            status: isOverdue ? 'overdue' : 'pending',
            dueDate,
            assignedBy: 'system',
            assignedByName: 'System',
            assignedTo: userId,
            assignedToName: staffName,
            createdAt: dueDate,
            updatedAt: dueDate,
            notes: '',
            source: 'applications',
            applicationId,
            actionUrl: applicationId ? buildActionUrl(applicationId, ownerUid) : undefined,
          });
        });
      } catch (nextStepError) {
        console.warn('Failed to load next-step tasks:', nextStepError);
      }

      return NextResponse.json({
        success: true,
        tasks: [...followUpTasks, ...nextStepTasks, ...reviewTasks, ...tasks],
        reviewPrefs,
        message: `Found ${tasks.length + followUpTasks.length + reviewTasks.length + nextStepTasks.length} tasks for ${staffName}`
      });
    
  } catch (error: any) {
    console.error('Error getting staff tasks:', error);
    return NextResponse.json(
      { error: 'Internal server error', message: error.message },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const apiAuth = await requireAdminApiAuth(request, { requireTwoFactor: false, allowIlsPackagePortal: true });
  if (!apiAuth.ok) {
    return NextResponse.json({ success: false, error: apiAuth.error }, { status: apiAuth.status });
  }
  try {
    const body = await request.json();
    const { userId, taskData } = body;

    if (!userId || !taskData) {
      return NextResponse.json(
        { error: 'User ID and task data required' },
        { status: 400 }
      );
    }

    // For now, return success without actually creating the task
    // In production, this would create a task in Firestore or task management system
    return NextResponse.json({
      success: true,
      task: {
        id: `task_${Date.now()}`,
        ...taskData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      message: 'Task created successfully'
    });
  } catch (error: any) {
    console.error('Error creating staff task:', error);
    return NextResponse.json(
      { error: 'Internal server error', message: error.message },
      { status: 500 }
    );
  }
}