import type { IspState } from './use-isp-state';
import type { useIspDerived } from './use-isp-derived';
import type { useIspDataLoaders } from './use-isp-data-loaders';
import type { useIspMemberSelection } from './use-isp-member-selection';
import { AGENCY_NAME, AnswerMap, CASPIO_REFRESHABLE_FIELD_IDS, buildBlankAnswers, clean, clientIdOf, isUsableSwEmail, renderPdfPagesToBlobs, swFirstNameOf, toMmDdYyyy, toName } from './components/isp-workflow-helpers';
import { type AlftParsedAnswerMap, listAlftAuthoritativeFieldIdsForPdfPages, mergeAlftParsedAnswers, refineAlftTherapiesServicesAnswers } from '@/lib/alft/parse-alft-completed-pdf';
import { ISP_ALFT_LOCKED_FIELD_IDS, applyAlftPlanIdFromMrn, applyIspAlftLockedFieldDefaults, isIspAlftLockedField } from '@/lib/isp-alft-field-rules';
import { SW_LOGIN_URL, SW_PORTAL_INVOICES_URL, SW_TIER_DEFINITIONS_URL } from '@/lib/app-urls';
import { swTierWordingInviteText } from '@/lib/alft-tier-wording-guide';
import { ALFT_COMMENTARY_IMPORTANCE_EMAIL_TEXT, ALFT_INFORMANT_EMAIL_TEXT } from '@/lib/alft-tier-recommendation';
import { swIspInvoiceInviteText } from '@/lib/sw-isp-invoice';
import { arrayUnion, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { buildIspWorkflowActivityEntry } from '@/lib/isp-workflow-activity';
import { buildSwAssignmentHistoryEntry, swEmailsDiffer } from '@/lib/sw-assignment-history';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import { friendlyCaspioError } from '@/lib/caspio-error-message';
import { formatAlftSexValue, normalizeAlftAnswersCapitalization } from '@/lib/alft-proper-case';
import { formatIspContact2PlainLines, resolveIspContact2 } from '@/lib/isp-contact-2';
import { formatIspContactBlockForSwEmail, formatIspVisitTypeForSwEmail, getRcfeLocationSnapshot, normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';
import { isFirestoreWriteRateLimited, setDocWithBackoff } from '@/lib/firestore-batch-throttle';
import { sanitizeRelationshipLabel } from '@/lib/sanitize-relationship-label';
import { scrollAdminPageToTop } from '@/components/ui/back-to-top';
import { useCallback, useEffect } from 'react';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';

export function useIspPrefillRouting({ state, derived, loaders, selection, toast, user, firestore }: { state: IspState; derived: ReturnType<typeof useIspDerived>; loaders: ReturnType<typeof useIspDataLoaders>; selection: ReturnType<typeof useIspMemberSelection>; toast: ReturnType<typeof useToast>['toast']; user: ReturnType<typeof useUser>['user']; firestore: ReturnType<typeof useFirestore> }) {
  const { completedPdfImportDone, selectedClientId, confirmedSw, confirmedFirstReviewer, confirmedRn, confirmedPurpose, confirmedIspLocation, confirmedClinicalUploads, assessmentPurpose, assessorType, visitLocationSource, setIsPrefilling, setFormPreviewVerified, setPrefillDataSource, setCaspioSourcePreview, assignmentActivity, socialWorkerName, socialWorkerEmail, setResolvedPreview, setAnswers, setCaspioFilledIds, setSocialWorkerName, setSocialWorkerEmail, setShowForm, setSelectedClientId, showForm, setIsRefreshingCaspioFields, setIsParsingCompletedPdf, setCompletedPdfParseProgress, setCompletedPdfFileName, activeIntake, setCompletedPdfImportDone, routingPersistInFlightRef, setRoutingAutosaveLabel, routingWriteCooldownUntilRef, answers, memberCounty, socialWorkerCounty, formerSwImportMode, askCaregiverOnArrival, lastAutosavedRoutingKey, firstReviewerUid, rnUid, setSavingRouting, ilsVerifierStaffOptions, sentToIlsVerifierUid, sentToIlsDate, setSentToIlsSaving, setSentToIlsManual, setSentToIlsDate, setSentToIlsSource, setSentToIlsVerifierUid, setSentToIlsVerifiedByName, setSentToIlsVerifiedByEmail, setSentToIlsVerifiedAtIso, resolvedPreview, caspioSourcePreview, setDifferentSwInviteWarn, setInvitePreviewBody, setInvitePreviewOpen } = state;
  const { selectedMember, hasPreviewForSelection, missingRequiredLabels, getIdToken, applyVisitLocationToPreview, applyMswAdminOverrideToAnswers, firstReviewer, assignedRn, canSendSwInvite } = derived;
  const { loadIntakeById } = loaders;
  const { selectedMemberId } = selection;

  const prefillIspForm = async () => {
    if (completedPdfImportDone) {
      toast({
        variant: 'destructive',
        title: 'Prefill locked',
        description:
          'A completed ALFT PDF was already imported for this member. Prefill is disabled so it does not erase parsed answers. Choose another member or Start over to use Caspio Prefill instead.',
      });
      return;
    }
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    if (!confirmedSw || !confirmedFirstReviewer || !confirmedRn || !confirmedPurpose || !confirmedIspLocation || !confirmedClinicalUploads || !assessmentPurpose) {
      toast({
        variant: 'destructive',
        title: 'Confirm routing first',
        description:
          assessorType === 'rn'
            ? 'Confirm RN assessor, first review staff, RN, purpose, ISP location, and member clinical uploads before prefilling.'
            : 'Confirm social worker, first review staff, RN, purpose, ISP location, and member clinical uploads before prefilling.',
      });
      return;
    }
    if ((assessmentPurpose === 'review' || assessmentPurpose === 'initial') && !visitLocationSource) {
      toast({
        variant: 'destructive',
        title: 'Choose visit location',
        description:
          assessmentPurpose === 'review'
            ? 'For reassessment, select whether the member is at an RCFE or at the ISP location.'
            : 'For an initial visit, select whether the member is already at an RCFE or at another ISP location.',
      });
      return;
    }
    if (!hasPreviewForSelection) {
      toast({
        variant: 'destructive',
        title: 'Caspio fields still loading',
        description: 'Wait for the green field check, then try again.',
      });
      return;
    }
    if (missingRequiredLabels.length > 0) {
      toast({
        variant: 'destructive',
        title: 'Missing required Caspio fields',
        description: `Please complete in Caspio: ${missingRequiredLabels.join(', ')}`,
      });
      return;
    }

    setIsPrefilling(true);
    setFormPreviewVerified(false);
    try {
      const idToken = await getIdToken();
      const response = await fetch('/api/alft/prefill/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          memberId,
          preferLive: true,
          ...(visitLocationSource ? { visitLocationSource } : {}),
          ...(assessmentPurpose ? { assessmentPurpose } : {}),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.ok) throw new Error(String(body?.error || 'Prefill failed'));
      const latestResolved = (body.resolved || {}) as Record<string, string>;
      const source = (body.source || {}) as Record<string, unknown>;
      setPrefillDataSource(clean(body.dataSource) || clean((source as any).__dataSource));
      setCaspioSourcePreview(source);
      const locationAdjusted = applyVisitLocationToPreview(
        latestResolved,
        source,
        visitLocationSource,
        assessmentPurpose
      );

      const next = buildBlankAnswers();
      const filledIds: string[] = [];
      const cleanedResolved: Record<string, string> = {};
      Object.entries(locationAdjusted).forEach(([key, value]) => {
        const cleaned = clean(value);
        if (!cleaned) return;
        cleanedResolved[key] = cleaned;
        if (!/^p\d+_/.test(key)) return;
        // Never prefill "besides client answering" — staff/SW answers on form.
        if (
          key === 'p1_other_responder' ||
          key === 'p1_other_responder_name' ||
          key === 'p1_other_responder_relationship'
        ) {
          return;
        }
        // Assessment date is when SW does the visit — leave blank for them to fill.
        if (key === 'p1_assessment_date') return;
        // ALWP agency defaults to N/A for ISP workflow (mailing address is prefilled from Caspio).
        if (isIspAlftLockedField(key) || key === 'p2_alwp_agency') {
          return;
        }
        next[key] =
          key === 'p1_dob' || key === 'p1_referral_date'
            ? toMmDdYyyy(cleaned)
            : key === 'p1_sex'
              ? formatAlftSexValue(cleaned)
              : cleaned;
        filledIds.push(key);
      });
      next.p1_agency = AGENCY_NAME;
      next.p1_purpose = assessmentPurpose;
      if (!normalizeIspAssessmentPurpose(next.p1_purpose)) {
        next.p1_purpose = '';
      }
      next.p1_other_responder = '';
      next.p1_other_responder_name = '';
      next.p1_other_responder_relationship = '';
      next.p1_assessment_date = '';
      // Assessor/CM Referral Date = date sent to SW (or today if invite not sent yet). MM-DD-YYYY.
      {
        const fromInvite = assignmentActivity.invitedAt
          ? toMmDdYyyy(assignmentActivity.invitedAt)
          : '';
        const todayYmd = toMmDdYyyy(new Date().toISOString().slice(0, 10));
        next.p1_referral_date = fromInvite || todayYmd;
      }
      next.p2_alwp_agency = 'N/A';
      // Editable ISP defaults — staff can change Yes/No on the form.
      next.p2_alwp_waitlist = 'no';
      next.p2_previous_unsuccessful_placements = 'no';
      const nextWithLocked = applyAlftPlanIdFromMrn(
        applyIspAlftLockedFieldDefaults(next),
        member ? clean(member.memberMrn) : ''
      );
      for (const lockedId of ISP_ALFT_LOCKED_FIELD_IDS) {
        if (!filledIds.includes(lockedId)) filledIds.push(lockedId);
      }
      if (!clean(nextWithLocked.p2_current_state)) nextWithLocked.p2_current_state = 'CA';
      if (clean(nextWithLocked.p1_dob)) nextWithLocked.p1_dob = toMmDdYyyy(nextWithLocked.p1_dob);
      if (clean(nextWithLocked.p1_sex)) nextWithLocked.p1_sex = formatAlftSexValue(nextWithLocked.p1_sex);
      if (clean(nextWithLocked.p1_referral_date)) {
        nextWithLocked.p1_referral_date = toMmDdYyyy(nextWithLocked.p1_referral_date);
      }
      if (!filledIds.includes('p1_purpose')) filledIds.push('p1_purpose');
      if (!filledIds.includes('p1_referral_date')) filledIds.push('p1_referral_date');
      if (clean(nextWithLocked.p1_plan_id) && !filledIds.includes('p1_plan_id')) {
        filledIds.push('p1_plan_id');
      }
      if (clean(nextWithLocked.p1_mrn) && !filledIds.includes('p1_mrn')) {
        filledIds.push('p1_mrn');
      }
      if (!clean(nextWithLocked.p1_member_name) && member) nextWithLocked.p1_member_name = toName(member);

      const swName =
        clean(nextWithLocked.p1_assessor_name) ||
        clean(source.Social_Worker_Assigned) ||
        socialWorkerName;
      const socialWorker = (body.socialWorker || {}) as { email?: string | null; name?: string | null };
      const swEmail =
        (isUsableSwEmail(socialWorker.email) && clean(socialWorker.email)) ||
        (isUsableSwEmail(source.SW_email) && clean(source.SW_email)) ||
        (isUsableSwEmail(source.SW_Email) && clean(source.SW_Email)) ||
        (isUsableSwEmail(source.Social_Worker_Email) && clean(source.Social_Worker_Email)) ||
        (isUsableSwEmail(socialWorkerEmail) ? socialWorkerEmail : '');

      setResolvedPreview(cleanedResolved);
      setAnswers(nextWithLocked);
      setCaspioFilledIds(filledIds);
      setSocialWorkerName(clean(socialWorker.name) || swName);
      setSocialWorkerEmail(swEmail);
      setShowForm(true);
      setSelectedClientId(memberId);

      toast({
        title: 'ISP form prefilled',
        description: `${filledIds.length} member fields applied (highlighted in green).`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Prefill ISP form failed', description: String(error?.message || error) });
    } finally {
      setIsPrefilling(false);
    }
  };

  /**
   * After a completed ALFT PDF import, pull fresh Caspio demographics/address/ISP location
   * onto the form without wiping clinical answers from the PDF.
   */
  const refreshCaspioFieldsOntoExistingIsp = async () => {
    const member = selectedMember;
    const memberId = member ? clientIdOf(member) : clean(selectedClientId);
    if (!memberId) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    if (!showForm || !completedPdfImportDone) {
      toast({
        variant: 'destructive',
        title: 'Import a completed ALFT PDF first',
        description: 'Refresh Caspio fields is for keeping the existing ISP while updating address/contact data from Caspio.',
      });
      return;
    }

    setIsRefreshingCaspioFields(true);
    try {
      const idToken = await getIdToken();
      const response = await fetch('/api/alft/prefill/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          memberId,
          preferLive: true,
          ...(visitLocationSource ? { visitLocationSource } : {}),
          ...(assessmentPurpose ? { assessmentPurpose } : {}),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.ok) throw new Error(String(body?.error || 'Caspio refresh failed'));
      const latestResolved = (body.resolved || {}) as Record<string, string>;
      const source = (body.source || {}) as Record<string, unknown>;
      setPrefillDataSource(clean(body.dataSource) || clean((source as any).__dataSource));
      setCaspioSourcePreview(source);
      const locationAdjusted = applyVisitLocationToPreview(
        latestResolved,
        source,
        visitLocationSource,
        assessmentPurpose
      );

      const cleanedResolved: Record<string, string> = {};
      const refreshedIds: string[] = [];
      const patch: AnswerMap = {};

      Object.entries(locationAdjusted).forEach(([key, value]) => {
        const cleaned = clean(value);
        if (!cleaned) return;
        cleanedResolved[key] = cleaned;
        if (!CASPIO_REFRESHABLE_FIELD_IDS.has(key)) return;
        if (!/^p\d+_/.test(key) && !key.startsWith('isp_')) return;
        patch[key] =
          key === 'p1_dob' || key === 'isp_contact_confirm_date'
            ? toMmDdYyyy(cleaned)
            : key === 'p1_sex'
              ? formatAlftSexValue(cleaned)
              : cleaned;
        refreshedIds.push(key);
      });

      if (refreshedIds.length === 0) {
        toast({
          variant: 'destructive',
          title: 'No Caspio fields to refresh',
          description: 'Live Caspio data did not return home address / contact fields for this member.',
        });
        return;
      }

      setResolvedPreview((prev) => ({ ...prev, ...cleanedResolved }));
      setAnswers((prev) => {
        const next = { ...prev, ...patch };
        next.p1_agency = AGENCY_NAME;
        if (assessmentPurpose) next.p1_purpose = assessmentPurpose;
        if (clean(next.p1_dob)) next.p1_dob = toMmDdYyyy(next.p1_dob);
        if (clean(next.p1_sex)) next.p1_sex = formatAlftSexValue(next.p1_sex);
        if (!clean(next.p2_current_state)) next.p2_current_state = 'CA';
        if (!clean(next.p1_member_name) && member) next.p1_member_name = toName(member);
        return applyAlftPlanIdFromMrn(
          applyIspAlftLockedFieldDefaults(next),
          member ? clean(member.memberMrn) : ''
        );
      });
      setCaspioFilledIds((prev) => Array.from(new Set([...prev, ...refreshedIds])));
      setFormPreviewVerified(false);

      toast({
        title: 'Caspio fields refreshed',
        description: `Updated ${refreshedIds.length} field(s) (home address, contact, etc.) — existing ISP answers kept.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: friendlyCaspioError(error).unavailable ? 'Caspio temporarily unavailable' : 'Caspio refresh failed',
        description: friendlyCaspioError(error).message,
      });
    } finally {
      setIsRefreshingCaspioFields(false);
    }
  };

  const importCompletedAlftPdf = async (file: File) => {
    if (!selectedMemberId && !clean(selectedClientId)) {
      toast({ variant: 'destructive', title: 'Select a member first' });
      return;
    }
    if (!String(file?.name || '').toLowerCase().endsWith('.pdf')) {
      toast({ variant: 'destructive', title: 'PDF required', description: 'Upload a completed ALFT form as a PDF.' });
      return;
    }

    setIsParsingCompletedPdf(true);
    setCompletedPdfParseProgress('Rendering PDF pages…');
    setCompletedPdfFileName(file.name);
    setFormPreviewVerified(false);

    try {
      const pageBlobs = await renderPdfPagesToBlobs(file, 2.1);
      if (!pageBlobs.length) throw new Error('No pages found in that PDF.');

      const parseBatches = async (blobs: Blob[]) => {
        const batchSize = 2;
        let mergedLocal: AlftParsedAnswerMap = {};
        const filledLocal = new Set<string>();
        let ignored = 0;

        for (let start = 0; start < blobs.length; start += batchSize) {
          const end = Math.min(start + batchSize, blobs.length);
          setCompletedPdfParseProgress(`Reading pages ${start + 1}–${end} of ${blobs.length}…`);
          const formData = new FormData();
          formData.append('batchLabel', `PDF pages ${start + 1}-${end}`);
          formData.append('pdfPageStart', String(start + 1));
          formData.append('pdfPageEnd', String(end));
          formData.append('pdfPageCount', String(blobs.length));
          blobs.slice(start, end).forEach((blob, idx) => {
            formData.append('images', blob, `page-${start + idx + 1}.png`);
          });

          const response = await fetch('/api/alft/parse-completed-pdf', {
            method: 'POST',
            headers: await firebaseAuthHeaders(),
            body: formData,
          });
          const body = await response.json().catch(() => ({} as any));
          if (!response.ok || !body?.ok) {
            throw new Error(String(body?.error || `Parse failed for pages ${start + 1}–${end}`));
          }
          const batchAnswers = (body.answers || {}) as AlftParsedAnswerMap;
          const authoritativeIds = listAlftAuthoritativeFieldIdsForPdfPages({
            pdfPageStart: start + 1,
            pdfPageEnd: end,
            pdfPageCount: blobs.length,
          });
          mergedLocal = mergeAlftParsedAnswers(mergedLocal, batchAnswers, { authoritativeIds });
          (Array.isArray(body.filledIds) ? body.filledIds : Object.keys(batchAnswers)).forEach((id: string) => {
            if (clean(id)) filledLocal.add(String(id));
          });
          ignored += Array.isArray(body.ignoredKeys) ? body.ignoredKeys.length : 0;
        }
        return { merged: mergedLocal, filled: filledLocal, ignored };
      };

      let { merged, filled, ignored } = await parseBatches(pageBlobs);

      // One retry at higher render scale if almost nothing came back (common on dense checkbox pages).
      if (filled.size < 8) {
        setCompletedPdfParseProgress('Low field count — retrying with sharper page images…');
        const sharper = await renderPdfPagesToBlobs(file, 2.6);
        const retry = await parseBatches(sharper);
        if (retry.filled.size > filled.size) {
          merged = retry.merged;
          filled = retry.filled;
          ignored = retry.ignored;
        }
      }

      // Final pass: drop oxygen/wound/visit details that lack a parent checkbox (anti-hallucination).
      merged = refineAlftTherapiesServicesAnswers(merged);
      for (const id of [
        'p8_oxygen_type',
        'p8_oxygen_liters',
        'p8_wound_stage',
        'p8_wound_location',
        'p8_visit_frequency',
        'p8_visit_duties',
        'p8_catheter_frequency',
        'p8_services',
      ]) {
        if (!clean(merged[id])) filled.delete(id);
      }

      const parsedCount = filled.size;
      if (parsedCount < 3) {
        throw new Error(
          `Could not read enough answers from that PDF (only ${parsedCount} fields). Try a clearer scan, or Prefill from Caspio and enter remaining fields manually.`
        );
      }

      const memberMrnFallback =
        clean(selectedMember?.memberMrn) ||
        clean(activeIntake?.medicalRecordNumber) ||
        '';
      let next = normalizeAlftAnswersCapitalization(
        applyIspAlftLockedFieldDefaults({
          ...buildBlankAnswers(),
          ...merged,
          p1_agency: AGENCY_NAME,
        })
      ) as AnswerMap;
      // Prefer Caspio/member MRN over a mis-read Plan ID from the scanned PDF.
      if (memberMrnFallback) {
        next.p1_mrn = memberMrnFallback;
      }
      next = applyAlftPlanIdFromMrn(next, memberMrnFallback) as AnswerMap;

      if (assessmentPurpose) next.p1_purpose = assessmentPurpose;
      if (clean(next.p1_dob)) next.p1_dob = toMmDdYyyy(next.p1_dob);
      if (!clean(next.p2_current_state)) next.p2_current_state = 'CA';
      if (!clean(next.p1_member_name) && selectedMember) next.p1_member_name = toName(selectedMember);
      const assessorName = clean(socialWorkerName);
      if (assessorName) {
        if (!clean(next.p1_assessor_name)) next.p1_assessor_name = assessorName;
        if (!clean(next.p14_print_name)) next.p14_print_name = assessorName;
      }
      // Imported completed ISP already has SW signature on the paper/PDF — stamp admin override
      // so Approve → Send to RN does not ask the SW to e-sign again.
      const withOverride = applyMswAdminOverrideToAnswers(next, { printName: assessorName });

      setAnswers(withOverride);
      if (clean(withOverride.p1_plan_id)) filled.add('p1_plan_id');
      if (clean(withOverride.p1_mrn)) filled.add('p1_mrn');
      setCaspioFilledIds(Array.from(filled));
      setShowForm(true);
      setCompletedPdfImportDone(true);
      setFormPreviewVerified(false);

      toast({
        title: 'Completed ALFT PDF imported',
        description: `Filled ${parsedCount} fields from ${file.name}${ignored ? ` (${ignored} unrecognized keys ignored)` : ''}. MSW admin override is on so you can Approve → Send to RN without a new SW signature.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'ALFT PDF import failed',
        description: String(error?.message || error),
      });
    } finally {
      setIsParsingCompletedPdf(false);
      setCompletedPdfParseProgress('');
    }
  };

  const persistWorkflowRouting = async (opts?: { quiet?: boolean }): Promise<boolean> => {
    const quiet = Boolean(opts?.quiet);
    const memberId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
    if (!firestore || !memberId) {
      if (!quiet) toast({ variant: 'destructive', title: 'Select a member first' });
      return false;
    }
    if (!firstReviewer) {
      if (!quiet) toast({ variant: 'destructive', title: 'Choose first-review staff' });
      return false;
    }
    if (routingPersistInFlightRef.current) {
      if (quiet) setRoutingAutosaveLabel('Routing save already in progress…');
      return false;
    }
    if (Date.now() < routingWriteCooldownUntilRef.current) {
      if (quiet) {
        setRoutingAutosaveLabel('Firestore write limit — waiting before next routing save');
      } else {
        toast({
          variant: 'destructive',
          title: 'Firestore is busy',
          description: 'Write rate limit hit. Wait about a minute, then try Update routing again.',
        });
      }
      return false;
    }
    routingPersistInFlightRef.current = true;
    if (quiet) setRoutingAutosaveLabel('Saving routing…');
    try {
    const existingSnap = await getDoc(doc(firestore, 'alft_assignments', memberId)).catch(() => null);
    const existingData = existingSnap?.exists() ? existingSnap.data() || {} : {};
    const trackedPayload: Record<string, unknown> = {
      memberId,
      memberName: selectedMember ? toName(selectedMember) : clean(answers.p1_member_name),
      memberMrn: selectedMember ? clean(selectedMember.memberMrn) : clean(answers.p1_mrn),
      memberCounty: memberCounty || null,
      assignedSwName: socialWorkerName || clean(answers.p1_assessor_name) || null,
      assignedSwEmail: socialWorkerEmail || null,
      assignedSwCounty: socialWorkerCounty || null,
      assessorRole: assessorType,
      ispAssessorType: assessorType,
      formerSwImportMode: Boolean(formerSwImportMode),
      departedSwCompletedIsp: Boolean(formerSwImportMode),
      alftStaffUid: firstReviewer.uid,
      alftStaffName: firstReviewer.label,
      alftStaffEmail: firstReviewer.email,
      firstReviewerUid: firstReviewer.uid,
      firstReviewerName: firstReviewer.label,
      firstReviewerEmail: firstReviewer.email,
      alftRnUid: assignedRn.uid || null,
      alftRnName: assignedRn.label,
      alftRnEmail: assignedRn.email,
      assignedRnUid: assignedRn.uid || null,
      assignedRnName: assignedRn.label,
      assignedRnEmail: assignedRn.email,
      ...(assessmentPurpose
        ? {
            prefillPurpose: assessmentPurpose,
            visitLocationSource: visitLocationSource || null,
            askCaregiverOnArrival: Boolean(askCaregiverOnArrival && visitLocationSource === 'rcfe'),
          }
        : {}),
      workflowRouting: {
        nextStepKey: 'manager_review',
        nextStepLabel: 'Connections Staff First Review',
        nextRecipientName: firstReviewer.label,
        nextRecipientEmail: firstReviewer.email,
        finalReviewOwnerName: firstReviewer.label,
        finalReviewOwnerEmail: firstReviewer.email,
        rnName: assignedRn.label,
        rnEmail: assignedRn.email,
      },
      updatedAt: serverTimestamp(),
    };
    // ISP Assignment roster only tracks members assigned through this app workflow.
    if (isUsableSwEmail(socialWorkerEmail) || clean(socialWorkerName)) {
      trackedPayload.ispAssignmentTracked = true;
      if (!existingData.ispAssignmentTrackedAt) {
        trackedPayload.ispAssignmentTrackedAt = serverTimestamp();
      }
      trackedPayload.ispAssignmentTrackedSource = 'isp_workflow_routing';
      if (!existingData.assignedAt) {
        trackedPayload.assignedAt = serverTimestamp();
      }
    }
    // Stamp tracker-visible status before SW invite so ISP Tracker lists the member immediately.
    const existingWs = clean(existingData.workflowStatus).toLowerCase();
    const inviteAlreadySent =
      Boolean(existingData?.workflowSteps?.swInviteSent) ||
      existingWs.includes('sw_invited') ||
      existingWs.includes('sw_form') ||
      existingWs.includes('awaiting_') ||
      existingWs.includes('submitted') ||
      existingWs.includes('completed');
    if (!inviteAlreadySent && !existingWs.includes('removed_from_isp_tracker')) {
      if (!existingWs || existingWs.includes('prefill_ready') || existingWs.includes('routing')) {
        trackedPayload.status = clean(existingData.status) || 'prefill_ready';
        trackedPayload.workflowStatus =
          clean(existingData.workflowStatus) || 'prefill_ready_pending_sw_invite';
        trackedPayload.workflowStage =
          clean(existingData.workflowStage) || 'routing_confirmed_awaiting_invite';
      }
    }
    const nextSwEmail = clean(socialWorkerEmail).toLowerCase();
    const prevSwEmail = clean(existingData.assignedSwEmail).toLowerCase();
    const historyEntry =
      nextSwEmail && prevSwEmail && swEmailsDiffer(prevSwEmail, nextSwEmail)
        ? buildSwAssignmentHistoryEntry({
            fromEmail: prevSwEmail,
            fromName: clean(existingData.assignedSwName) || null,
            toEmail: nextSwEmail,
            toName: socialWorkerName || clean(answers.p1_assessor_name) || null,
            byEmail: user?.email || null,
            byName: user?.displayName || user?.email || null,
            reason: 'routing_change',
            inviteSent: false,
          })
        : null;
    if (historyEntry) {
      trackedPayload.swAssignmentHistory = arrayUnion(historyEntry);
      trackedPayload.ispWorkflowActivityLog = arrayUnion(
        buildIspWorkflowActivityEntry({
          event: 'sw_reassigned',
          byName: user?.displayName || user?.email || null,
          byEmail: user?.email || null,
          recipientEmail: nextSwEmail,
          details: `${prevSwEmail} → ${nextSwEmail}`,
          atIso: historyEntry.atIso,
        })
      );
    }
    await setDocWithBackoff(
      doc(firestore, 'alft_assignments', memberId),
      trackedPayload,
      { merge: true, firestore, maxRetries: quiet ? 3 : 5 }
    );

    if (activeIntake?.id) {
      await setDocWithBackoff(
        doc(firestore, 'standalone_upload_submissions', activeIntake.id),
        {
          alftStaffUid: firstReviewer.uid,
          alftStaffName: firstReviewer.label,
          alftStaffEmail: firstReviewer.email,
          alftStaffAssignedAt: serverTimestamp(),
          alftRnUid: assignedRn.uid || null,
          alftRnName: assignedRn.label,
          alftRnEmail: assignedRn.email,
          alftRnAssignedAt: serverTimestamp(),
          memberCounty: memberCounty || null,
          assignedSwCounty: socialWorkerCounty || null,
          assessorRole: assessorType,
          ispAssessorType: assessorType,
          workflowRouting: {
            nextStepKey: 'manager_review',
            nextStepLabel: 'Connections Staff First Review',
            nextRecipientName: firstReviewer.label,
            nextRecipientEmail: firstReviewer.email,
            finalReviewOwnerName: firstReviewer.label,
            finalReviewOwnerEmail: firstReviewer.email,
            rnName: assignedRn.label,
            rnEmail: assignedRn.email,
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true, firestore, maxRetries: quiet ? 3 : 5 }
      );
      // Quiet autosave: skip reload so we do not thrash reads/writes while editing.
      if (!quiet) await loadIntakeById(activeIntake.id);
    }
    if (quiet) setRoutingAutosaveLabel(`Routing autosaved ${new Date().toLocaleTimeString()}`);
    return true;
    } catch (error: any) {
      if (isFirestoreWriteRateLimited(error)) {
        routingWriteCooldownUntilRef.current = Date.now() + 60_000;
        // Prevent the autosave effect from immediately retrying the same key.
        lastAutosavedRoutingKey.current = [
          memberId,
          socialWorkerEmail,
          socialWorkerName,
          socialWorkerCounty,
          memberCounty,
          firstReviewerUid,
          rnUid,
          assessmentPurpose,
          visitLocationSource,
          askCaregiverOnArrival ? '1' : '0',
        ].join('|');
        setRoutingAutosaveLabel('Firestore write limit — paused routing autosave for 1 min');
        if (!quiet) {
          toast({
            variant: 'destructive',
            title: 'Firestore write rate limit',
            description:
              'Too many writes in a short time. Wait about a minute, then use Update routing or continue editing.',
          });
        }
        return false;
      }
      if (quiet) setRoutingAutosaveLabel('Routing autosave failed — use Update routing');
      else {
        toast({
          variant: 'destructive',
          title: 'Could not save routing',
          description: String(error?.message || error),
        });
      }
      return false;
    } finally {
      routingPersistInFlightRef.current = false;
    }
  };

  const saveWorkflowRouting = async () => {
    setSavingRouting(true);
    try {
      const ok = await persistWorkflowRouting();
      if (!ok) return;
      const memberId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
      lastAutosavedRoutingKey.current = [
        memberId,
        socialWorkerEmail,
        socialWorkerName,
        socialWorkerCounty,
        memberCounty,
        firstReviewerUid,
        rnUid,
      ].join('|');
      toast({
        title: 'Workflow routing updated',
        description: `After SW submit → ${firstReviewer?.label}. After SW signature → ${assignedRn.label} (${assignedRn.email}).`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Could not save routing', description: String(error?.message || error) });
    } finally {
      setSavingRouting(false);
    }
  };

  const saveSentToIlsManual = async (nextChecked: boolean, nextDateYmd?: string) => {
    if (!firestore) return;
    const memberId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
    if (!memberId) {
      toast({
        variant: 'destructive',
        title: 'Select a member first',
        description: 'Load a Kaiser member before marking Sent to ILS.',
      });
      return;
    }

    const verifier =
      ilsVerifierStaffOptions.find((s) => s.uid === sentToIlsVerifierUid) ||
      ilsVerifierStaffOptions.find((s) => s.uid === user?.uid) ||
      null;

    if (nextChecked && !verifier) {
      toast({
        variant: 'destructive',
        title: 'Select verifying staff',
        description: 'Choose which staff member is verifying Sent to ILS.',
      });
      return;
    }

    const ymd =
      clean(nextDateYmd || sentToIlsDate) ||
      (nextChecked ? new Date().toISOString().slice(0, 10) : '');
    setSentToIlsSaving(true);
    try {
      if (nextChecked) {
        const iso = ymd ? `${ymd}T12:00:00.000Z` : new Date().toISOString();
        const verifiedAtIso = new Date().toISOString();
        const stamp = {
          sentToIls: true,
          sentToIlsAt: serverTimestamp(),
          sentToIlsAtIso: iso,
          sentToIlsManual: true,
          sentToIlsMarkedAt: serverTimestamp(),
          sentToIlsVerifiedByUid: verifier!.uid,
          sentToIlsVerifiedByName: verifier!.label,
          sentToIlsVerifiedByEmail: verifier!.email,
          sentToIlsVerifiedAt: serverTimestamp(),
          sentToIlsVerifiedAtIso: verifiedAtIso,
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(firestore, 'alft_assignments', memberId), stamp, { merge: true });
        if (activeIntake?.id) {
          await setDoc(doc(firestore, 'standalone_upload_submissions', activeIntake.id), stamp, {
            merge: true,
          });
        }
        setSentToIlsManual(true);
        setSentToIlsDate(ymd || new Date().toISOString().slice(0, 10));
        setSentToIlsSource((prev) => (prev === 'cover_package' ? prev : 'manual'));
        setSentToIlsVerifierUid(verifier!.uid);
        setSentToIlsVerifiedByName(verifier!.label);
        setSentToIlsVerifiedByEmail(verifier!.email);
        setSentToIlsVerifiedAtIso(verifiedAtIso);
        toast({
          title: 'Marked Sent to ILS',
          description: `Verified by ${verifier!.label} · ${new Date(verifiedAtIso).toLocaleString()}${
            ymd ? ` · sent ${ymd}` : ''
          }.`,
          className: 'bg-green-100 text-green-900 border-green-200',
        });
        scrollAdminPageToTop();
      } else {
        const clearStamp = {
          sentToIls: false,
          sentToIlsAt: null,
          sentToIlsAtIso: null,
          sentToIlsManual: false,
          sentToIlsVerifiedByUid: null,
          sentToIlsVerifiedByName: null,
          sentToIlsVerifiedByEmail: null,
          sentToIlsVerifiedAt: null,
          sentToIlsVerifiedAtIso: null,
          updatedAt: serverTimestamp(),
        };
        await setDoc(doc(firestore, 'alft_assignments', memberId), clearStamp, { merge: true });
        if (activeIntake?.id) {
          await setDoc(doc(firestore, 'standalone_upload_submissions', activeIntake.id), clearStamp, {
            merge: true,
          });
        }
        const snap = await getDoc(doc(firestore, 'alft_assignments', memberId)).catch(() => null);
        const data = snap?.exists() ? (snap.data() as any) : null;
        const stillSent = Boolean(data?.coverSheetPackageSentAt || data?.coverSheetPackageSentAtIso);
        setSentToIlsManual(stillSent);
        if (stillSent) {
          const sentIso = clean(data?.coverSheetPackageSentAtIso || '');
          setSentToIlsDate(sentIso ? sentIso.slice(0, 10) : '');
          setSentToIlsSource('cover_package');
          setSentToIlsVerifierUid(clean(data?.sentToIlsVerifiedByUid));
          setSentToIlsVerifiedByName(clean(data?.sentToIlsVerifiedByName));
          setSentToIlsVerifiedByEmail(clean(data?.sentToIlsVerifiedByEmail));
          setSentToIlsVerifiedAtIso(clean(data?.sentToIlsVerifiedAtIso));
          toast({
            title: 'Manual mark cleared',
            description: 'Cover sheet package send is still on file — Sent to ILS stays checked.',
          });
        } else {
          setSentToIlsDate('');
          setSentToIlsSource('');
          setSentToIlsVerifierUid('');
          setSentToIlsVerifiedByName('');
          setSentToIlsVerifiedByEmail('');
          setSentToIlsVerifiedAtIso('');
          toast({ title: 'Cleared Sent to ILS', description: 'Removed manual Sent to ILS mark.' });
        }
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not update Sent to ILS',
        description: String(error?.message || error),
      });
    } finally {
      setSentToIlsSaving(false);
    }
  };

  useEffect(() => {
    if (!confirmedSw || !confirmedFirstReviewer || !confirmedRn || !firstReviewer) return;
    const memberId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
    if (!memberId) return;
    const key = [
      memberId,
      socialWorkerEmail,
      socialWorkerName,
      socialWorkerCounty,
      memberCounty,
      firstReviewerUid,
      rnUid,
      assessmentPurpose,
      visitLocationSource,
      askCaregiverOnArrival ? '1' : '0',
    ].join('|');
    if (key === lastAutosavedRoutingKey.current) return;
    if (Date.now() < routingWriteCooldownUntilRef.current) return;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const ok = await persistWorkflowRouting({ quiet: true });
          if (ok) lastAutosavedRoutingKey.current = key;
        } catch {
          setRoutingAutosaveLabel('Routing autosave failed — use Update routing');
        }
      })();
    }, 1200);
    return () => clearTimeout(timer);
    // persistWorkflowRouting closes over current values; key deps drive the effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    confirmedSw,
    confirmedFirstReviewer,
    confirmedRn,
    firstReviewerUid,
    rnUid,
    socialWorkerEmail,
    socialWorkerName,
    socialWorkerCounty,
    memberCounty,
    selectedMemberId,
    assessmentPurpose,
    visitLocationSource,
    askCaregiverOnArrival,
    formerSwImportMode,
  ]);

  const buildDefaultSwInviteBody = useCallback(() => {
    const pick = (key: string, fallback = '') =>
      clean(answers[key]) || clean(resolvedPreview[key]) || fallback;
    const memberName =
      pick('p1_member_name') || (selectedMember ? toName(selectedMember) : '') || 'Member';
    const mrn = pick('p1_mrn', selectedMember ? clean(selectedMember.memberMrn) : '');
    const ispFacilityName = pick('p2_facility_name', pick('isp_location_name'));
    const ispFacilityType = pick('p2_current_type', pick('isp_location_type'));
    const ispAddress = [
      pick('p2_current_street', pick('isp_location_address')),
      pick('p2_current_city', pick('isp_location_city')),
      pick('p2_current_state', pick('isp_location_state')),
      pick('p2_current_zip', pick('isp_location_zip')),
    ]
      .filter(Boolean)
      .join(', ');
    const ispContactFirst = pick('isp_contact_first');
    const ispContactLast = pick('isp_contact_last');
    const ispContactName =
      pick('isp_contact_name') ||
      [ispContactFirst, ispContactLast].filter(Boolean).join(' ').trim() ||
      pick('p1_other_responder_name');
    const ispContactRelationship = sanitizeRelationshipLabel(
      pick('isp_contact_relationship') || pick('p1_other_responder_relationship')
    );
    const ispPhone =
      pick('isp_contact_phone') ||
      clean(caspioSourcePreview?.ISP_Contact_Phone) ||
      getRcfeLocationSnapshot(caspioSourcePreview || {}).phone ||
      '';
    const ispEmail =
      pick('isp_contact_email') || clean(caspioSourcePreview?.ISP_Contact_Email) || '';
    const signatureName = firstReviewer?.label || user?.displayName || 'ALFT Reviewer';
    const signatureEmail = firstReviewer?.email || user?.email || '';
    const visitType = formatIspVisitTypeForSwEmail({
      purpose: assessmentPurpose,
      visitLocationSource,
      facilityType: ispFacilityType,
      facilityName: ispFacilityName,
      askCaregiverOnArrival: askCaregiverOnArrival && visitLocationSource === 'rcfe',
    });
    const ispContact2 = resolveIspContact2(pick, caspioSourcePreview);
    const ispContactBlock = formatIspContactBlockForSwEmail({
      contactName: ispContactName,
      contactFirst: ispContactFirst,
      contactLast: ispContactLast,
      relationship: ispContactRelationship,
      phone: ispPhone,
      email: ispEmail,
      locationType: ispFacilityType || clean(caspioSourcePreview?.ISP_Location_Type),
      facilityName: ispFacilityName,
      visitLocationSource,
      askCaregiverOnArrival: askCaregiverOnArrival && visitLocationSource === 'rcfe',
    });
    return [
      `Hi ${swFirstNameOf(socialWorkerName)},`,
      '',
      'We have a client who needs a Kaiser ALFT Care Assessment.',
      '',
      visitType.headline,
      ...visitType.detailLines,
      '',
      'Client:',
      memberName,
      `Medical Record Number: ${mrn || 'Not provided'}`,
      memberCounty ? `Member County: ${memberCounty}` : '',
      socialWorkerCounty ? `Assigned SW County: ${socialWorkerCounty}` : '',
      '',
      'ISP Location:',
      ispFacilityName || 'Not provided',
      `Type: ${ispFacilityType || 'Not provided'}`,
      `Address: ${ispAddress || 'Address not provided'}`,
      '',
      ...ispContactBlock.plainLines,
      ...(ispContact2.hasAny ? ['', ...formatIspContact2PlainLines(ispContact2)] : []),
      '',
      'Please call the ISP contact to confirm the member is still at the RCFE before you visit.',
      '',
      'After you log into the Social Worker Portal and open this member, please enter the Expected visit date (required) for the scheduled assessment. That date is shared with Connections staff on the ISP Tracker so we know the visit is scheduled.',
      '- Log in → open this member → enter Expected visit date (you can Save Draft right away)',
      '- Complete and submit the ALFT after the visit',
      '',
      assessorType === 'rn'
        ? 'After you submit the ALFT in the portal, it goes to Connections admin for review. It may be returned to you for additional edits. After admin approves, it comes back to you (same RN) for final signature and suggested tier.'
        : 'After you submit the ALFT in the portal, it goes to Connections admin for review. It may be returned to you for additional edits. If approved, it goes to the RN at Connections for final sign-off and final approval.',
      '',
      ALFT_INFORMANT_EMAIL_TEXT,
      '',
      ALFT_COMMENTARY_IMPORTANCE_EMAIL_TEXT,
      '',
      assessorType === 'rn'
        ? 'The last page MSW & RN Commentary is for clinical notes only (care needs). Enter an estimated tier rate for admin review (not printed on the form). Path: RN assessor submits → Admin reviews → same RN final signature with suggested tier → Admin final review.'
        : 'The last page MSW & RN Commentary is for MSW and RN clinical notes only (care needs). MSW also enters an estimated tier rate separately for admin/RN review (not printed on the form). Path: MSW estimates tier → Admin reviews → RN agrees or suggests another tier from the definitions → Admin final review.',
      '',
      swTierWordingInviteText(SW_TIER_DEFINITIONS_URL),
      '',
      swIspInvoiceInviteText(SW_PORTAL_INVOICES_URL),
      '',
      'To complete the ALFT and signature workflow, sign in here:',
      SW_LOGIN_URL,
      '',
      'First time using the Social Worker Portal? On the login page, choose Forgot password with this email address to set your password and activate your account. Then sign in and open the ALFT queue.',
      '',
      'Regards,',
      '—',
      signatureName,
      signatureEmail,
      'Connections Care Home Consultants',
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');
  }, [
    answers,
    assessmentPurpose,
    askCaregiverOnArrival,
    assessorType,
    caspioSourcePreview,
    resolvedPreview,
    selectedMember,
    socialWorkerName,
    memberCounty,
    socialWorkerCounty,
    firstReviewer,
    user?.displayName,
    user?.email,
    visitLocationSource,
  ]);

  const openSwInvitePreview = (opts?: { skipDifferentSwWarn?: boolean }) => {
    if (!canSendSwInvite) {
      toast({
        variant: 'destructive',
        title: 'Complete steps 1–8 first',
        description:
          'Confirm SW, first review staff, RN, purpose, ISP location, clinical uploads, prefill the form, and verify the preview.',
      });
      return;
    }
    if (!isUsableSwEmail(socialWorkerEmail)) {
      toast({ variant: 'destructive', title: 'Social worker email required' });
      return;
    }
    const priorInvitedEmail = clean(assignmentActivity.invitedTo).toLowerCase();
    const nextEmail = clean(socialWorkerEmail).toLowerCase();
    const hadPriorInvite =
      Boolean(assignmentActivity.invitedAt) ||
      Number(assignmentActivity.inviteSendCount || 0) > 0 ||
      (assignmentActivity.emailLog || []).some((e) => clean(e.status).toLowerCase() === 'sent');
    if (
      !opts?.skipDifferentSwWarn &&
      hadPriorInvite &&
      priorInvitedEmail &&
      swEmailsDiffer(priorInvitedEmail, nextEmail)
    ) {
      setDifferentSwInviteWarn({
        priorEmail: priorInvitedEmail,
        nextEmail,
        priorAt: assignmentActivity.lastInvitedAt || assignmentActivity.invitedAt,
      });
      return;
    }
    setDifferentSwInviteWarn(null);
    setInvitePreviewBody(buildDefaultSwInviteBody());
    setInvitePreviewOpen(true);
  };

  return {
    prefillIspForm,
    refreshCaspioFieldsOntoExistingIsp,
    importCompletedAlftPdf,
    persistWorkflowRouting,
    saveWorkflowRouting,
    saveSentToIlsManual,
    buildDefaultSwInviteBody,
    openSwInvitePreview,
  };
}
