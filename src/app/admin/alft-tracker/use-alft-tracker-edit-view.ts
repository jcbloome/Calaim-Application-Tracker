import type { AlftTrackerState } from './use-alft-tracker-state';
import type { useAlftTrackerQueue } from './use-alft-tracker-queue';
import { DEFAULT_ALFT_RN_LICENSE_NUMBER, isDefaultAlftRnName } from '@/lib/alft-rn-defaults';
import { alftActionAudience } from '@/lib/alft-workflow-status';
import { alftPrintDownloadUnlocked, assignmentStageBlock, assignmentWorkflowSignals, assignmentWorkflowSteps, computeStage, fmtTimeline, hasRnElectronicallySigned, toIsoTimestamp, toLabel, toMs, trackerCurrentStatusLabel, workflowChecklistFor } from './components/alft-tracker-helpers';
import { isAlftRnAdminOverride, resolveEffectiveRnRecommendedTier } from '@/lib/alft-tier-recommendation';
import { useAdmin } from '@/hooks/use-admin';
import { useEffect, useMemo } from 'react';

export function useAlftTrackerEditView({ state, queue, user }: { state: AlftTrackerState; queue: ReturnType<typeof useAlftTrackerQueue>; user: ReturnType<typeof useAdmin>['user'] }) {
  const { editOpen, setEditExactAnswers, editRow, editRnTierAdminReviewed, isRnStaff, rnSignName, setRnSignName, rnSignLicense, setRnSignLicense, editExactAnswers, startingWorkflowFor } = state;
  const { editRowLive, canSendToRnAfterPreReview, canResendToRn, canKickBackToSw, canRunManagerWorkflow, findAssignmentForUpload, rnActionsOnly, isEditRoute, editRouteId, editAssignmentRow, actionsQueueQuery, managerActionsOnly } = queue;

  // Keep RN/MSW e-sign timestamps in the open editor when Firestore updates.
  useEffect(() => {
    if (!editOpen || !editRowLive?.id) return;
    const rnIso =
      toIsoTimestamp((editRowLive as any)?.alftSignature?.rnSignedAt) ||
      toIsoTimestamp((editRowLive as any)?.alftForm?.rnSignedAt) ||
      toIsoTimestamp((editRowLive as any)?.alftRnTierRecommendation?.recommendedAtIso) ||
      toIsoTimestamp((editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_rn_signed_at);
    const swIso =
      toIsoTimestamp((editRowLive as any)?.alftSignature?.mswSignedAt) ||
      toIsoTimestamp((editRowLive as any)?.alftForm?.swSignedAt) ||
      toIsoTimestamp((editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_sw_signed_at);
    const rnName = String(
      (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_rn_print_name ||
        (editRowLive as any)?.alftRnName ||
        ''
    ).trim();
    const rnLicense = String(
      (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_license_number || ''
    ).trim();
    if (!rnIso && !swIso && !rnName && !rnLicense) return;
    setEditExactAnswers((prev) => {
      let changed = false;
      const next = { ...prev };
      if (rnIso && String(prev.p14_rn_signed_at || '') !== rnIso) {
        next.p14_rn_signed_at = rnIso;
        changed = true;
      }
      if (swIso && String(prev.p14_sw_signed_at || '') !== swIso) {
        next.p14_sw_signed_at = swIso;
        changed = true;
      }
      if (rnName && !String(prev.p14_rn_print_name || '').trim()) {
        next.p14_rn_print_name = rnName;
        changed = true;
      }
      if (rnLicense && !String(prev.p14_license_number || '').trim()) {
        next.p14_license_number = rnLicense;
        changed = true;
      }
      const rnTier = String(
        resolveEffectiveRnRecommendedTier(editRowLive).tier ||
          (editRowLive as any)?.alftRnTierRecommendation?.tier ||
          (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_rn_recommended_tier ||
          ''
      ).trim();
      if (rnTier && String(prev.p14_rn_recommended_tier || '').trim() !== rnTier) {
        next.p14_rn_recommended_tier = rnTier;
        changed = true;
      }
      const adminTier = String(
        (editRowLive as any)?.alftManagerReview?.adminApprovedTier ||
          (editRowLive as any)?.alftManagerReview?.rnRecommendedTier ||
          (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_admin_approved_tier ||
          ''
      ).trim();
      if (adminTier && String(prev.p14_admin_approved_tier || '').trim() !== adminTier) {
        next.p14_admin_approved_tier = adminTier;
        changed = true;
      }
      // If RN already signed in Firestore but form answer timestamp is blank, stamp it now.
      if (rnIso && !String(prev.p14_rn_signed_at || '').trim()) {
        next.p14_rn_signed_at = rnIso;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [
    editOpen,
    editRowLive?.id,
    (editRowLive as any)?.alftSignature?.rnSignedAt,
    (editRowLive as any)?.alftSignature?.mswSignedAt,
    (editRowLive as any)?.alftForm?.rnSignedAt,
    (editRowLive as any)?.alftForm?.swSignedAt,
    (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_rn_signed_at,
    (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_sw_signed_at,
    (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_rn_print_name,
    (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_license_number,
    (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_rn_recommended_tier,
    (editRowLive as any)?.alftRnTierRecommendation?.tier,
    (editRowLive as any)?.alftForm?.exactPacketAnswers?.p14_admin_approved_tier,
    (editRowLive as any)?.alftManagerReview?.adminApprovedTier,
    (editRowLive as any)?.alftManagerReview?.rnRecommendedTier,
  ]);

  const canApproveToRnFromEdit = Boolean(editRowLive && canSendToRnAfterPreReview(editRowLive));
  const canResendToRnFromEdit = Boolean(editRowLive && canResendToRn(editRowLive));
  const canRejectToSwFromEdit = Boolean(editRowLive && canKickBackToSw(editRowLive));
  const canRunFinalReviewFromEdit = Boolean(
    editRowLive &&
      canRunManagerWorkflow &&
      hasRnElectronicallySigned(editRowLive) &&
      String((editRowLive as any)?.alftManagerReview?.status || '').toLowerCase() !== 'approved'
  );
  const editEffectiveRnTier = useMemo(() => {
    const live = editRowLive || editRow;
    if (!live) return { tier: '', source: '' as const, justification: '', recommendedByName: '' };
    return resolveEffectiveRnRecommendedTier(live);
  }, [editRowLive, editRow]);
  const editRnTierReady = Boolean(String(editEffectiveRnTier.tier || '').trim());
  const editRnTierReviewed = Boolean(
    editRnTierAdminReviewed ||
      (editRowLive || editRow as any)?.alftRnTierRecommendation?.adminReviewedAtIso ||
      isAlftRnAdminOverride(editRowLive || editRow)
  );
  const canSendCompletedFromEdit = Boolean(
    editRowLive &&
      canRunManagerWorkflow &&
      hasRnElectronicallySigned(editRowLive) &&
      String((editRowLive as any)?.alftManagerReview?.status || '').toLowerCase() === 'approved'
  );
  const canRouteToCsManagerFromEdit = Boolean(
    editRowLive &&
      canRunManagerWorkflow &&
      Boolean(editRowLive?.alftSignature?.rnSignedAt) &&
      !String((editRowLive as any)?.workflowStatus || '').toLowerCase().includes('completed_sent_to_jocelyn') &&
      !String((editRowLive as any)?.workflowStatus || '').toLowerCase().includes('manager_review_complete_ready_to_send')
  );
  const canPrintOrDownloadFromEdit = alftPrintDownloadUnlocked(editRowLive || editRow);
  const isAssignedRnOnEdit = useMemo(() => {
    const row = editRowLive || editRow;
    if (!row) return false;
    const uid = String(user?.uid || '').trim();
    const email = String(user?.email || '').toLowerCase();
    const rnUid = String((row as any)?.alftRnUid || '').trim();
    const rnEmail = String((row as any)?.alftRnEmail || (row as any)?.alftSignature?.rnEmail || '').toLowerCase();
    const defaultRn = email === 'leslie@carehomefinders.com';
    return Boolean((uid && uid === rnUid) || (email && rnEmail && email === rnEmail) || defaultRn);
  }, [editRow, editRowLive, user?.email, user?.uid]);
  const editAssessorRoleIsRn = useMemo(() => {
    const row = editRowLive || editRow;
    const assignment = row ? findAssignmentForUpload(row) : null;
    const role = String(
      (assignment as any)?.assessorRole ||
        (assignment as any)?.ispAssessorType ||
        (row as any)?.assessorRole ||
        (row as any)?.ispAssessorType ||
        ''
    )
      .trim()
      .toLowerCase();
    return role === 'rn';
  }, [editRow, editRowLive, findAssignmentForUpload]);
  const packetAssessorSubmitted = useMemo(() => {
    const row = editRowLive || editRow;
    if (!row) return false;
    const assignment = findAssignmentForUpload(row);
    const ws = String(
      (row as any)?.workflowStatus || (assignment as any)?.workflowStatus || ''
    ).toLowerCase();
    return (
      Boolean((assignment as any)?.workflowSteps?.swSubmittedSigned) ||
      Boolean((row as any)?.workflowSteps?.swSubmittedSigned) ||
      Boolean((row as any)?.alftForm?.swSignedAt) ||
      Boolean((row as any)?.alftSignature?.mswSignedAt) ||
      ws.includes('awaiting_manager_review') ||
      ws.includes('awaiting_rn') ||
      ws.includes('awaiting_kaiser') ||
      ws.includes('manager_review_complete') ||
      ws.includes('ready_to_send')
    );
  }, [editRow, editRowLive, findAssignmentForUpload]);
  const packetAwaitingRnSign = useMemo(() => {
    const row = editRowLive || editRow;
    if (!row) return false;
    if (hasRnElectronicallySigned(row)) return false;
    // RN-as-assessor override: she submits the assessment to admin first. Final RN
    // signature UI only unlocks after that submit (and usually after admin Approve → RN).
    if (editAssessorRoleIsRn && !packetAssessorSubmitted) return false;
    const ws = String((row as any)?.workflowStatus || '').toLowerCase();
    const signatureRequested = Boolean((row as any)?.alftSignature?.requestedAt);
    return (
      alftActionAudience(row) === 'rn' ||
      signatureRequested ||
      ws.includes('awaiting_rn')
    );
  }, [editAssessorRoleIsRn, editRow, editRowLive, packetAssessorSubmitted]);
  /**
   * Leslie / RN staff must never see admin Resend/Reject/Download chrome during final RN sign.
   * Do not treat RN-as-assessor (pre-submit) as final RN review — she must submit to admin first.
   */
  const isRnReviewUi =
    (rnActionsOnly || ((isAssignedRnOnEdit || isRnStaff) && packetAwaitingRnSign)) &&
    !(editAssessorRoleIsRn && !packetAssessorSubmitted);

  // If RN opened an admin/manager link by mistake, switch them to the RN review URL.
  useEffect(() => {
    if (!isEditRoute || !editRouteId) return;
    if (!isRnReviewUi) return;
    if (rnActionsOnly) return;
    if (!(isAssignedRnOnEdit || isRnStaff)) return;
    if (!packetAwaitingRnSign) return;
    window.location.replace(
      `/admin/alft-tracker?rnActions=1&edit=${encodeURIComponent(editRouteId)}`
    );
  }, [
    editRouteId,
    isAssignedRnOnEdit,
    isEditRoute,
    isRnReviewUi,
    isRnStaff,
    packetAwaitingRnSign,
    rnActionsOnly,
  ]);

  useEffect(() => {
    if (!editOpen || !isRnReviewUi) return;
    if (!String(rnSignName || '').trim()) {
      setRnSignName(String(user?.displayName || user?.email || '').trim());
    }
    if (isDefaultAlftRnName(rnSignName) || isDefaultAlftRnName(user?.displayName)) {
      if (String(rnSignLicense || '').trim() !== DEFAULT_ALFT_RN_LICENSE_NUMBER) {
        setRnSignLicense(DEFAULT_ALFT_RN_LICENSE_NUMBER);
      }
      return;
    }
    const existingLicense = String((editExactAnswers as any)?.p14_license_number || '').trim();
    if (existingLicense && !String(rnSignLicense || '').trim()) {
      setRnSignLicense(existingLicense);
    }
  }, [editOpen, isRnReviewUi, editExactAnswers, rnSignLicense, rnSignName, user?.displayName, user?.email]);
  const editAssignmentMemberKey = String(editAssignmentRow?.memberId || editAssignmentRow?.id || '').trim();
  const isResendingSwFromEdit = Boolean(editAssignmentMemberKey) && startingWorkflowFor === editAssignmentMemberKey;
  const editStage = editRowLive ? computeStage(editRowLive) : 'not_started';
  const editStageLabel = editRowLive ? trackerCurrentStatusLabel(editRowLive, editStage) : 'Not started';
  const editChecklist = editRowLive ? workflowChecklistFor(editRowLive) : [];
  const editExplicitCurrentIdx = editChecklist.findIndex((step: any) => Boolean((step as any)?.current));
  const editCurrentIdx = editExplicitCurrentIdx >= 0 ? editExplicitCurrentIdx : editChecklist.findIndex((step) => !step.done);
  const editWorkflowHasStarted = editChecklist.some((step) => Boolean(step.done || step.current));
  const editCurrentStepLabel =
    !editWorkflowHasStarted
      ? 'Begin workflow'
      : editChecklist[(editCurrentIdx >= 0 ? editCurrentIdx : Math.max(editChecklist.length - 1, 0))]?.label || 'Begin workflow';
  const editCurrentStepAtLabel =
    !editWorkflowHasStarted
      ? ''
      : editChecklist[(editCurrentIdx >= 0 ? editCurrentIdx : Math.max(editChecklist.length - 1, 0))]?.atLabel || '';
  const editAssignmentSignals = editAssignmentRow ? assignmentWorkflowSignals(editAssignmentRow) : null;
  const editAssignmentStage = editAssignmentRow ? assignmentStageBlock(editAssignmentRow) : null;
  const editAssignmentSteps = editAssignmentRow ? assignmentWorkflowSteps(editAssignmentRow) : [];
  const wasSentToSwFromEdit = Boolean(
    editAssignmentSignals?.swInviteSent ||
      editAssignmentSignals?.swSubmitted ||
      editAssignmentSignals?.returnedToSw ||
      Boolean((editRowLive || editRow as any)?.workflowSteps?.swInviteSent) ||
      Boolean(toMs((editRowLive || editRow as any)?.workflowStepsAt?.swInviteSentAt)) ||
      Boolean(toMs((editRowLive || editRow as any)?.workflowInvites?.invitedAt))
  );
  const wasSentToRnFromEdit = Boolean(
    canResendToRnFromEdit ||
      Boolean((editRowLive || editRow as any)?.alftSignature?.requestedAt) ||
      hasRnElectronicallySigned(editRowLive || editRow) ||
      String((editRowLive || editRow as any)?.workflowStatus || '')
        .toLowerCase()
        .includes('awaiting_rn') ||
      String((editRowLive || editRow as any)?.workflowStatus || '')
        .toLowerCase()
        .includes('awaiting_kaiser_manager_final') ||
      String((editRowLive || editRow as any)?.workflowStatus || '')
        .toLowerCase()
        .includes('manager_review_complete') ||
      Boolean((editRowLive || editRow as any)?.alftRnResend?.resentAt)
  );
  const showBottomResendPanel = Boolean(
    !isRnReviewUi &&
      canRunManagerWorkflow &&
      editRowLive &&
      (wasSentToSwFromEdit || wasSentToRnFromEdit)
  );
  const editAssignmentDoneCount = editAssignmentSteps.filter((step) => step.done).length;
  const editVerificationDone = Boolean((editAssignmentRow as any)?.verificationSignoff?.verified);
  const editVerificationAtMs = toMs((editAssignmentRow as any)?.verificationSignoff?.verifiedAt);
  const editVerificationAtLabel = editVerificationAtMs ? fmtTimeline(editVerificationAtMs) : '';
  const editVerificationBy =
    toLabel((editAssignmentRow as any)?.verificationSignoff?.verifiedByName) ||
    toLabel((editAssignmentRow as any)?.verificationSignoff?.verifiedByEmail) ||
    '';
  const editSwEmailDeliveryLog = useMemo(() => {
    const raw = Array.isArray((editAssignmentRow as any)?.swEmailDeliveryLog)
      ? (((editAssignmentRow as any).swEmailDeliveryLog as any[]) || [])
      : [];
    return raw
      .map((entry: any) => {
        const atRaw = entry?.atIso || '';
        const atMs = toMs(atRaw);
        return {
          status: String(entry?.status || '').trim().toLowerCase(),
          recipientEmail: String(entry?.recipientEmail || '').trim(),
          atMs,
          atLabel: atMs ? fmtTimeline(atMs) : String(atRaw || '').trim(),
          triggeredBy:
            String(entry?.triggeredByName || '').trim() ||
            String(entry?.triggeredByEmail || '').trim() ||
            '',
          isResend: Boolean(entry?.isResend),
          error: String(entry?.error || '').trim(),
        };
      })
      .filter((entry) => Boolean(entry.status))
      .sort((a, b) => b.atMs - a.atMs);
  }, [editAssignmentRow]);
  const editSwPortalSupportFiles = useMemo(() => {
    const raw = Array.isArray((editAssignmentRow as any)?.swPortalSupportFiles)
      ? (((editAssignmentRow as any).swPortalSupportFiles as any[]) || [])
      : [];
    return raw
      .map((entry: any) => {
        const uploadedAtMs = toMs(entry?.uploadedAt || entry?.uploadedAtIso || null);
        return {
          id: String(entry?.id || '').trim(),
          label: String(entry?.label || '').trim(),
          fileName: String(entry?.fileName || '').trim(),
          downloadURL: String(entry?.downloadURL || '').trim(),
          uploadedAtMs,
          uploadedAtLabel: uploadedAtMs ? fmtTimeline(uploadedAtMs) : '',
        };
      })
      .filter((entry) => Boolean(entry.downloadURL))
      .sort((a, b) => b.uploadedAtMs - a.uploadedAtMs);
  }, [editAssignmentRow]);
  const verificationReturnToHref = editAssignmentRow
    ? `/admin/alft-tracker?edit=${encodeURIComponent(
        String(editAssignmentRow.id || editAssignmentRow.memberId || '').trim()
      )}${actionsQueueQuery}`
    : '/admin/alft-tracker';
  const step1VerificationHref = editAssignmentRow
    ? `/admin/alft-verification?${new URLSearchParams({
        memberId: String(editAssignmentRow.memberId || editAssignmentRow.id || '').trim(),
        member: String(editAssignmentRow.memberName || '').trim(),
        mrn: String(editAssignmentRow.memberMrn || '').trim(),
        returnTo: verificationReturnToHref,
      }).toString()}`
    : '/admin/alft-verification';
  const editWorkflowSummary =
    editAssignmentSignals?.complete
      ? 'Next: Workflow complete. Send/confirm completed ALFT PDF to Jocelyn.'
      : editAssignmentSignals?.returnedToSw
        ? 'Next: SW updates required sections, signs again, and routes back to John for re-check.'
        : editAssignmentSignals?.rnStep
          ? 'Next: RN reviews, edits if needed, and signs.'
          : editAssignmentSignals?.finalManager
            ? 'Next: Kaiser manager final review, then send completed packet.'
            : editAssignmentSignals?.swSubmitted
              ? 'Next: John first review (approve or reject with needed changes).'
              : editAssignmentSignals?.swInviteSent
                ? 'Next: SW logs in, completes prefilled ALFT, and signs.'
                : 'Next: Run Step 1 -> Step 4 in order to start workflow invite.';
  const backToQueueHref = '/admin/alft-assignment';
  const headerBackToTrackerHref = '/admin/alft-tracker';
  const workflowPageTitle = isEditRoute
    ? managerActionsOnly
      ? 'Review member ISP / ALFT'
      : rnActionsOnly
        ? 'ALFT RN review'
        : 'ALFT Workflow'
    : managerActionsOnly
      ? 'Members ready for admin review'
      : rnActionsOnly
        ? 'ALFT ready for RN'
        : 'ALFT Tracker';

  return {
    canApproveToRnFromEdit,
    canResendToRnFromEdit,
    canRejectToSwFromEdit,
    canRunFinalReviewFromEdit,
    editEffectiveRnTier,
    editRnTierReady,
    editRnTierReviewed,
    canSendCompletedFromEdit,
    canRouteToCsManagerFromEdit,
    canPrintOrDownloadFromEdit,
    isAssignedRnOnEdit,
    editAssessorRoleIsRn,
    packetAssessorSubmitted,
    packetAwaitingRnSign,
    isRnReviewUi,
    editAssignmentMemberKey,
    isResendingSwFromEdit,
    editStage,
    editStageLabel,
    editChecklist,
    editExplicitCurrentIdx,
    editCurrentIdx,
    editWorkflowHasStarted,
    editCurrentStepLabel,
    editCurrentStepAtLabel,
    editAssignmentSignals,
    editAssignmentStage,
    editAssignmentSteps,
    wasSentToSwFromEdit,
    wasSentToRnFromEdit,
    showBottomResendPanel,
    editAssignmentDoneCount,
    editVerificationDone,
    editVerificationAtMs,
    editVerificationAtLabel,
    editVerificationBy,
    editSwEmailDeliveryLog,
    editSwPortalSupportFiles,
    verificationReturnToHref,
    step1VerificationHref,
    editWorkflowSummary,
    backToQueueHref,
    headerBackToTrackerHref,
    workflowPageTitle,
  } as const;
}
