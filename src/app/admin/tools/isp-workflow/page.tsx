'use client';

import { Suspense, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { AlertTriangle, Ban, CheckCircle2, ClipboardList, Database, Loader2, RefreshCw, RotateCcw, Search, Send, Upload } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { BackToTop } from '@/components/ui/back-to-top';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth, useFirestore, useStorage, useUser } from '@/firebase';
import { normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';
import { useToast } from '@/hooks/use-toast';

import { readIspLayoutMode } from '@/lib/isp-layout-mode';

import { formatWhen, isUsableSwEmail, formatSwEmailBodyPreviewHtml, clean, clientIdOf, toName } from './components/isp-workflow-helpers';
import { MemberListCard } from './components/MemberListCard';
import { RequiredCaspioFieldsPanel } from './components/RequiredCaspioFieldsPanel';
import { ConfirmAssessorStep } from './components/ConfirmAssessorStep';
import { ConfirmRnStep } from './components/ConfirmRnStep';
import { RcfeDetailsStep } from './components/RcfeDetailsStep';
import { IspLocationStep } from './components/IspLocationStep';
import { MemberUploadsStep } from './components/MemberUploadsStep';
import { CaspioPrefillStep } from './components/CaspioPrefillStep';
import { SwInviteActivityLog } from './components/SwInviteActivityLog';
import { SentToIlsPanel } from './components/SentToIlsPanel';
import { ActiveIntakeReviewCard } from './components/ActiveIntakeReviewCard';
import { IspAssessmentFormCard } from './components/IspAssessmentFormCard';
import { ResendReasonDialog } from './components/ResendReasonDialog';
import { useIspState } from './use-isp-state';
import { useIspDerived } from './use-isp-derived';
import { useIspDataLoaders } from './use-isp-data-loaders';
import { useIspMemberSelection } from './use-isp-member-selection';
import { useIspPrefillRouting } from './use-isp-prefill-routing';
import { useIspLocationClinical } from './use-isp-location-clinical';
import { useIspReviewActions } from './use-isp-review-actions';

export default function IspWorkflowToolsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading ISP Workflow…
        </div>
      }
    >
      <IspWorkflowToolsPageInner />
    </Suspense>
  );
}

