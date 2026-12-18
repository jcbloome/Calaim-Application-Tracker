import type { IspTrackerState } from './use-isp-tracker-state';
import { INVITE_PENDING_STATUSES, IspMemberSupportFile, IspRow, clean, isCompletedRow, isPrefillReadyWorkflow, isReminderEnabled, latestActivityLabel, latestNonInviteActivityLabel, parseActivityLog, parseIspMemberSupportFiles, resolveExpectedVisitDate, resolveLastActionReminder, resolveSentToSw, resolveSwViewed, toMs } from './isp-tracker-helpers';
import { type IspWorkflowActivityEntry } from '@/lib/isp-workflow-activity';
import { type SwAssignmentHistoryEntry, buildDisplaySwAssignmentHistory } from '@/lib/sw-assignment-history';
import { buildH2022EndWarning } from '@/lib/h2022-end-warning';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';
import { useAuth, useFirestore } from '@/firebase';
import { useCallback, useEffect } from 'react';
import { useToast } from '@/hooks/use-toast';

export function useIspTrackerLoader({ state, firestore, auth, toast, isAdmin, isAdminLoading }: { state: IspTrackerState; firestore: ReturnType<typeof useFirestore>; auth: ReturnType<typeof useAuth>; toast: ReturnType<typeof useToast>['toast']; isAdmin: boolean; isAdminLoading: boolean }) {
  const { loadGenRef, setLoading, setError, setRows, rows, setRefreshingSwRnContacts } = state;

  const loadRows = useCallback(async () => {
    if (!firestore || !isAdmin) return;
    const gen = ++loadGenRef.current;
    setLoading(true);
    setError('');
    const isStale = () => loadGenRef.current !== gen;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    try {
      watchdog = setTimeout(() => {
        if (isStale()) return;
        // Unblock the UI if Firestore is still grinding — partial rows may already be set.
        setLoading(false);
        setError((prev) => prev || 'ISP Tracker is taking longer than usual. Try Refresh if the list looks incomplete.');
      }, 40000);

      let snap;
      try {
        snap = await getDocs(
          query(
            collection(firestore, 'standalone_upload_submissions'),
            where('toolCode', '==', 'ALFT'),
            orderBy('updatedAt', 'desc'),
            limit(300)
          )
        );
      } catch {
        if (isStale()) return;
        snap = await getDocs(
          query(collection(firestore, 'standalone_upload_submissions'), orderBy('updatedAt', 'desc'), limit(400))
        );
      }
      if (isStale()) return;

      const intakeByMember = new Map<string, string>();
      const intakeRowByMember = new Map<string, IspRow>();
      const preferredIntakeByMember = new Map<string, string>();
      const assignmentWorkflowByMember = new Map<
        string,
        {
          workflowStatus: string;
          workflowStage: string;
          swSubmittedSigned: boolean;
          needsSwRevision: boolean;
          sentToIls: boolean;
          sentToIlsAtIso: string;
          sentToIlsManual: boolean;
        }
      >();
      const memberIdentityByMember = new Map<string, { name: string; mrn: string }>();
      const sentToIlsByMemberId = new Set<string>();
      const sentToIlsByMrn = new Set<string>();
      const sentToIlsAtByMemberId = new Map<string, string>();
      const intakeRows: IspRow[] = snap.docs
        .map((docSnap) => {
          const data = docSnap.data() || {};
          const toolCode = clean(data.toolCode).toUpperCase();
          const docType = clean(data.documentType).toLowerCase();
          const isAlft = toolCode === 'ALFT' || docType.includes('alft');
          if (!isAlft) return null;
          const softDeleted =
            Boolean(data.removedFromIspTrackerAt) ||
            Boolean(data.ispTrackerSoftDeleted) ||
            Boolean(data.supersededByIntakeId) ||
            clean(data.workflowStatus).toLowerCase().includes('removed_from_isp_tracker') ||
            clean(data.workflowStatus).toLowerCase().includes('superseded_by_sw_resubmit');
          if (softDeleted) return null;

          const sig = (data.alftSignature || {}) as Record<string, unknown>;
          const pre = (data.alftManagerPreReview || {}) as Record<string, unknown>;
          const final = (data.alftManagerReview || {}) as Record<string, unknown>;
          const alftForm = (data.alftForm || {}) as Record<string, unknown>;
          const answers = ((alftForm.exactPacketAnswers || {}) as Record<string, unknown>) || {};
          const wsRaw = clean(data.workflowStatus).toLowerCase();
          const stageRaw = clean(data.workflowStage).toLowerCase();
          const memberId = clean(data.memberId);

          const activityLog = parseActivityLog(data.ispWorkflowActivityLog);
          const sent = resolveSentToSw(activityLog);
          const viewed = resolveSwViewed(activityLog);
          const mswSigned = Boolean(
            sig.mswSignedAt ||
              alftForm.swSignedAt ||
              answers.p14_sw_signed_at ||
              wsRaw.includes('awaiting_manager_review') ||
              wsRaw.includes('submitted_by_sw') ||
              wsRaw.includes('awaiting_rn') ||
              wsRaw.includes('awaiting_kaiser_manager_final') ||
              wsRaw.includes('manager_review_complete') ||
              wsRaw.includes('ready_to_send') ||
              (wsRaw.includes('completed') && !wsRaw.includes('awaiting')) ||
              stageRaw.includes('submitted_by_sw')
          );

          return {
            id: docSnap.id,
            memberId,
            memberName: clean(data.memberName) || 'Member',
            memberMrn: clean(data.medicalRecordNumber || data.kaiserMrn) || '—',
            healthPlan: clean(data.healthPlan) || 'Kaiser',
            uploaderName: clean(data.uploaderName || data.uploaderEmail) || 'MSW',
            swName:
              clean(data.assignedSwName) ||
              clean(data.socialWorkerName) ||
              clean((data.answers as any)?.p1_assessor_name) ||
              '',
            swEmail: clean(data.assignedSwEmail || data.socialWorkerEmail) || '',
            staffName:
              clean(data.alftStaffName) ||
              clean(data.firstReviewerName) ||
              clean(data.assignedManager?.name) ||
              clean(data?.workflowRouting?.finalReviewOwnerName) ||
              clean(data.alftStaffEmail) ||
              '—',
            rnName: clean(data.alftRnName || data.alftRnEmail) || '—',
            workflowStatus: clean(data.workflowStatus),
            workflowStage: clean(data.workflowStage),
            status: clean(data.status),
            alftManagerPreReviewStatus: clean(pre.status),
            alftManagerReviewStatus: clean(final.status),
            rejectionReason: clean(final.rejectionReason),
            mswSigned,
            rnSigned: Boolean(sig.rnSignedAt),
            downloaded: Boolean(data.alftStaffDownloadedAt || data.alftLastDownloadLogId),
            sentToIls: Boolean(
              data.sentToIls ||
                data.coverSheetPackageSentAt ||
                data.coverSheetPackageSentAtIso ||
                clean(data.workflowStatus).toLowerCase().includes('sent_to_ils')
            ),
            sentToIlsAtIso:
              clean(data.sentToIlsAtIso) ||
              clean(data.coverSheetPackageSentAtIso) ||
              '',
            sentToIlsManual: Boolean(data.sentToIlsManual),
            updatedAtMs: Math.max(toMs(data.updatedAt), toMs(data.createdAt), toMs(data.workflowUpdatedAt)),
            source: 'intake' as const,
            activityLog,
            latestActivityLabel: latestNonInviteActivityLabel(activityLog) || latestActivityLabel(activityLog),
            sentToSwAtMs: sent.atMs,
            sentToSwLabel: sent.label,
            sentToSwRecipient: sent.recipient,
            swViewedAtMs: viewed.atMs,
            swViewedBy: viewed.by,
            rnWasResent: false,
            rnResentAtMs: 0,
            rnResentLabel: '',
            dailyActionReminderEnabled: true,
            lastActionReminderAtMs: 0,
            lastActionReminderLabel: '',
            assessmentPurpose:
              normalizeIspAssessmentPurpose(data.prefillPurpose) ||
              normalizeIspAssessmentPurpose(answers.p1_purpose) ||
              '',
            supportFiles: [],
            swAssignmentHistory: [],
            canCancelSwInvite: false,
            expectedVisitDate: resolveExpectedVisitDate(
              data.alftExpectedVisitDate,
              data.expectedVisitDate
            ),
          } as IspRow;
        })
        .filter(Boolean) as IspRow[];

      for (const row of intakeRows) {
        if (!row.memberId) continue;
        const existing = intakeRowByMember.get(row.memberId);
        if (!existing || row.updatedAtMs >= existing.updatedAtMs) {
          intakeByMember.set(row.memberId, row.id);
          intakeRowByMember.set(row.memberId, row);
        }
      }

      let assignmentSnap;
      try {
        assignmentSnap = await getDocs(
          query(collection(firestore, 'alft_assignments'), orderBy('updatedAt', 'desc'), limit(2000))
        );
      } catch {
        try {
          assignmentSnap = await getDocs(
            query(
              collection(firestore, 'alft_assignments'),
              where('workflowStatus', 'in', [
                'sw_invited_pending_submission',
                'sw_form_in_progress',
                'sw_invited_to_portal',
                'prefill_ready',
                'prefill_ready_pending_sw_invite',
              ]),
              limit(1000)
            )
          );
        } catch {
          assignmentSnap = await getDocs(query(collection(firestore, 'alft_assignments'), limit(2000)));
        }
      }

      // Extra pass: tracked ISP-workflow assignments (may fall outside the updatedAt window above).
      try {
        const trackedSnap = await getDocs(
          query(
            collection(firestore, 'alft_assignments'),
            where('ispAssignmentTracked', '==', true),
            limit(1000)
          )
        );
        const seen = new Set(assignmentSnap.docs.map((d) => d.id));
        const mergedDocs = [...assignmentSnap.docs];
        for (const d of trackedSnap.docs) {
          if (seen.has(d.id)) continue;
          seen.add(d.id);
          mergedDocs.push(d);
        }
        assignmentSnap = { docs: mergedDocs } as typeof assignmentSnap;
      } catch {
        // index may be missing; primary query is enough
      }

      // Extra pass: SW invite already sent (covers reassessment / odd workflowStatus).
      try {
        const invitedSnap = await getDocs(
          query(
            collection(firestore, 'alft_assignments'),
            where('workflowStatus', '==', 'sw_invited_pending_submission'),
            limit(1000)
          )
        );
        const seen = new Set(assignmentSnap.docs.map((d) => d.id));
        const mergedDocs = [...assignmentSnap.docs];
        for (const d of invitedSnap.docs) {
          if (seen.has(d.id)) continue;
          seen.add(d.id);
          mergedDocs.push(d);
        }
        assignmentSnap = { docs: mergedDocs } as typeof assignmentSnap;
      } catch {
        // optional
      }

      const inviteRows: IspRow[] = [];
      const activityByMember = new Map<string, IspWorkflowActivityEntry[]>();
      const reminderByMember = new Map<string, boolean>();
      const reminderMetaByMember = new Map<string, { atMs: number; role: string; recipient: string }>();
      const inviteMetaByMember = new Map<
        string,
        { atMs: number; recipient: string; viewedAtMs: number; viewedBy: string }
      >();
      const swByMember = new Map<string, { name: string; email: string }>();
      const adminByMember = new Map<string, string>();
      const purposeByMember = new Map<string, string>();
      const supportFilesByMember = new Map<string, IspMemberSupportFile[]>();
      const swHistoryByMember = new Map<string, SwAssignmentHistoryEntry[]>();
      const canCancelInviteByMember = new Map<string, boolean>();
      const expectedVisitByMember = new Map<string, string>();

      for (const docSnap of assignmentSnap.docs) {
        const data = docSnap.data() || {};
        const memberId = clean(data.memberId || docSnap.id);
        const activityLog = parseActivityLog(data.ispWorkflowActivityLog);
        if (memberId && activityLog.length) activityByMember.set(memberId, activityLog);
        if (memberId) reminderByMember.set(memberId, isReminderEnabled(data.dailyActionReminderEnabled));
        if (memberId) {
          const files = parseIspMemberSupportFiles(data.swPortalSupportFiles);
          if (files.length) supportFilesByMember.set(memberId, files);
          const history = buildDisplaySwAssignmentHistory(data);
          if (history.length) swHistoryByMember.set(memberId, history);
          const expectedVisit = resolveExpectedVisitDate(
            data.expectedVisitDate,
            data.alftExpectedVisitDate,
            data?.swFormDraft?.expectedVisitDate
          );
          if (expectedVisit) expectedVisitByMember.set(memberId, expectedVisit);
          const wsLower = clean(data.workflowStatus).toLowerCase();
          const statusLower = clean(data.status).toLowerCase();
          const cancelled =
            wsLower.includes('sw_invite_cancelled') ||
            statusLower.includes('sw_invite_cancelled') ||
            Boolean(data.swInviteCancelledAtIso || data?.workflowInvites?.cancelledAt);
          const hasSubmission = Boolean(
            data.submittedAt ||
              data?.workflowStepsAt?.swSubmittedAt ||
              data?.workflowStepsAt?.swSubmittedSignedAt ||
              data?.workflowSteps?.swSubmittedSigned ||
              data.latestIntakeId
          );
          const inviteOutstanding =
            !cancelled &&
            !hasSubmission &&
            (Boolean(data?.workflowSteps?.swInviteSent) ||
              Boolean(data?.workflowInvites?.active) ||
              wsLower.includes('sw_invited') ||
              (Array.isArray(data.swEmailDeliveryLog) ? data.swEmailDeliveryLog : []).some(
                (entry: any) => clean(entry?.status).toLowerCase() === 'sent'
              ));
          canCancelInviteByMember.set(memberId, inviteOutstanding);
          const reminders = (data.reminders || {}) as Record<string, unknown>;
          reminderMetaByMember.set(memberId, {
            atMs: Math.max(
              Number(reminders.dailyActionLastSentAtMs || 0) || 0,
              Number(reminders.lastManualActionReminderAtMs || 0) || 0
            ),
            role: clean(reminders.lastManualActionReminderRole || reminders.dailyActionLastRole),
            recipient: clean(reminders.dailyActionLastRecipientEmail),
          });
          const swName = clean(data.assignedSwName);
          const swEmail = clean(data.assignedSwEmail);
          if (swName || swEmail) {
            swByMember.set(memberId, { name: swName, email: swEmail });
          }
          const adminName =
            clean(data.alftStaffName) ||
            clean(data.firstReviewerName) ||
            clean(data.assignedManagerName) ||
            clean(data?.workflowRouting?.finalReviewOwnerName) ||
            clean(data.alftStaffEmail) ||
            clean(data.firstReviewerEmail);
          if (adminName) adminByMember.set(memberId, adminName);
          const preferredIntake = clean(data.latestIntakeId);
          if (preferredIntake) preferredIntakeByMember.set(memberId, preferredIntake);
          assignmentWorkflowByMember.set(memberId, {
            workflowStatus: clean(data.workflowStatus),
            workflowStage: clean(data.workflowStage),
            swSubmittedSigned: Boolean(data?.workflowSteps?.swSubmittedSigned),
            needsSwRevision: Boolean(data.needsSwRevision),
            sentToIls: Boolean(
              data.sentToIls || data.coverSheetPackageSentAt || data.coverSheetPackageSentAtIso
            ),
            sentToIlsAtIso:
              clean(data.sentToIlsAtIso) ||
              clean(data.coverSheetPackageSentAtIso) ||
              '',
            sentToIlsManual: Boolean(data.sentToIlsManual),
          });
          const assignmentPurpose =
            normalizeIspAssessmentPurpose(data.prefillPurpose) ||
            normalizeIspAssessmentPurpose(data.assessmentPurpose);
          if (assignmentPurpose) purposeByMember.set(memberId, assignmentPurpose);
          const identityName =
            clean(data.memberName) ||
            `${clean(data.memberFirstName)} ${clean(data.memberLastName)}`.trim();
          const identityMrn = clean(data.memberMrn || data.medicalRecordNumber);
          if (identityName || identityMrn) {
            memberIdentityByMember.set(memberId, {
              name: identityName,
              mrn: identityMrn,
            });
          }
          if (data.sentToIls || data.coverSheetPackageSentAt || data.coverSheetPackageSentAtIso) {
            sentToIlsByMemberId.add(memberId);
            const mrn = clean(data.memberMrn || data.medicalRecordNumber).toLowerCase();
            if (mrn) sentToIlsByMrn.add(mrn);
            const atIso =
              clean(data.sentToIlsAtIso) || clean(data.coverSheetPackageSentAtIso) || '';
            if (atIso) sentToIlsAtByMemberId.set(memberId, atIso);
          }
        }

        const inviteFallbackMs = Math.max(
          toMs(data.workflowInvites?.invitedAt),
          toMs(data.workflowStepsAt?.swInviteSentAt)
        );
        const viewedFallbackMs = Math.max(
          toMs(data.swPortalLastViewedAt),
          toMs(data.swPortalFirstViewedAt)
        );
        const viewedFallbackBy =
          clean(data.swPortalLastViewedByName) || clean(data.swPortalLastViewedByEmail);
        const inviteRecipient =
          clean(data.assignedSwEmail) ||
          clean(
            (Array.isArray(data.swEmailDeliveryLog) ? data.swEmailDeliveryLog : []).find(
              (entry: any) => clean(entry?.status) === 'sent'
            )?.recipientEmail
          );
        if (memberId) {
          const sent = resolveSentToSw(activityLog, inviteFallbackMs, inviteRecipient);
          const viewed = resolveSwViewed(activityLog, viewedFallbackMs, viewedFallbackBy);
          inviteMetaByMember.set(memberId, {
            atMs: sent.atMs,
            recipient: sent.recipient,
            viewedAtMs: viewed.atMs,
            viewedBy: viewed.by,
          });
        }

        const ws = clean(data.workflowStatus).toLowerCase();
        const stage = clean(data.workflowStage).toLowerCase();
        const status = clean(data.status).toLowerCase();
        const removedAtMs = Math.max(
          toMs(data.removedFromIspTrackerAt),
          toMs(data.removedFromIspTrackerAtIso)
        );
        const softRemovedFromTracker =
          removedAtMs > 0 ||
          Boolean(data.ispTrackerSoftDeleted) ||
          ws.includes('removed_from_isp_tracker') ||
          status.includes('removed_from_isp_tracker');
        const inviteCancelled =
          ws.includes('sw_invite_cancelled') ||
          status.includes('sw_invite_cancelled') ||
          Boolean(data.swInviteCancelledAtIso || data?.workflowInvites?.cancelledAt);

        if (softRemovedFromTracker) {
          // Soft-delete must stick. Only re-show after a NEW invite sent after removal.
          // Do not treat historical swEmailDeliveryLog "sent" rows as still-active — that
          // was bringing deleted members (e.g. Invite pending) right back on refresh.
          const reinvitedAfterRemove =
            (data?.workflowInvites?.active === true || Boolean(data?.workflowSteps?.swInviteSent)) &&
            (removedAtMs === 0 || inviteFallbackMs > removedAtMs);
          if (!reinvitedAfterRemove) continue;
        } else if (inviteCancelled) {
          const inviteStillActive =
            data?.workflowInvites?.active === true ||
            Boolean(data?.workflowSteps?.swInviteSent && !data?.workflowSteps?.swSubmittedSigned);
          if (!inviteStillActive) continue;
        }

        // Older intake "Delete & start over" left assignment.swInviteSent=true without a new
        // invite, so deleted members (e.g. Marilyn Brown) still appeared for other staff.
        const startOverMs = Math.max(toMs(data.startOverAt), toMs(data.startOverAtIso));
        if (startOverMs > 0 && !softRemovedFromTracker) {
          const reinvitedAfterStartOver =
            data?.workflowInvites?.active === true ||
            (Boolean(data?.workflowSteps?.swInviteSent) && inviteFallbackMs > startOverMs);
          if (!reinvitedAfterStartOver) continue;
        }
        const invitePending =
          INVITE_PENDING_STATUSES.has(ws) ||
          INVITE_PENDING_STATUSES.has(status) ||
          ws.includes('sw_invited') ||
          stage.includes('sw_invited') ||
          Boolean(data?.workflowSteps?.swInviteSent && !data?.workflowSteps?.swSubmittedSigned) ||
          // Invite email was sent even if workflowStatus was left on an unexpected value.
          Boolean(
            inviteFallbackMs > 0 &&
              !Boolean(data?.workflowSteps?.swSubmittedSigned) &&
              !ws.includes('completed') &&
              !ws.includes('manager_review_complete') &&
              !ws.includes('ready_to_send') &&
              !ws.includes('awaiting_rn') &&
              !ws.includes('awaiting_manager') &&
              !ws.includes('awaiting_kaiser')
          );
        const prefillReady = isPrefillReadyWorkflow(ws, stage, status);
        const hasAssessor =
          Boolean(clean(data.assignedSwName) || clean(data.assignedSwEmail)) ||
          Boolean(
            clean(data.assignedRnName) ||
              clean(data.assignedRnEmail) ||
              clean(data.alftRnName) ||
              clean(data.alftRnEmail)
          );
        const trackedAssignment =
          Boolean(data.ispAssignmentTracked) &&
          hasAssessor &&
          !Boolean(data?.workflowSteps?.swSubmittedSigned);
        const deliverySent = (Array.isArray(data.swEmailDeliveryLog) ? data.swEmailDeliveryLog : []).some(
          (entry: any) => clean(entry?.status).toLowerCase() === 'sent'
        );
        const inviteEmailSent =
          deliverySent && !Boolean(data?.workflowSteps?.swSubmittedSigned);

        // Show invited SW work AND staff-assigned members still awaiting invite / prefill.
        if (!invitePending && !prefillReady && !trackedAssignment && !inviteEmailSent) continue;

        // Always surface invite-sent / tracked assignments. An older intake must not hide them.
        if (memberId && intakeByMember.has(memberId) && !(invitePending || inviteEmailSent || trackedAssignment || prefillReady)) {
          continue;
        }

        const sent = resolveSentToSw(activityLog, inviteFallbackMs, inviteRecipient);
        const viewed = resolveSwViewed(activityLog, viewedFallbackMs, viewedFallbackBy);
        const reminder = resolveLastActionReminder(activityLog, reminderMetaByMember.get(memberId));
        const defaultWs =
          clean(data.workflowStatus) ||
          (invitePending
            ? 'sw_invited_pending_submission'
            : 'prefill_ready_pending_sw_invite');

        inviteRows.push({
          id: `invite:${memberId || docSnap.id}`,
          memberId,
          memberName:
            clean(data.memberName) ||
            `${clean(data.memberFirstName)} ${clean(data.memberLastName)}`.trim() ||
            'Member',
          memberMrn: clean(data.memberMrn || data.medicalRecordNumber) || '—',
          healthPlan: clean(data.healthPlan) || 'Kaiser',
          uploaderName: clean(data.assignedSwName || data.assignedSwEmail) || 'MSW',
          swName: clean(data.assignedSwName) || '',
          swEmail: clean(data.assignedSwEmail) || inviteRecipient || '',
          staffName:
            clean(data.alftStaffName) ||
            clean(data.firstReviewerName) ||
            clean(data.assignedManagerName) ||
            clean(data?.workflowRouting?.finalReviewOwnerName) ||
            clean(data.workflowInvites?.invitedByName) ||
            '—',
          rnName: clean(data.assignedRnName || data.alftRnName) || '—',
          workflowStatus: defaultWs,
          workflowStage: clean(data.workflowStage),
          status: clean(data.status),
          alftManagerPreReviewStatus: '',
          alftManagerReviewStatus: '',
          rejectionReason: '',
          mswSigned: false,
          rnSigned: false,
          downloaded: false,
          sentToIls: false,
          sentToIlsAtIso: '',
          updatedAtMs: Math.max(
            toMs(data.updatedAt),
            inviteFallbackMs,
            sent.atMs,
            viewed.atMs,
            toMs(data.createdAt)
          ),
          source: 'invite',
          activityLog,
          latestActivityLabel: latestNonInviteActivityLabel(activityLog),
          sentToSwAtMs: sent.atMs,
          sentToSwLabel: sent.label,
          sentToSwRecipient: sent.recipient,
          swViewedAtMs: viewed.atMs,
          swViewedBy: viewed.by,
          rnWasResent: false,
          rnResentAtMs: 0,
          rnResentLabel: '',
          dailyActionReminderEnabled: isReminderEnabled(data.dailyActionReminderEnabled),
          lastActionReminderAtMs: reminder.atMs,
          lastActionReminderLabel: reminder.label,
          assessmentPurpose:
            normalizeIspAssessmentPurpose(data.prefillPurpose) ||
            normalizeIspAssessmentPurpose(data.assessmentPurpose) ||
            '',
          supportFiles: parseIspMemberSupportFiles(data.swPortalSupportFiles),
          swAssignmentHistory: buildDisplaySwAssignmentHistory(data),
          canCancelSwInvite: Boolean(canCancelInviteByMember.get(memberId)),
          expectedVisitDate: resolveExpectedVisitDate(
            data.expectedVisitDate,
            data.alftExpectedVisitDate,
            data?.swFormDraft?.expectedVisitDate
          ),
        });
      }

      const mergedIntakeRows = intakeRows.map((row) => {
        const fromAssignment = row.memberId ? activityByMember.get(row.memberId) : undefined;
        const inviteMeta = row.memberId ? inviteMetaByMember.get(row.memberId) : undefined;
        const swFromAssignment = row.memberId ? swByMember.get(row.memberId) : undefined;
        const assignmentWorkflow = row.memberId ? assignmentWorkflowByMember.get(row.memberId) : undefined;
        const purposeFromAssignment = row.memberId ? purposeByMember.get(row.memberId) : '';
        const identityFromAssignment = row.memberId ? memberIdentityByMember.get(row.memberId) : undefined;
        const reminderEnabled = row.memberId
          ? reminderByMember.has(row.memberId)
            ? Boolean(reminderByMember.get(row.memberId))
            : true
          : true;
        const reminderMeta = row.memberId ? reminderMetaByMember.get(row.memberId) : undefined;
        const combined = [...row.activityLog, ...(fromAssignment || [])].sort(
          (a, b) => toMs(b.atIso) - toMs(a.atIso)
        );
        const deduped: IspWorkflowActivityEntry[] = [];
        const seen = new Set<string>();
        for (const entry of combined) {
          const key = `${entry.event}|${entry.atIso}|${entry.fileName || ''}|${entry.details || ''}`;
          if (seen.has(key)) continue;
          seen.add(key);
          deduped.push(entry);
        }
        const sent = resolveSentToSw(
          deduped,
          Math.max(row.sentToSwAtMs, inviteMeta?.atMs || 0),
          inviteMeta?.recipient || row.sentToSwRecipient
        );
        const viewed = resolveSwViewed(
          deduped,
          Math.max(row.swViewedAtMs, inviteMeta?.viewedAtMs || 0),
          inviteMeta?.viewedBy || row.swViewedBy
        );
        const reminder = resolveLastActionReminder(deduped, reminderMeta);
        const swName = clean(swFromAssignment?.name) || row.swName;
        const swEmail =
          clean(swFromAssignment?.email) || clean(sent.recipient) || row.swEmail || row.sentToSwRecipient;
        const adminFromAssignment = row.memberId ? adminByMember.get(row.memberId) : '';
        const staffName = clean(adminFromAssignment) || (row.staffName !== '—' ? row.staffName : '') || '—';

        // If assignment already advanced after SW resubmit but the intake doc is still stale
        // (returned / signature cleared), prefer assignment workflow for tracker stages.
        const intakeWs = clean(row.workflowStatus).toLowerCase();
        const assignmentWs = clean(assignmentWorkflow?.workflowStatus).toLowerCase();
        const assignmentAhead =
          Boolean(assignmentWorkflow) &&
          !Boolean(assignmentWorkflow?.needsSwRevision) &&
          (assignmentWs.includes('awaiting_manager_review') ||
            assignmentWs.includes('awaiting_rn') ||
            assignmentWs.includes('awaiting_kaiser') ||
            assignmentWs.includes('ready_to_send') ||
            assignmentWs.includes('manager_review_complete') ||
            Boolean(assignmentWorkflow?.swSubmittedSigned)) &&
          (intakeWs.includes('returned_to_sw') ||
            intakeWs.includes('waiting_sw_revision') ||
            (!row.mswSigned && assignmentWs.includes('awaiting_manager_review')));

        return {
          ...row,
          memberName:
            clean(identityFromAssignment?.name) ||
            (row.memberName !== 'Member' ? row.memberName : '') ||
            row.memberName,
          memberMrn:
            (row.memberMrn && row.memberMrn !== '—'
              ? row.memberMrn
              : clean(identityFromAssignment?.mrn)) ||
            row.memberMrn,
          workflowStatus: assignmentAhead
            ? clean(assignmentWorkflow?.workflowStatus) || row.workflowStatus
            : row.workflowStatus,
          workflowStage: assignmentAhead
            ? clean(assignmentWorkflow?.workflowStage) || row.workflowStage
            : row.workflowStage,
          alftManagerReviewStatus: assignmentAhead ? '' : row.alftManagerReviewStatus,
          mswSigned: assignmentAhead ? true : row.mswSigned,
          sentToIls:
            row.sentToIls ||
            Boolean(assignmentWorkflow?.sentToIls) ||
            (row.memberId ? sentToIlsByMemberId.has(row.memberId) : false) ||
            sentToIlsByMrn.has(clean(row.memberMrn).toLowerCase()),
          sentToIlsAtIso:
            clean(row.sentToIlsAtIso) ||
            clean(assignmentWorkflow?.sentToIlsAtIso) ||
            (row.memberId ? sentToIlsAtByMemberId.get(row.memberId) || '' : '') ||
            '',
          sentToIlsManual: Boolean(row.sentToIlsManual || assignmentWorkflow?.sentToIlsManual),
          swName,
          swEmail,
          staffName,
          assessmentPurpose:
            normalizeIspAssessmentPurpose(purposeFromAssignment) ||
            normalizeIspAssessmentPurpose(row.assessmentPurpose) ||
            '',
          // Prefer assigned SW for the MSW column when assignment has a name.
          uploaderName: swName || row.uploaderName,
          activityLog: deduped,
          latestActivityLabel: latestNonInviteActivityLabel(deduped) || latestActivityLabel(deduped),
          sentToSwAtMs: sent.atMs,
          sentToSwLabel: sent.label,
          sentToSwRecipient: sent.recipient,
          swViewedAtMs: viewed.atMs,
          swViewedBy: viewed.by,
          dailyActionReminderEnabled: reminderEnabled,
          lastActionReminderAtMs: reminder.atMs,
          lastActionReminderLabel: reminder.label,
          supportFiles:
            (row.memberId ? supportFilesByMember.get(row.memberId) : undefined) ||
            row.supportFiles ||
            [],
          swAssignmentHistory:
            (row.memberId ? swHistoryByMember.get(row.memberId) : undefined) ||
            row.swAssignmentHistory ||
            [],
          canCancelSwInvite: Boolean(
            row.memberId ? canCancelInviteByMember.get(row.memberId) : false
          ),
          expectedVisitDate:
            (row.memberId ? expectedVisitByMember.get(row.memberId) : undefined) ||
            row.expectedVisitDate ||
            '',
        };
      });

      // One row per member: prefer assignment.latestIntakeId, else newest updated intake.
      const dedupedByMember = new Map<string, IspRow>();
      const orphanIntakeRows: IspRow[] = [];
      for (const row of mergedIntakeRows) {
        const memberId = clean(row.memberId);
        if (!memberId) {
          orphanIntakeRows.push(row);
          continue;
        }
        const preferredId = preferredIntakeByMember.get(memberId);
        const existing = dedupedByMember.get(memberId);
        if (!existing) {
          dedupedByMember.set(memberId, row);
          continue;
        }
        if (preferredId) {
          if (row.id === preferredId) {
            dedupedByMember.set(memberId, row);
          } else if (existing.id !== preferredId && row.updatedAtMs >= existing.updatedAtMs) {
            dedupedByMember.set(memberId, row);
          }
          continue;
        }
        if (row.updatedAtMs >= existing.updatedAtMs) {
          dedupedByMember.set(memberId, row);
        }
      }

      const next = [...dedupedByMember.values(), ...orphanIntakeRows, ...inviteRows].sort(
        (a, b) => b.updatedAtMs - a.updatedAtMs
      );

      // One visible row per member. Prefer:
      // - invite when SW was invited and intake is archived / unsigned (fresh cycle)
      // - mid-flight signed intake over a stale invite duplicate
      const byMember = new Map<string, IspRow>();
      const inviteByMember = new Map<string, IspRow>();
      for (const row of inviteRows) {
        const mid = clean(row.memberId);
        if (mid) inviteByMember.set(mid, row);
      }
      for (const row of next) {
        const mid = clean(row.memberId);
        if (!mid) continue;
        const existing = byMember.get(mid);
        if (!existing) {
          byMember.set(mid, row);
          continue;
        }
        const invite = inviteByMember.get(mid);
        if (
          invite &&
          existing.source === 'intake' &&
          (isCompletedRow(existing) || !existing.mswSigned)
        ) {
          byMember.set(mid, invite);
          continue;
        }
        if (
          existing.source === 'invite' &&
          row.source === 'intake' &&
          row.mswSigned &&
          !isCompletedRow(row)
        ) {
          byMember.set(mid, row);
        }
      }
      const orphanOnly = orphanIntakeRows.filter((r) => !clean(r.memberId));
      const dedupedNext = [...byMember.values(), ...orphanOnly].sort(
        (a, b) => b.updatedAtMs - a.updatedAtMs
      );

      // Fallback: packages emailed to Veronica count as Sent to ILS.
      try {
        const pkgSnap = await getDocs(
          query(collection(firestore, 'alft_cover_sheet_packages'), where('status', '==', 'sent'), limit(300))
        );
        for (const docSnap of pkgSnap.docs) {
          const data = docSnap.data() || {};
          const clientId = clean(data.memberClientId);
          const mrn = clean(data.memberMrn).toLowerCase();
          const atIso =
            clean(data.sentAtIso) ||
            clean(data.coverSheetPackageSentAtIso) ||
            (toMs(data.sentAt) ? new Date(toMs(data.sentAt)).toISOString() : '');
          if (clientId) {
            sentToIlsByMemberId.add(clientId);
            if (atIso && !sentToIlsAtByMemberId.has(clientId)) sentToIlsAtByMemberId.set(clientId, atIso);
          }
          if (mrn) sentToIlsByMrn.add(mrn);
        }
      } catch {
        // optional index / collection may be unavailable
      }

      const withSentToIls = dedupedNext.map((row) => {
        // Active invite rows must not inherit a prior cycle's Sent-to-ILS flags.
        if (row.source === 'invite') {
          return { ...row, sentToIls: false, sentToIlsAtIso: '' };
        }
        return {
          ...row,
          sentToIls:
            row.sentToIls ||
            (row.memberId ? sentToIlsByMemberId.has(row.memberId) : false) ||
            sentToIlsByMrn.has(clean(row.memberMrn).toLowerCase()),
          sentToIlsAtIso:
            clean(row.sentToIlsAtIso) ||
            (row.memberId ? sentToIlsAtByMemberId.get(row.memberId) || '' : '') ||
            '',
        };
      });

      // Show the tracker immediately — do not block on per-member H2022 cache lookups.
      if (isStale()) return;
      setRows(withSentToIls);
      setLoading(false);
      if (watchdog) clearTimeout(watchdog);
      watchdog = undefined;

      // Reauth rows: look up H2022 end date from members cache for approaching/ended warning.
      const reauthMemberIds = [
        ...new Set(
          withSentToIls
            .filter((row) => normalizeIspAssessmentPurpose(row.assessmentPurpose) === 'review')
            .map((row) => clean(row.memberId))
            .filter(Boolean)
        ),
      ];
      if (reauthMemberIds.length) {
        const h2022ByMember = new Map<string, ReturnType<typeof buildH2022EndWarning>>();
        const BATCH = 20;
        for (let i = 0; i < reauthMemberIds.length; i += BATCH) {
          if (isStale()) return;
          const chunk = reauthMemberIds.slice(i, i + BATCH);
          await Promise.all(
            chunk.map(async (memberId) => {
              try {
                const memberSnap = await getDoc(doc(firestore, 'caspio_members_cache', memberId));
                if (!memberSnap.exists()) return;
                const data = memberSnap.data() || {};
                const plan =
                  clean(data.CalAIM_MCO) ||
                  clean(data.healthPlan) ||
                  clean(data.Health_Plan) ||
                  'Kaiser';
                const endRaw =
                  data.Authorization_End_Date_H2022 ||
                  data.Auth_End_Date_H2022 ||
                  data.H2022_End_Date ||
                  '';
                h2022ByMember.set(memberId, buildH2022EndWarning(plan, endRaw));
              } catch {
                // cache miss / permission — skip warning for this member
              }
            })
          );
        }
        if (isStale() || !h2022ByMember.size) return;
        setRows((prev) =>
          prev.map((row) => {
            if (normalizeIspAssessmentPurpose(row.assessmentPurpose) !== 'review') return row;
            const memberId = clean(row.memberId);
            const warn = memberId ? h2022ByMember.get(memberId) : undefined;
            if (!warn) return row;
            return {
              ...row,
              h2022EndWarning: warn.h2022EndWarning,
              h2022DaysUntilEnd: warn.h2022DaysUntilEnd,
              h2022WarningLabel: warn.h2022WarningLabel,
              h2022EndDate: warn.h2022EndDate,
            };
          })
        );
      }
    } catch (e: any) {
      if (!isStale()) {
        setError(String(e?.message || 'Failed to load ISP intakes'));
        setRows([]);
      }
    } finally {
      if (watchdog) clearTimeout(watchdog);
      if (!isStale()) setLoading(false);
    }
  }, [firestore, isAdmin]);

  useEffect(() => {
    if (!isAdmin || isAdminLoading) return;
    void loadRows();
  }, [isAdmin, isAdminLoading, loadRows]);

  const refreshSwRnContactsFromCaspio = async () => {
    const user = auth?.currentUser;
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    const memberIds = [
      ...new Set(rows.map((row) => clean(row.memberId)).filter(Boolean)),
    ];
    if (!memberIds.length) {
      toast({
        variant: 'destructive',
        title: 'No members to refresh',
        description: 'Load tracker rows first, then refresh SW/RN emails from Caspio.',
      });
      return;
    }
    setRefreshingSwRnContacts(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/alft/refresh-sw-contacts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ memberIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || 'Failed to refresh SW/RN contacts'));
      }
      const emailChanges = Array.isArray(data.updates)
        ? data.updates.filter((u: any) => u.swEmailChanged || u.rnEmailChanged)
        : [];
      const sample = emailChanges
        .slice(0, 3)
        .map((u: any) => {
          const parts: string[] = [u.memberName || u.memberId];
          if (u.swEmailChanged) {
            parts.push(`SW ${u.previousSwEmail || '—'} → ${u.newSwEmail}`);
          }
          if (u.rnEmailChanged) {
            parts.push(`RN ${u.previousRnEmail || '—'} → ${u.newRnEmail}`);
          }
          return parts.join(': ');
        })
        .join(' · ');
      toast({
        title:
          emailChanges.length > 0
            ? `Updated ${emailChanges.length} SW/RN email(s) from Caspio`
            : 'SW/RN contacts checked',
        description:
          emailChanges.length > 0
            ? sample + (emailChanges.length > 3 ? ` · +${emailChanges.length - 3} more` : '')
            : String(data.message || 'Emails already match Caspio.'),
        className:
          emailChanges.length > 0
            ? 'bg-blue-50 text-blue-950 border-blue-200'
            : undefined,
      });
      await loadRows();
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not refresh SW/RN from Caspio',
        description: String(e?.message || e),
      });
    } finally {
      setRefreshingSwRnContacts(false);
    }
  };

  return {
    loadRows,
    refreshSwRnContactsFromCaspio,
  };
}
