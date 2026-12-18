import type { IspState } from './use-isp-state';
import type { useIspDerived } from './use-isp-derived';
import type { useIspDataLoaders } from './use-isp-data-loaders';
import { KaiserMember, PriorSwInviteInfo, buildBlankAnswers, clean, clientIdOf, detectPriorSwInvite, isUsableSwEmail, toName } from './components/isp-workflow-helpers';
import { arrayUnion, collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { buildIspWorkflowActivityEntry } from '@/lib/isp-workflow-activity';
import { useCallback, useEffect } from 'react';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';

export function useIspMemberSelection({ state, derived, loaders, toast, user, firestore }: { state: IspState; derived: ReturnType<typeof useIspDerived>; loaders: ReturnType<typeof useIspDataLoaders>; toast: ReturnType<typeof useToast>['toast']; user: ReturnType<typeof useUser>['user']; firestore: ReturnType<typeof useFirestore> }) {
  const { setSwPortalActive, setCheckingSwPortal, acknowledgedPriorMemberRef, setRestartFromBeginning, setPriorInviteBanner, setPriorInvitePrompt, setConfirmedSw, setConfirmedFirstReviewer, setConfirmedRn, setAssessorType, setAssessmentPurpose, setConfirmedPurpose, setVisitLocationSource, setAskCaregiverOnArrival, setOverrideIspContactPhone, setConfirmedIspLocation, setConfirmedClinicalUploads, setFormPreviewVerified, setShowForm, setCaspioFilledIds, setAnswers, setMedListAttachment, setCompletedPdfFileName, setCompletedPdfImportDone, setFormerSwImportMode, selectedClientId, setSelectedClientId, assignmentActivity, socialWorkerEmail, setStartOverConfirmOpen, remapFromClientId2, remapToClientId2, setIsRemappingClientId, setMembers, setCancellingSwInvite, cancelInviteReason, cancelInviteNotifySw, setAssignmentActivity, setCancelInviteConfirmOpen, setCancelInviteReason, setCancelInviteNotifySw, setCheckingPriorInvite, previousSelectedMemberIdRef, setResolvedPreview, setPreviewMemberId, setPreviewError, setSocialWorkerName, setSocialWorkerEmail, setSocialWorkerSwId, setSocialWorkerCounty, setMemberCounty, setCaspioSourcePreview, setSwPortalSupportFiles, setApplicationClinicalFiles, setApplicationClinicalSourceLabel, setClinicalUploadLabel, setClinicalUploadFiles, setRoutingAutosaveLabel, lastAutosavedRoutingKey, setSentToIlsManual, setSentToIlsDate, setSentToIlsSource, setActiveIntake } = state;
  const { getIdToken, selectedMember, refreshAssignmentActivity } = derived;
  const { loadCaspioFieldPreview, fetchMembers } = loaders;

  const verifySwPortalAccess = useCallback(
    async (emailRaw: string, swIdRaw?: string): Promise<boolean> => {
      const email = clean(emailRaw).toLowerCase();
      const swId = clean(swIdRaw || '');
      if (!isUsableSwEmail(email) && !swId) {
        setSwPortalActive(false);
        return false;
      }
      setCheckingSwPortal(true);
      try {
        const token = await getIdToken();
        const params = new URLSearchParams();
        if (email) params.set('email', email);
        if (swId) params.set('swId', swId);
        const res = await fetch(`/api/admin/sw-portal/check-access?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({} as any));
        if (!res.ok || data?.success === false) {
          // Fall back to direct Firestore reads if the API is unavailable.
          if (firestore && email) {
            const emailDoc = await getDoc(doc(firestore, 'socialWorkers', email));
            if (emailDoc.exists() && Boolean(emailDoc.data()?.isActive)) {
              setSwPortalActive(true);
              return true;
            }
            const snap = await getDocs(
              query(collection(firestore, 'socialWorkers'), where('email', '==', email), limit(10))
            );
            const active = snap.docs.some((d) => Boolean(d.data()?.isActive));
            setSwPortalActive(active);
            return active;
          }
          setSwPortalActive(false);
          return false;
        }
        const active = Boolean(data?.active);
        setSwPortalActive(active);
        return active;
      } catch {
        setSwPortalActive(false);
        return false;
      } finally {
        setCheckingSwPortal(false);
      }
    },
    [firestore, getIdToken]
  );

  const applyMemberSelection = useCallback(
    (memberId: string, opts?: { restart?: boolean; prior?: PriorSwInviteInfo | null }) => {
      const id = clean(memberId);
      if (!id) return;
      acknowledgedPriorMemberRef.current = id;
      setRestartFromBeginning(Boolean(opts?.restart));
      setPriorInviteBanner(opts?.prior || null);
      setPriorInvitePrompt(null);
      if (opts?.restart) {
        setConfirmedSw(false);
        setConfirmedFirstReviewer(false);
        setConfirmedRn(false);
        setAssessorType('msw');
        setAssessmentPurpose('');
        setConfirmedPurpose(false);
        setVisitLocationSource('');
        setAskCaregiverOnArrival(false);
        setOverrideIspContactPhone(false);
        setConfirmedIspLocation(false);
        setConfirmedClinicalUploads(false);
        setFormPreviewVerified(false);
        setShowForm(false);
        setCaspioFilledIds([]);
        setAnswers(buildBlankAnswers());
        setMedListAttachment(null);
        setCompletedPdfFileName('');
        setCompletedPdfImportDone(false);
        setFormerSwImportMode(false);
      } else if (id !== clean(selectedClientId)) {
        setCompletedPdfFileName('');
        setCompletedPdfImportDone(false);
      }
      setSelectedClientId(id);
    },
    []
  );

  const beginStartOverForResend = useCallback(() => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    const prior: PriorSwInviteInfo = {
      memberId,
      memberName: member ? toName(member) : memberId,
      invitedAt: assignmentActivity.invitedAt || '',
      invitedTo: assignmentActivity.invitedTo || socialWorkerEmail || '',
      statusLabel:
        (assignmentActivity.inviteSendCount || 0) > 1
          ? `Prior invite on file (${assignmentActivity.inviteSendCount} sends)`
          : 'Prior invite on file',
      hasSubmission: Boolean(assignmentActivity.submittedAt || assignmentActivity.signedAt),
    };
    applyMemberSelection(memberId, { restart: true, prior });
    setStartOverConfirmOpen(false);
    void loadCaspioFieldPreview(memberId, member);
    if (firestore) {
      void setDoc(
        doc(firestore, 'alft_assignments', memberId),
        {
          ispWorkflowActivityLog: arrayUnion(
            buildIspWorkflowActivityEntry({
              event: 'workflow_restart_for_resend',
              byName: clean(user?.displayName) || null,
              byEmail: clean(user?.email) || null,
              recipientEmail: assignmentActivity.invitedTo || socialWorkerEmail || null,
              details: assignmentActivity.invitedAt
                ? `Prior invite retained (first sent ${assignmentActivity.invitedAt}).`
                : 'Prior invite history retained.',
            })
          ),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {
        // best-effort audit trail
      });
    }
    toast({
      title: 'Starting over for re-send',
      description:
        'Prior invite history stays at the top and in the activity log. Complete steps 1–8 again, then send a new invite.',
      className: 'bg-amber-100 text-amber-950 border-amber-200',
    });
  }, [
    applyMemberSelection,
    assignmentActivity.inviteSendCount,
    assignmentActivity.invitedAt,
    assignmentActivity.invitedTo,
    assignmentActivity.signedAt,
    assignmentActivity.submittedAt,
    firestore,
    loadCaspioFieldPreview,
    selectedClientId,
    selectedMember,
    socialWorkerEmail,
    toast,
    user?.displayName,
    user?.email,
  ]);

  const remapIspClientId = useCallback(async () => {
    const fromId = clean(remapFromClientId2);
    const toId = clean(remapToClientId2);
    if (!fromId || !toId) {
      toast({
        variant: 'destructive',
        title: 'Client_ID2 required',
        description: 'Enter both the old and new Caspio Client_ID2 values.',
      });
      return;
    }
    if (fromId === toId) {
      toast({ variant: 'destructive', title: 'IDs must differ' });
      return;
    }
    const confirmed = window.confirm(
      `Move ISP / ALFT data from Client_ID2 ${fromId} → ${toId}?\n\nThis updates Firestore ISP assignment + intakes and removes the stale cache row for ${fromId}.`
    );
    if (!confirmed) return;

    setIsRemappingClientId(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Sign in again to remap Client_ID2.');
      const response = await fetch('/api/alft/assignment/remap-client-id', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fromClientId2: fromId,
          toClientId2: toId,
          deleteStaleCache: true,
        }),
      });
      const data = await response.json().catch(() => ({} as any));
      if (!response.ok || !data?.success) {
        throw new Error(String(data?.error || `HTTP ${response.status}`));
      }
      toast({
        title: 'ISP remapped',
        description: String(data?.message || `Moved ${fromId} → ${toId}`),
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      setSelectedClientId(toId);
      setMembers((prev) => prev.filter((m) => clientIdOf(m) !== fromId));
      await fetchMembers({ clientId2: toId, source: 'cache', skipStaleCheck: true });
      await loadCaspioFieldPreview(toId, null, { preferLive: true });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Remap failed',
        description: String(error?.message || error),
      });
    } finally {
      setIsRemappingClientId(false);
    }
  }, [
    fetchMembers,
    getIdToken,
    loadCaspioFieldPreview,
    remapFromClientId2,
    remapToClientId2,
    toast,
  ]);

  const cancelSocialWorkerInvite = useCallback(async () => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    if (assignmentActivity.submittedAt || assignmentActivity.signedAt) {
      toast({
        variant: 'destructive',
        title: 'Cannot cancel after SW submit',
        description:
          'This ISP already has an SW submission. Use ISP Tracker to return for edits or delete & start over.',
      });
      return;
    }
    setCancellingSwInvite(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Sign in again to cancel this request.');
      const response = await fetch('/api/alft/assignment/cancel-sw-invite', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          memberId,
          reason: clean(cancelInviteReason) || undefined,
          notifySw: cancelInviteNotifySw,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || 'Cancel failed'));
      }
      setAssignmentActivity({});
      setPriorInviteBanner(null);
      setRestartFromBeginning(false);
      setCancelInviteConfirmOpen(false);
      setCancelInviteReason('');
      setCancelInviteNotifySw(true);
      toast({
        title: 'ISP request cancelled',
        description:
          String(body?.message || '') ||
          'Social worker will no longer see this member in their portal. You can send a new invite later.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not cancel ISP request',
        description: String(error?.message || error),
      });
    } finally {
      setCancellingSwInvite(false);
    }
  }, [
    assignmentActivity.signedAt,
    assignmentActivity.submittedAt,
    cancelInviteNotifySw,
    cancelInviteReason,
    getIdToken,
    selectedClientId,
    selectedMember,
    toast,
  ]);

  const requestSelectMember = useCallback(
    async (member: KaiserMember) => {
      const memberId = clientIdOf(member);
      if (!memberId || !firestore) {
        setSelectedClientId(memberId);
        return;
      }
      if (memberId === clean(selectedClientId) || memberId === acknowledgedPriorMemberRef.current) {
        setSelectedClientId(memberId);
        return;
      }
      setCheckingPriorInvite(true);
      try {
        const assignmentSnap = await getDoc(doc(firestore, 'alft_assignments', memberId));
        const assignment = assignmentSnap.exists() ? (assignmentSnap.data() as Record<string, unknown>) : null;
        const prior = detectPriorSwInvite(assignment);
        if (!prior) {
          applyMemberSelection(memberId, { restart: false, prior: null });
          return;
        }
        setPriorInvitePrompt({
          memberId,
          memberName: toName(member),
          ...prior,
        });
      } catch {
        applyMemberSelection(memberId, { restart: false, prior: null });
      } finally {
        setCheckingPriorInvite(false);
      }
    },
    [applyMemberSelection, firestore, selectedClientId]
  );

  const selectedMemberId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);

  useEffect(() => {
    const memberChanged = previousSelectedMemberIdRef.current !== selectedMemberId;
    previousSelectedMemberIdRef.current = selectedMemberId;

    if (!selectedMemberId) {
      setResolvedPreview({});
      setPreviewMemberId('');
      setPreviewError('');
      setSocialWorkerName('');
      setSocialWorkerEmail('');
      setSocialWorkerSwId('');
      setSocialWorkerCounty('');
      setMemberCounty('');
      setSwPortalActive(null);
      setConfirmedSw(false);
      setConfirmedFirstReviewer(false);
      setConfirmedRn(false);
      setAssessmentPurpose('');
      setConfirmedPurpose(false);
      setVisitLocationSource('');
      setAskCaregiverOnArrival(false);
      setOverrideIspContactPhone(false);
      setCaspioSourcePreview({});
      setConfirmedIspLocation(false);
      setConfirmedClinicalUploads(false);
      setSwPortalSupportFiles([]);
      setApplicationClinicalFiles([]);
      setApplicationClinicalSourceLabel('');
      setClinicalUploadLabel('');
      setClinicalUploadFiles([]);
      setFormPreviewVerified(false);
      setPriorInviteBanner(null);
      setRestartFromBeginning(false);
      acknowledgedPriorMemberRef.current = '';
      setAssignmentActivity({});
      setRoutingAutosaveLabel('');
      lastAutosavedRoutingKey.current = '';
      setSentToIlsManual(false);
      setSentToIlsDate('');
      setSentToIlsSource('');
      setActiveIntake(null);
      setShowForm(false);
      setCaspioFilledIds([]);
      return;
    }

    // Only reset routing confirms when the selected member actually changes —
    // not when loadCaspioFieldPreview identity changes (e.g. after purpose pick).
    if (memberChanged) {
      setShowForm(false);
      setCaspioFilledIds([]);
      setConfirmedSw(false);
      setConfirmedFirstReviewer(false);
      setConfirmedRn(false);
      setAssessorType('msw');
      setAssessmentPurpose('');
      setConfirmedPurpose(false);
      setVisitLocationSource('');
      setAskCaregiverOnArrival(false);
      setOverrideIspContactPhone(false);
      setCaspioSourcePreview({});
      setConfirmedIspLocation(false);
      setConfirmedClinicalUploads(false);
      setSwPortalSupportFiles([]);
      setApplicationClinicalFiles([]);
      setApplicationClinicalSourceLabel('');
      setClinicalUploadLabel('');
      setClinicalUploadFiles([]);
      setFormPreviewVerified(false);
      setSocialWorkerCounty('');
      setMemberCounty('');
      setRoutingAutosaveLabel('');
      lastAutosavedRoutingKey.current = '';
      void loadCaspioFieldPreview(selectedMemberId, selectedMember, {
        preferLive: true,
        assessorTypeOverride: 'msw',
      });
      void refreshAssignmentActivity(selectedMemberId);
    }
    // selectedMember object identity changes often; key off member id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMemberId, loadCaspioFieldPreview]);

  return {
    verifySwPortalAccess,
    applyMemberSelection,
    beginStartOverForResend,
    remapIspClientId,
    cancelSocialWorkerInvite,
    requestSelectMember,
    selectedMemberId,
  };
}
