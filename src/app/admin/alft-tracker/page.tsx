'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth, useFirestore, useStorage } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

import { normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { BackToTop } from '@/components/ui/back-to-top';
import { Loader2, UploadCloud, ExternalLink, RefreshCw, Send, Download, AlertTriangle } from 'lucide-react';

import { SwStyleAlftEditor } from '@/components/alft/SwStyleAlftEditor';
import { SwIspToolsLinksPanel } from '@/components/alft/SwIspToolsLinksPanel';

import { isAlftRnAdminOverride, resolveEffectiveRnRecommendedTier } from '@/lib/alft-tier-recommendation';

import { getMissingAlftRequiredFields } from '@/lib/alft-form-rules';

import { AGENCY_NAME, hasRnElectronicallySigned, ispProgressForUpload, toIsoTimestamp } from './components/alft-tracker-helpers';
import { AlftTrackerTableCard } from './components/AlftTrackerTableCard';
import { SwEmailPreviewDialog } from './components/SwEmailPreviewDialog';
import { IspTrackerProgression } from './components/IspTrackerProgression';
import { PreSubmissionWorkflowQueue } from './components/PreSubmissionWorkflowQueue';
import { EditRowSummary } from './components/EditRowSummary';
import { EditActionBar } from './components/EditActionBar';
import { RejectDialog } from './components/RejectDialog';
import { useAlftTrackerState } from './use-alft-tracker-state';
import { useAlftTrackerQueue } from './use-alft-tracker-queue';
import { useAlftTrackerWorkflow } from './use-alft-tracker-workflow';
import { useAlftTrackerReview } from './use-alft-tracker-review';
import { useAlftTrackerEditView } from './use-alft-tracker-edit-view';
import { useAlftTrackerSentToIls } from './use-alft-tracker-sent-to-ils';

export default function AdminAlftTrackerPage() {
  const { isAdmin, isSuperAdmin, isLoading, user } = useAdmin();
  const firestore = useFirestore();
  const storage = useStorage();
  const auth = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const pageState = useAlftTrackerState();
  const { search, setSearch, focusId, expandedMemberId, setExpandedMemberId, staffOptions, staffLoading, assignOpen, setAssignOpen, assignKind, assignRow, assignUid, setAssignUid, revOpen, setRevOpen, revRow, revFile, setRevFile, revNote, setRevNote, revUploading, revProgress, sigRequestingId, routingToFinalManagerId, sendingCompletedId, removingFromTrackerId, sendConfirmOpen, setSendConfirmOpen, sendConfirmChecked, setSendConfirmChecked, sendConfirmRow, managerReviewingId, rejectingId, rejectDialogOpen, setRejectDialogOpen, rejectRow, rejectReason, setRejectReason, rejectTarget, setRejectTarget, resendRnDialogOpen, setResendRnDialogOpen, resendRnRow, setResendRnRow, resendRnNote, setResendRnNote, approvePreviewOpen, setApprovePreviewOpen, approvePreviewRow, sigDialogOpen, setSigDialogOpen, sigDialog, editOpen, setEditOpen, editRow, editSaving, packetDownloading, ispDownloadConfirm, setIspDownloadConfirm, sentToIlsDialogOpen, setSentToIlsDialogOpen, sentToIlsDate, setSentToIlsDate, sentToIlsConfirmChecked, setSentToIlsConfirmChecked, sentToIlsSaving, editExactAnswers, setEditExactAnswers, editMedListAttachment, setEditMedListAttachment, editConfirmEdits, setEditConfirmEdits, editRnTierAdminReviewed, setEditRnTierAdminReviewed, editRnTierAdminNotes, setEditRnTierAdminNotes, editAdminTierAgree, setEditAdminTierAgree, editAdminTierPick, setEditAdminTierPick, rnOpeningSignLink, rnSuggestedTier, setRnSuggestedTier, rnSignName, setRnSignName, rnSignLicense, setRnSignLicense, rnSignConsent, setRnSignConsent, editAutosaveAt, editAutosaveStatus, isKaiserStaff, isRnStaff, startingWorkflowFor, verifyingMemberId, swEmailPreviewUseTestOverride, setSwEmailPreviewUseTestOverride, swEmailPreviewTestEmail, setSwEmailPreviewTestEmail, dummySendRnEmail, setDummySendRnEmail, dummySendManagerEmail, setDummySendManagerEmail, dummySendCompletedEmail, setDummySendCompletedEmail, swEmailPreviewOpen, setSwEmailPreviewOpen, swEmailPreviewRow, setSwEmailPreviewRow, swEmailPreviewEditableBody, setSwEmailPreviewEditableBody, confirmResendSwSendOpen, setConfirmResendSwSendOpen, confirmResendRnSendOpen, setConfirmResendRnSendOpen, swSupportUploadFiles, setSwSupportUploadFiles, swSupportUploadLabel, setSwSupportUploadLabel, swSupportUploading, swSupportUploadProgress } = pageState;

  const queue = useAlftTrackerQueue({ state: pageState, isAdmin, isSuperAdmin, user, firestore, auth, toast, searchParams });
  const { isEditRoute, managerActionsOnly, rnActionsOnly, actionsQueueOnly, actionsQueueQuery, actionsQueueListHref, findAssignmentForUpload, filtered, trackedMemberCount, swEmailPreview, canRunManagerWorkflow, canEditAlftRow, editRowLive, editAssignmentRow, swPreviewActionRow, swEmailPreviewRenderedBody, closeEditorHref } = queue;

  const workflow = useAlftTrackerWorkflow({ state: pageState, queue, user, firestore, storage, auth, toast });
  const { setVerificationForMember, saveAssignment, uploadRevision, uploadSwPortalSupportFile, markSentForSignature, confirmApproveToRn } = workflow;

  const review = useAlftTrackerReview({ state: pageState, queue, workflow, user, firestore, auth, toast });
  const { sendCompletedToJh, openSendConfirm, markManagerFinalReview, routeToCsManagerFinalReview, openResendSwPreviewFromEdit, confirmResendRn, executeConfirmedResendRn, executeConfirmedResendSw, resendLeslieFromEdit, openRejectToSw, returnForEdits, removeMemberFromTracker, openLiveAlftPrintable, approvedAndDownload, downloadCompletedFormFromLog, submitRnWithSuggestedTier, downloadSignaturePdf } = review;

  const editView = useAlftTrackerEditView({ state: pageState, queue, user });
  const { canApproveToRnFromEdit, canResendToRnFromEdit, canRejectToSwFromEdit, canRunFinalReviewFromEdit, editEffectiveRnTier, editRnTierReady, editRnTierReviewed, canSendCompletedFromEdit, canRouteToCsManagerFromEdit, canPrintOrDownloadFromEdit, isAssignedRnOnEdit, editAssessorRoleIsRn, packetAssessorSubmitted, isRnReviewUi, editAssignmentMemberKey, isResendingSwFromEdit, editStage, editStageLabel, editCurrentStepLabel, editCurrentStepAtLabel, editAssignmentSignals, editAssignmentStage, editAssignmentSteps, wasSentToSwFromEdit, wasSentToRnFromEdit, showBottomResendPanel, editAssignmentDoneCount, editVerificationDone, editVerificationAtLabel, editVerificationBy, editSwEmailDeliveryLog, editSwPortalSupportFiles, step1VerificationHref, editWorkflowSummary, backToQueueHref, headerBackToTrackerHref, workflowPageTitle } = editView;

  const sentToIls = useAlftTrackerSentToIls({ state: pageState, queue, firestore, toast });
  const { workflowPageDescription, editIspProgress, sentToIlsStatusMeta, openSentToIlsDialog, saveSentToIlsFromAlft, approveRnEmail, approveRnName, rejectSwEmail, rejectSwName } = sentToIls;


  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!isAdmin && !isKaiserStaff && !isRnStaff) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardHeader>
            <CardTitle>Kaiser staff access required</CardTitle>
            <CardDescription>Please sign in as Kaiser staff, RN staff, or admin to continue.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }
  const approveToRnDisabledReason = !editRowLive
    ? 'No ALFT loaded'
    : sigRequestingId === String(editRowLive?.id || '')
      ? 'Approval already in progress'
      : !canRunManagerWorkflow
        ? 'Kaiser manager/staff access required'
        : hasRnElectronicallySigned(editRowLive)
          ? 'RN already signed — use Resend → RN (new signature) if she must sign again'
          : canResendToRnFromEdit
            ? 'Already sent to RN — use Resend to RN below if Leslie needs another email'
            : !canApproveToRnFromEdit
              ? 'SW ALFT content is required before sending to Leslie'
              : 'Manager approval: route to Leslie (RN) and request signatures';

  const lastDownloadFileName = String(
    (editRowLive || editRow as any)?.alftLastDownloadFileName ||
      ((editRowLive || editRow as any)?.alftLastDownloadName
        ? `${String((editRowLive || editRow as any)?.alftLastDownloadName)}.pdf`
        : '') ||
      ''
  ).trim();
  const lastDownloadedAtLabel = (() => {
    const iso = toIsoTimestamp((editRowLive || editRow as any)?.alftStaffDownloadedAt);
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  })();

  const formatIspVersionLabel = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const requestIspDownloadConfirm = (action: 'approved' | 'rebuild') => {
    if (!editConfirmEdits) {
      toast({
        variant: 'destructive',
        title: 'Confirm edits required',
        description: 'Check “I confirm these edits…” below, then download.',
      });
      return;
    }
    const versionAtIso = new Date().toISOString();
    const versionLabel = formatIspVersionLabel(versionAtIso) || versionAtIso;
    setIspDownloadConfirm({
      action,
      versionAtIso,
      versionLabel,
      answersSnapshot: { ...editExactAnswers, p1_agency: AGENCY_NAME },
    });
  };

  const confirmIspDownload = async () => {
    const pending = ispDownloadConfirm;
    if (!pending) return;
    setIspDownloadConfirm(null);
    if (pending.action === 'rebuild') {
      await downloadCompletedFormFromLog({
        archivedAtIso: pending.versionAtIso,
        answers: pending.answersSnapshot,
      });
      return;
    }
    await approvedAndDownload({
      archivedAtIso: pending.versionAtIso,
      answers: pending.answersSnapshot,
    });
  };

  const adminActionGaps = (() => {
    if (isRnReviewUi) return [] as string[];
    const gaps: string[] = [];
    if (!editConfirmEdits) {
      gaps.push('confirm edits checkbox (above) — required for Approve / Reject / Resend / Final approval / Approved and download');
    }
    if (
      !canApproveToRnFromEdit &&
      !canResendToRnFromEdit &&
      !hasRnElectronicallySigned(editRowLive)
    ) {
      gaps.push(`Approve → Send to RN blocked: ${approveToRnDisabledReason}`);
    }
    if (canRunFinalReviewFromEdit) {
      const live = editRowLive || (editRow as any);
      const resolvedTier = resolveEffectiveRnRecommendedTier(live);
      const hasTier = Boolean(String(resolvedTier.tier || '').trim());
      const tierReviewed =
        editRnTierAdminReviewed ||
        Boolean(live?.alftRnTierRecommendation?.adminReviewedAtIso) ||
        isAlftRnAdminOverride(live);
      if (!hasTier) {
        gaps.push(
          isAlftRnAdminOverride(live)
            ? 'RN recommended tier (set Tier 1–5 or use SW recommended tier — Leslie not required with RN override)'
            : 'RN recommended tier (waiting on RN signature/return)'
        );
      } else if (!tierReviewed) {
        gaps.push('answer “Do you agree with the RN suggested tier?” at the bottom (pick Tier 1–5 if not), then Approve tier + download');
      } else if (!editConfirmEdits) {
        gaps.push('then click Approve tier + download');
      }
    }
    return gaps;
  })();

  return (
    <div className="container mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">{workflowPageTitle}</h1>
          <p className="text-muted-foreground">{workflowPageDescription}</p>
        </div>
        <div className="flex items-center gap-2">
          {managerActionsOnly ? (
            <Button variant="outline" asChild>
              <Link href={actionsQueueListHref}>{isEditRoute ? 'Back to pending members' : 'Refresh list'}</Link>
            </Button>
          ) : (
            <Button variant="outline" asChild>
              <Link href={backToQueueHref}>Back to Queue Page</Link>
            </Button>
          )}
          {isEditRoute && !managerActionsOnly ? (
            <Button variant="outline" asChild>
              <Link href={headerBackToTrackerHref}>Back to ALFT Tracker Page</Link>
            </Button>
          ) : null}
          {!isEditRoute && !managerActionsOnly ? (
            <Badge variant={trackedMemberCount > 0 ? 'secondary' : 'outline'}>{trackedMemberCount} active ALFT members</Badge>
          ) : null}
          {!isEditRoute ? (
            <Button variant="outline" onClick={() => setSearch('')} disabled={!search}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Clear search
            </Button>
          ) : null}
        </div>
      </div>

      {!isEditRoute ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1 min-w-0">
            <Label htmlFor="alft-search" className="sr-only">
              Search
            </Label>
            <Input
              id="alft-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search member / MRN / uploader / assignee…"
            />
          </div>
        </div>
      ) : null}
      {managerActionsOnly ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <div className="font-medium inline-flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4" />
            Needs admin action ({filtered.length})
          </div>
          <div className="text-xs sm:text-sm">
            {isEditRoute
              ? canRunFinalReviewFromEdit || canSendCompletedFromEdit
                ? 'SW and RN are already done. This is the Final / Download step: review the RN tier, approve it at the bottom, then download/send. Member leaves this queue only after Sent to ILS date (package checklist or manual).'
                : 'Review the ISP progression and full form, then approve to RN or reject to SW. Emails are previewed before send.'
              : 'Open a member name to review. Includes first admin review (send to RN) and final admin check after RN signature. Cleared only when Sent to ILS has a date.'}
          </div>
        </div>
      ) : null}
      {rnActionsOnly ? (
        <div className="rounded-md border border-violet-300 bg-violet-50 px-3 py-2 text-sm text-violet-900">
          <div className="font-medium">RN review queue</div>
          <div className="text-xs sm:text-sm">
            Showing members ready for RN review/signature. Open a member in ALFT Detail Tracker to edit and complete RN
            sign-off.
          </div>
        </div>
      ) : null}
      {isEditRoute && editAssessorRoleIsRn && isAssignedRnOnEdit && !packetAssessorSubmitted ? (
        <div className="rounded-md border border-sky-300 bg-sky-50 px-3 py-2 text-sm text-sky-950">
          <div className="font-medium">RN assessor override — submit to admin first</div>
          <div className="text-xs sm:text-sm mt-1">
            You are the RN completing this assessment (not the final signature step yet). Open the{' '}
            <Link href="/sw-portal/alft-upload" className="font-semibold underline underline-offset-2">
              Social Worker portal ALFT queue
            </Link>
            , complete the form, and choose <span className="font-medium">Sign &amp; Submit to Admin</span>. After
            admin review, the packet returns here for your final RN signature.
          </div>
        </div>
      ) : null}
      {!isEditRoute && !editOpen && managerActionsOnly ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Pending members</CardTitle>
            <CardDescription>
              Click a name to open that member’s review page. Members leave this list only after Sent to ILS has a date
              (ILS package checklist send, or manual checkmark + date).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {filtered.length === 0 ? (
              <div className="py-6 text-sm text-muted-foreground">No members currently need admin review.</div>
            ) : (
              <div className="divide-y rounded-md border">
                {filtered.map((r) => {
                  const progress = ispProgressForUpload(r);
                  const current =
                    progress.find((s) => s.state === 'current') ||
                    progress.find((s) => s.state === 'returned') ||
                    progress.find((s) => s.state === 'pending');
                  const lastDone = [...progress].reverse().find((s) => s.state === 'done');
                  const statusLabel = current?.label || lastDone?.label || 'In progress';
                  const completedFile =
                    String((r as any)?.alftLastDownloadFileName || '').trim() ||
                    (String((r as any)?.alftLastDownloadName || '').trim()
                      ? `${String((r as any).alftLastDownloadName).trim()}.pdf`
                      : '');
                  return (
                    <button
                      key={r.id}
                      type="button"
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-amber-50"
                      onClick={() => {
                        // Dedicated review URL — never open the editor under the pending list.
                        window.location.assign(
                          `/admin/alft-tracker?managerActions=1&edit=${encodeURIComponent(String(r.id || ''))}`
                        );
                      }}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground">{r.memberName || 'Member'}</div>
                        <div className="text-xs text-muted-foreground font-mono">{r.medicalRecordNumber || '—'}</div>
                        {completedFile ? (
                          <div className="mt-1 truncate text-[11px] font-medium text-emerald-800" title={completedFile}>
                            Completed form: {completedFile}
                          </div>
                        ) : null}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-medium text-amber-800">{statusLabel}</div>
                        <div className="text-[11px] text-muted-foreground">Open review →</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}
      <AlftTrackerTableCard
        isEditRoute={isEditRoute}
        managerActionsOnly={managerActionsOnly}
        filtered={filtered}
        rnActionsOnly={rnActionsOnly}
        actionsQueueOnly={actionsQueueOnly}
        focusId={focusId}
        findAssignmentForUpload={findAssignmentForUpload}
        startingWorkflowFor={startingWorkflowFor}
        expandedMemberId={expandedMemberId}
        actionsQueueQuery={actionsQueueQuery}
        setExpandedMemberId={setExpandedMemberId}
        canEditAlftRow={canEditAlftRow}
        removingFromTrackerId={removingFromTrackerId}
        removeMemberFromTracker={removeMemberFromTracker}
      />

      <SwEmailPreviewDialog
        swEmailPreviewOpen={swEmailPreviewOpen}
        setSwEmailPreviewOpen={setSwEmailPreviewOpen}
        setSwEmailPreviewUseTestOverride={setSwEmailPreviewUseTestOverride}
        setSwEmailPreviewTestEmail={setSwEmailPreviewTestEmail}
        setSwEmailPreviewEditableBody={setSwEmailPreviewEditableBody}
        swEmailPreview={swEmailPreview}
        swEmailPreviewRenderedBody={swEmailPreviewRenderedBody}
        swEmailPreviewEditableBody={swEmailPreviewEditableBody}
        swEmailPreviewUseTestOverride={swEmailPreviewUseTestOverride}
        swEmailPreviewTestEmail={swEmailPreviewTestEmail}
        swPreviewActionRow={swPreviewActionRow}
        isResendingSwFromEdit={isResendingSwFromEdit}
        setConfirmResendSwSendOpen={setConfirmResendSwSendOpen}
      />

      {editOpen ? (
        <Card>
          <CardHeader>
            <CardTitle>{editRowLive?.memberName || 'Member review'}</CardTitle>
            <CardDescription>
              {isRnReviewUi
                ? `MRN ${editRowLive?.medicalRecordNumber || '—'} · Edit if needed, choose suggested tier, sign, and return to admin.`
                : managerActionsOnly
                  ? `MRN ${editRowLive?.medicalRecordNumber || '—'} · ${
                      canRunFinalReviewFromEdit || canSendCompletedFromEdit
                        ? 'Final admin check after RN — approve RN tier, then download/send.'
                        : 'Review full ISP, then approve to RN or reject to SW.'
                    }`
                  : 'Collaborative edit mode. This form remains editable by social worker, staff, RN, and admin users.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <IspTrackerProgression
              managerActionsOnly={managerActionsOnly}
              editIspProgress={editIspProgress}
              openSentToIlsDialog={openSentToIlsDialog}
              sentToIlsStatusMeta={sentToIlsStatusMeta}
              editRowLive={editRowLive}
              editRow={editRow}
              canRunFinalReviewFromEdit={canRunFinalReviewFromEdit}
              canSendCompletedFromEdit={canSendCompletedFromEdit}
              rnSuggestedTier={editEffectiveRnTier.tier}
            />
            <PreSubmissionWorkflowQueue
              managerActionsOnly={managerActionsOnly}
              isRnReviewUi={isRnReviewUi}
              editAssignmentRow={editAssignmentRow}
              canRunManagerWorkflow={canRunManagerWorkflow}
              editAssignmentDoneCount={editAssignmentDoneCount}
              editAssignmentSteps={editAssignmentSteps}
              editAssignmentStage={editAssignmentStage}
              editWorkflowSummary={editWorkflowSummary}
              step1VerificationHref={step1VerificationHref}
              editVerificationDone={editVerificationDone}
              setVerificationForMember={setVerificationForMember}
              verifyingMemberId={verifyingMemberId}
              editVerificationBy={editVerificationBy}
              editVerificationAtLabel={editVerificationAtLabel}
              setSwEmailPreviewRow={setSwEmailPreviewRow}
              setSwEmailPreviewUseTestOverride={setSwEmailPreviewUseTestOverride}
              setSwEmailPreviewTestEmail={setSwEmailPreviewTestEmail}
              setSwEmailPreviewEditableBody={setSwEmailPreviewEditableBody}
              swEmailPreview={swEmailPreview}
              setSwEmailPreviewOpen={setSwEmailPreviewOpen}
              editAssignmentSignals={editAssignmentSignals}
              editSwEmailDeliveryLog={editSwEmailDeliveryLog}
              swSupportUploadLabel={swSupportUploadLabel}
              setSwSupportUploadLabel={setSwSupportUploadLabel}
              setSwSupportUploadFiles={setSwSupportUploadFiles}
              swSupportUploadFiles={swSupportUploadFiles}
              swSupportUploading={swSupportUploading}
              uploadSwPortalSupportFile={uploadSwPortalSupportFile}
              swSupportUploadProgress={swSupportUploadProgress}
              editSwPortalSupportFiles={editSwPortalSupportFiles}
            />
            <EditRowSummary
              managerActionsOnly={managerActionsOnly}
              editRow={editRow}
              editStage={editStage}
              editStageLabel={editStageLabel}
              editCurrentStepLabel={editCurrentStepLabel}
              editCurrentStepAtLabel={editCurrentStepAtLabel}
              isRnReviewUi={isRnReviewUi}
              openLiveAlftPrintable={openLiveAlftPrintable}
              canPrintOrDownloadFromEdit={canPrintOrDownloadFromEdit}
              lastDownloadFileName={lastDownloadFileName}
              lastDownloadedAtLabel={lastDownloadedAtLabel}
              editSaving={editSaving}
              editConfirmEdits={editConfirmEdits}
              requestIspDownloadConfirm={requestIspDownloadConfirm}
              editRowLive={editRowLive}
              downloadCompletedFormFromLog={downloadCompletedFormFromLog}
            />
            {!isRnReviewUi ? <SwIspToolsLinksPanel preferFirestore showManageLink /> : null}
            <div className={cn(!canPrintOrDownloadFromEdit && 'print:hidden')}>
            <SwStyleAlftEditor
              answers={{
                ...editExactAnswers,
                ...(toIsoTimestamp((editRowLive as any)?.alftSignature?.rnSignedAt) ||
                toIsoTimestamp((editRowLive as any)?.alftForm?.rnSignedAt) ||
                toIsoTimestamp((editRowLive as any)?.alftRnTierRecommendation?.recommendedAtIso) ||
                toIsoTimestamp((editExactAnswers as any)?.p14_rn_signed_at)
                  ? {
                      p14_rn_signed_at:
                        toIsoTimestamp((editRowLive as any)?.alftSignature?.rnSignedAt) ||
                        toIsoTimestamp((editRowLive as any)?.alftForm?.rnSignedAt) ||
                        toIsoTimestamp((editRowLive as any)?.alftRnTierRecommendation?.recommendedAtIso) ||
                        String((editExactAnswers as any)?.p14_rn_signed_at || ''),
                    }
                  : {}),
              }}
              onChange={(id, value) => {
                const lockedPurpose =
                  normalizeIspAssessmentPurpose(editExactAnswers.p1_purpose) &&
                  normalizeIspAssessmentPurpose(
                    (editRowLive as any)?.prefillPurpose ||
                      findAssignmentForUpload(editRowLive as any)?.prefillPurpose
                  );
                if (id === 'p1_purpose' && lockedPurpose) return;
                setEditConfirmEdits(false);
                if (id === 'p1_purpose') {
                  const purpose = normalizeIspAssessmentPurpose(value);
                  setEditExactAnswers((prev) => ({
                    ...prev,
                    [id]: purpose || String(value || ''),
                  }));
                  return;
                }
                setEditExactAnswers((prev) => ({
                  ...prev,
                  [id]: value,
                }));
              }}
              memberName={editRow?.memberName || ''}
              memberMrn={editRow?.medicalRecordNumber || ''}
              memberId={editAssignmentMemberKey || undefined}
              medListAttachment={editMedListAttachment}
              onMedListAttachmentChange={(next) => {
                setEditConfirmEdits(false);
                setEditMedListAttachment(next);
              }}
              disabledFieldIds={
                normalizeIspAssessmentPurpose(editExactAnswers.p1_purpose) &&
                normalizeIspAssessmentPurpose(
                  (editRowLive as any)?.prefillPurpose ||
                    findAssignmentForUpload(editRowLive as any)?.prefillPurpose
                )
                  ? ['p1_purpose']
                  : undefined
              }
              allowAdminSignatureOverride
            />
            </div>
            {String((editRowLive || editRow as any)?.alftSwTierRecommendation?.tier || '').trim() ? (
              <div className="rounded border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
                <div className="font-semibold">
                  Social worker estimated tier:{' '}
                  <span className="text-base">
                    Tier {String((editRowLive || editRow as any)?.alftSwTierRecommendation?.tier || '').trim()}
                    {String((editRowLive || editRow as any)?.alftSwTierRecommendation?.levelLabel || '').trim()
                      ? ` — ${String((editRowLive || editRow as any)?.alftSwTierRecommendation?.levelLabel || '').trim()}`
                      : ''}
                  </span>
                </div>
                {String((editRowLive || editRow as any)?.alftSwTierRecommendation?.definitionSnapshot || '').trim() ? (
                  <p className="mt-2 text-xs leading-relaxed text-sky-900/90">
                    {String((editRowLive || editRow as any)?.alftSwTierRecommendation?.definitionSnapshot || '').trim()}
                  </p>
                ) : null}
                <div className="mt-1 text-[11px] text-sky-800">
                  Social worker estimates tier → Admin reviews → RN agrees or suggests another tier → Admin final
                  review. Internal only — not printed on the ISP form.
                </div>
              </div>
            ) : null}
            {(() => {
              const missingSwRequired = getMissingAlftRequiredFields(editExactAnswers as Record<string, unknown>);
              if (!missingSwRequired.length) return null;
              return (
                <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <div className="font-semibold">Required SW fields still blank or invalid</div>
                  <div className="mt-1">
                    {missingSwRequired.map((f) => f.label).join('; ')}. Return to SW for edits if needed.
                  </div>
                </div>
              );
            })()}
            <EditActionBar
              isRnReviewUi={isRnReviewUi}
              editRnTierReady={editRnTierReady}
              editEffectiveRnTier={editEffectiveRnTier}
              editRowLive={editRowLive}
              editRow={editRow}
              editRnTierReviewed={editRnTierReviewed}
              setEditConfirmEdits={setEditConfirmEdits}
              setEditRnTierAdminReviewed={setEditRnTierAdminReviewed}
              editSaving={editSaving}
              sigRequestingId={sigRequestingId}
              rejectingId={rejectingId}
              editRnTierAdminNotes={editRnTierAdminNotes}
              setEditRnTierAdminNotes={setEditRnTierAdminNotes}
              editAdminTierAgree={editAdminTierAgree}
              setEditAdminTierAgree={setEditAdminTierAgree}
              editAdminTierPick={editAdminTierPick}
              setEditAdminTierPick={setEditAdminTierPick}
              editConfirmEdits={editConfirmEdits}
              rnSuggestedTier={rnSuggestedTier}
              setRnSuggestedTier={setRnSuggestedTier}
              rnOpeningSignLink={rnOpeningSignLink}
              rnSignName={rnSignName}
              setRnSignName={setRnSignName}
              rnSignLicense={rnSignLicense}
              setRnSignLicense={setRnSignLicense}
              rnSignConsent={rnSignConsent}
              setRnSignConsent={setRnSignConsent}
              submitRnWithSuggestedTier={submitRnWithSuggestedTier}
              isEditRoute={isEditRoute}
              actionsQueueOnly={actionsQueueOnly}
              actionsQueueListHref={actionsQueueListHref}
              closeEditorHref={closeEditorHref}
              setEditOpen={setEditOpen}
              editAutosaveStatus={editAutosaveStatus}
              editAutosaveAt={editAutosaveAt}
              resendLeslieFromEdit={resendLeslieFromEdit}
              canResendToRnFromEdit={canResendToRnFromEdit}
              managerActionsOnly={managerActionsOnly}
              markSentForSignature={markSentForSignature}
              canApproveToRnFromEdit={canApproveToRnFromEdit}
              approveToRnDisabledReason={approveToRnDisabledReason}
              openRejectToSw={openRejectToSw}
              canRejectToSwFromEdit={canRejectToSwFromEdit}
              canRunFinalReviewFromEdit={canRunFinalReviewFromEdit}
              markManagerFinalReview={markManagerFinalReview}
              managerReviewingId={managerReviewingId}
              routeToCsManagerFinalReview={routeToCsManagerFinalReview}
              canRouteToCsManagerFromEdit={canRouteToCsManagerFromEdit}
              routingToFinalManagerId={routingToFinalManagerId}
              openSendConfirm={openSendConfirm}
              canSendCompletedFromEdit={canSendCompletedFromEdit}
              sendingCompletedId={sendingCompletedId}
              requestIspDownloadConfirm={requestIspDownloadConfirm}
              packetDownloading={packetDownloading}
              canPrintOrDownloadFromEdit={canPrintOrDownloadFromEdit}
              lastDownloadFileName={lastDownloadFileName}
              lastDownloadedAtLabel={lastDownloadedAtLabel}
              adminActionGaps={adminActionGaps}
              editIspProgress={editIspProgress}
              openSentToIlsDialog={openSentToIlsDialog}
              sentToIlsStatusMeta={sentToIlsStatusMeta}
              showBottomResendPanel={showBottomResendPanel}
              wasSentToSwFromEdit={wasSentToSwFromEdit}
              isResendingSwFromEdit={isResendingSwFromEdit}
              editAssignmentRow={editAssignmentRow}
              openResendSwPreviewFromEdit={openResendSwPreviewFromEdit}
              wasSentToRnFromEdit={wasSentToRnFromEdit}
            />
            {!managerActionsOnly && !isRnReviewUi ? (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              <div className="rounded border bg-muted/20 p-2">
                <Label htmlFor="alft-dummy-send-rn" className="text-xs">RN stage test email (Approve → Send to Leslie)</Label>
                <Input
                  id="alft-dummy-send-rn"
                  value={dummySendRnEmail}
                  onChange={(e) => setDummySendRnEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="mt-1 h-9 text-sm"
                />
              </div>
              <div className="rounded border bg-muted/20 p-2">
                <Label htmlFor="alft-dummy-send-manager" className="text-xs">CS Manager stage test email (Send to CS Manager for Final Review)</Label>
                <Input
                  id="alft-dummy-send-manager"
                  value={dummySendManagerEmail}
                  onChange={(e) => setDummySendManagerEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="mt-1 h-9 text-sm"
                />
              </div>
              <div className="rounded border bg-muted/20 p-2">
                <Label htmlFor="alft-dummy-send-completed" className="text-xs">Completed packet test email (Send to Jocelyn)</Label>
                <Input
                  id="alft-dummy-send-completed"
                  value={dummySendCompletedEmail}
                  onChange={(e) => setDummySendCompletedEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="mt-1 h-9 text-sm"
                />
              </div>
            </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{assignKind === 'rn' ? 'Assign RN reviewer' : 'Assign staff reviewer'}</DialogTitle>
            <DialogDescription>
              This will save the assignment on the ALFT intake and notify the assigned person via My Notifications/My Notifications.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Member</Label>
              <div className="text-sm">{assignRow?.memberName || '—'}</div>
              <div className="text-sm text-muted-foreground font-mono">{assignRow?.medicalRecordNumber || '—'}</div>
            </div>
            <div className="space-y-1">
              <Label>Assignee</Label>
              <Select value={assignUid} onValueChange={setAssignUid}>
                <SelectTrigger>
                  <SelectValue placeholder={staffLoading ? 'Loading staff…' : 'Select staff'} />
                </SelectTrigger>
                <SelectContent>
                  {staffOptions.map((s) => (
                    <SelectItem key={s.uid} value={s.uid}>
                      {s.label} ({s.role})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void saveAssignment()} disabled={!assignUid}>
              Assign & notify
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={revOpen} onOpenChange={setRevOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>RN re-upload (revised ALFT)</DialogTitle>
            <DialogDescription>
              Upload the revised ALFT file. This records who uploaded it and refreshes timestamps for notifications.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Member</Label>
              <div className="text-sm">{revRow?.memberName || '—'}</div>
              <div className="text-sm text-muted-foreground font-mono">{revRow?.medicalRecordNumber || '—'}</div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="alft-rev-file">Revised file</Label>
              <Input
                id="alft-rev-file"
                type="file"
                onChange={(e) => setRevFile(e.target.files?.[0] || null)}
                disabled={revUploading}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="alft-rev-note">Note (optional)</Label>
              <Input
                id="alft-rev-note"
                value={revNote}
                onChange={(e) => setRevNote(e.target.value)}
                placeholder="What changed / what to review…"
                disabled={revUploading}
              />
            </div>
            {revUploading ? <div className="text-sm text-muted-foreground">Uploading… {revProgress}%</div> : null}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setRevOpen(false)} disabled={revUploading}>
              Cancel
            </Button>
            <Button onClick={() => void uploadRevision()} disabled={revUploading || !revFile}>
              {revUploading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <UploadCloud className="h-4 w-4 mr-2" />}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={sigDialogOpen} onOpenChange={setSigDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Signature request sent</DialogTitle>
            <DialogDescription>
              Emails were sent to the RN and MSW uploader. Signing order is Social Worker first, then final RN sign-off.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-md border p-3 space-y-1">
              <div className="font-semibold">Status</div>
              <div className="text-muted-foreground">
                RN email: {sigDialog?.rnEmailSent ? 'sent' : 'not sent'} • MSW email: {sigDialog?.mswEmailSent ? 'sent' : 'not sent'}
              </div>
              {sigDialog?.requestId ? <div className="text-sm text-muted-foreground">Request ID: {sigDialog.requestId}</div> : null}
            </div>

            <div className="space-y-1">
              <Label>RN signing link (Admin)</Label>
              {sigDialog?.rnSignUrl ? (
                <a className="underline text-blue-700 break-all" href={sigDialog.rnSignUrl}>
                  {sigDialog.rnSignUrl}
                </a>
              ) : (
                <div className="text-muted-foreground">—</div>
              )}
            </div>

            <div className="space-y-1">
              <Label>MSW signing link (SW Portal)</Label>
              {sigDialog?.mswSignUrl ? (
                <a className="underline text-blue-700 break-all" href={sigDialog.mswSignUrl}>
                  {sigDialog.mswSignUrl}
                </a>
              ) : (
                <div className="text-muted-foreground">—</div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button onClick={() => setSigDialogOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={sentToIlsDialogOpen}
        onOpenChange={(open) => {
          if (!sentToIlsSaving) setSentToIlsDialogOpen(open);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Sent to ILS</DialogTitle>
            <DialogDescription>
              Mark this ISP as Sent to ILS when it was already sent outside the ILS Member Package Checklist.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 rounded-md border border-teal-200 bg-teal-50/80 p-3">
            <label className="flex items-start gap-2 text-sm font-medium text-teal-950">
              <Checkbox
                checked={sentToIlsConfirmChecked}
                onCheckedChange={(v) => setSentToIlsConfirmChecked(Boolean(v))}
                disabled={sentToIlsSaving}
                className="mt-0.5"
              />
              <span>I confirm this ISP was sent to ILS</span>
            </label>
            <div className="space-y-1">
              <Label htmlFor="alft-sent-to-ils-date">Sent date</Label>
              <Input
                id="alft-sent-to-ils-date"
                type="date"
                value={sentToIlsDate}
                onChange={(e) => setSentToIlsDate(e.target.value)}
                disabled={sentToIlsSaving}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSentToIlsDialogOpen(false)}
              disabled={sentToIlsSaving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void saveSentToIlsFromAlft()}
              disabled={sentToIlsSaving || !sentToIlsConfirmChecked}
            >
              {sentToIlsSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save Sent to ILS
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(ispDownloadConfirm)}
        onOpenChange={(open) => {
          if (!open && !packetDownloading) setIspDownloadConfirm(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm latest ISP download</DialogTitle>
            <DialogDescription>
              This rebuilds the PDF from your current edits (not the old archive), then saves a new version on ISP
              Download Archive with this timestamp.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-3 space-y-1">
            <div className="text-xs font-medium uppercase tracking-wide text-emerald-900/80">
              New version timestamp
            </div>
            <div className="text-lg font-semibold text-emerald-950">
              {ispDownloadConfirm?.versionLabel || '—'}
            </div>
            <div className="text-xs text-emerald-900/90">
              Download your latest edits now?
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIspDownloadConfirm(null)}
              disabled={packetDownloading}
            >
              Cancel
            </Button>
            <Button type="button" onClick={() => void confirmIspDownload()} disabled={packetDownloading}>
              {packetDownloading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Download latest edits
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={approvePreviewOpen} onOpenChange={setApprovePreviewOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Preview email before approving to RN</DialogTitle>
            <DialogDescription>
              Confirm the RN notification. Sending will email the RN and move this member out of the admin ready queue.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-md border p-3">
              <div className="font-medium">{approvePreviewRow?.memberName || '—'}</div>
              <div className="text-muted-foreground font-mono">{approvePreviewRow?.medicalRecordNumber || '—'}</div>
            </div>
            <div className="rounded-md border bg-muted/20 p-3 space-y-2">
              <div>
                <span className="text-muted-foreground">To:</span> {approveRnName} &lt;{approveRnEmail}&gt;
              </div>
              <div>
                <span className="text-muted-foreground">Subject:</span> Ready for RN review — {approvePreviewRow?.memberName || 'Member'}
              </div>
              <div className="rounded border bg-white p-3 text-xs leading-relaxed text-slate-700">
                Hello {approveRnName} — {approvePreviewRow?.memberName || 'Member'} is ready for RN review in ALFT Detail
                Tracker. Open the RN ready queue, review/edit the ISP if needed, then complete RN signature. Admin already
                completed first review.
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setApprovePreviewOpen(false)} disabled={Boolean(sigRequestingId)}>
              Cancel
            </Button>
            <Button
              className="bg-green-600 text-white hover:bg-green-700"
              onClick={() => void confirmApproveToRn()}
              disabled={Boolean(sigRequestingId)}
            >
              {sigRequestingId ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              Send email & approve to RN
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={resendRnDialogOpen}
        onOpenChange={(open) => {
          setResendRnDialogOpen(open);
          if (!open) {
            setResendRnRow(null);
            setResendRnNote('');
            setConfirmResendRnSendOpen(false);
          }
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Resend to RN — confirm</DialogTitle>
            <DialogDescription>
              {hasRnElectronicallySigned(resendRnRow)
                ? 'This clears the prior RN electronic signature and emails a new signature request. Enter why you are resending, then confirm before the email is sent.'
                : 'This will email another signature request. Enter why you are resending, then confirm before the email is sent.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border p-3">
              <div className="text-sm font-medium">{resendRnRow?.memberName || '—'}</div>
              <div className="text-sm text-muted-foreground font-mono">
                {resendRnRow?.medicalRecordNumber || '—'}
              </div>
              <div className="mt-2 text-sm text-muted-foreground">
                RN:{' '}
                {String(
                  (resendRnRow as any)?.alftRnName ||
                    (resendRnRow as any)?.assignedRnName ||
                    'Assigned RN'
                ).trim()}{' '}
                {String((resendRnRow as any)?.alftRnEmail || (resendRnRow as any)?.assignedRnEmail || '')
                  .trim()
                  ? `(${String((resendRnRow as any)?.alftRnEmail || (resendRnRow as any)?.assignedRnEmail).trim()})`
                  : ''}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="alft-resend-rn-note">Why are you resending? (required)</Label>
              <textarea
                id="alft-resend-rn-note"
                value={resendRnNote}
                onChange={(e) => setResendRnNote(e.target.value)}
                className="min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder="e.g. Signature link expired / RN has not signed yet / form was updated after prior send."
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setResendRnDialogOpen(false)}
              disabled={Boolean(sigRequestingId)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void confirmResendRn()}
              disabled={Boolean(sigRequestingId) || !String(resendRnNote).trim()}
            >
              {sigRequestingId ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              Continue to confirm…
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmResendSwSendOpen} onOpenChange={setConfirmResendSwSendOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {swEmailPreview?.alreadySent ? 'Confirm re-send to social worker?' : 'Confirm send to social worker?'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Email will be sent to{' '}
                  <span className="font-medium text-foreground">
                    {swEmailPreviewUseTestOverride
                      ? String(swEmailPreviewTestEmail || '').trim() || 'test override address'
                      : String(swEmailPreview?.to || '').trim() || 'the assigned social worker'}
                  </span>
                  .
                </p>
                <p>
                  Member:{' '}
                  <span className="font-medium text-foreground">
                    {String(swEmailPreviewRow?.memberName || '—')}
                  </span>
                  {swEmailPreviewRow?.memberMrn
                    ? ` · MRN ${String(swEmailPreviewRow.memberMrn)}`
                    : ''}
                </p>
                <p>This does not change approval status — it only re-notifies them.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isResendingSwFromEdit}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isResendingSwFromEdit || !swPreviewActionRow}
              onClick={(e) => {
                e.preventDefault();
                void executeConfirmedResendSw();
              }}
            >
              {isResendingSwFromEdit ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sending…
                </>
              ) : swEmailPreview?.alreadySent ? (
                'Yes, re-send email'
              ) : (
                'Yes, send email'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmResendRnSendOpen} onOpenChange={setConfirmResendRnSendOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {hasRnElectronicallySigned(resendRnRow)
                ? 'Confirm new RN signature request?'
                : 'Confirm re-send to RN?'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  {hasRnElectronicallySigned(resendRnRow)
                    ? 'The prior RN signature will be cleared and a new signature-request email will go to '
                    : 'Another signature-request email will go to '}
                  <span className="font-medium text-foreground">
                    {String(
                      (resendRnRow as any)?.alftRnName ||
                        (resendRnRow as any)?.assignedRnName ||
                        'the assigned RN'
                    ).trim()}
                    {String((resendRnRow as any)?.alftRnEmail || (resendRnRow as any)?.assignedRnEmail || '')
                      .trim()
                      ? ` (${String(
                          (resendRnRow as any)?.alftRnEmail || (resendRnRow as any)?.assignedRnEmail
                        ).trim()})`
                      : ''}
                  </span>
                  .
                </p>
                <p>
                  Member:{' '}
                  <span className="font-medium text-foreground">{resendRnRow?.memberName || '—'}</span>
                  {resendRnRow?.medicalRecordNumber
                    ? ` · MRN ${resendRnRow.medicalRecordNumber}`
                    : ''}
                </p>
                {String(resendRnNote || '').trim() ? (
                  <p className="rounded-md border bg-muted/40 px-2 py-1.5 text-foreground">
                    Note: {String(resendRnNote).trim()}
                  </p>
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(sigRequestingId)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={Boolean(sigRequestingId)}
              onClick={(e) => {
                e.preventDefault();
                void executeConfirmedResendRn();
              }}
            >
              {sigRequestingId ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sending…
                </>
              ) : (
                'Yes, resend to RN'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RejectDialog
        rejectDialogOpen={rejectDialogOpen}
        setRejectDialogOpen={setRejectDialogOpen}
        rejectRow={rejectRow}
        rejectSwName={rejectSwName}
        rejectSwEmail={rejectSwEmail}
        rejectTarget={rejectTarget}
        setRejectTarget={setRejectTarget}
        rejectReason={rejectReason}
        setRejectReason={setRejectReason}
        rejectingId={rejectingId}
        returnForEdits={returnForEdits}
      />

      <Dialog open={sendConfirmOpen} onOpenChange={setSendConfirmOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Final preview before sending</DialogTitle>
            <DialogDescription>
              Review the final ALFT PDF packet, then confirm to email it to Jocelyn.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border p-3">
              <div className="text-sm font-medium">{sendConfirmRow?.memberName || '—'}</div>
              <div className="text-sm text-muted-foreground font-mono">{sendConfirmRow?.medicalRecordNumber || '—'}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" asChild>
                <Link href={`/admin/alft-view/${encodeURIComponent(String(sendConfirmRow?.id || ''))}`} target="_blank">
                  <ExternalLink className="h-4 w-4 mr-2" />
                  Open final preview
                </Link>
              </Button>
              {sendConfirmRow?.alftSignature?.requestId ? (
                <Button
                  variant="outline"
                  onClick={() => void downloadSignaturePdf(String(sendConfirmRow.alftSignature?.requestId), 'packet')}
                  disabled={!sendConfirmRow?.alftSignature?.packetPdfStoragePath}
                >
                  <Download className="h-4 w-4 mr-2" />
                  Download final PDF packet
                </Button>
              ) : null}
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={sendConfirmChecked}
                onChange={(e) => setSendConfirmChecked(e.target.checked)}
              />
              I reviewed the final preview and confirm this completed ALFT should be sent as PDF.
            </label>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setSendConfirmOpen(false)} disabled={Boolean(sendingCompletedId)}>
              Cancel
            </Button>
            <Button
              onClick={() => sendConfirmRow && void sendCompletedToJh(sendConfirmRow)}
              disabled={!sendConfirmChecked || Boolean(sendingCompletedId)}
            >
              {sendingCompletedId ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              Send completed PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <BackToTop />
    </div>
  );
}

