import type { IspState } from './use-isp-state';
import type { useIspDerived } from './use-isp-derived';
import type { useIspDataLoaders } from './use-isp-data-loaders';
import type { useIspMemberSelection } from './use-isp-member-selection';
import type { useIspPrefillRouting } from './use-isp-prefill-routing';
import { AGENCY_NAME, AnswerMap, clean, clientIdOf, toMmDdYyyy, toName } from './components/isp-workflow-helpers';
import { getRcfeLocationSnapshot } from '@/lib/isp-visit-location';
import { resolveIspContact2 } from '@/lib/isp-contact-2';
import { kaiserRnVisitCompleteToast } from '@/lib/kaiser-rn-visit-complete-toast';
import { resolveEffectiveRnRecommendedTier } from '@/lib/alft-tier-recommendation';
import { sanitizeRelationshipLabel } from '@/lib/sanitize-relationship-label';
import { scrollAdminPageToTop } from '@/components/ui/back-to-top';
import { useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';

export function useIspReviewActions({ state, derived, loaders, selection, prefillRouting, toast }: { state: IspState; derived: ReturnType<typeof useIspDerived>; loaders: ReturnType<typeof useIspDataLoaders>; selection: ReturnType<typeof useIspMemberSelection>; prefillRouting: ReturnType<typeof useIspPrefillRouting>; toast: ReturnType<typeof useToast>['toast'] }) {
  const { selectedClientId, socialWorkerEmail, socialWorkerSwId, setIsSendingInvite, answers, resolvedPreview, invitePreviewBody, caspioSourcePreview, socialWorkerName, assessorType, assessmentPurpose, visitLocationSource, askCaregiverOnArrival, assignmentActivity, setAnswers, setInvitePreviewOpen, activeIntake, setBusyAction, medListAttachment, formerSwImportMode, completedPdfImportDone, completedPdfFileName, setConfirmEdits, confirmEdits, rejectReason, setRejectReason, setResendRnNote, setResendRnDialogOpen, resendRnNote, setConfirmResendRnSendOpen, setLastDownloadName, setLastDownloadedAt, setIspDownloadConfirm, ispDownloadConfirm } = state;
  const { selectedMember, canSendSwInvite, getIdToken, refreshAssignmentActivity, firstReviewer, isOverrideYes, applyMswAdminOverrideToAnswers, assignedRn, swAlreadySigned, adminOverrideMsw, importedCompletedIsp, rnAlreadySigned, adminOverrideRn } = derived;
  const { loadIntakeById, loadDownloadLogs } = loaders;
  const { verifySwPortalAccess } = selection;
  const { persistWorkflowRouting, saveWorkflowRouting } = prefillRouting;

  const sendSocialWorkerInvite = async (opts?: { customEmailBody?: string }) => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    if (!canSendSwInvite) {
      toast({
        variant: 'destructive',
        title: 'Complete steps 1–8 first',
        description:
          'Confirm SW, first review staff, RN, purpose, ISP location, clinical uploads, prefill the form, and verify the preview.',
      });
      return;
    }
    if (!socialWorkerEmail) {
      toast({
        variant: 'destructive',
        title: 'Social worker email required',
      });
      return;
    }
    const portalOk = await verifySwPortalAccess(socialWorkerEmail, socialWorkerSwId);
    if (!portalOk) {
      toast({
        variant: 'destructive',
        title: 'SW portal access required',
        description: `Turn on Portal access for ${clean(socialWorkerEmail) || 'this social worker'} in Admin → SW User Management before sending the invite.`,
      });
      return;
    }

    setIsSendingInvite(true);
    try {
      const routed = await persistWorkflowRouting({ quiet: true });
      if (!routed) return;

      const idToken = await getIdToken();
      const pick = (key: string, fallback = '') =>
        clean(answers[key]) || clean(resolvedPreview[key]) || fallback;
      const memberName =
        pick('p1_member_name') || (member ? toName(member) : '') || 'Member';
      const ispContact2 = resolveIspContact2(pick, caspioSourcePreview);
      const customEmailBody = clean(opts?.customEmailBody || invitePreviewBody);
      const res = await fetch('/api/alft/workflow/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          customEmailBody: customEmailBody || undefined,
          member: {
            id: memberId,
            memberName,
            memberFirstName: pick('p1_first_name'),
            memberLastName: pick('p1_last_name'),
            memberMrn: pick('p1_mrn', member ? clean(member.memberMrn) : ''),
            birthDate: pick('p1_dob'),
            memberSex: pick('p1_sex'),
            memberPrimaryLanguage: pick('p1_primary_language'),
            memberPhone: pick('p1_phone'),
            ispCurrentAddressStreet: pick('p2_current_street'),
            ispCurrentAddressCity: pick('p2_current_city'),
            ispCurrentAddressState: pick('p2_current_state', 'CA'),
            ispCurrentAddressZip: pick('p2_current_zip'),
            currentLocationType: pick('p2_current_type'),
            currentLocationTypeOther: pick('p2_current_type_other'),
            assessmentSite: pick('p2_assessment_site'),
            homeAddressStreet: pick('p2_home_street'),
            homeAddressCity: pick('p2_home_city'),
            homeAddressState: pick('p2_home_state', 'CA'),
            homeAddressZip: pick('p2_home_zip'),
            ispFacilityName: pick('p2_facility_name'),
            ispCurrentLocation: pick('p2_facility_name'),
            ispContactPhone:
              pick('isp_contact_phone') ||
              clean(caspioSourcePreview?.ISP_Contact_Phone) ||
              getRcfeLocationSnapshot(caspioSourcePreview || {}).phone ||
              '',
            ispContactName:
              pick('isp_contact_name') ||
              [pick('isp_contact_first'), pick('isp_contact_last')].filter(Boolean).join(' ').trim() ||
              pick('p1_other_responder_name'),
            ispContactRelationship: sanitizeRelationshipLabel(
              pick('isp_contact_relationship') || pick('p1_other_responder_relationship')
            ),
            ispContactEmail: pick('isp_contact_email') || clean(caspioSourcePreview?.ISP_Contact_Email) || '',
            ispContact2First: ispContact2.first,
            ispContact2Last: ispContact2.last,
            ispContact2Relationship: ispContact2.relationship,
            ispContact2Phone: ispContact2.phone,
            ispContact2Email: ispContact2.email,
            ispContactConfirmDate: pick('isp_contact_confirm_date'),
            otherResponder: pick('p1_other_responder', 'no'),
            otherResponderName: pick('p1_other_responder_name'),
            otherResponderRelationship: pick('p1_other_responder_relationship'),
            socialWorkerAssigned: socialWorkerName || pick('p1_assessor_name'),
            assignedSwEmail: socialWorkerEmail,
            assessorRole: assessorType,
            prefillSourceMode: 'caspio_selected_fields',
            prefillPurpose: assessmentPurpose || undefined,
            visitLocationSource: visitLocationSource || undefined,
            askCaregiverOnArrival: askCaregiverOnArrival || undefined,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || `Invite failed (HTTP ${res.status})`));
      }

      const inviteDateYmd = (() => {
        const fromActivity = assignmentActivity.invitedAt
          ? toMmDdYyyy(assignmentActivity.invitedAt)
          : '';
        if (fromActivity) return fromActivity;
        return toMmDdYyyy(new Date().toISOString().slice(0, 10));
      })();
      setAnswers((prev) => ({ ...prev, p1_referral_date: inviteDateYmd }));

      await refreshAssignmentActivity(memberId);
      setInvitePreviewOpen(false);
      const noteOk = Boolean((data as any)?.caspioNoteSync?.success);
      toast({
        title: assessorType === 'rn' ? 'RN invite sent' : 'Social worker invite sent',
        description: noteOk
          ? `${socialWorkerName || (assessorType === 'rn' ? 'RN' : 'Social worker')} (${socialWorkerEmail}) can open the portal. Caspio client note was added.`
          : `${socialWorkerName || (assessorType === 'rn' ? 'RN' : 'Social worker')} (${socialWorkerEmail}) can open the portal. Caspio client note did not save — check Caspio credentials / Client_ID2 ${memberId}.`,
        className: noteOk
          ? 'bg-green-100 text-green-900 border-green-200'
          : 'bg-amber-100 text-amber-950 border-amber-300',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: assessorType === 'rn' ? 'Could not send RN invite' : 'Could not send SW invite',
        description: String(error?.message || error),
      });
    } finally {
      setIsSendingInvite(false);
    }
  };

  const saveFormEdits = async (opts?: {
    quiet?: boolean;
    preserveBusy?: boolean;
    exactPacketAnswers?: AnswerMap;
  }) => {
    if (!activeIntake?.id) {
      toast({ variant: 'destructive', title: 'No active intake', description: 'Wait for SW submit, or open an existing intake.' });
      return false;
    }
    if (!opts?.preserveBusy) setBusyAction('save');
    try {
      const packetAnswers = opts?.exactPacketAnswers || answers;
      const idToken = await getIdToken();
      const res = await fetch('/api/alft/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: activeIntake.id,
          exactPacketAnswers: packetAnswers,
          transitionSummary: clean(packetAnswers.p13_commentary_section) || 'Staff edits from ISP Workflow.',
          requestedActions: 'Continue ISP workflow review.',
          medListAttachment: medListAttachment || null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.success === false) throw new Error(String(body?.error || 'Save failed'));
      if (!opts?.quiet) {
        toast({ title: 'Form saved', className: 'bg-green-100 text-green-900 border-green-200' });
      }
      await loadIntakeById(activeIntake.id);
      return true;
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Save failed', description: String(error?.message || error) });
      return false;
    } finally {
      if (!opts?.preserveBusy) setBusyAction('');
    }
  };

  const createIntakeFromForm = async () => {
    if (activeIntake?.id) {
      toast({ title: 'Intake already linked', description: 'Use Save Form Edits and the review actions below.' });
      return;
    }
    const memberId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
    if (!memberId && !clean(answers.p1_member_name)) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    if (!firstReviewer) {
      toast({ variant: 'destructive', title: 'Choose first-review staff before creating the intake' });
      return;
    }
    setBusyAction('create-intake');
    try {
      await persistWorkflowRouting({ quiet: true }).catch(() => false);
      const idToken = await getIdToken();
      let packetAnswers = answers;
      if (
        (formerSwImportMode || completedPdfImportDone) &&
        !isOverrideYes(answers?.p14_admin_override_msw)
      ) {
        packetAnswers = applyMswAdminOverrideToAnswers(answers);
        setAnswers(packetAnswers);
      }
      const res = await fetch('/api/alft/intake/create-from-admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          idToken,
          exactPacketAnswers: packetAnswers,
          medListAttachment: medListAttachment || null,
          sourceLabel: completedPdfFileName
            ? `Completed PDF import: ${completedPdfFileName}`
            : formerSwImportMode
              ? 'Departed SW / completed ISP import'
              : 'ISP Workflow admin form',
          formerSwImportMode: Boolean(formerSwImportMode),
          departedSwCompletedIsp: Boolean(formerSwImportMode),
          member: {
            id: memberId,
            name: selectedMember ? toName(selectedMember) : clean(answers.p1_member_name),
            firstName: selectedMember ? clean(selectedMember.memberFirstName) : '',
            lastName: selectedMember ? clean(selectedMember.memberLastName) : '',
            medicalRecordNumber: selectedMember
              ? clean(selectedMember.memberMrn)
              : clean(answers.p1_mrn),
            healthPlan: 'Kaiser',
            prefillPurpose: assessmentPurpose || undefined,
          },
          firstReviewer: {
            uid: firstReviewer.uid,
            name: firstReviewer.label,
            email: firstReviewer.email,
          },
          assignedRn: {
            uid: assignedRn?.uid,
            name: assignedRn?.label || 'Leslie',
            email: assignedRn?.email || 'leslie@carehomefinders.com',
          },
          socialWorker: {
            name: socialWorkerName || clean(answers.p1_assessor_name) || undefined,
            email: socialWorkerEmail || undefined,
          },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) throw new Error(String(body?.error || 'Could not create intake'));
      toast({
        title: 'ISP intake created',
        description: body?.rnOverride
          ? 'MSW/RN admin overrides applied — use Final Review / Download below.'
          : body?.mswOverride
            ? 'MSW override applied — Approve → Send to RN when ready.'
            : 'Use the review actions below to continue.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      await loadIntakeById(String(body.intakeId));
      setConfirmEdits(false);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Create intake failed',
        description: String(error?.message || error),
      });
    } finally {
      setBusyAction('');
    }
  };

  const requestChanges = async () => {
    if (!activeIntake?.id) return;
    if (!confirmEdits) {
      toast({
        variant: 'destructive',
        title: 'Confirm edits required',
        description: 'Check “I confirm these edits” before returning to SW.',
      });
      return;
    }
    if (!clean(rejectReason)) {
      toast({ variant: 'destructive', title: 'Add a change request reason' });
      return;
    }
    setBusyAction('reject');
    try {
      const saved = await saveFormEdits({ preserveBusy: true });
      if (!saved) return;
      setBusyAction('reject');
      const idToken = await getIdToken();
      const res = await fetch('/api/alft/workflow/reject-to-sw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, intakeId: activeIntake.id, reason: rejectReason }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) throw new Error(String(body?.error || 'Return to SW failed'));
      setRejectReason('');
      setConfirmEdits(false);
      toast({
        title: 'Returned to social worker',
        description: 'SW was emailed to make changes, re-sign, and re-submit.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      await loadIntakeById(activeIntake.id);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Request changes failed', description: String(error?.message || error) });
    } finally {
      setBusyAction('');
    }
  };

  const acceptAndSendForSignature = async () => {
    if (!activeIntake?.id) return;
    if (!confirmEdits) {
      toast({
        variant: 'destructive',
        title: 'Confirm edits required',
        description: 'Check “I confirm these edits” before submitting to the next step.',
      });
      return;
    }
    if (!firstReviewer) {
      toast({ variant: 'destructive', title: 'Choose first-review staff before accepting' });
      return;
    }
    if (!assignedRn?.email) {
      toast({ variant: 'destructive', title: 'Choose an RN before approving' });
      return;
    }
    setBusyAction('accept');
    try {
      await saveWorkflowRouting();
      // Imported completed ISP / MSW override: keep SW signature and go straight to RN.
      const skipMsw =
        swAlreadySigned ||
        adminOverrideMsw ||
        importedCompletedIsp ||
        isOverrideYes(answers?.p14_admin_override_msw);
      let packetForSave = answers;
      if (skipMsw && !isOverrideYes(answers?.p14_admin_override_msw)) {
        packetForSave = applyMswAdminOverrideToAnswers(answers);
        setAnswers(packetForSave);
      }
      const saved = await saveFormEdits({
        quiet: true,
        preserveBusy: true,
        exactPacketAnswers: packetForSave,
      });
      if (!saved) return;
      const idToken = await getIdToken();
      const res = await fetch('/api/alft/signatures/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: activeIntake.id,
          overrideRnEmail: assignedRn.email,
          overrideRnName: assignedRn.label,
          deferRnEmail: !skipMsw,
          skipMswSignature: skipMsw,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) throw new Error(String(body?.error || 'Signature request failed'));
      toast({
        title: skipMsw ? 'Approved — sent to RN' : 'Sent to social worker for signature',
        description: skipMsw
          ? `${assignedRn.label} (${assignedRn.email}) was notified. SW signature was kept (submit or admin override).`
          : `After SW signs, ${assignedRn.label} (${assignedRn.email}) will be emailed for RN review.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      setConfirmEdits(false);
      await loadIntakeById(activeIntake.id);
      scrollAdminPageToTop();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Accept failed', description: String(error?.message || error) });
    } finally {
      setBusyAction('');
    }
  };

  const openResendRnDialog = () => {
    if (!activeIntake?.id) return;
    if (!confirmEdits) {
      toast({
        variant: 'destructive',
        title: 'Confirm edits required',
        description: 'Check “I confirm these edits” before resending to RN.',
      });
      return;
    }
    if (!assignedRn?.email && !clean(activeIntake?.alftRnEmail)) {
      toast({ variant: 'destructive', title: 'Choose an RN before resending' });
      return;
    }
    setResendRnNote('');
    setResendRnDialogOpen(true);
  };

  const executeResendToRnForNewSignature = async () => {
    if (!activeIntake?.id) return;
    const note = clean(resendRnNote);
    if (!note) {
      toast({
        variant: 'destructive',
        title: 'Resend note required',
        description: 'Explain why you are requesting a new RN signature.',
      });
      return;
    }
    const rnEmail = clean(assignedRn?.email) || clean(activeIntake?.alftRnEmail);
    const rnName = clean(assignedRn?.label) || clean(activeIntake?.alftRnName) || 'RN';
    if (!rnEmail) {
      toast({ variant: 'destructive', title: 'Choose an RN before resending' });
      return;
    }
    setConfirmResendRnSendOpen(false);
    setResendRnDialogOpen(false);
    setBusyAction('resend-rn');
    try {
      await saveWorkflowRouting();
      const skipMsw =
        swAlreadySigned ||
        adminOverrideMsw ||
        importedCompletedIsp ||
        isOverrideYes(answers?.p14_admin_override_msw);
      let packetForSave = answers;
      if (skipMsw && !isOverrideYes(answers?.p14_admin_override_msw)) {
        packetForSave = applyMswAdminOverrideToAnswers(answers);
        setAnswers(packetForSave);
      }
      // Drop local RN signature fields so the editor matches the cleared server state.
      packetForSave = {
        ...packetForSave,
        p14_rn_signed_at: '',
        p14_rn_print_name: '',
        p14_admin_override_rn: '',
        p14_rn_electronic_notice: '',
      };
      setAnswers(packetForSave);
      const saved = await saveFormEdits({
        quiet: true,
        preserveBusy: true,
        exactPacketAnswers: packetForSave,
      });
      if (!saved) return;
      const idToken = await getIdToken();
      const res = await fetch('/api/alft/signatures/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: activeIntake.id,
          overrideRnEmail: rnEmail,
          overrideRnName: rnName,
          deferRnEmail: false,
          skipMswSignature: true,
          isResend: true,
          resendNote: note,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) throw new Error(String(body?.error || 'Resend to RN failed'));
      toast({
        title: rnAlreadySigned ? 'New RN signature requested' : 'Re-sent to RN',
        description: rnAlreadySigned
          ? `Prior RN signature cleared. ${rnName} (${rnEmail}) was emailed a new signature link.`
          : `${rnName} (${rnEmail}) was re-notified with your note.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      setResendRnNote('');
      setConfirmEdits(false);
      await loadIntakeById(activeIntake.id);
      scrollAdminPageToTop();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Resend to RN failed',
        description: String(error?.message || error),
      });
    } finally {
      setBusyAction('');
    }
  };

  const completeFinalReview = async () => {
    if (!activeIntake?.id) return;
    if (!confirmEdits) {
      toast({
        variant: 'destructive',
        title: 'Confirm edits required',
        description: 'Check “I confirm these edits” before completing final review.',
      });
      return;
    }
    const resolved = resolveEffectiveRnRecommendedTier({
      ...activeIntake,
      alftForm: { ...(activeIntake as any)?.alftForm, exactPacketAnswers: answers },
    });
    const rnTier = clean(resolved.tier) || clean(answers?.p14_rn_recommended_tier);
    if (!/^[1-5]$/.test(rnTier)) {
      toast({
        variant: 'destructive',
        title: 'RN recommended tier required',
        description: adminOverrideRn
          ? 'With RN override, select Tier 1–5 or ensure the SW recommended a tier, then Save Form Edits.'
          : 'Select Tier 1–5 in the RN signature section, then Save Form Edits before final review.',
      });
      return;
    }
    setBusyAction('final');
    try {
      const saved = await saveFormEdits({ quiet: true, preserveBusy: true });
      if (!saved) return;
      const idToken = await getIdToken();
      const res = await fetch('/api/alft/workflow/final-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: activeIntake.id,
          rnTierAdminReviewed: true,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) throw new Error(String(body?.error || 'Final review failed'));
      toast({
        title: 'Final review complete',
        description: `Admin approved tier ${rnTier}. You can download and archive the signed packet below.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      const kaiserToast = kaiserRnVisitCompleteToast(body?.kaiserRnVisitComplete);
      if (kaiserToast) toast(kaiserToast);
      setConfirmEdits(false);
      await loadIntakeById(activeIntake.id);
      scrollAdminPageToTop();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Final review failed', description: String(error?.message || error) });
    } finally {
      setBusyAction('');
    }
  };

  const downloadAlftPacketSilent = useCallback(
    async (
      intakeId: string,
      opts?: {
        archivedAtIso?: string;
        answers?: Record<string, string | string[]>;
      }
    ) => {
    const tokenKey = `alft-silent-dl-token:${intakeId}`;
    const answersKey = `alft-silent-dl-answers:${intakeId}:${Date.now()}`;
    const stableAnswersKey = `alft-live-answers:${intakeId}`;
    const liveAnswersPayload =
      opts?.answers && typeof opts.answers === 'object'
        ? { ...opts.answers, p1_agency: AGENCY_NAME }
        : null;
    try {
      const idToken = await getIdToken();
      if (idToken) {
        window.sessionStorage.setItem(tokenKey, idToken);
      }
    } catch {
      // iframe may still pick up auth.currentUser
    }
    if (liveAnswersPayload) {
      try {
        const serialized = JSON.stringify(liveAnswersPayload);
        window.sessionStorage.setItem(answersKey, serialized);
        window.localStorage.setItem(answersKey, serialized);
        window.sessionStorage.setItem(stableAnswersKey, serialized);
        window.localStorage.setItem(stableAnswersKey, serialized);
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
        if (!logId) return;
        const idToken = await getIdToken();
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
          reject(new Error('Download timed out after 90 seconds. Please try again.'))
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
  }, [getIdToken]);

  const downloadAndLog = async (opts?: { archivedAtIso?: string }) => {
    if (!activeIntake?.id) return;
    setBusyAction('download');
    try {
      // Persist latest form answers before building the packet (stay on this page).
      const saved = await saveFormEdits({ quiet: true, preserveBusy: true });
      if (!saved) return;
      setBusyAction('download');
      const versionAtIso = String(opts?.archivedAtIso || '').trim() || new Date().toISOString();
      const result = await downloadAlftPacketSilent(activeIntake.id, {
        archivedAtIso: versionAtIso,
        answers: { ...answers, p1_agency: AGENCY_NAME },
      });
      const fileName = result.downloadName.endsWith('.pdf')
        ? result.downloadName
        : `${result.downloadName}.pdf`;
      setLastDownloadName(fileName);
      setLastDownloadedAt(result.downloadedAtIso);
      toast({
        title: 'Downloaded and archived',
        description: `${fileName} saved on ISP Download Archive. File should appear in your downloads folder.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      await loadDownloadLogs({
        intakeId: activeIntake.id,
        memberId: selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId) || undefined,
      });
      await loadIntakeById(activeIntake.id);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Download failed', description: String(error?.message || error) });
    } finally {
      setBusyAction('');
    }
  };

  const requestIspDownloadConfirm = () => {
    const versionAtIso = new Date().toISOString();
    const d = new Date(versionAtIso);
    const versionLabel = Number.isNaN(d.getTime())
      ? versionAtIso
      : d.toLocaleString([], {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
    setIspDownloadConfirm({ versionAtIso, versionLabel });
  };

  const confirmIspDownload = async () => {
    const pending = ispDownloadConfirm;
    if (!pending) return;
    setIspDownloadConfirm(null);
    await downloadAndLog({ archivedAtIso: pending.versionAtIso });
  };

  const redownloadLog = async (logId: string) => {
    try {
      const idToken = await getIdToken();
      const res = await fetch(`/api/alft/download-log?logId=${encodeURIComponent(logId)}&format=file`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(String(body?.error || 'Re-download failed'));
      }
      const blob = await res.blob();
      // Archived name from the server: "ISP, <Member>, <MRN>, <MM-DD-YYYY h-mm AM/PM>".
      const disposition = String(res.headers.get('Content-Disposition') || '');
      const dispositionName = /filename="?([^";]+)"?/i.exec(disposition)?.[1]?.trim() || '';
      const archivedName = String(res.headers.get('X-Download-Name') || '').trim() || dispositionName.replace(/\.pdf$/i, '');
      const fileName = `${archivedName || 'ISP'}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Re-download failed', description: String(error?.message || error) });
    }
  };

  return {
    sendSocialWorkerInvite,
    saveFormEdits,
    createIntakeFromForm,
    requestChanges,
    acceptAndSendForSignature,
    openResendRnDialog,
    executeResendToRnForNewSignature,
    completeFinalReview,
    downloadAlftPacketSilent,
    downloadAndLog,
    requestIspDownloadConfirm,
    confirmIspDownload,
    redownloadLog,
  };
}
