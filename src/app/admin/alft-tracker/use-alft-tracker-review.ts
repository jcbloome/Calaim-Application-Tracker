import type { AlftTrackerState } from './use-alft-tracker-state';
import type { useAlftTrackerQueue } from './use-alft-tracker-queue';
import type { useAlftTrackerWorkflow } from './use-alft-tracker-workflow';
import { AGENCY_NAME, StandaloneUpload, alftPrintDownloadUnlocked, hasRnElectronicallySigned, toLabel } from './components/alft-tracker-helpers';
import { appConfirm } from '@/components/AppDialogHost';
import { createTypedSignaturePngDataUrl } from '@/lib/typed-signature-png';
import { kaiserRnVisitCompleteToast } from '@/lib/kaiser-rn-visit-complete-toast';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { isAlftRnAdminOverride, isAlftTierOption, resolveEffectiveRnRecommendedTier } from '@/lib/alft-tier-recommendation';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth, useFirestore } from '@/firebase';
import { useCallback, useEffect } from 'react';
import { useToast } from '@/hooks/use-toast';

export function useAlftTrackerReview({ state, queue, workflow, user, firestore, auth, toast }: { state: AlftTrackerState; queue: ReturnType<typeof useAlftTrackerQueue>; workflow: ReturnType<typeof useAlftTrackerWorkflow>; user: ReturnType<typeof useAdmin>['user']; firestore: ReturnType<typeof useFirestore>; auth: ReturnType<typeof useAuth>; toast: ReturnType<typeof useToast>['toast'] }) {
  const { editOpen, editRow, skipEditAutosaveRef, editAutosaveTimerRef, editExactAnswers, editMedListAttachment, editTransitionSummary, editRequestedActions, editBarriersAndRisks, editAdditionalNotes, sendingCompletedId, setSendingCompletedId, dummySendCompletedEmail, setSendConfirmOpen, setSendConfirmChecked, setSendConfirmRow, managerReviewingId, rows, editRnTierAdminReviewed, setManagerReviewingId, editRnTierAdminNotes, editAdminTierAgree, editAdminTierPick, setEditConfirmEdits, routingToFinalManagerId, setRoutingToFinalManagerId, dummySendManagerEmail, setSwEmailPreviewRow, setSwEmailPreviewUseTestOverride, setSwEmailPreviewTestEmail, setSwEmailPreviewEditableBody, setSwEmailPreviewOpen, setResendRnRow, setResendRnNote, setResendRnDialogOpen, resendRnRow, resendRnNote, setConfirmResendRnSendOpen, setConfirmResendSwSendOpen, swEmailPreviewUseTestOverride, swEmailPreviewTestEmail, setRejectRow, setRejectReason, setRejectTarget, setRejectDialogOpen, rejectRow, rejectReason, setRejectingId, rejectTarget, removingFromTrackerId, setRemovingFromTrackerId, focusId, setFocusId, expandedMemberId, setExpandedMemberId, setRows, setEditRow, editConfirmEdits, setPacketDownloading, setEditSaving, rnSuggestedTier, rnSignName, rnSignLicense, rnSignConsent, setRnOpeningSignLink, setRnSignConsent, setRnSuggestedTier } = state;
  const { requireEditConfirm, findAssignmentForUpload, requestSignatures, swPreviewActionRow, swEmailPreviewRenderedBody, managerActionsOnly, rnActionsOnly, editRowLive, canRunManagerWorkflow, isEditRoute, actionsQueueOnly, actionsQueueListHref, closeEditorHref } = queue;
  const { saveEdit, startWorkflowFromIntake } = workflow;

  // Keep admin/RN edit progress synced to Firestore so it appears on any device.
  useEffect(() => {
    if (!editOpen || !editRow?.id) return;
    if (skipEditAutosaveRef.current) {
      skipEditAutosaveRef.current = false;
      return;
    }
    if (editAutosaveTimerRef.current) clearTimeout(editAutosaveTimerRef.current);
    editAutosaveTimerRef.current = setTimeout(() => {
      void saveEdit({ silent: true });
    }, 2000);
    return () => {
      if (editAutosaveTimerRef.current) clearTimeout(editAutosaveTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    editOpen,
    editRow?.id,
    editExactAnswers,
    editMedListAttachment,
    editTransitionSummary,
    editRequestedActions,
    editBarriersAndRisks,
    editAdditionalNotes,
  ]);

  const sendCompletedToJh = async (row: StandaloneUpload) => {
    if (!auth?.currentUser) return;
    if (!row?.id || sendingCompletedId) return;
    setSendingCompletedId(row.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/alft/workflow/send-completed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: row.id,
          overrideRecipientEmail: String(dummySendCompletedEmail || '').trim().toLowerCase() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) throw new Error(String(data?.error || `Send failed (HTTP ${res.status})`));
      toast({ title: 'Completed ALFT emailed', description: `Sent to ${String(data?.to || 'jocelyn@ilshealth.com')}.` });
      setSendConfirmOpen(false);
      setSendConfirmChecked(false);
      setSendConfirmRow(null);
    } catch (e: any) {
      toast({ title: 'Could not send completed email', description: e?.message || 'Send failed.', variant: 'destructive' });
    } finally {
      setSendingCompletedId('');
    }
  };

  const openSendConfirm = (row: StandaloneUpload) => {
    setSendConfirmRow(row);
    setSendConfirmChecked(false);
    setSendConfirmOpen(true);
  };

  const markManagerFinalReview = async (row: StandaloneUpload) => {
    if (!auth?.currentUser) return;
    if (!row?.id || managerReviewingId) return;
    if (!requireEditConfirm('final manager approval')) return;
    const liveRow = rows.find((r) => r.id === row.id) || row;
    const tierRec = (liveRow as any)?.alftRnTierRecommendation;
    const resolvedTier = resolveEffectiveRnRecommendedTier(liveRow);
    const effectiveTier = String(resolvedTier.tier || tierRec?.tier || '').trim();
    if (!effectiveTier) {
      toast({
        title: 'RN tier recommendation required',
        description: isAlftRnAdminOverride(liveRow)
          ? 'With RN override, set Tier 1–5 in the RN section (or ensure SW recommended a tier), save, then approve.'
          : 'RN must recommend a tier before final approval.',
        variant: 'destructive',
      });
      return;
    }
    if (
      !editRnTierAdminReviewed &&
      !String(tierRec?.adminReviewedAtIso || '').trim() &&
      !isAlftRnAdminOverride(liveRow)
    ) {
      toast({
        title: 'Answer the tier question',
        description:
          'Answer the tier question at the bottom: do you agree with the RN recommended tier, or suggest your own tier (needed for the tier-level request).',
        variant: 'destructive',
      });
      return;
    }
    if (editAdminTierAgree === 'no' && !/^[1-5]$/.test(editAdminTierPick)) {
      toast({
        title: 'Choose a tier',
        description: 'Select Tier 1–5 for the tier you are suggesting, or answer Yes to agree with the RN tier.',
        variant: 'destructive',
      });
      return;
    }
    const adminTierPayload =
      editAdminTierAgree === 'no' ? editAdminTierPick : editAdminTierAgree === 'yes' ? effectiveTier : undefined;
    setManagerReviewingId(row.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/alft/workflow/final-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: row.id,
          rnTierAdminReviewed: true,
          rnTierAdminNotes: String(editRnTierAdminNotes || '').trim() || null,
          adminApprovedTier: adminTierPayload,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) throw new Error(String(data?.error || `Final review failed (HTTP ${res.status})`));
      toast({
        title: 'Final review complete',
        description: `RN Tier ${effectiveTier} reviewed. Ready for tier-level request and send to Jocelyn.`,
      });
      const kaiserToast = kaiserRnVisitCompleteToast(data?.kaiserRnVisitComplete);
      if (kaiserToast) toast(kaiserToast);
      setEditConfirmEdits(false);
    } catch (e: any) {
      toast({ title: 'Could not complete manager review', description: e?.message || 'Review failed.', variant: 'destructive' });
    } finally {
      setManagerReviewingId('');
    }
  };

  const routeToCsManagerFinalReview = async (row: StandaloneUpload) => {
    if (!auth?.currentUser) return;
    if (!row?.id || routingToFinalManagerId) return;
    if (!requireEditConfirm('routing to CS Manager')) return;
    setRoutingToFinalManagerId(row.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/alft/workflow/route-to-final-manager', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: row.id,
          overrideRecipientEmail: String(dummySendManagerEmail || '').trim().toLowerCase() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || `Route failed (HTTP ${res.status})`));
      }
      toast({
        title: 'Routed to John final review',
        description: 'This ALFT is now awaiting John for final review.',
      });
      setEditConfirmEdits(false);
    } catch (e: any) {
      toast({
        title: 'Could not route to John',
        description: e?.message || 'Route failed.',
        variant: 'destructive',
      });
    } finally {
      setRoutingToFinalManagerId('');
    }
  };

  const openResendSwPreviewFromEdit = (row: StandaloneUpload) => {
    const assignmentRow = findAssignmentForUpload(row);
    if (!assignmentRow) {
      toast({
        title: 'SW assignment not found',
        description: 'This intake is missing an ALFT assignment row, so SW email cannot be resent from this view.',
        variant: 'destructive',
      });
      return;
    }
    setSwEmailPreviewRow(assignmentRow);
    setSwEmailPreviewUseTestOverride(false);
    setSwEmailPreviewTestEmail('');
    setSwEmailPreviewEditableBody('');
    setSwEmailPreviewOpen(true);
  };

  const openResendRnDialog = (row: StandaloneUpload) => {
    if (!requireEditConfirm('resending to RN')) return;
    setResendRnRow(row);
    setResendRnNote('');
    setResendRnDialogOpen(true);
  };

  const confirmResendRn = async () => {
    if (!resendRnRow?.id) return;
    const note = String(resendRnNote || '').trim();
    if (!note) {
      toast({
        title: 'Resend note required',
        description: 'Enter why you are resending this ALFT to the RN before continuing.',
        variant: 'destructive',
      });
      return;
    }
    setConfirmResendRnSendOpen(true);
  };

  const executeConfirmedResendRn = async () => {
    if (!resendRnRow?.id) return;
    const note = String(resendRnNote || '').trim();
    if (!note) return;
    setConfirmResendRnSendOpen(false);
    setResendRnDialogOpen(false);
    await requestSignatures(resendRnRow, { isResend: true, resendNote: note });
    setResendRnRow(null);
    setResendRnNote('');
  };

  const executeConfirmedResendSw = async () => {
    if (!swPreviewActionRow) return;
    setConfirmResendSwSendOpen(false);
    await startWorkflowFromIntake(swPreviewActionRow, {
      customEmailBody: swEmailPreviewRenderedBody,
      overrideRecipientEmail: swEmailPreviewUseTestOverride ? swEmailPreviewTestEmail : undefined,
    });
  };

  const resendLeslieFromEdit = (row: StandaloneUpload) => {
    openResendRnDialog(row);
  };

  const openRejectToSw = (row: StandaloneUpload) => {
    if (!requireEditConfirm('returning for edits')) return;
    setRejectRow(row);
    setRejectReason('');
    setRejectTarget('sw');
    setRejectDialogOpen(true);
  };

  const returnForEdits = async () => {
    if (!auth?.currentUser || !rejectRow?.id) return;
    const reason = String(rejectReason || '').trim();
    if (!reason) {
      toast({
        title: 'Reason required',
        description: 'Please enter why this ALFT is being returned for edits.',
        variant: 'destructive',
      });
      return;
    }
    setRejectingId(rejectRow.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      if (rejectTarget === 'sw') {
        const res = await fetch('/api/alft/workflow/reject-to-sw', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken, intakeId: rejectRow.id, reason }),
        });
        const data = (await res.json().catch(() => ({}))) as any;
        if (!res.ok || !data?.success) throw new Error(String(data?.error || `Reject failed (HTTP ${res.status})`));
        toast({
          title: 'Returned to SW for resubmission',
          description: data?.swEmailSent
            ? 'Email sent. SW can edit and resubmit — not marked completed.'
            : 'Returned to SW. No SW email on file was found to send; check assignment contact.',
        });
      } else {
        const res = await fetch('/api/alft/workflow/return-for-edits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken, intakeId: rejectRow.id, target: rejectTarget, reason }),
        });
        const data = (await res.json().catch(() => ({}))) as any;
        if (!res.ok || !data?.success) throw new Error(String(data?.error || `Return failed (HTTP ${res.status})`));
        toast({
          title: rejectTarget === 'staff' ? 'Returned to admin/staff for edits' : 'Returned to RN for edits',
          description:
            rejectTarget === 'staff'
              ? 'Staff can open and edit this packet — not marked completed.'
              : 'RN can edit and re-sign — not marked completed.',
        });
      }
      setRejectDialogOpen(false);
      setRejectRow(null);
      setRejectReason('');
      setRejectTarget('sw');
      setEditConfirmEdits(false);
      if (managerActionsOnly) {
        window.location.assign('/admin/alft-tracker?managerActions=1');
      } else if (rnActionsOnly) {
        window.location.assign('/admin/alft-tracker?rnActions=1');
      }
    } catch (e: any) {
      toast({
        title: 'Could not return for edits',
        description: e?.message || 'Return failed.',
        variant: 'destructive',
      });
    } finally {
      setRejectingId('');
    }
  };

  const removeMemberFromTracker = async (row: StandaloneUpload) => {
    if (!firestore || !row?.id || removingFromTrackerId) return;
    const proceed = await appConfirm(
      `Remove ${toLabel(row.memberName) || 'this member'} from ALFT Tracker list? You can still find the record in ALFT Log.`
    );
    if (!proceed) return;
    setRemovingFromTrackerId(row.id);
    try {
      await updateDoc(doc(firestore, 'standalone_upload_submissions', row.id), {
        status: 'removed',
        workflowStatus: 'removed_from_tracker',
        removedFromTrackerAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      toast({
        title: 'Member removed from tracker',
        description: 'This member was removed from ALFT Tracker active list.',
      });
      if (focusId === row.id) setFocusId('');
      if (expandedMemberId === row.id) setExpandedMemberId('');
    } catch (e: any) {
      toast({
        title: 'Could not remove member',
        description: e?.message || 'Update failed.',
        variant: 'destructive',
      });
    } finally {
      setRemovingFromTrackerId('');
    }
  };

  const openLiveAlftPrintable = async (opts?: { requireUnlock?: boolean }) => {
    if (!editRow?.id) return;
    const requireUnlock = opts?.requireUnlock !== false;
    if (requireUnlock && !alftPrintDownloadUnlocked(editRowLive || editRow)) {
      toast({
        title: 'Print / download locked',
        description: 'Available only after RN final review and admin final check (Final / Download step).',
        variant: 'destructive',
      });
      return;
    }
    // Persist latest edits first so printable never falls back to an old archived PDF.
    await saveEdit({ silent: true }).catch(() => false);
    const answersKey = `alft-print-${editRow.id}-${Date.now()}`;
    try {
      const payload = { ...editExactAnswers, p1_agency: AGENCY_NAME };
      const serialized = JSON.stringify(payload);
      window.localStorage.setItem(answersKey, serialized);
      window.sessionStorage.setItem(answersKey, serialized);
    } catch {
      // dummy-preview falls back to saved intake (just saved above)
    }
    const params = new URLSearchParams();
    params.set('view', 'print');
    params.set('intakeId', editRow.id);
    params.set('answersKey', answersKey);
    params.set('returnTo', `/admin/alft-tracker?edit=${encodeURIComponent(editRow.id)}`);
    const href = `/admin/alft-tracker/dummy-preview?${params.toString()}`;
    window.location.assign(href);
  };

  /** Rebuild+download ALFT packet in a hidden iframe — stay on the tracker page (no viewer). */
  const downloadAlftPacketSilent = useCallback(
    async (
      intakeId: string,
      opts?: {
        archivedAtIso?: string;
        /** Live editor answers — preferred over Firestore so downloads never use a stale snapshot. */
        answers?: Record<string, string | string[]>;
      }
    ) => {
    // Parent already authenticated — hand the iframe a short-lived token so archive
    // does not wait on Firebase hydration (and cannot bounce the parent to login).
    const tokenKey = `alft-silent-dl-token:${intakeId}`;
    const answersKey = `alft-silent-dl-answers:${intakeId}:${Date.now()}`;
    const stableAnswersKey = `alft-live-answers:${intakeId}`;
    const liveAnswersPayload =
      opts?.answers && typeof opts.answers === 'object'
        ? { ...opts.answers, p1_agency: AGENCY_NAME }
        : null;
    try {
      const idToken = await auth?.currentUser?.getIdToken();
      if (idToken) {
        window.sessionStorage.setItem(tokenKey, idToken);
      }
    } catch {
      // iframe may still pick up auth.currentUser
    }
    if (liveAnswersPayload) {
      try {
        const serialized = JSON.stringify(liveAnswersPayload);
        // Unique + stable keys. Do not rely on child deleting these (Strict Mode remount).
        window.sessionStorage.setItem(answersKey, serialized);
        window.localStorage.setItem(answersKey, serialized);
        window.sessionStorage.setItem(stableAnswersKey, serialized);
        window.localStorage.setItem(stableAnswersKey, serialized);
        // Most reliable: same-origin iframe reads this from window.parent directly.
        (window as any).__ALFT_SILENT_DOWNLOAD_PAYLOAD__ = {
          intakeId,
          answers: liveAnswersPayload,
          archivedAtIso: String(opts?.archivedAtIso || '').trim() || new Date().toISOString(),
        };
      } catch {
        // Fall back to Firestore intake answers in the iframe.
      }
    }

    return await new Promise<{
      downloadName: string;
      logId?: string;
      downloadedAtIso: string;
    }>((resolve, reject) => {
      const params = new URLSearchParams();
      params.set('view', 'pdf');
      params.set('intakeId', intakeId);
      params.set('autoDownload', '1');
      params.set('archive', '1');
      params.set('silent', '1');
      if (liveAnswersPayload) params.set('answersKey', answersKey);
      const archivedAtIso = String(opts?.archivedAtIso || '').trim();
      if (archivedAtIso) params.set('archivedAt', archivedAtIso);

      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.title = 'ALFT silent download';
      iframe.style.cssText =
        'position:fixed;left:-12000px;top:0;width:1120px;height:1600px;border:0;opacity:0;pointer-events:none;';

      let settled = false;
      const pushLiveAnswers = () => {
        if (!liveAnswersPayload) return;
        try {
          (window as any).__ALFT_SILENT_DOWNLOAD_PAYLOAD__ = {
            intakeId,
            answers: liveAnswersPayload,
            archivedAtIso: archivedAtIso || new Date().toISOString(),
          };
          iframe.contentWindow?.postMessage(
            {
              type: 'alft-push-live-answers',
              intakeId,
              answers: liveAnswersPayload,
            },
            window.location.origin
          );
        } catch {
          // ignore
        }
      };

      const cleanup = () => {
        window.clearTimeout(timeoutId);
        window.removeEventListener('message', onMessage);
        try {
          window.sessionStorage.removeItem(tokenKey);
          window.sessionStorage.removeItem(answersKey);
          window.localStorage.removeItem(answersKey);
          window.sessionStorage.removeItem(stableAnswersKey);
          window.localStorage.removeItem(stableAnswersKey);
          if ((window as any).__ALFT_SILENT_DOWNLOAD_PAYLOAD__?.intakeId === intakeId) {
            delete (window as any).__ALFT_SILENT_DOWNLOAD_PAYLOAD__;
          }
        } catch {
          // ignore
        }
        try {
          iframe.remove();
        } catch {
          // ignore
        }
      };

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn();
      };

      const triggerBrowserDownload = async (downloadName: string, logId?: string) => {
        const fileName = downloadName.endsWith('.pdf') ? downloadName : `${downloadName}.pdf`;
        if (!logId || !auth?.currentUser) return;
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch(`/api/alft/download-log?logId=${encodeURIComponent(logId)}&format=file`, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(String(body?.error || 'Could not fetch archived PDF for download.'));
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      };

      const onMessage = (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        const data = event.data as any;
        if (!data) return;
        if (data.type === 'alft-silent-ready' && String(data.intakeId || '') === intakeId) {
          pushLiveAnswers();
          return;
        }
        if (data.type !== 'alft-silent-download') return;
        if (String(data.intakeId || '') !== intakeId) return;
        if (data.ok) {
          const downloadName = String(data.downloadName || 'ISP.pdf').trim() || 'ISP.pdf';
          const downloadedAtIso =
            String(data.downloadedAtIso || '').trim() || new Date().toISOString();
          const logId = String(data.logId || '').trim() || undefined;
          void (async () => {
            try {
              if (data.pdfBuffer) {
                const blob = new Blob([data.pdfBuffer], { type: 'application/pdf' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = downloadName.endsWith('.pdf') ? downloadName : `${downloadName}.pdf`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
              } else if (logId) {
                await triggerBrowserDownload(downloadName, logId);
              } else {
                throw new Error('Packet archived without a download link. Open ISP Download Archive to retrieve the file.');
              }
              finish(() => resolve({ downloadName, logId, downloadedAtIso }));
            } catch (e: any) {
              finish(() =>
                reject(new Error(String(e?.message || 'Could not download the completed ALFT file.')))
              );
            }
          })();
          return;
        }
        finish(() => reject(new Error(String(data.error || 'Could not download the completed ALFT file.'))));
      };

      const timeoutId = window.setTimeout(() => {
        finish(() =>
          reject(
            new Error(
              'Download timed out after 90 seconds. Refresh the page and try Approved and download again.'
            )
          )
        );
      }, 90_000);

      window.addEventListener('message', onMessage);
      iframe.addEventListener('load', () => {
        pushLiveAnswers();
        window.setTimeout(pushLiveAnswers, 250);
        window.setTimeout(pushLiveAnswers, 800);
      });
      iframe.src = `/admin/alft-tracker/dummy-preview?${params.toString()}`;
      document.body.appendChild(iframe);
    });
  },
    [auth?.currentUser]
  );

  const applyCompletedDownloadMeta = useCallback(
    (intakeId: string, meta: { downloadName: string; logId?: string; downloadedAtIso: string }) => {
      const fileName = meta.downloadName.endsWith('.pdf') ? meta.downloadName : `${meta.downloadName}.pdf`;
      const baseName = fileName.replace(/\.pdf$/i, '');
      const patch = {
        alftStaffDownloadedAt: meta.downloadedAtIso,
        alftLastDownloadName: baseName,
        alftLastDownloadFileName: fileName,
        ...(meta.logId ? { alftLastDownloadLogId: meta.logId } : {}),
      };
      setRows((prev) =>
        prev.map((r) => (r.id === intakeId ? ({ ...r, ...patch } as StandaloneUpload) : r))
      );
      setEditRow((prev) => (prev?.id === intakeId ? ({ ...prev, ...patch } as StandaloneUpload) : prev));
    },
    []
  );

  const approvedAndDownload = async (opts?: {
    archivedAtIso?: string;
    answers?: Record<string, string | string[]>;
  }) => {
    const row = editRowLive || editRow;
    if (!row?.id || !auth?.currentUser) return;
    if (!editConfirmEdits) {
      toast({
        variant: 'destructive',
        title: 'Confirm edits required',
        description: 'Check the confirmation box before Approved and download.',
      });
      return;
    }
    const saved = await saveEdit({ silent: false });
    if (!saved) return;

    // If RN already signed but admin final approval is not done yet, do final review then download.
    let unlockedRow = row;
    const canApproveTierNow =
      canRunManagerWorkflow &&
      hasRnElectronicallySigned(row) &&
      String((row as any)?.alftManagerReview?.status || '').toLowerCase() !== 'approved';
    if (!alftPrintDownloadUnlocked(row) && canApproveTierNow) {
      const tierRec = (row as any)?.alftRnTierRecommendation;
      const resolvedTier = resolveEffectiveRnRecommendedTier(row);
      const hasTier = Boolean(String(resolvedTier.tier || tierRec?.tier || '').trim());
      const tierReviewed =
        editRnTierAdminReviewed ||
        Boolean(String(tierRec?.adminReviewedAtIso || '').trim()) ||
        isAlftRnAdminOverride(row);
      if (!hasTier) {
        toast({
          title: 'RN recommended tier required',
          description: isAlftRnAdminOverride(row)
            ? 'RN override is on — set Tier 1–5 (or use the SW recommended tier), save edits, then approve tier + download.'
            : 'Wait for the assigned RN to recommend a tier, then approve tier + download.',
          variant: 'destructive',
        });
        return;
      }
      if (!tierReviewed) {
        toast({
          title: 'Answer the tier question first',
          description:
            'At the bottom, say whether you agree with the RN recommended tier (or suggest Tier 1–5), then click Approve tier + download again.',
          variant: 'destructive',
        });
        return;
      }
      if (editAdminTierAgree === 'no' && !/^[1-5]$/.test(editAdminTierPick)) {
        toast({
          title: 'Choose a tier',
          description: 'Select Tier 1–5 for the tier you are suggesting, or answer Yes to agree with the RN tier.',
          variant: 'destructive',
        });
        return;
      }
      const approvedTierForRequest =
        editAdminTierAgree === 'no' ? editAdminTierPick : String(resolvedTier.tier || tierRec?.tier || '').trim();
      try {
        const idToken = await auth.currentUser.getIdToken();
        const fr = await fetch('/api/alft/workflow/final-review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken,
            intakeId: row.id,
            rnTierAdminReviewed: true,
            rnTierAdminNotes: String(editRnTierAdminNotes || '').trim() || null,
            adminApprovedTier: approvedTierForRequest,
          }),
        });
        const frData = (await fr.json().catch(() => ({}))) as any;
        if (!fr.ok || !frData?.success) {
          throw new Error(String(frData?.error || `Final review failed (HTTP ${fr.status})`));
        }
        const kaiserToast = kaiserRnVisitCompleteToast(frData?.kaiserRnVisitComplete);
        if (kaiserToast) toast(kaiserToast);
        unlockedRow = {
          ...row,
          alftManagerReview: {
            ...((row as any)?.alftManagerReview || {}),
            status: 'approved',
            rnRecommendedTier: String(resolvedTier.tier || tierRec?.tier || '').trim(),
            adminApprovedTier: approvedTierForRequest,
            reviewedByName: user?.displayName || user?.email || null,
          },
          workflowStatus: 'manager_review_complete_ready_to_send',
        } as any;
      } catch (e: any) {
        toast({
          variant: 'destructive',
          title: 'Could not complete final approval',
          description: e?.message || 'Approve tier first, then download.',
        });
        return;
      }
    }

    if (!alftPrintDownloadUnlocked(unlockedRow)) {
      toast({
        title: 'Saved — download not ready yet',
        description:
          '1) RN must electronically sign with a recommended tier. 2) Check RN tier review + Final manager approval (or use this button once those are ready). 3) Then Approved and download unlocks.',
      });
      return;
    }

    const versionAtIso = String(opts?.archivedAtIso || '').trim() || new Date().toISOString();
    const answersForPdf = opts?.answers || { ...editExactAnswers, p1_agency: AGENCY_NAME };
    setPacketDownloading(true);
    try {
      toast({
        title: 'Preparing download…',
        description: 'Building the completed ISP packet from your latest edits. Stay on this page.',
      });
      const result = await downloadAlftPacketSilent(row.id, {
        archivedAtIso: versionAtIso,
        answers: answersForPdf,
      });
      applyCompletedDownloadMeta(row.id, result);
      toast({
        title: 'Downloaded and archived',
        description: `${result.downloadName} saved on ISP Download Archive. Open the file on your computer to review.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not download packet',
        description: e?.message || 'Could not download the completed ALFT file.',
      });
    } finally {
      setPacketDownloading(false);
    }
  };

  /** View last archived packet, or rebuild+download and update ISP Download Archive. */
  const downloadCompletedFormFromLog = async (opts?: {
    view?: boolean;
    archivedAtIso?: string;
    answers?: Record<string, string | string[]>;
  }) => {
    const row = editRowLive || editRow;
    if (!row?.id || !auth?.currentUser) {
      toast({
        variant: 'destructive',
        title: 'Completed form not linked yet',
        description: 'Use Approved and download once to create and keep the completed file on ISP Download Archive.',
      });
      return;
    }

    // Download path: rebuild from current HTML so layout fixes apply, then re-archive.
    if (!opts?.view) {
      if (!alftPrintDownloadUnlocked(row)) {
        toast({
          variant: 'destructive',
          title: 'Download not unlocked',
          description: 'Complete RN sign and final approval first, then use Download completed file.',
        });
        return;
      }
      const saved = await saveEdit({ silent: false });
      if (!saved) return;
      const versionAtIso = String(opts?.archivedAtIso || '').trim() || new Date().toISOString();
      const answersForPdf = opts?.answers || { ...editExactAnswers, p1_agency: AGENCY_NAME };
      setPacketDownloading(true);
      try {
        toast({
          title: 'Preparing download…',
          description: 'Building the completed ISP packet from your latest edits. Stay on this page.',
        });
        const result = await downloadAlftPacketSilent(row.id, {
          archivedAtIso: versionAtIso,
          answers: answersForPdf,
        });
        applyCompletedDownloadMeta(row.id, result);
        toast({
          title: 'Downloaded and archived',
          description: `${result.downloadName} saved on ISP Download Archive. Open the file on your computer to review.`,
          className: 'bg-green-100 text-green-900 border-green-200',
        });
      } catch (e: any) {
        toast({
          variant: 'destructive',
          title: 'Could not download completed form',
          description: e?.message || 'Try Approved and download to restore the ISP Download Archive link.',
        });
      } finally {
        setPacketDownloading(false);
      }
      return;
    }

    const logId = String((row as any)?.alftLastDownloadLogId || '').trim();
    if (!logId) {
      toast({
        variant: 'destructive',
        title: 'Completed form not linked yet',
        description: 'Use Approved and download once to create and keep the completed file on ISP Download Archive.',
      });
      return;
    }
    setEditSaving(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch(`/api/alft/download-log?logId=${encodeURIComponent(logId)}&format=file`, {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(String(body?.error || 'Completed form file not found on ISP Download Archive.'));
      }
      const blob = await res.blob();
      const headerName = String(res.headers.get('X-Download-Name') || '').trim();
      const fileBase =
        headerName ||
        String((row as any)?.alftLastDownloadName || '').trim() ||
        String((row as any)?.alftLastDownloadFileName || '')
          .trim()
          .replace(/\.pdf$/i, '') ||
        'ISP';
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast({
        title: 'Opened last archived form',
        description: `${fileBase.replace(/\.pdf$/i, '')}.pdf — use Download to rebuild with current layout.`,
      });
    } catch (e: any) {
      toast({
        variant: 'destructive',
        title: 'Could not open completed form',
        description: e?.message || 'Try Download completed file to rebuild and restore the ISP Download Archive link.',
      });
    } finally {
      setEditSaving(false);
    }
  };

  /** RN-only: save edits, then sign + return to admin with suggested tier (no download / reject). */
  const submitRnWithSuggestedTier = async () => {
    if (!editRowLive?.id || !auth?.currentUser) return;
    if (!editConfirmEdits) {
      toast({
        variant: 'destructive',
        title: 'Confirm edits required',
        description: 'Check the confirmation box before submitting with your suggested tier.',
      });
      return;
    }
    if (Boolean(editRowLive?.alftSignature?.rnSignedAt)) {
      toast({
        title: 'Already submitted',
        description: 'This packet was already signed and returned to admin.',
      });
      return;
    }
    if (!isAlftTierOption(rnSuggestedTier)) {
      toast({
        variant: 'destructive',
        title: 'Suggested tier required',
        description: 'Select Tier 1–5 before returning this to admin.',
      });
      return;
    }
    const signedName = String(rnSignName || '').trim();
    const licenseNumber = String(rnSignLicense || '').trim();
    if (!signedName) {
      toast({ variant: 'destructive', title: 'Printed name required' });
      return;
    }
    if (!licenseNumber) {
      toast({ variant: 'destructive', title: 'License number required' });
      return;
    }
    if (!rnSignConsent) {
      toast({ variant: 'destructive', title: 'Consent required', description: 'Check the attestation box to sign.' });
      return;
    }

    const signaturePngDataUrl = createTypedSignaturePngDataUrl(signedName);
    if (!signaturePngDataUrl) {
      toast({
        variant: 'destructive',
        title: 'Signature required',
        description: 'Enter your printed name for the electronic signature.',
      });
      return;
    }

    setRnOpeningSignLink(true);
    try {
      const saved = await saveEdit({ silent: true });
      if (!saved) {
        toast({
          variant: 'destructive',
          title: 'Could not save edits',
          description: 'Fix save errors, then try again.',
        });
        return;
      }
      const idToken = await auth.currentUser.getIdToken();
      const linkRes = await fetch('/api/alft/signatures/rn-open-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, intakeId: editRowLive.id }),
      });
      const linkData = (await linkRes.json().catch(() => ({}))) as any;
      const token = String(linkData?.token || '').trim();
      if (!linkRes.ok || !linkData?.success || !token) {
        throw new Error(String(linkData?.error || 'Could not open RN signature session.'));
      }

      const signRes = await fetch('/api/alft/signatures/sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          token,
          signedName,
          licenseNumber,
          signaturePngDataUrl,
          consent: true,
          rnTierRecommendation: {
            tier: rnSuggestedTier,
            justification: '',
          },
        }),
      });
      const signData = (await signRes.json().catch(() => ({}))) as any;
      if (!signRes.ok || !signData?.success) {
        throw new Error(String(signData?.error || 'Could not submit RN signature.'));
      }

      toast({
        title: 'Returned to admin',
        description: 'Signed and sent back with suggested Tier ' + rnSuggestedTier + '.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      setEditConfirmEdits(false);
      setRnSignConsent(false);
      setRnSuggestedTier('');
      if (isEditRoute) {
        window.location.assign(actionsQueueOnly ? actionsQueueListHref : closeEditorHref);
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not submit to admin',
        description: String(error?.message || error),
      });
    } finally {
      setRnOpeningSignLink(false);
    }
  };

  const downloadSignaturePdf = async (requestId: string, kind: 'signature' | 'packet') => {
    if (!auth?.currentUser) return;
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch(
        `/api/alft/signatures/download?requestId=${encodeURIComponent(requestId)}&kind=${encodeURIComponent(kind)}`,
        { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }
      );
      if (!res.ok) {
        const json = await res.json().catch(() => ({} as any));
        throw new Error(String(json?.error || `Download failed (HTTP ${res.status})`));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ALFT_${kind}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: any) {
      toast({ title: 'Download failed', description: e?.message || 'Could not download.', variant: 'destructive' });
    }
  };

  return {
    sendCompletedToJh,
    openSendConfirm,
    markManagerFinalReview,
    routeToCsManagerFinalReview,
    openResendSwPreviewFromEdit,
    openResendRnDialog,
    confirmResendRn,
    executeConfirmedResendRn,
    executeConfirmedResendSw,
    resendLeslieFromEdit,
    openRejectToSw,
    returnForEdits,
    removeMemberFromTracker,
    openLiveAlftPrintable,
    downloadAlftPacketSilent,
    applyCompletedDownloadMeta,
    approvedAndDownload,
    downloadCompletedFormFromLog,
    submitRnWithSuggestedTier,
    downloadSignaturePdf,
  } as const;
}