function IspWorkflowToolsPageInner() {
  const { toast } = useToast();
  const auth = useAuth();
  const { user } = useUser();
  const firestore = useFirestore();
  const storage = useStorage();
  const router = useRouter();
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const intakeIdFromQuery = clean(searchParams.get('intakeId'));
  const memberIdFromQuery = clean(searchParams.get('memberId'));
  const keepRouting = clean(searchParams.get('keepRouting')) === '1';

  // Email / Action Item deep links for submitted ALFTs open the ready-review queue (not Caspio routing).
  useEffect(() => {
    if (!intakeIdFromQuery || keepRouting) return;
    router.replace(
      `/admin/alft-tracker?managerActions=1&edit=${encodeURIComponent(intakeIdFromQuery)}`
    );
  }, [intakeIdFromQuery, keepRouting, router]);
  const pageState = useIspState();
  const { members, queryText, setQueryText, statusFilter, setStatusFilter, memberSortDir, setMemberSortDir, selectedClientId, remapFromClientId2, setRemapFromClientId2, remapToClientId2, setRemapToClientId2, isRemappingClientId, isLoadingMembers, isSyncingMembersCache, lastFirestoreSyncLabel, lastCaspioRefreshLabel, isPrefilling, isRefreshingCaspioFields, isParsingCompletedPdf, completedPdfParseProgress, completedPdfFileName, completedPdfImportDone, isLoadingPreview, previewError, refreshingSwRnContacts, resolvedPreview, setResolvedPreview, lastLoadedLabel, answers, setAnswers, medListAttachment, setMedListAttachment, caspioFilledIds, setCaspioFilledIds, showForm, socialWorkerName, setSocialWorkerName, socialWorkerEmail, setSocialWorkerEmail, socialWorkerSwId, assessorCaspioRole, setAssessorCaspioRole, formerSwImportMode, setFormerSwImportMode, confirmedSw, setConfirmedSw, swPortalActive, setSwPortalActive, checkingSwPortal, confirmedFirstReviewer, setConfirmedFirstReviewer, confirmedRn, setConfirmedRn, assessmentPurpose, setAssessmentPurpose, confirmedPurpose, setConfirmedPurpose, visitLocationSource, setVisitLocationSource, askCaregiverOnArrival, setAskCaregiverOnArrival, overrideIspContactPhone, setOverrideIspContactPhone, deletingClinicalFileId, caspioSourcePreview, prefillDataSource, confirmedIspLocation, setConfirmedIspLocation, ispLocationUpdating, confirmedClinicalUploads, setConfirmedClinicalUploads, swPortalSupportFiles, applicationClinicalFiles, applicationClinicalSourceLabel, loadingApplicationClinical, pullingApplicationClinical, clinicalUploadLabel, setClinicalUploadLabel, clinicalUploadFiles, clinicalUploading, clinicalUploadProgress, formPreviewVerified, setFormPreviewVerified, ispLayoutMode, setIspLayoutMode, isSendingInvite, socialWorkerCounty, setSocialWorkerCounty, memberCounty, setMemberCounty, routingAutosaveLabel, invitePreviewOpen, setInvitePreviewOpen, invitePreviewBody, setInvitePreviewBody, visitLocationSourceRef, assessmentPurposeRef, formWorkInProgressRef, assignmentActivity, sentToIlsManual, sentToIlsDate, setSentToIlsDate, sentToIlsSaving, sentToIlsSource, sentToIlsVerifierUid, setSentToIlsVerifierUid, sentToIlsVerifiedAtIso, sentToIlsVerifiedByName, sentToIlsVerifiedByEmail, priorInvitePrompt, setPriorInvitePrompt, priorInviteBanner, restartFromBeginning, startOverConfirmOpen, setStartOverConfirmOpen, cancelInviteConfirmOpen, setCancelInviteConfirmOpen, cancelInviteNotifySw, setCancelInviteNotifySw, cancelInviteReason, setCancelInviteReason, cancellingSwInvite, differentSwInviteWarn, setDifferentSwInviteWarn, checkingPriorInvite, staffOptions, ilsVerifierStaffOptions, rnOptions, assessorType, setAssessorType, firstReviewerUid, setFirstReviewerUid, rnUid, setRnUid, savingRouting, busyAction, ispDownloadConfirm, setIspDownloadConfirm, rejectReason, setRejectReason, confirmEdits, setConfirmEdits, resendRnDialogOpen, setResendRnDialogOpen, resendRnNote, setResendRnNote, confirmResendRnSendOpen, setConfirmResendRnSendOpen, activeIntake, downloadLogs, lastDownloadName, lastDownloadedAt } = pageState;


  useEffect(() => {
    setIspLayoutMode(readIspLayoutMode());
  }, []);
  visitLocationSourceRef.current = visitLocationSource;
  assessmentPurposeRef.current = assessmentPurpose;

  // Keep form purpose in sync with step-4 selection (never leave blank / N/A).
  useEffect(() => {
    const purpose = normalizeIspAssessmentPurpose(assessmentPurpose);
    if (!purpose) return;
    setAnswers((prev) => {
      if (normalizeIspAssessmentPurpose(prev.p1_purpose) === purpose) return prev;
      return { ...prev, p1_purpose: purpose };
    });
  }, [assessmentPurpose]);
  formWorkInProgressRef.current = Boolean(showForm || activeIntake?.id);
  const derived = useIspDerived({ state: pageState, auth, user, firestore });
  const { rnVisitNeededCount, filteredMembers, selectedMember, sameMrnSiblingMembers, reauthH2022Warning, firstReviewer, assignedRn, requiredFieldStatuses, missingRequiredLabels, ispContactPhoneEmpty, hasPreviewForSelection, needsVisitLocationChoice, visitLocationReady, ispLocationSnapshot, rcfeLocationSnapshot, ispLocationReadiness, ispRcfeSoftMismatch, canConfirmIspLocationStep, canPrefillIspForm, prefillLockedByCompletedPdf, prefillBlockedReasons, visitLocationSummary, applyVisitLocationToPreview, canUploadClinical, canVerifyFormPreview, canSendSwInvite, applyMswAdminOverrideToAnswers, adminOverrideMsw, adminOverrideRn, importedCompletedIsp, rnAlreadySigned, awaitingRnSignature, canFirstReview, swAlreadySigned, canFinalReview, canBypassRnSignaturesForDownload, canDownloadPacket, sentToRnLabel, canResendToRnForNewSignature, refreshAssignmentActivity } = derived;

  const loaders = useIspDataLoaders({ state: pageState, derived, toast, user, firestore, intakeIdFromQuery });
  const { fetchMembers, syncMembersCacheFromCaspio, loadCaspioFieldPreview } = loaders;

  const selection = useIspMemberSelection({ state: pageState, derived, loaders, toast, user, firestore });
  const { verifySwPortalAccess, applyMemberSelection, beginStartOverForResend, remapIspClientId, cancelSocialWorkerInvite, requestSelectMember, selectedMemberId } = selection;

  const prefillRouting = useIspPrefillRouting({ state: pageState, derived, loaders, selection, toast, user, firestore });
  const { prefillIspForm, refreshCaspioFieldsOntoExistingIsp, importCompletedAlftPdf, saveWorkflowRouting, saveSentToIlsManual, openSwInvitePreview } = prefillRouting;

  const locationClinical = useIspLocationClinical({ state: pageState, derived, loaders, selection, toast, user, firestore, storage, intakeIdFromQuery, memberIdFromQuery });
  const { acceptRcfeAsDefaultIspLocation, refreshIspLocationFromCaspio, refreshSwRnContactsFromCaspio, pullApplicationClinicalFilesIntoSwPortal, uploadMemberClinicalFiles, deleteSwPortalClinicalFile, clearCompletedAlftPdfImport } = locationClinical;

  const reviewActions = useIspReviewActions({ state: pageState, derived, loaders, selection, prefillRouting, toast });
  const { sendSocialWorkerInvite, saveFormEdits, createIntakeFromForm, requestChanges, acceptAndSendForSignature, openResendRnDialog, executeResendToRnForNewSignature, completeFinalReview, downloadAndLog, requestIspDownloadConfirm, confirmIspDownload, redownloadLog } = reviewActions;


  return (
    <div className="container mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>ISP Workflow</CardTitle>
                <Badge variant="outline">Tools / Kaiser</Badge>
              </div>
              <CardDescription className="mt-1.5">
                Confirm social worker → first review staff → RN → upload clinical files for SW, then prefill, verify
                the form preview, and send the SW invite. Flow selections stay above the assessment form. After SW
                submits/signs, first review staff is emailed and gets an Action Item.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/admin/tools/isp-downloads"
                className="text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-800"
              >
                ISP Download Archive
              </Link>
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/tools/isp-tracker">
                  <ClipboardList className="mr-2 h-4 w-4" />
                  ISP Tracker
                </Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/tools/isp-assignment">SW ISP Assignments</Link>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/tools/isp-sw-tools">
                  <Upload className="mr-2 h-4 w-4" />
                  SW ISP Tools
                </Link>
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {selectedMember && (socialWorkerName || socialWorkerEmail) ? (
            <div className="rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                  Social worker on this ISP / ALFT (from Caspio)
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="border-blue-300 bg-blue-50 text-blue-950 hover:bg-blue-100"
                  disabled={refreshingSwRnContacts || isLoadingPreview || !selectedMemberId}
                  onClick={() => void refreshSwRnContactsFromCaspio()}
                  title="Pull latest SW and RN email/name from Caspio"
                >
                  {refreshingSwRnContacts ? (
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-2 h-3.5 w-3.5" />
                  )}
                  Refresh SW/RN email
                </Button>
              </div>
              <div className="mt-1">
                {socialWorkerName || 'Name not in Caspio'}
                {socialWorkerEmail ? ` • ${socialWorkerEmail}` : ''}
                {socialWorkerCounty ? ` • ${socialWorkerCounty}` : ''}
              </div>
              {assignedRn?.email ? (
                <div className="mt-1 text-xs text-green-900/80">
                  RN on workflow: {assignedRn.label || 'RN'} · {assignedRn.email}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => void syncMembersCacheFromCaspio()}
              disabled={isSyncingMembersCache}
              title="Refresh all Kaiser members from live Caspio into Firestore (then filter RN Visit Needed if needed)"
            >
              {isSyncingMembersCache ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Database className="mr-2 h-4 w-4" />
              )}
              {isSyncingMembersCache ? 'Refreshing…' : 'Refresh from Caspio'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchMembers({ source: 'cache', skipStaleCheck: true })}
              disabled={isLoadingMembers || isSyncingMembersCache}
              title="Reload the Firestore cache list without pulling Caspio again"
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${isLoadingMembers && !isSyncingMembersCache ? 'animate-spin' : ''}`} />
              {isLoadingMembers && !isSyncingMembersCache ? 'Loading…' : 'Reload list'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-blue-300 bg-blue-50 text-blue-950 hover:bg-blue-100"
              disabled={refreshingSwRnContacts || !selectedMemberId}
              onClick={() => void refreshSwRnContactsFromCaspio()}
              title="Pull latest social worker and RN emails from Caspio for the selected member"
            >
              {refreshingSwRnContacts ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="mr-2 h-4 w-4" />
              )}
              Refresh SW/RN emails
            </Button>
            <Badge
              variant="outline"
              className={
                lastCaspioRefreshLabel || lastFirestoreSyncLabel
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }
              title="When Kaiser members were last pulled from Caspio into Firestore"
            >
              Last Caspio refresh:{' '}
              <span className="font-semibold">
                {lastCaspioRefreshLabel || lastFirestoreSyncLabel || 'not yet — click Refresh from Caspio'}
              </span>
            </Badge>
            {lastLoadedLabel ? (
              <span className="text-xs text-muted-foreground">List loaded: {lastLoadedLabel}</span>
            ) : null}
          </div>

          <div className="flex max-w-2xl flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search by member name, MRN, Client_ID2..."
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={statusFilter === 'all' ? 'default' : 'outline'}
                className="h-9"
                onClick={() => setStatusFilter('all')}
              >
                All
                {members.length > 0 ? ` (${members.length})` : ''}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={statusFilter === 'rn_visit_needed' ? 'default' : 'outline'}
                className={
                  statusFilter === 'rn_visit_needed'
                    ? 'h-9 bg-red-700 hover:bg-red-800'
                    : 'h-9 border-red-200 text-red-800 hover:bg-red-50'
                }
                onClick={() => setStatusFilter('rn_visit_needed')}
                title='Kaiser Status = "RN Visit Needed"'
              >
                RN Visit Needed
                {members.length > 0 ? ` (${rnVisitNeededCount})` : ''}
              </Button>
            </div>
          </div>

          {!isLoadingMembers && !isSyncingMembersCache && members.length > 0 && rnVisitNeededCount === 0 && statusFilter === 'rn_visit_needed' ? (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {members.length.toLocaleString()} Kaiser members are in Firestore, but none match Kaiser_Status
              “RN Visit Needed”. Click <span className="font-semibold">Refresh from Caspio</span> to pull the
              current list, or switch the filter to <span className="font-semibold">All</span>.
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <MemberListCard
              filteredMembers={filteredMembers}
              statusFilter={statusFilter}
              setMemberSortDir={setMemberSortDir}
              memberSortDir={memberSortDir}
              selectedClientId={selectedClientId}
              requestSelectMember={requestSelectMember}
              checkingPriorInvite={checkingPriorInvite}
              members={members}
            />

            <Card className="lg:col-span-2">
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base">Member Caspio check &amp; routing</CardTitle>
                  {selectedMember && assignmentActivity.invitedAt ? (
                    <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                      Sent to SW · {formatWhen(assignmentActivity.invitedAt)}
                      {(assignmentActivity.inviteSendCount || 0) > 1 && assignmentActivity.lastInvitedAt
                        ? ` · Resent ${formatWhen(assignmentActivity.lastInvitedAt)} (${assignmentActivity.inviteSendCount})`
                        : ''}
                    </Badge>
                  ) : null}
                  {selectedMember && assignmentActivity.invitedAt ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                      onClick={() => setStartOverConfirmOpen(true)}
                    >
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                      Start over &amp; re-send
                    </Button>
                  ) : null}
                  {selectedMember &&
                  assignmentActivity.invitedAt &&
                  !assignmentActivity.submittedAt &&
                  !assignmentActivity.signedAt ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 border-red-300 bg-red-50 text-red-900 hover:bg-red-100"
                      disabled={cancellingSwInvite}
                      onClick={() => setCancelInviteConfirmOpen(true)}
                    >
                      {cancellingSwInvite ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Ban className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Cancel SW request
                    </Button>
                  ) : null}
                </div>
                <CardDescription>
                  Complete steps 1–9 in order above the assessment form. Required fields are ISP location / contact
                  (RCFE used as fallback). Home address is not required. If the member is at RCFE, confirm or sync ISP
                  location in step 5.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {selectedMember ? (
                  <>
                    <div className="rounded-md border p-3 text-sm">
                      <div><span className="font-medium">Member:</span> {toName(selectedMember)}</div>
                      <div><span className="font-medium">Client_ID2:</span> {clientIdOf(selectedMember)}</div>
                      <div><span className="font-medium">MRN:</span> {clean(selectedMember.memberMrn) || 'N/A'}</div>
                      <div><span className="font-medium">Member county:</span> {memberCounty || clean(selectedMember.memberCounty) || '—'}</div>
                      {(socialWorkerName || socialWorkerEmail) ? (
                        <div className="mt-1 border-t pt-1 text-xs text-muted-foreground">
                          SW assignment: {socialWorkerName || '—'}
                          {socialWorkerCounty ? ` · ${socialWorkerCounty}` : ''}
                          {socialWorkerEmail ? ` · ${socialWorkerEmail}` : ''}
                        </div>
                      ) : null}
                      {assignmentActivity.invitedAt ? (
                        <div className="mt-1 space-y-0.5 border-t pt-1 text-xs font-medium text-emerald-800">
                          <div>
                            Sent to SW
                            {assignmentActivity.invitedTo ? ` → ${assignmentActivity.invitedTo}` : ''}
                            {` · first ${formatWhen(assignmentActivity.invitedAt)}`}
                          </div>
                          {(assignmentActivity.inviteSendCount || 0) > 1 && assignmentActivity.lastInvitedAt ? (
                            <div>
                              {assignmentActivity.inviteSendCount} total sends · latest{' '}
                              {formatWhen(assignmentActivity.lastInvitedAt)}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    {(sameMrnSiblingMembers.length > 0 ||
                      clean(selectedClientId) === '11470' ||
                      clean(clientIdOf(selectedMember)) === '11470') && (
                      <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 space-y-2">
                        <div className="font-semibold">Duplicate Caspio Client_ID2 / remap ISP</div>
                        <div className="text-xs">
                          {sameMrnSiblingMembers.length > 0 ? (
                            <>
                              Same MRN appears under multiple Client_ID2 values:{' '}
                              {[clientIdOf(selectedMember), ...sameMrnSiblingMembers.map(clientIdOf)]
                                .filter(Boolean)
                                .join(', ')}
                              . Move the existing ISP onto the surviving Caspio id (Raquel Lara: 11470 → 11461).
                            </>
                          ) : (
                            <>
                              Stale Client_ID2 11470 detected. Move Raquel Lara&apos;s ISP onto surviving Caspio id
                              11461.
                            </>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <Label htmlFor="remap-from-client-id">From Client_ID2 (old)</Label>
                            <Input
                              id="remap-from-client-id"
                              value={remapFromClientId2}
                              onChange={(e) => setRemapFromClientId2(e.target.value)}
                              placeholder="11470"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor="remap-to-client-id">To Client_ID2 (keep)</Label>
                            <Input
                              id="remap-to-client-id"
                              value={remapToClientId2}
                              onChange={(e) => setRemapToClientId2(e.target.value)}
                              placeholder="11461"
                            />
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          className="bg-amber-700 hover:bg-amber-800"
                          disabled={isRemappingClientId || !clean(remapFromClientId2) || !clean(remapToClientId2)}
                          onClick={() => void remapIspClientId()}
                        >
                          {isRemappingClientId ? (
                            <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          Move ISP to Client_ID2 {clean(remapToClientId2) || '…'}
                        </Button>
                      </div>
                    )}

                    {priorInviteBanner ? (
                      <div
                        className={`rounded-md border p-3 text-sm ${
                          restartFromBeginning
                            ? 'border-amber-300 bg-amber-50 text-amber-950'
                            : 'border-orange-300 bg-orange-50 text-orange-950'
                        }`}
                      >
                        <div className="flex items-start gap-2 font-semibold">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          {restartFromBeginning
                            ? 'Restarting from beginning — prior SW invite exists'
                            : 'Already sent to social worker'}
                        </div>
                        <div className="mt-1 text-xs">
                          {priorInviteBanner.statusLabel}
                          {priorInviteBanner.invitedAt
                            ? ` · Invited ${formatWhen(priorInviteBanner.invitedAt)}`
                            : ''}
                          {priorInviteBanner.invitedTo ? ` → ${priorInviteBanner.invitedTo}` : ''}
                          {priorInviteBanner.hasSubmission ? ' · SW already submitted' : ''}
                        </div>
                      </div>
                    ) : null}

                    <RequiredCaspioFieldsPanel
                      resolvedPreview={resolvedPreview}
                      caspioSourcePreview={caspioSourcePreview}
                      loadCaspioFieldPreview={loadCaspioFieldPreview}
                      selectedMember={selectedMember}
                      isLoadingPreview={isLoadingPreview}
                      prefillDataSource={prefillDataSource}
                      previewError={previewError}
                      missingRequiredLabels={missingRequiredLabels}
                      hasPreviewForSelection={hasPreviewForSelection}
                      ispContactPhoneEmpty={ispContactPhoneEmpty}
                      overrideIspContactPhone={overrideIspContactPhone}
                      setOverrideIspContactPhone={setOverrideIspContactPhone}
                      requiredFieldStatuses={requiredFieldStatuses}
                      assessorType={assessorType}
                    />

                    <div className="space-y-3 rounded-md border border-blue-200 bg-blue-50/40 p-3">
                      <div className="text-sm font-semibold text-slate-900">Setup steps (above assessment form)</div>

                      <ConfirmAssessorStep
                        confirmedSw={confirmedSw}
                        assessorType={assessorType}
                        formerSwImportMode={formerSwImportMode}
                        assessorCaspioRole={assessorCaspioRole}
                        socialWorkerName={socialWorkerName}
                        socialWorkerEmail={socialWorkerEmail}
                        setAssessorType={setAssessorType}
                        setConfirmedSw={setConfirmedSw}
                        setConfirmedRn={setConfirmedRn}
                        setFormerSwImportMode={setFormerSwImportMode}
                        setAssessorCaspioRole={setAssessorCaspioRole}
                        selectedMember={selectedMember}
                        selectedClientId={selectedClientId}
                        loadCaspioFieldPreview={loadCaspioFieldPreview}
                        rnOptions={rnOptions}
                        setRnUid={setRnUid}
                        setSwPortalActive={setSwPortalActive}
                        setAnswers={setAnswers}
                        applyMswAdminOverrideToAnswers={applyMswAdminOverrideToAnswers}
                        setSocialWorkerName={setSocialWorkerName}
                        setSocialWorkerEmail={setSocialWorkerEmail}
                        verifySwPortalAccess={verifySwPortalAccess}
                        socialWorkerSwId={socialWorkerSwId}
                        checkingSwPortal={checkingSwPortal}
                        swPortalActive={swPortalActive}
                        socialWorkerCounty={socialWorkerCounty}
                        setSocialWorkerCounty={setSocialWorkerCounty}
                        memberCounty={memberCounty}
                        setMemberCounty={setMemberCounty}
                        toast={toast}
                        setResolvedPreview={setResolvedPreview}
                      />

                      <div
                        className={`rounded-md border bg-white p-3 ${
                          confirmedFirstReviewer ? 'border-green-300' : !confirmedSw ? 'opacity-70' : ''
                        }`}
                      >
                        <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                          <Badge variant="outline">2</Badge>
                          Confirm first review staff
                          {confirmedFirstReviewer ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : null}
                        </div>
                        <label className="mb-1 block text-xs font-medium">
                          First review staff (ALFT ISP Reviewers)
                        </label>
                        <select
                          className="h-10 w-full rounded border border-input bg-background px-2 text-sm"
                          value={firstReviewerUid}
                          disabled={!confirmedSw}
                          onChange={(e) => {
                            setFirstReviewerUid(e.target.value);
                            setConfirmedFirstReviewer(false);
                          }}
                        >
                          <option value="">Select ALFT ISP Reviewer…</option>
                          {staffOptions.map((s) => (
                            <option key={s.uid} value={s.uid}>
                              {s.label} ({s.email}) · {s.role}
                            </option>
                          ))}
                        </select>
                        {staffOptions.length === 0 ? (
                          <div className="mt-1 text-[11px] text-amber-700">
                            No ALFT ISP Reviewers yet. Enable <span className="font-medium">ALFT ISP Reviewer</span> in
                            Staff Management, then refresh this page.
                          </div>
                        ) : null}
                        <Button
                          type="button"
                          size="sm"
                          className="mt-2"
                          variant={confirmedFirstReviewer ? 'outline' : 'default'}
                          disabled={!confirmedSw || !firstReviewer}
                          onClick={() => {
                            if (!firstReviewer) {
                              toast({ variant: 'destructive', title: 'Select first review staff' });
                              return;
                            }
                            setConfirmedFirstReviewer(true);
                            toast({
                              title: 'First review staff confirmed',
                              description: `${firstReviewer.label} · ${firstReviewer.email}`,
                              className: 'bg-green-100 text-green-900 border-green-200',
                            });
                          }}
                        >
                          {confirmedFirstReviewer ? 'Confirmed' : 'Confirm first review staff'}
                        </Button>
                      </div>

                      <ConfirmRnStep
                        confirmedRn={confirmedRn}
                        confirmedFirstReviewer={confirmedFirstReviewer}
                        assessorType={assessorType}
                        assignedRn={assignedRn}
                        rnUid={rnUid}
                        setRnUid={setRnUid}
                        setConfirmedRn={setConfirmedRn}
                        rnOptions={rnOptions}
                        staffOptions={staffOptions}
                        socialWorkerEmail={socialWorkerEmail}
                        toast={toast}
                      />

                      <RcfeDetailsStep
                        confirmedPurpose={confirmedPurpose}
                        confirmedRn={confirmedRn}
                        assessmentPurpose={assessmentPurpose}
                        setAssessmentPurpose={setAssessmentPurpose}
                        setConfirmedPurpose={setConfirmedPurpose}
                        setConfirmedIspLocation={setConfirmedIspLocation}
                        setVisitLocationSource={setVisitLocationSource}
                        setAskCaregiverOnArrival={setAskCaregiverOnArrival}
                        setOverrideIspContactPhone={setOverrideIspContactPhone}
                        caspioSourcePreview={caspioSourcePreview}
                        setResolvedPreview={setResolvedPreview}
                        applyVisitLocationToPreview={applyVisitLocationToPreview}
                        visitLocationSource={visitLocationSource}
                        reauthH2022Warning={reauthH2022Warning}
                        resolvedPreview={resolvedPreview}
                        setAnswers={setAnswers}
                        setCaspioFilledIds={setCaspioFilledIds}
                        askCaregiverOnArrival={askCaregiverOnArrival}
                        visitLocationSummary={visitLocationSummary}
                      />

                      <IspLocationStep
                        confirmedIspLocation={confirmedIspLocation}
                        confirmedPurpose={confirmedPurpose}
                        visitLocationReady={visitLocationReady}
                        ispRcfeSoftMismatch={ispRcfeSoftMismatch}
                        ispLocationReadiness={ispLocationReadiness}
                        needsVisitLocationChoice={needsVisitLocationChoice}
                        ispLocationSnapshot={ispLocationSnapshot}
                        rcfeLocationSnapshot={rcfeLocationSnapshot}
                        ispLocationUpdating={ispLocationUpdating}
                        isLoadingPreview={isLoadingPreview}
                        acceptRcfeAsDefaultIspLocation={acceptRcfeAsDefaultIspLocation}
                        refreshIspLocationFromCaspio={refreshIspLocationFromCaspio}
                        visitLocationSource={visitLocationSource}
                        assessmentPurpose={assessmentPurpose}
                        canConfirmIspLocationStep={canConfirmIspLocationStep}
                        setConfirmedIspLocation={setConfirmedIspLocation}
                        toast={toast}
                      />

                      <MemberUploadsStep
                        confirmedClinicalUploads={confirmedClinicalUploads}
                        confirmedIspLocation={confirmedIspLocation}
                        loadingApplicationClinical={loadingApplicationClinical}
                        applicationClinicalFiles={applicationClinicalFiles}
                        applicationClinicalSourceLabel={applicationClinicalSourceLabel}
                        storage={storage}
                        toast={toast}
                        canUploadClinical={canUploadClinical}
                        pullingApplicationClinical={pullingApplicationClinical}
                        pullApplicationClinicalFilesIntoSwPortal={pullApplicationClinicalFilesIntoSwPortal}
                        selectedMember={selectedMember}
                        clinicalUploadLabel={clinicalUploadLabel}
                        setClinicalUploadLabel={setClinicalUploadLabel}
                        uploadMemberClinicalFiles={uploadMemberClinicalFiles}
                        clinicalUploading={clinicalUploading}
                        clinicalUploadProgress={clinicalUploadProgress}
                        clinicalUploadFiles={clinicalUploadFiles}
                        swPortalSupportFiles={swPortalSupportFiles}
                        deletingClinicalFileId={deletingClinicalFileId}
                        deleteSwPortalClinicalFile={deleteSwPortalClinicalFile}
                        setConfirmedClinicalUploads={setConfirmedClinicalUploads}
                      />

                      <CaspioPrefillStep
                        showForm={showForm}
                        confirmedClinicalUploads={confirmedClinicalUploads}
                        completedPdfImportDone={completedPdfImportDone}
                        formerSwImportMode={formerSwImportMode}
                        prefillIspForm={prefillIspForm}
                        prefillLockedByCompletedPdf={prefillLockedByCompletedPdf}
                        isPrefilling={isPrefilling}
                        isRefreshingCaspioFields={isRefreshingCaspioFields}
                        isParsingCompletedPdf={isParsingCompletedPdf}
                        isLoadingPreview={isLoadingPreview}
                        canPrefillIspForm={canPrefillIspForm}
                        refreshCaspioFieldsOntoExistingIsp={refreshCaspioFieldsOntoExistingIsp}
                        selectedMember={selectedMember}
                        selectedClientId={selectedClientId}
                        importCompletedAlftPdf={importCompletedAlftPdf}
                        completedPdfFileName={completedPdfFileName}
                        clearCompletedAlftPdfImport={clearCompletedAlftPdfImport}
                        completedPdfParseProgress={completedPdfParseProgress}
                        prefillBlockedReasons={prefillBlockedReasons}
                        ispContactPhoneEmpty={ispContactPhoneEmpty}
                        overrideIspContactPhone={overrideIspContactPhone}
                        setOverrideIspContactPhone={setOverrideIspContactPhone}
                      />

                      <div
                        className={`rounded-md border bg-white p-3 ${
                          formPreviewVerified ? 'border-green-300' : !showForm ? 'opacity-70' : ''
                        }`}
                      >
                        <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                          <Badge variant="outline">8</Badge>
                          Verify form preview
                          {formPreviewVerified ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : null}
                        </div>
                        <label className="flex items-start gap-2 text-sm">
                          <Checkbox
                            checked={formPreviewVerified}
                            disabled={!canVerifyFormPreview}
                            onCheckedChange={(checked) => setFormPreviewVerified(checked === true)}
                            className="mt-0.5"
                          />
                          <span>
                            I reviewed the assessment form preview below and confirm prefilled member data looks
                            correct before inviting the social worker.
                          </span>
                        </label>
                      </div>

                      <div
                        className={`rounded-md border bg-white p-3 ${
                          assignmentActivity.invitedAt ? 'border-green-300' : !formPreviewVerified ? 'opacity-70' : ''
                        }`}
                      >
                        <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                          <Badge variant="outline">9</Badge>
                          {formerSwImportMode ? 'Continue without SW invite' : 'Send social worker invite'}
                          {assignmentActivity.invitedAt ? <CheckCircle2 className="h-4 w-4 text-green-600" /> : null}
                          {formerSwImportMode ? (
                            <Badge className="bg-amber-100 text-amber-950 hover:bg-amber-100">Departed SW</Badge>
                          ) : null}
                        </div>
                        {formerSwImportMode ? (
                          <p className="mb-2 text-xs text-muted-foreground">
                            SW invite is skipped. After you upload/parse the completed ALFT PDF and verify the form,
                            scroll to <span className="font-medium">Save as ISP intake &amp; unlock actions</span>. You
                            can <span className="font-medium">Download &amp; Log</span> after edits without new
                            signatures, or continue Approve → Send to RN if needed. Assessor on the form:{' '}
                            <span className="font-medium">{clean(socialWorkerName) || '—'}</span>.
                          </p>
                        ) : (
                          <p className="mb-2 text-xs text-muted-foreground">
                            Preview the invite, edit a custom message, then send. When they submit/sign,{' '}
                            <span className="font-medium">{firstReviewer?.label || 'first review staff'}</span> is
                            notified by email and Action Items.
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          {!formerSwImportMode ? (
                            <Button
                              onClick={() => openSwInvitePreview()}
                              disabled={isSendingInvite || !canSendSwInvite}
                            >
                              <Send className="mr-2 h-4 w-4" />
                              {assignmentActivity.invitedAt ? 'Preview & re-send invite' : 'Preview & send SW invite'}
                            </Button>
                          ) : null}
                          <Button
                            variant="outline"
                            onClick={() => void saveWorkflowRouting()}
                            disabled={savingRouting || !firstReviewer}
                          >
                            {savingRouting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            Update routing
                          </Button>
                          {routingAutosaveLabel ? (
                            <span className="text-[11px] text-muted-foreground">{routingAutosaveLabel}</span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              Routing autosaves after steps 1–3 are confirmed.
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <SwInviteActivityLog
                      refreshAssignmentActivity={refreshAssignmentActivity}
                      selectedMember={selectedMember}
                      assignmentActivity={assignmentActivity}
                      firstReviewer={firstReviewer}
                    />

                    <div className="rounded-md border bg-slate-50 p-3 text-xs text-slate-700">
                      <div className="font-medium text-sm text-slate-900">Flow after invite</div>
                      <ol className="mt-2 list-decimal space-y-1 pl-4">
                        <li>
                          SW completes assessment in portal, signs, and submits → notify{' '}
                          <span className="font-medium">{firstReviewer?.label || 'selected staff'}</span> (email +
                          Action Items)
                        </li>
                        <li>
                          Staff reviews: edit as needed and <span className="font-medium">Approve → RN</span>, or{' '}
                          <span className="font-medium">Send back</span> to SW with comments (SW revises and re-signs)
                        </li>
                        <li>
                          On approve (SW already signed) → email to{' '}
                          <span className="font-medium">{assignedRn.label}</span> for RN edits/signature
                        </li>
                        <li>
                          RN edits/signs → back to{' '}
                          <span className="font-medium">{firstReviewer?.label || 'selected staff'}</span> for final
                          review + download
                        </li>
                        <li>
                          After Final download → complete the{' '}
                          <span className="font-medium">ILS Member Package Checklist</span> (ISP, cover page, room &amp;
                          board; RCFE W-9 / license / insurance on initial) and send to Veronica
                        </li>
                      </ol>
                    </div>

                    <SentToIlsPanel
                      sentToIlsSource={sentToIlsSource}
                      sentToIlsManual={sentToIlsManual}
                      sentToIlsVerifierUid={sentToIlsVerifierUid}
                      sentToIlsSaving={sentToIlsSaving}
                      selectedMember={selectedMember}
                      setSentToIlsVerifierUid={setSentToIlsVerifierUid}
                      ilsVerifierStaffOptions={ilsVerifierStaffOptions}
                      saveSentToIlsManual={saveSentToIlsManual}
                      sentToIlsDate={sentToIlsDate}
                      setSentToIlsDate={setSentToIlsDate}
                      sentToIlsVerifiedByName={sentToIlsVerifiedByName}
                      sentToIlsVerifiedAtIso={sentToIlsVerifiedAtIso}
                      sentToIlsVerifiedByEmail={sentToIlsVerifiedByEmail}
                    />

                    <div className="flex flex-wrap items-center gap-3">
                      <Link
                        href="/admin/tools/isp-downloads"
                        className="text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-800"
                      >
                        ISP Download Archive
                      </Link>
                      <Button variant="outline" asChild>
                        <Link href="/admin/tools/isp-tracker">
                          <ClipboardList className="mr-2 h-4 w-4" />
                          ISP Tracker (status)
                        </Link>
                      </Button>
                      <Button variant="outline" asChild>
                        <Link
                          href={
                            selectedMember
                              ? `/admin/tools/alft-cover-sheet-package?memberClientId=${encodeURIComponent(
                                  clientIdOf(selectedMember)
                                )}`
                              : '/admin/tools/alft-cover-sheet-package'
                          }
                        >
                          <Send className="mr-2 h-4 w-4" />
                          ILS package checklist → Veronica
                        </Link>
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                    Select a Kaiser member from the list to start. Autoload does not open an existing ISP.
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </CardContent>
      </Card>

      {selectedMember ? (
        <>
          <ActiveIntakeReviewCard
            activeIntake={activeIntake}
            importedCompletedIsp={importedCompletedIsp}
            adminOverrideMsw={adminOverrideMsw}
            saveFormEdits={saveFormEdits}
            busyAction={busyAction}
            canFirstReview={canFirstReview}
            acceptAndSendForSignature={acceptAndSendForSignature}
            confirmEdits={confirmEdits}
            swAlreadySigned={swAlreadySigned}
            awaitingRnSignature={awaitingRnSignature}
            sentToRnLabel={sentToRnLabel}
            rnAlreadySigned={rnAlreadySigned}
            adminOverrideRn={adminOverrideRn}
            canResendToRnForNewSignature={canResendToRnForNewSignature}
            openResendRnDialog={openResendRnDialog}
            canFinalReview={canFinalReview}
            canDownloadPacket={canDownloadPacket}
            completeFinalReview={completeFinalReview}
            downloadAndLog={downloadAndLog}
            lastDownloadName={lastDownloadName}
            lastDownloadedAt={lastDownloadedAt}
            rejectReason={rejectReason}
            setRejectReason={setRejectReason}
            requestChanges={requestChanges}
            downloadLogs={downloadLogs}
            redownloadLog={redownloadLog}
          />

          <IspAssessmentFormCard
            showForm={showForm}
            ispLayoutMode={ispLayoutMode}
            assessmentPurpose={assessmentPurpose}
            reauthH2022Warning={reauthH2022Warning}
            setIspLayoutMode={setIspLayoutMode}
            caspioFilledIds={caspioFilledIds}
            answers={answers}
            setConfirmEdits={setConfirmEdits}
            setAnswers={setAnswers}
            selectedMember={selectedMember}
            activeIntake={activeIntake}
            selectedClientId={selectedClientId}
            medListAttachment={medListAttachment}
            setMedListAttachment={setMedListAttachment}
            formerSwImportMode={formerSwImportMode}
            socialWorkerName={socialWorkerName}
            createIntakeFromForm={createIntakeFromForm}
            busyAction={busyAction}
            adminOverrideMsw={adminOverrideMsw}
            adminOverrideRn={adminOverrideRn}
            canFinalReview={canFinalReview}
            awaitingRnSignature={awaitingRnSignature}
            sentToRnLabel={sentToRnLabel}
            assignedRn={assignedRn}
            confirmEdits={confirmEdits}
            saveFormEdits={saveFormEdits}
            canFirstReview={canFirstReview}
            acceptAndSendForSignature={acceptAndSendForSignature}
            swAlreadySigned={swAlreadySigned}
            rnAlreadySigned={rnAlreadySigned}
            canResendToRnForNewSignature={canResendToRnForNewSignature}
            openResendRnDialog={openResendRnDialog}
            completeFinalReview={completeFinalReview}
            canDownloadPacket={canDownloadPacket}
            requestIspDownloadConfirm={requestIspDownloadConfirm}
            lastDownloadName={lastDownloadName}
            canBypassRnSignaturesForDownload={canBypassRnSignaturesForDownload}
            lastDownloadedAt={lastDownloadedAt}
            downloadLogs={downloadLogs}
            redownloadLog={redownloadLog}
          />
        </>
      ) : null}

      <Dialog open={invitePreviewOpen} onOpenChange={setInvitePreviewOpen}>
        <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col overflow-hidden">
          <DialogHeader>
            <DialogTitle>Social worker invite preview</DialogTitle>
            <DialogDescription>
              Edit the email body before sending. Recipient uses CalAIM_tbl_Social_Worker.SW_email.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 overflow-y-auto pr-1 text-sm">
            <div>
              <span className="font-medium">To:</span> {socialWorkerEmail || '—'}
            </div>
            <div>
              <span className="font-medium">Subject:</span>{' '}
              {`ALFT assigned: ${clean(answers.p1_member_name) || (selectedMember ? toName(selectedMember) : 'Member')}`}
            </div>
            <div className="text-xs text-muted-foreground">
              SW county: {socialWorkerCounty || '—'} · Member county: {memberCounty || '—'}
            </div>
            <div>
              <div className="mb-1 font-medium">Preview</div>
              <div
                className="rounded border bg-muted/20 p-2 text-xs leading-5"
                dangerouslySetInnerHTML={{ __html: formatSwEmailBodyPreviewHtml(invitePreviewBody) }}
              />
            </div>
            <div className="space-y-1 rounded border bg-muted/20 p-2">
              <label className="text-[11px] font-medium" htmlFor="isp-sw-invite-body">
                Custom email message
              </label>
              <Textarea
                id="isp-sw-invite-body"
                value={invitePreviewBody}
                onChange={(e) => setInvitePreviewBody(e.target.value)}
                rows={12}
                className="text-xs"
                placeholder="Edit the full invite email body before sending."
              />
            </div>
          </div>
          <DialogFooter className="shrink-0 border-t bg-background pt-3">
            <Button variant="outline" onClick={() => setInvitePreviewOpen(false)} disabled={isSendingInvite}>
              Close
            </Button>
            <Button
              onClick={() => void sendSocialWorkerInvite({ customEmailBody: invitePreviewBody })}
              disabled={isSendingInvite || !isUsableSwEmail(socialWorkerEmail)}
            >
              {isSendingInvite ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              {assignmentActivity.invitedAt ? 'Re-send invite' : 'Send invite'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(priorInvitePrompt)}
        onOpenChange={(open) => {
          if (!open) setPriorInvitePrompt(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Already sent to social worker</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">
                    {priorInvitePrompt?.memberName || 'This member'}
                  </span>{' '}
                  was already invited through the app
                  {priorInvitePrompt?.invitedAt ? ` on ${formatWhen(priorInvitePrompt.invitedAt)}` : ''}
                  {priorInvitePrompt?.invitedTo ? ` → ${priorInvitePrompt.invitedTo}` : ''}.
                </p>
                <p>
                  Current status:{' '}
                  <span className="font-medium text-foreground">
                    {priorInvitePrompt?.statusLabel || 'In process'}
                  </span>
                  {priorInvitePrompt?.hasSubmission ? ' (SW already submitted).' : '.'}
                </p>
                <p>Continue with the existing process, or restart from the beginning and re-send?</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!priorInvitePrompt) return;
                applyMemberSelection(priorInvitePrompt.memberId, {
                  restart: false,
                  prior: priorInvitePrompt,
                });
              }}
            >
              Continue existing
            </Button>
            <AlertDialogAction
              className="bg-amber-600 text-white hover:bg-amber-700"
              onClick={() => {
                if (!priorInvitePrompt) return;
                applyMemberSelection(priorInvitePrompt.memberId, {
                  restart: true,
                  prior: priorInvitePrompt,
                });
              }}
            >
              Restart from beginning
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ResendReasonDialog
        resendRnDialogOpen={resendRnDialogOpen}
        setResendRnDialogOpen={setResendRnDialogOpen}
        setResendRnNote={setResendRnNote}
        setConfirmResendRnSendOpen={setConfirmResendRnSendOpen}
        rnAlreadySigned={rnAlreadySigned}
        activeIntake={activeIntake}
        answers={answers}
        assignedRn={assignedRn}
        resendRnNote={resendRnNote}
        busyAction={busyAction}
        toast={toast}
      />

      <AlertDialog open={confirmResendRnSendOpen} onOpenChange={setConfirmResendRnSendOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {rnAlreadySigned ? 'Confirm new RN signature request?' : 'Confirm re-send to RN?'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  {rnAlreadySigned
                    ? 'The prior RN signature will be cleared and a new signature-request email will go to '
                    : 'Another signature-request email will go to '}
                  <span className="font-medium text-foreground">
                    {clean(assignedRn?.label) || clean(activeIntake?.alftRnName) || 'the RN'}
                    {clean(assignedRn?.email) || clean(activeIntake?.alftRnEmail)
                      ? ` (${clean(assignedRn?.email) || clean(activeIntake?.alftRnEmail)})`
                      : ''}
                  </span>
                  .
                </p>
                {clean(resendRnNote) ? (
                  <p className="rounded-md border bg-muted/40 px-2 py-1.5 text-foreground">
                    Note: {clean(resendRnNote)}
                  </p>
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(busyAction)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={Boolean(busyAction)}
              onClick={(e) => {
                e.preventDefault();
                void executeResendToRnForNewSignature();
              }}
            >
              {busyAction === 'resend-rn' ? (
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

      <AlertDialog open={startOverConfirmOpen} onOpenChange={setStartOverConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start over and re-send invite?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  This resets setup steps 1–8 so you can walk through them again and send a new invite.
                </p>
                <p>
                  Prior invite history stays on this form and in the activity / email log
                  {assignmentActivity.invitedAt
                    ? ` (first sent ${formatWhen(assignmentActivity.invitedAt)}${
                        assignmentActivity.invitedTo ? ` → ${assignmentActivity.invitedTo}` : ''
                      })`
                    : ''}
                  .
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-600 text-white hover:bg-amber-700"
              onClick={() => beginStartOverForResend()}
            >
              Start over &amp; re-send
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(differentSwInviteWarn)}
        onOpenChange={(open) => {
          if (!open) setDifferentSwInviteWarn(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Invite already sent to a different social worker</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  An invitation was already sent
                  {differentSwInviteWarn?.priorAt ? ` on ${formatWhen(differentSwInviteWarn.priorAt)}` : ''} to{' '}
                  <span className="font-medium text-foreground">
                    {differentSwInviteWarn?.priorEmail || 'another social worker'}
                  </span>
                  .
                </p>
                <p>
                  You are about to send to{' '}
                  <span className="font-medium text-foreground">
                    {differentSwInviteWarn?.nextEmail || 'a new social worker'}
                  </span>
                  . Consider cancelling the prior request first so the previous social worker is not left with an
                  active portal item.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction
              className="bg-amber-600 text-white hover:bg-amber-700"
              onClick={() => openSwInvitePreview({ skipDifferentSwWarn: true })}
            >
              Continue &amp; preview invite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={cancelInviteConfirmOpen} onOpenChange={setCancelInviteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel ISP request for social worker?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>
                  This cancels the outstanding invite
                  {assignmentActivity.invitedTo ? ` to ${assignmentActivity.invitedTo}` : ''}. The social worker
                  will no longer see this member in their SW portal queue.
                </p>
                <p>
                  Routing, clinical uploads, and activity history stay on file. You can send a new invite later after
                  completing the setup steps again.
                </p>
                <div className="space-y-2 rounded border bg-slate-50 p-3 text-left">
                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <Checkbox
                      checked={cancelInviteNotifySw}
                      onCheckedChange={(checked) => setCancelInviteNotifySw(Boolean(checked))}
                      disabled={cancellingSwInvite}
                    />
                    <span>Email cancellation notice to the social worker</span>
                  </label>
                  <div className="space-y-1">
                    <Label htmlFor="cancel-invite-reason">Optional note for cancellation email</Label>
                    <Textarea
                      id="cancel-invite-reason"
                      value={cancelInviteReason}
                      onChange={(e) => setCancelInviteReason(e.target.value)}
                      disabled={cancellingSwInvite || !cancelInviteNotifySw}
                      placeholder="e.g. Reassigned to another social worker"
                      className="min-h-[72px]"
                    />
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancellingSwInvite}>Keep request</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-700 text-white hover:bg-red-800"
              disabled={cancellingSwInvite}
              onClick={(e) => {
                e.preventDefault();
                void cancelSocialWorkerInvite();
              }}
            >
              {cancellingSwInvite ? 'Cancelling…' : 'Cancel SW request'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Card className="border-dashed">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="text-sm text-muted-foreground">
            Browse every archived ISP version, re-download, or delete old copies.
          </div>
          <Link
            href="/admin/tools/isp-downloads"
            className="text-sm font-medium text-blue-700 underline underline-offset-2 hover:text-blue-800"
          >
            ISP Download Archive
          </Link>
        </CardContent>
      </Card>

      <AlertDialog
        open={Boolean(ispDownloadConfirm)}
        onOpenChange={(open) => {
          if (!open && busyAction !== 'download') setIspDownloadConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm ISP download</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                <p>Review the version timestamp before downloading. This stamp is saved on ISP Download Archive.</p>
                <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-3 text-emerald-950">
                  <div className="text-xs font-medium uppercase tracking-wide text-emerald-900/80">
                    Version timestamp
                  </div>
                  <div className="mt-1 text-lg font-semibold text-foreground">
                    {ispDownloadConfirm?.versionLabel || '—'}
                  </div>
                  <div className="mt-1 text-xs text-emerald-900">
                    Download this timestamped ISP version now?
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyAction === 'download'}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busyAction === 'download'}
              onClick={(e) => {
                e.preventDefault();
                void confirmIspDownload();
              }}
            >
              {busyAction === 'download' ? 'Downloading…' : 'Download this version'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <BackToTop variant="both" />
    </div>
  );
}
