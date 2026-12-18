import type { IspState } from './use-isp-state';
import { AnswerMap, DEFAULT_RN_EMAIL, KaiserMember, REQUIRED_CASPIO_FIELDS, StaffOption, buildAssignmentInviteActivity, clean, clientIdOf, isRnVisitNeededStatus, isUsableSwEmail, lastNameOf, parseSwPortalSupportFiles, resolveKaiserStatusValue, resolveRequiredCaspioFieldValue, toName } from './components/isp-workflow-helpers';
import { type IspVisitLocationSource, applyIspVisitLocationFromCaspio, evaluateIspLocationReadiness, getIspLocationSnapshot, getRcfeLocationSnapshot, normalizeIspAssessmentPurpose, summarizeIspVisitLocationFromCaspio } from '@/lib/isp-visit-location';
import { applyAlftPlanIdFromMrn } from '@/lib/isp-alft-field-rules';
import { buildH2022EndWarning } from '@/lib/h2022-end-warning';
import { doc, getDoc } from 'firebase/firestore';
import { useAuth, useFirestore, useUser } from '@/firebase';
import { useCallback, useEffect, useMemo } from 'react';

export function useIspDerived({ state, auth, user, firestore }: { state: IspState; auth: ReturnType<typeof useAuth>; user: ReturnType<typeof useUser>['user']; firestore: ReturnType<typeof useFirestore> }) {
  const { members, queryText, statusFilter, memberSortDir, selectedClientId, setRemapFromClientId2, setRemapToClientId2, activeIntake, setAnswers, setCaspioFilledIds, assessmentPurpose, staffOptions, firstReviewerUid, rnOptions, rnUid, assessorType, socialWorkerEmail, socialWorkerName, visitLocationSource, askCaregiverOnArrival, overrideIspContactPhone, resolvedPreview, answers, caspioSourcePreview, previewMemberId, confirmedIspLocation, isLoadingPreview, setConfirmedIspLocation, confirmedSw, confirmedFirstReviewer, confirmedRn, confirmedPurpose, confirmedClinicalUploads, formerSwImportMode, swPortalActive, completedPdfImportDone, clinicalUploading, showForm, formPreviewVerified, setAssignmentActivity, setSwPortalSupportFiles, setConfirmedClinicalUploads, restartFromBeginning, setAssessmentPurpose, setConfirmedPurpose, setVisitLocationSource, setAskCaregiverOnArrival } = state;

  const rnVisitNeededCount = useMemo(
    () => members.filter((member) => isRnVisitNeededStatus(resolveKaiserStatusValue(member))).length,
    [members]
  );

  const filteredMembers = useMemo(() => {
    const needle = clean(queryText).toLowerCase();
    const list = members.filter((member) => {
      if (statusFilter === 'rn_visit_needed' && !isRnVisitNeededStatus(resolveKaiserStatusValue(member))) {
        return false;
      }
      if (!needle) return true;
      return [toName(member), clientIdOf(member), clean(member.memberMrn), clean(member.memberCounty), resolveKaiserStatusValue(member)]
        .join(' ')
        .toLowerCase()
        .includes(needle);
    });
    const dir = memberSortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      const byLast =
        dir *
        lastNameOf(a).localeCompare(lastNameOf(b), undefined, { sensitivity: 'base' });
      if (byLast) return byLast;
      return (
        dir *
          clean(a.memberFirstName).localeCompare(clean(b.memberFirstName), undefined, {
            sensitivity: 'base',
          }) || clientIdOf(a).localeCompare(clientIdOf(b))
      );
    });
    return list;
  }, [members, queryText, statusFilter, memberSortDir]);

  // Never fall back to filteredMembers[0] — autoload must not open an ISP / SW banner.
  const selectedMember = useMemo(() => {
    const wanted = clean(selectedClientId);
    if (!wanted) return null;
    return (
      members.find((member) => clientIdOf(member) === wanted) ||
      filteredMembers.find((member) => clientIdOf(member) === wanted) ||
      null
    );
  }, [members, filteredMembers, selectedClientId]);

  /** Other cache rows with the same MRN (duplicate Caspio Client_ID2 cases). */
  const sameMrnSiblingMembers = useMemo(() => {
    const mrn = clean(selectedMember?.memberMrn);
    const selectedId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
    if (!mrn || !selectedId) return [] as KaiserMember[];
    return members.filter((member) => {
      const id = clientIdOf(member);
      return clean(member.memberMrn) === mrn && id && id !== selectedId;
    });
  }, [members, selectedClientId, selectedMember]);

  useEffect(() => {
    const selectedId = selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId);
    const siblingKeep =
      sameMrnSiblingMembers.find((m) => clientIdOf(m) === '11461') || null;
    const siblingOther = sameMrnSiblingMembers[0] || null;
    // Prefer moving onto surviving id 11461 when present (Raquel Lara duplicate).
    if (selectedId === '11470') {
      setRemapFromClientId2('11470');
      setRemapToClientId2('11461');
      return;
    }
    if (selectedId === '11461' && siblingOther) {
      setRemapFromClientId2(clientIdOf(siblingOther));
      setRemapToClientId2('11461');
      return;
    }
    if (siblingKeep) {
      setRemapFromClientId2(selectedId);
      setRemapToClientId2('11461');
      return;
    }
    setRemapFromClientId2(selectedId);
    setRemapToClientId2(siblingOther ? clientIdOf(siblingOther) : '');
  }, [sameMrnSiblingMembers, selectedClientId, selectedMember]);

  // Kaiser rule: Plan ID always mirrors MRN (member MCP_CIN / form MRN).
  useEffect(() => {
    const fallback =
      clean(selectedMember?.memberMrn) || clean(activeIntake?.medicalRecordNumber) || '';
    setAnswers((prev) => {
      const next = applyAlftPlanIdFromMrn(prev, fallback);
      if (clean(next.p1_mrn) === clean(prev.p1_mrn) && clean(next.p1_plan_id) === clean(prev.p1_plan_id)) {
        return prev;
      }
      return next as AnswerMap;
    });
    if (fallback) {
      setCaspioFilledIds((prev) => {
        const next = new Set(prev);
        next.add('p1_mrn');
        next.add('p1_plan_id');
        return Array.from(next);
      });
    }
  }, [selectedMember?.memberMrn, activeIntake?.medicalRecordNumber, activeIntake?.id]);

  /** Reauth only: warn when member H2022 authorization end is approaching or past. */
  const reauthH2022Warning = useMemo(() => {
    if (assessmentPurpose !== 'review' || !selectedMember) return null;
    const plan =
      clean(selectedMember.CalAIM_MCO) ||
      clean((selectedMember as any).healthPlan) ||
      clean((selectedMember as any).Health_Plan) ||
      'Kaiser';
    const endRaw =
      (selectedMember as any).Authorization_End_Date_H2022 ||
      (selectedMember as any).Auth_End_Date_H2022 ||
      (selectedMember as any).H2022_End_Date ||
      '';
    const warn = buildH2022EndWarning(plan, endRaw);
    return warn.h2022EndWarning ? warn : null;
  }, [assessmentPurpose, selectedMember]);

  const firstReviewer = useMemo(
    () => staffOptions.find((s) => s.uid === firstReviewerUid) || null,
    [staffOptions, firstReviewerUid]
  );
  const assignedRn = useMemo(() => {
    const fromList = rnOptions.find((s) => s.uid === rnUid) || staffOptions.find((s) => s.uid === rnUid);
    if (fromList) return fromList;
    // RN-as-assessor: fall back to the confirmed assessor email when they are also the signing RN.
    if (assessorType === 'rn' && isUsableSwEmail(socialWorkerEmail)) {
      return {
        uid: rnUid || '',
        email: clean(socialWorkerEmail).toLowerCase(),
        label: clean(socialWorkerName) || 'Assigned RN',
        role: 'RN',
        isRn: true,
      } as StaffOption;
    }
    return {
      uid: '',
      email: DEFAULT_RN_EMAIL,
      label: 'Leslie',
      role: 'RN',
      isRn: true,
    } as StaffOption;
  }, [rnOptions, staffOptions, rnUid, assessorType, socialWorkerEmail, socialWorkerName]);

  /** Large RCFE / ALF: no single ISP contact person — SW asks for staff on arrival instead. */
  const waiveIspContactName =
    visitLocationSource === 'rcfe' && Boolean(askCaregiverOnArrival);
  const waiveIspContactPhone =
    Boolean(overrideIspContactPhone) ||
    (visitLocationSource === 'rcfe' && Boolean(askCaregiverOnArrival));

  const requiredFieldStatuses = useMemo(
    () =>
      REQUIRED_CASPIO_FIELDS.map((field) => {
        const value = resolveRequiredCaspioFieldValue(
          field.id,
          resolvedPreview,
          answers,
          caspioSourcePreview || {},
          {
            assessorType,
            socialWorkerName,
            socialWorkerEmail,
          }
        );
        const waived =
          (field.id === 'isp_contact_name' && waiveIspContactName) ||
          (field.id === 'isp_contact_phone' && waiveIspContactPhone);
        const label =
          field.id === 'p1_assessor_name'
            ? assessorType === 'rn'
              ? 'RN Assessor'
              : 'Social Worker / Assessor'
            : field.label;
        return {
          ...field,
          label,
          value,
          waived,
          ready: Boolean(value) || waived,
        };
      }),
    [
      resolvedPreview,
      answers,
      caspioSourcePreview,
      waiveIspContactName,
      waiveIspContactPhone,
      assessorType,
      socialWorkerName,
      socialWorkerEmail,
    ]
  );
  const missingRequiredLabels = useMemo(
    () =>
      requiredFieldStatuses
        .filter((field) => !field.ready)
        .map((field) => field.label),
    [requiredFieldStatuses]
  );
  /** Phone empty in Caspio — staff may override when contact is caregiver / RCFE front desk. */
  const ispContactPhoneEmpty = useMemo(() => {
    const phone = requiredFieldStatuses.find((field) => field.id === 'isp_contact_phone');
    return Boolean(phone && !phone.value);
  }, [requiredFieldStatuses]);
  const hasPreviewForSelection =
    Boolean(previewMemberId) &&
    previewMemberId === (selectedMember ? clientIdOf(selectedMember) : clean(selectedClientId));
  const needsVisitLocationChoice =
    assessmentPurpose === 'review' || assessmentPurpose === 'initial';
  const visitLocationReady = !needsVisitLocationChoice || Boolean(visitLocationSource);
  const ispLocationSnapshot = useMemo(
    () => getIspLocationSnapshot(caspioSourcePreview || {}),
    [caspioSourcePreview]
  );
  const rcfeLocationSnapshot = useMemo(
    () => getRcfeLocationSnapshot(caspioSourcePreview || {}),
    [caspioSourcePreview]
  );
  const ispLocationReadiness = useMemo(
    () => evaluateIspLocationReadiness(caspioSourcePreview || {}, visitLocationSource),
    [caspioSourcePreview, visitLocationSource]
  );
  /** At RCFE: ISP must match RCFE + recent confirm date. Otherwise: Caspio ISP address fields required. */
  const ispRcfeSoftMismatch = visitLocationSource === 'rcfe' && !ispLocationReadiness.ok;
  const canConfirmIspLocationStep =
    Boolean(assessmentPurpose) && visitLocationReady && ispLocationReadiness.ok;
  // Saved setups restore step 5 as verified; re-check against live Caspio once the preview loads.
  useEffect(() => {
    if (!confirmedIspLocation || !hasPreviewForSelection || isLoadingPreview) return;
    if (!ispLocationReadiness.ok) {
      setConfirmedIspLocation(false);
    }
  }, [
    confirmedIspLocation,
    hasPreviewForSelection,
    isLoadingPreview,
    ispLocationReadiness.ok,
  ]);
  const stepsConfirmedForPrefill =
    confirmedSw &&
    confirmedFirstReviewer &&
    confirmedRn &&
    confirmedPurpose &&
    confirmedIspLocation &&
    confirmedClinicalUploads &&
    Boolean(assessmentPurpose) &&
    visitLocationReady;
  const canPrefillIspForm =
    hasPreviewForSelection &&
    !isLoadingPreview &&
    missingRequiredLabels.length === 0 &&
    stepsConfirmedForPrefill &&
    Boolean(firstReviewer) &&
    Boolean(socialWorkerName || socialWorkerEmail) &&
    (formerSwImportMode || swPortalActive === true);

  /** Completed PDF import satisfies step 7 — do not allow Caspio Prefill to wipe parsed answers. */
  const prefillLockedByCompletedPdf = completedPdfImportDone;

  const prefillBlockedReasons = useMemo(() => {
    const reasons: string[] = [];
    if (!hasPreviewForSelection || isLoadingPreview) reasons.push('Wait for Caspio field check to finish');
    if (!confirmedSw) {
      reasons.push(
        assessorType === 'rn' ? 'Confirm RN assessor (step 1)' : 'Confirm social worker (step 1)'
      );
    }
    if (!formerSwImportMode && swPortalActive !== true) {
      reasons.push(
        assessorType === 'rn'
          ? 'Enable RN portal access in RN User Management, then confirm the RN assessor'
          : 'Enable SW portal access in SW User Management, then confirm the social worker'
      );
    }
    if (!confirmedFirstReviewer) reasons.push('Confirm first review staff (step 2)');
    if (!confirmedRn) reasons.push('Confirm RN (step 3)');
    if (!confirmedPurpose || !assessmentPurpose) reasons.push('Select and confirm purpose (step 4)');
    if (needsVisitLocationChoice && !visitLocationSource) {
      reasons.push(
        assessmentPurpose === 'review'
          ? 'Choose whether member is at RCFE or ISP location (reassessment)'
          : 'Choose whether member is already at RCFE or another ISP location (initial)'
      );
    }
    if (!confirmedIspLocation) {
      reasons.push(
        assessmentPurpose === 'review'
          ? ispRcfeSoftMismatch
            ? `Confirm Current Physical Location (usually RCFE) in step 5 — ${ispLocationReadiness.reasons.join('; ')}`
            : 'Confirm Current Physical Location in step 5 (reauth)'
          : ispRcfeSoftMismatch
            ? `Fix ISP location in step 5 — ${ispLocationReadiness.reasons.join('; ')}`
            : 'Verify ISP location (step 5)'
      );
    }
    if (!confirmedClinicalUploads) reasons.push('Confirm member clinical uploads (step 6)');
    if (missingRequiredLabels.length > 0) {
      reasons.push(`Missing Caspio fields: ${missingRequiredLabels.join(', ')}`);
    }
    if (!firstReviewer) reasons.push('Choose first review staff');
    if (!socialWorkerName && !socialWorkerEmail) {
      reasons.push(
        formerSwImportMode
          ? 'Enter the social worker name who completed the assessment'
          : assessorType === 'rn'
            ? 'RN assessor name or email required'
            : 'Social worker name or email required'
      );
    }
    return reasons;
  }, [
    assessmentPurpose,
    assessorType,
    confirmedClinicalUploads,
    confirmedFirstReviewer,
    confirmedIspLocation,
    confirmedPurpose,
    confirmedRn,
    confirmedSw,
    firstReviewer,
    formerSwImportMode,
    hasPreviewForSelection,
    isLoadingPreview,
    missingRequiredLabels,
    needsVisitLocationChoice,
    ispRcfeSoftMismatch,
    ispLocationReadiness,
    socialWorkerEmail,
    socialWorkerName,
    swPortalActive,
    visitLocationSource,
  ]);

  const visitLocationSummary = useMemo(() => {
    if (!visitLocationSource || !Object.keys(caspioSourcePreview).length) return null;
    return summarizeIspVisitLocationFromCaspio(caspioSourcePreview, visitLocationSource);
  }, [caspioSourcePreview, visitLocationSource]);

  const applyVisitLocationToPreview = useCallback(
    (
      baseResolved: Record<string, string>,
      source: Record<string, unknown>,
      locationSource?: IspVisitLocationSource | '',
      _purpose?: string
    ) => {
      // When staff picks RCFE, pull ISP Address from RCFE_Name / RCFE_Address / RCFE_City / RCFE_State / RCFE_Zip.
      const sourceKey =
        locationSource === 'rcfe' || locationSource === 'isp_location' ? locationSource : 'isp_location';
      return applyIspVisitLocationFromCaspio(baseResolved, source, sourceKey);
    },
    []
  );

  /** Clinical uploads unlock after ISP location is verified. */
  const canUploadClinical = confirmedIspLocation && !clinicalUploading;

  const canVerifyFormPreview = showForm && (canPrefillIspForm || completedPdfImportDone);
  const canSendSwInvite =
    canVerifyFormPreview &&
    formPreviewVerified &&
    Boolean(socialWorkerEmail) &&
    Boolean(firstReviewer);

  const isOverrideYes = (value: unknown) => {
    const raw = clean(value).toLowerCase();
    return raw === 'yes' || raw === 'true' || raw === '1';
  };
  /** Stamp MSW admin override so imported/completed ISPs can Approve → RN without a new SW e-sign. */
  const applyMswAdminOverrideToAnswers = (base: AnswerMap, opts?: { printName?: string }): AnswerMap => {
    const next = { ...base };
    const printName =
      clean(opts?.printName) ||
      clean(next.p14_print_name) ||
      clean(next.p1_assessor_name) ||
      clean(socialWorkerName) ||
      'MSW';
    const signedAt = clean(next.p14_sw_signed_at) || new Date().toISOString();
    next.p14_print_name = printName;
    next.p14_admin_override_msw = 'yes';
    next.p14_sw_signed_at = signedAt;
    if (!clean(next.p14_date)) {
      try {
        const d = new Date(signedAt);
        if (!Number.isNaN(d.getTime())) {
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const dd = String(d.getDate()).padStart(2, '0');
          const yyyy = String(d.getFullYear());
          next.p14_date = `${mm}-${dd}-${yyyy}`;
        }
      } catch {
        // keep blank
      }
    }
    if (!clean(next.p14_electronic_notice) || !String(next.p14_electronic_notice).includes('admin override')) {
      try {
        next.p14_electronic_notice = `Electronically signed on ${new Date(signedAt).toLocaleString()} (admin override — completed ISP)`;
      } catch {
        next.p14_electronic_notice = `Electronically signed (admin override — completed ISP)`;
      }
    }
    return next;
  };
  const workflowStatus = clean(activeIntake?.workflowStatus).toLowerCase();
  const adminOverrideMsw = isOverrideYes(answers?.p14_admin_override_msw);
  const adminOverrideRn = isOverrideYes(answers?.p14_admin_override_rn);
  const importedCompletedIsp = Boolean(
    formerSwImportMode ||
      completedPdfImportDone ||
      clean(activeIntake?.sourceLabel).toLowerCase().includes('completed pdf') ||
      clean(activeIntake?.sourceLabel).toLowerCase().includes('departed sw') ||
      Boolean(activeIntake?.formerSwImportMode) ||
      Boolean(activeIntake?.departedSwCompletedIsp)
  );
  const rnAlreadySigned = Boolean(
    clean((activeIntake as any)?.alftSignature?.rnSignedAt) ||
      clean((activeIntake as any)?.alftForm?.rnSignedAt) ||
      clean(answers?.p14_rn_signed_at) ||
      adminOverrideRn
  );
  const awaitingRnSignature = Boolean(
    activeIntake?.id &&
      !rnAlreadySigned &&
      (workflowStatus.includes('awaiting_rn') ||
        workflowStatus.includes('sent_to_rn') ||
        workflowStatus.includes('awaiting_leslie'))
  );
  const canFirstReview =
    Boolean(activeIntake?.id) &&
    !rnAlreadySigned &&
    !awaitingRnSignature &&
    (workflowStatus.includes('awaiting_manager_review_pre_rn') ||
      workflowStatus.includes('returned_to_sw') ||
      workflowStatus.includes('returned_to_staff') ||
      workflowStatus.includes('returned_to_admin') ||
      workflowStatus.includes('waiting_staff_revision') ||
      // Imported completed ISP / MSW admin override unlocks Approve → RN while still pre-RN.
      ((adminOverrideMsw || importedCompletedIsp) &&
        !workflowStatus.includes('awaiting_kaiser_manager_final') &&
        !workflowStatus.includes('manager_review_complete') &&
        !workflowStatus.includes('completed')));
  const swAlreadySigned = Boolean(
    clean(activeIntake?.alftForm?.swSignature) ||
      clean(activeIntake?.alftForm?.exactPacketAnswers?.p14_print_name) ||
      clean(answers?.p14_print_name) ||
      clean((activeIntake as any)?.alftSignature?.mswSignedAt) ||
      clean(answers?.p14_sw_signed_at) ||
      Boolean((activeIntake as any)?.alftSignature?.mswAdminOverride) ||
      adminOverrideMsw ||
      (importedCompletedIsp &&
        Boolean(clean(answers?.p1_assessor_name) || clean(socialWorkerName)))
  );
  const canFinalReview =
    Boolean(activeIntake?.id) &&
    (workflowStatus.includes('awaiting_kaiser_manager_final_review') ||
      workflowStatus.includes('manager_review_complete') ||
      (rnAlreadySigned && (adminOverrideRn || adminOverrideMsw)));
  /** Old/completed ISP import — edit + download without new SW/RN signature cycle. */
  const canBypassRnSignaturesForDownload = Boolean(
    activeIntake?.id &&
      (formerSwImportMode ||
        completedPdfImportDone ||
        clean(activeIntake?.sourceLabel).toLowerCase().includes('completed pdf') ||
        clean(activeIntake?.sourceLabel).toLowerCase().includes('departed sw') ||
        Boolean(activeIntake?.formerSwImportMode) ||
        Boolean(activeIntake?.departedSwCompletedIsp))
  );
  const canDownloadPacket = Boolean(
    activeIntake?.id &&
      (clean(activeIntake?.alftSignature?.packetPdfStoragePath) ||
        clean(activeIntake?.alftSignature?.signaturePagePdfStoragePath) ||
        canFinalReview ||
        rnAlreadySigned ||
        canBypassRnSignaturesForDownload)
  );
  const sentToRnLabel = (() => {
    const rnName =
      clean(activeIntake?.alftRnName) ||
      clean((activeIntake as any)?.alftSignature?.rnSignedName) ||
      clean(assignedRn?.label) ||
      'RN';
    const rnEmail = clean(activeIntake?.alftRnEmail) || clean(assignedRn?.email);
    return rnEmail ? `Sent to RN (${rnName})` : `Sent to RN — ${rnName}`;
  })();
  /** Resend / new RN signature — available after first send, while awaiting, or after RN already signed. */
  const canResendToRnForNewSignature = Boolean(
    activeIntake?.id &&
      !workflowStatus.includes('completed_sent_to_jocelyn') &&
      (awaitingRnSignature ||
        rnAlreadySigned ||
        Boolean((activeIntake as any)?.alftSignature?.requestedAt) ||
        Boolean((activeIntake as any)?.alftRnResend?.resentAt) ||
        workflowStatus.includes('awaiting_kaiser_manager_final') ||
        workflowStatus.includes('manager_review_complete') ||
        canFinalReview)
  );

  const getIdToken = useCallback(async () => {
    const tokenUser = user || auth?.currentUser;
    if (!tokenUser) throw new Error('Sign in required');
    return tokenUser.getIdToken();
  }, [auth?.currentUser, user]);

  const refreshAssignmentActivity = async (memberIdRaw: string) => {
    if (!firestore) return;
    const memberId = clean(memberIdRaw);
    if (!memberId) return;
    const assignmentSnap = await getDoc(doc(firestore, 'alft_assignments', memberId)).catch(() => null);
    const assignment = assignmentSnap?.exists() ? (assignmentSnap.data() as any) : null;
    if (!assignment) {
      setAssignmentActivity({});
      setSwPortalSupportFiles([]);
      return;
    }
    setSwPortalSupportFiles(parseSwPortalSupportFiles(assignment.swPortalSupportFiles));
    if (parseSwPortalSupportFiles(assignment.swPortalSupportFiles).length > 0) {
      setConfirmedClinicalUploads(true);
    }
    setAssignmentActivity(buildAssignmentInviteActivity(assignment));

    // Restore purpose / visit location from prior ISP setup so it carries across steps.
    if (!restartFromBeginning) {
      const savedPurpose = normalizeIspAssessmentPurpose(assignment.prefillPurpose);
      if (savedPurpose) {
        setAssessmentPurpose(savedPurpose);
        setConfirmedPurpose(true);
      }
      const savedVisit =
        String(assignment.visitLocationSource || '').trim().toLowerCase() === 'rcfe' ||
        String(assignment.visitLocationSource || '').trim().toLowerCase() === 'isp_location'
          ? (String(assignment.visitLocationSource || '').trim().toLowerCase() as 'rcfe' | 'isp_location')
          : '';
      if (savedVisit) {
        setVisitLocationSource(savedVisit);
        setAskCaregiverOnArrival(Boolean(assignment.askCaregiverOnArrival));
        if (savedPurpose === 'review' || savedPurpose === 'initial') {
          setConfirmedIspLocation(true);
        }
      } else if (savedPurpose === 'change_condition') {
        setConfirmedIspLocation(true);
      }
    }
  };

  return {
    rnVisitNeededCount,
    filteredMembers,
    selectedMember,
    sameMrnSiblingMembers,
    reauthH2022Warning,
    firstReviewer,
    assignedRn,
    waiveIspContactName,
    waiveIspContactPhone,
    requiredFieldStatuses,
    missingRequiredLabels,
    ispContactPhoneEmpty,
    hasPreviewForSelection,
    needsVisitLocationChoice,
    visitLocationReady,
    ispLocationSnapshot,
    rcfeLocationSnapshot,
    ispLocationReadiness,
    ispRcfeSoftMismatch,
    canConfirmIspLocationStep,
    stepsConfirmedForPrefill,
    canPrefillIspForm,
    prefillLockedByCompletedPdf,
    prefillBlockedReasons,
    visitLocationSummary,
    applyVisitLocationToPreview,
    canUploadClinical,
    canVerifyFormPreview,
    canSendSwInvite,
    isOverrideYes,
    applyMswAdminOverrideToAnswers,
    workflowStatus,
    adminOverrideMsw,
    adminOverrideRn,
    importedCompletedIsp,
    rnAlreadySigned,
    awaitingRnSignature,
    canFirstReview,
    swAlreadySigned,
    canFinalReview,
    canBypassRnSignaturesForDownload,
    canDownloadPacket,
    sentToRnLabel,
    canResendToRnForNewSignature,
    getIdToken,
    refreshAssignmentActivity,
  };
}
