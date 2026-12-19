import type { AlftTrackerState } from './use-alft-tracker-state';
import type { useAlftTrackerQueue } from './use-alft-tracker-queue';
import { AGENCY_NAME, AlftAssignmentQueueRow, BLOCKING_REQUIRED_PREFILL_FIELDS, REQUIRED_PREFILL_FIELDS, StandaloneUpload, getRequiredValueFromAssignmentRow, getRequiredValueFromResolvedOrAssignment, resolvePrefillSourceMode, toIsoTimestamp, toLabel, toMmDdYyyyOrRaw, toTitleCaseCity } from './components/alft-tracker-helpers';
import { DEFAULT_ALFT_RN_LICENSE_NUMBER, isDefaultAlftRnName } from '@/lib/alft-rn-defaults';
import { addDoc, arrayUnion, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { applyAlftConditionalAnswerGates } from '@/lib/alft-form-rules';
import { canonicalizeAlftPacketAnswers, normalizeAlftAnswersCapitalization } from '@/lib/alft-proper-case';
import { createInitialExactAlftAnswers } from '@/components/alft/ExactAlftQuestionnaire';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { normalizeIspAssessmentPurpose } from '@/lib/isp-visit-location';
import { parseMedListAttachment } from '@/components/alft/AlftMedListUpload';
import { resolveEffectiveRnRecommendedTier } from '@/lib/alft-tier-recommendation';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth, useFirestore, useStorage } from '@/firebase';
import { useCallback, useEffect } from 'react';
import { useToast } from '@/hooks/use-toast';

export function useAlftTrackerWorkflow({ state, queue, user, firestore, storage, auth, toast }: { state: AlftTrackerState; queue: ReturnType<typeof useAlftTrackerQueue>; user: ReturnType<typeof useAdmin>['user']; firestore: ReturnType<typeof useFirestore>; storage: ReturnType<typeof useStorage>; auth: ReturnType<typeof useAuth>; toast: ReturnType<typeof useToast>['toast'] }) {
  const { setStartingWorkflowFor, setVerifyingMemberId, skipEditAutosaveRef, setEditExactAnswers, setEditTransitionSummary, setEditRequestedActions, setEditBarriersAndRisks, setEditAdditionalNotes, setEditMedListAttachment, setEditConfirmEdits, setEditRnTierAdminReviewed, setEditRnTierAdminNotes, setEditAdminTierAgree, setEditAdminTierPick, setEditAutosaveAt, setEditAutosaveStatus, setEditRow, setEditOpen, rows, editRow, editOpen, assignRow, staffOptions, assignUid, assignKind, setAssignOpen, setAssignRow, revRow, revFile, revUploading, setRevUploading, setRevProgress, revNote, setRevOpen, setRevRow, swSupportUploadFiles, swSupportUploading, setSwSupportUploading, setSwSupportUploadProgress, swSupportUploadLabel, setSwSupportUploadFiles, setSwSupportUploadLabel, setApprovePreviewRow, setApprovePreviewOpen, approvePreviewRow, editSavingRef, editTransitionSummary, editExactAnswers, editRequestedActions, setEditSaving, editBarriersAndRisks, editAdditionalNotes, editMedListAttachment } = state;
  const { findAssignmentForUpload, editRouteId, requireEditConfirm, managerActionsOnly, requestSignatures } = queue;

  const startWorkflowFromIntake = useCallback(
    async (
      row: AlftAssignmentQueueRow,
      opts?: { skipVerificationCheck?: boolean; overrideRecipientEmail?: string; customEmailBody?: string }
    ) => {
      if (!auth?.currentUser) {
        toast({ title: 'Sign in required', description: 'Please sign in and retry.', variant: 'destructive' });
        return;
      }
      const memberId = String(row.memberId || row.id || '').trim();
      if (!memberId) return;
      const skipVerificationCheck = Boolean(opts?.skipVerificationCheck);
      if (!skipVerificationCheck && !Boolean((row.verificationSignoff as any)?.verified)) {
        toast({
          title: 'Step 1 required',
          description: 'Open the verification tool and check the verification checkbox before sending SW notice.',
          variant: 'destructive',
        });
        return;
      }
      setStartingWorkflowFor(row.memberId || row.id);
      try {
        const idToken = await auth.currentUser.getIdToken();
        const dummyEmail = String(opts?.overrideRecipientEmail || '').trim().toLowerCase();
        const customEmailBody = String(opts?.customEmailBody || '').trim();
        const rowPrefillPurpose = String(row.prefillPurpose || '').trim();
        const prefillPurpose =
          rowPrefillPurpose === 'initial' || rowPrefillPurpose === 'change_condition' || rowPrefillPurpose === 'review'
            ? rowPrefillPurpose
            : '';
        if (!prefillPurpose) {
          toast({
            title: 'Purpose of assessment required',
            description:
              'Set Initial, Change of Condition, or Review in ISP Workflow (step 4) before sending the SW invite.',
            variant: 'destructive',
          });
          return;
        }
        const prefillSourceMode = resolvePrefillSourceMode(row);
        let resolved: Record<string, string> = {};
        let caspioSourceRecord: Record<string, unknown> = {};
        if (prefillSourceMode === 'caspio_selected_fields') {
          const prefillRes = await fetch('/api/alft/prefill/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken, memberId }),
            cache: 'no-store',
          });
          const prefillData = (await prefillRes.json().catch(() => ({}))) as any;
          if (!prefillRes.ok || !prefillData?.ok) {
            throw new Error(String(prefillData?.error || `Could not validate required prefill fields (HTTP ${prefillRes.status})`));
          }
          resolved = (prefillData?.resolved || {}) as Record<string, string>;
          caspioSourceRecord =
            prefillData?.source && typeof prefillData.source === 'object'
              ? (prefillData.source as Record<string, unknown>)
              : {};
          const missing = BLOCKING_REQUIRED_PREFILL_FIELDS.filter(
            ({ key }) => !getRequiredValueFromResolvedOrAssignment(row, key, resolved)
          );
          if (missing.length > 0) {
            const shortList = missing.slice(0, 8).map((m) => m.label).join(', ');
            throw new Error(
              `Required prefill fields are missing in Caspio (${missing.length}): ${shortList}${missing.length > 8 ? ', ...' : ''}`
            );
          }
        }
        const pick = (key: string, fallback = '') => String(resolved?.[key] || '').trim() || fallback;
        const pickCity = (key: string, fallback = '') => toTitleCaseCity(pick(key, fallback));
        const ispContactFirst = pick('isp_contact_first', '');
        const ispContactLast = pick('isp_contact_last', '');
        const ispContactNameFromParts = [ispContactFirst, ispContactLast].filter(Boolean).join(' ').trim();
        const responderName = pick('p1_other_responder_name', ispContactNameFromParts || row.ispContactName || '');
        const responderRelationship = pick('p1_other_responder_relationship', row.ispContactRelationship || '');
        const ispContactPhone = pick('isp_contact_phone', row.ispContactPhone || '');
        const ispContactEmail = pick('isp_contact_email', row.ispContactEmail || '');
        const ispContactConfirmDate = pick('isp_contact_confirm_date', row.ispContactConfirmDate || '');
        const responderFlagRaw = pick(
          'p1_other_responder',
          responderName || responderRelationship ? 'yes' : 'no'
        ).toLowerCase();
        const otherResponder = responderFlagRaw === 'yes' ? 'yes' : 'no';
        const res = await fetch('/api/alft/workflow/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken,
            member: {
              id: memberId,
              memberName: pick('p1_member_name', String(row.memberName || '').replace(/\s+\d+$/, '').trim()),
              memberFirstName: pick('p1_first_name', row.memberFirstName || ''),
              memberLastName: pick('p1_last_name', row.memberLastName || ''),
              memberMrn: pick('p1_mrn', row.memberMrn || ''),
              birthDate: pick('p1_dob', row.birthDate || ''),
              memberSex: pick('p1_sex', row.memberSex || ''),
              memberPrimaryLanguage: pick('p1_primary_language', row.memberPrimaryLanguage || ''),
              memberPhone: pick('p1_phone', row.memberPhone || ''),
              ispCurrentAddressStreet: pick('p2_current_street', pick('isp_location_address', '')),
              ispCurrentAddressCity: pickCity('p2_current_city', pick('isp_location_city', '')),
              ispCurrentAddressState: pick('p2_current_state', pick('isp_location_state', '')),
              ispCurrentAddressZip: pick('p2_current_zip', pick('isp_location_zip', '')),
              currentLocationType: pick('p2_current_type', pick('isp_location_type', '')),
              currentLocationTypeOther: pick('p2_current_type_other', pick('isp_location_type', '')),
              assessmentSite: pick('p2_assessment_site', row.assessmentSite || ''),
              homeAddressStreet: pick('p2_home_street', row.homeAddressStreet || ''),
              homeAddressCity: pickCity('p2_home_city', row.homeAddressCity || ''),
              homeAddressState: pick('p2_home_state', row.homeAddressState || ''),
              homeAddressZip: pick('p2_home_zip', row.homeAddressZip || ''),
              ispFacilityName: pick('p2_facility_name', pick('isp_location_name', '')),
              ispCurrentLocation: pick('p2_facility_name', pick('isp_location_name', '')),
              ispContactPhone: ispContactPhone,
              ispContactName: responderName || ispContactNameFromParts || row.ispContactName || '',
              ispContactRelationship: responderRelationship,
              ispContactEmail: ispContactEmail,
              ispContactConfirmDate: ispContactConfirmDate,
              otherResponder,
              otherResponderName: responderName,
              otherResponderRelationship: responderRelationship,
              alftPlanId: pick('p1_plan_id', row.memberMrn || row.alftPlanId || ''),
              prefillSourceMode,
              caspioSourceRecord,
              swId: row.assignedSwId || '',
              socialWorkerAssigned: row.assignedSwName || '',
              assignedSwEmail: row.assignedSwEmail || '',
              ...(prefillPurpose ? { prefillPurpose } : {}),
            },
            customEmailBody: customEmailBody || undefined,
            overrideRecipientEmail: dummyEmail || undefined,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as any;
        if (!res.ok || !data?.success) {
          throw new Error(String(data?.error || `Failed to start workflow (HTTP ${res.status})`));
        }
        const sentTo = String(data?.sw?.swEmail || row.assignedSwEmail || '').trim();
        toast({
          title: 'Workflow notice sent',
          description: dummyEmail
            ? `${row.memberName || 'Member'} invite sent/re-sent to dummy email ${dummyEmail}.`
            : `${row.memberName || 'Member'} invite sent/re-sent to ${sentTo || 'assigned social worker email'}.`,
        });
      } catch (e: any) {
        toast({
          title: 'Could not send SW notice',
          description: e?.message || 'Try again.',
          variant: 'destructive',
        });
      } finally {
        setStartingWorkflowFor('');
      }
    },
    [auth?.currentUser, toast]
  );

  const setVerificationForMember = useCallback(
    async (row: AlftAssignmentQueueRow, checked: boolean) => {
      if (!firestore || !user?.uid) {
        toast({ title: 'Sign in required', description: 'Please sign in and retry.', variant: 'destructive' });
        return;
      }
      const memberId = String(row.memberId || row.id || '').trim();
      if (!memberId) return;
      setVerifyingMemberId(memberId);
      try {
        const actorEmail = toLabel(user.email).toLowerCase() || null;
        const actorName = toLabel((user as any)?.displayName) || actorEmail || user.uid;
        await updateDoc(doc(firestore, 'alft_assignments', memberId), {
          verificationSignoff: checked
            ? {
                verified: true,
                verifiedAt: serverTimestamp(),
                verifiedByUid: user.uid,
                verifiedByEmail: actorEmail,
                verifiedByName: actorName,
              }
            : {
                verified: false,
                verifiedAt: null,
                verifiedByUid: null,
                verifiedByEmail: null,
                verifiedByName: null,
                clearedAt: serverTimestamp(),
                clearedByUid: user.uid,
                clearedByEmail: actorEmail,
                clearedByName: actorName,
              },
          updatedAt: serverTimestamp(),
        });
      } catch (e: any) {
        toast({
          title: 'Could not update verification checkbox',
          description: e?.message || 'Please retry.',
          variant: 'destructive',
        });
      } finally {
        setVerifyingMemberId('');
      }
    },
    [firestore, toast, user]
  );

  const openEdit = useCallback((row: StandaloneUpload) => {
    const seed = createInitialExactAlftAnswers();
    const raw = row?.alftForm?.exactPacketAnswers;
    const merged: Record<string, string | string[]> = { ...seed };
    if (raw && typeof raw === 'object') {
      Object.entries(raw as Record<string, unknown>).forEach(([k, v]) => {
        if (Array.isArray(v)) merged[k] = v.map((x) => String(x || ''));
        else merged[k] = String(v ?? '');
      });
    }
    // Backward compatibility after renaming the post-med list commentary field.
    if (!String(merged.p13_commentary_section || '').trim() && String((merged as any).p14_post_med_table_commentary || '').trim()) {
      merged.p13_commentary_section = String((merged as any).p14_post_med_table_commentary || '');
    }
    const assignmentRow = findAssignmentForUpload(row);
    const staffName = String((user as any)?.displayName || user?.email || '').trim();
    const applyIfBlank = (key: string, value: unknown) => {
      const nextValue = String(value ?? '').trim();
      if (!nextValue) return;
      const current = String(merged[key] ?? '').trim();
      if (!current) merged[key] = nextValue;
    };
    applyIfBlank('p1_agency', AGENCY_NAME);
    applyIfBlank('p1_member_name', String(row.memberName || '').replace(/\s+\d+$/, '').trim());
    applyIfBlank('p1_mrn', row.medicalRecordNumber || '');
    applyIfBlank('p1_plan_id', row.medicalRecordNumber || '');
    applyIfBlank('p1_assessor_name', assignmentRow?.assignedSwName || row.uploaderName || staffName);
    applyIfBlank('p2_facility_name', row?.alftForm?.facilityName || '');
    {
      const purposeFromPacket = normalizeIspAssessmentPurpose(merged.p1_purpose);
      const purposeFromRow = normalizeIspAssessmentPurpose(
        (row as any)?.prefillPurpose || assignmentRow?.prefillPurpose
      );
      const purpose = purposeFromPacket || purposeFromRow;
      if (purpose) merged.p1_purpose = purpose;
      else merged.p1_purpose = '';
    }
    if (assignmentRow) {
      REQUIRED_PREFILL_FIELDS.forEach(({ key }) => {
        const fromAssignment = getRequiredValueFromAssignmentRow(assignmentRow, key);
        applyIfBlank(key, key === 'p1_dob' ? toMmDdYyyyOrRaw(fromAssignment) : fromAssignment);
      });
      applyIfBlank('p1_plan_id', assignmentRow.memberMrn || assignmentRow.alftPlanId || '');
    }
    const forcedMrn = String(assignmentRow?.memberMrn || row.medicalRecordNumber || '').trim();
    if (forcedMrn) {
      merged.p1_mrn = forcedMrn;
      merged.p1_plan_id = forcedMrn;
    }
    const memberFirst = String(merged.p1_first_name || '').replace(/\s+\d+$/, '').trim();
    const memberLast = String(merged.p1_last_name || '').replace(/\s+\d+$/, '').trim();
    const rawMemberName = String(merged.p1_member_name || '').trim();
    if (memberFirst || memberLast) {
      merged.p1_member_name = `${memberFirst} ${memberLast}`.trim();
    } else if (rawMemberName) {
      if (rawMemberName.includes(',')) {
        const [ln, fn] = rawMemberName
          .split(',', 2)
          .map((part) => String(part || '').replace(/\s+\d+$/, '').trim());
        merged.p1_member_name = `${fn || ''} ${ln || ''}`.trim();
      } else {
        merged.p1_member_name = rawMemberName.replace(/\s+\d+$/, '').trim();
      }
    }
    const rawAssessmentDate = String(merged.p1_assessment_date || '').trim();
    const isoAssessmentDate = rawAssessmentDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (isoAssessmentDate) {
      merged.p1_assessment_date = `${isoAssessmentDate[2].padStart(2, '0')}-${isoAssessmentDate[3].padStart(2, '0')}-${isoAssessmentDate[1]}`;
    }
    merged.p1_agency = AGENCY_NAME;
    // Reflect actual RN e-sign timestamp on the form (name/license alone do not mean signed).
    const rnSignedIso =
      toIsoTimestamp((row as any)?.alftSignature?.rnSignedAt) ||
      toIsoTimestamp((row as any)?.alftForm?.rnSignedAt) ||
      toIsoTimestamp((row as any)?.alftForm?.exactPacketAnswers?.p14_rn_signed_at) ||
      toIsoTimestamp(merged.p14_rn_signed_at);
    if (rnSignedIso) merged.p14_rn_signed_at = rnSignedIso;
    else merged.p14_rn_signed_at = '';
    const swSignedIso =
      toIsoTimestamp((row as any)?.alftSignature?.mswSignedAt) ||
      toIsoTimestamp((row as any)?.alftForm?.swSignedAt) ||
      toIsoTimestamp(merged.p14_sw_signed_at);
    if (swSignedIso) merged.p14_sw_signed_at = swSignedIso;
    // Prefer RN name/license from signature payload when present.
    const rnName = String((row as any)?.alftSignature?.rnSignedName || merged.p14_rn_print_name || '').trim();
    const rnLicense = String((row as any)?.alftForm?.exactPacketAnswers?.p14_license_number || merged.p14_license_number || '').trim();
    if (rnName) merged.p14_rn_print_name = rnName;
    if (isDefaultAlftRnName(rnName)) merged.p14_license_number = DEFAULT_ALFT_RN_LICENSE_NUMBER;
    else if (rnLicense) merged.p14_license_number = rnLicense;
    const rnTier = String(
      resolveEffectiveRnRecommendedTier(row).tier ||
        (row as any)?.alftRnTierRecommendation?.tier ||
        (row as any)?.alftForm?.exactPacketAnswers?.p14_rn_recommended_tier ||
        merged.p14_rn_recommended_tier ||
        ''
    ).trim();
    if (rnTier) merged.p14_rn_recommended_tier = rnTier;
    const adminTier = String(
      (row as any)?.alftManagerReview?.adminApprovedTier ||
        (row as any)?.alftManagerReview?.rnRecommendedTier ||
        (row as any)?.alftForm?.exactPacketAnswers?.p14_admin_approved_tier ||
        merged.p14_admin_approved_tier ||
        ''
    ).trim();
    if (adminTier) merged.p14_admin_approved_tier = adminTier;
    skipEditAutosaveRef.current = true;
    setEditExactAnswers(
      applyAlftConditionalAnswerGates(
        canonicalizeAlftPacketAnswers(normalizeAlftAnswersCapitalization(merged))
      ) as Record<
        string,
        string | string[]
      >
    );
    setEditTransitionSummary(String(row?.alftForm?.transitionSummary || ''));
    setEditRequestedActions(String(row?.alftForm?.requestedActions || ''));
    setEditBarriersAndRisks(String(row?.alftForm?.barriersAndRisks || ''));
    setEditAdditionalNotes(String(row?.alftForm?.additionalNotes || ''));
    setEditMedListAttachment(
      parseMedListAttachment((row as any)?.alftForm?.medListAttachment) ||
        parseMedListAttachment((assignmentRow as any)?.medListAttachment) ||
        null
    );
    setEditConfirmEdits(false);
    const existingTierRec = (row as any)?.alftRnTierRecommendation || null;
    setEditRnTierAdminReviewed(Boolean(existingTierRec?.adminReviewedAtIso));
    setEditRnTierAdminNotes(String(existingTierRec?.adminNotes || '').trim());
    {
      const priorRnTier = String(existingTierRec?.tier || '').trim();
      const priorAdminTier = String(existingTierRec?.adminApprovedTier || '').trim();
      if (existingTierRec?.adminReviewedAtIso && /^[1-5]$/.test(priorAdminTier) && priorAdminTier !== priorRnTier) {
        setEditAdminTierAgree('no');
        setEditAdminTierPick(priorAdminTier);
      } else if (existingTierRec?.adminReviewedAtIso) {
        setEditAdminTierAgree('yes');
        setEditAdminTierPick('');
      } else {
        setEditAdminTierAgree('');
        setEditAdminTierPick('');
      }
    }
    setEditAutosaveAt(null);
    setEditAutosaveStatus('idle');
    setEditRow(row);
    setEditOpen(true);
  }, [findAssignmentForUpload, user]);

  useEffect(() => {
    if (!editRouteId) return;
    const target = rows.find((r) => r.id === editRouteId);
    if (!target) return;
    if (editRow?.id === target.id && editOpen) return;
    openEdit(target);
  }, [editRouteId, rows, editRow?.id, editOpen, openEdit]);

  // Soft-nav back to the pending list (no ?edit=) must close the editor so list + review
  // never share one page.
  useEffect(() => {
    if (editRouteId) return;
    setEditOpen(false);
    setEditRow(null);
    setEditConfirmEdits(false);
  }, [editRouteId]);

  const sendAssignmentNotification = async (targetUid: string, payload: Record<string, any>) => {
    if (!firestore) return;
    const uid = String(targetUid || '').trim();
    if (!uid) return;
    try {
      await addDoc(collection(firestore, 'staff_notifications'), {
        userId: uid,
        title: payload.title,
        message: payload.message,
        type: payload.type,
        priority: 'Priority',
        status: 'Open',
        isRead: false,
        timestamp: serverTimestamp(),
        actionUrl: payload.actionUrl,
        standaloneUploadId: payload.standaloneUploadId,
        memberName: payload.memberName,
        healthPlan: payload.healthPlan,
        memberClientId: payload.memberClientId,
        createdBy: user?.uid || null,
        createdByName: (user as any)?.displayName || (user as any)?.email || 'Staff',
        senderName: (user as any)?.displayName || (user as any)?.email || 'Staff',
        senderId: user?.uid || null,
        followUpRequired: Boolean(payload.followUpRequired),
        followUpDate: payload.followUpDate || null,
      });
    } catch (e) {
      console.warn('Failed to send assignment notification:', e);
    }
  };

  const saveAssignment = async () => {
    if (!firestore || !assignRow) return;
    const selected = staffOptions.find((s) => s.uid === assignUid);
    if (!selected) {
      toast({ title: 'Select a staff member', description: 'Choose who to assign this ALFT to.', variant: 'destructive' });
      return;
    }
    try {
      const base = {
        updatedAt: serverTimestamp(),
      } as Record<string, any>;
      const patch =
        assignKind === 'rn'
          ? {
              ...base,
              alftRnUid: selected.uid,
              alftRnName: selected.label,
              alftRnEmail: selected.email,
              alftRnAssignedAt: serverTimestamp(),
              'alftCollaboration.allowAllPartiesEdit': true,
              'alftCollaboration.editableRoleKeys': ['social_worker', 'staff', 'rn', 'admin', 'super_admin'],
              'alftCollaboration.editableUids': arrayUnion(selected.uid),
              'alftCollaboration.updatedAt': serverTimestamp(),
            }
          : {
              ...base,
              alftStaffUid: selected.uid,
              alftStaffName: selected.label,
              alftStaffEmail: selected.email,
              alftStaffAssignedAt: serverTimestamp(),
              'alftCollaboration.allowAllPartiesEdit': true,
              'alftCollaboration.editableRoleKeys': ['social_worker', 'staff', 'rn', 'admin', 'super_admin'],
              'alftCollaboration.editableUids': arrayUnion(selected.uid),
              'alftCollaboration.updatedAt': serverTimestamp(),
            };
      await updateDoc(doc(firestore, 'standalone_upload_submissions', assignRow.id), patch);

      await sendAssignmentNotification(selected.uid, {
        title: assignKind === 'rn' ? 'ALFT assigned (RN)' : 'ALFT assigned (Staff review)',
        message: `${assignRow.memberName || 'Member'} • MRN ${assignRow.medicalRecordNumber || '—'}\nUploaded by: ${
          assignRow.uploaderName || assignRow.uploaderEmail || 'Social Worker'
        }`,
        type: 'alft_assigned',
        actionUrl: `/admin/alft-tracker?focus=${encodeURIComponent(assignRow.id)}`,
        standaloneUploadId: assignRow.id,
        memberName: assignRow.memberName,
        healthPlan: assignRow.healthPlan || '',
        memberClientId: assignRow.medicalRecordNumber || '',
      });

      toast({
        title: 'Assigned',
        description: `${assignKind === 'rn' ? 'RN' : 'Staff'} assigned and notified via My Notifications/My Notifications.`,
      });
      setAssignOpen(false);
      setAssignRow(null);
    } catch (e: any) {
      toast({ title: 'Assignment failed', description: e?.message || 'Could not save assignment.', variant: 'destructive' });
    }
  };

  const uploadRevision = async () => {
    if (!revRow || !firestore || !storage) return;
    if (!revFile) {
      toast({ title: 'Select a file', description: 'Choose the revised ALFT file to upload.', variant: 'destructive' });
      return;
    }
    if (revUploading) return;
    setRevUploading(true);
    setRevProgress(0);
    try {
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const safeName = revFile.name.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_').slice(0, 160);
      const storagePath = `admin_uploads/alft-revisions/${revRow.id}/${ts}_${safeName}`;
      const storageRef = ref(storage, storagePath);

      const uploaded = await new Promise<{ downloadURL: string }>((resolve, reject) => {
        const task = uploadBytesResumable(storageRef, revFile);
        task.on(
          'state_changed',
          (snap) => {
            const pct = (snap.bytesTransferred / snap.totalBytes) * 100;
            setRevProgress(Math.max(1, Math.min(99, Math.round(pct))));
          },
          (err) => reject(err),
          async () => {
            const downloadURL = await getDownloadURL(task.snapshot.ref);
            resolve({ downloadURL });
          }
        );
      });

      const revision = {
        fileName: revFile.name,
        downloadURL: uploaded.downloadURL,
        storagePath,
        uploadedByName: toLabel((user as any)?.displayName) || null,
        uploadedByEmail: toLabel((user as any)?.email) || null,
        uploadedAt: serverTimestamp(),
        note: toLabel(revNote) || null,
      };

      await updateDoc(doc(firestore, 'standalone_upload_submissions', revRow.id), {
        alftRevisions: arrayUnion(revision as any),
        alftRnRevisionUploadedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as any);

      toast({ title: 'Revision uploaded', description: 'Saved revised file and refreshed timestamps for notifications.' });
      setRevOpen(false);
      setRevRow(null);
    } catch (e: any) {
      console.error('ALFT revision upload failed:', e);
      toast({ title: 'Upload failed', description: e?.message || 'Could not upload revision.', variant: 'destructive' });
    } finally {
      setRevUploading(false);
      setRevProgress(0);
    }
  };

  const uploadSwPortalSupportFile = async (row: AlftAssignmentQueueRow) => {
    if (!row || !firestore || !storage) return;
    if (!swSupportUploadFiles.length) {
      toast({ title: 'Select files', description: 'Choose one or more support files to upload (e.g., 602, facesheet).', variant: 'destructive' });
      return;
    }
    if (swSupportUploading) return;
    const memberKey = String(row.memberId || row.id || '').trim();
    if (!memberKey) {
      toast({ title: 'Missing member', description: 'Could not resolve assignment member ID.', variant: 'destructive' });
      return;
    }
    setSwSupportUploading(true);
    setSwSupportUploadProgress(0);
    try {
      const uploadedSupportFiles: Array<Record<string, unknown>> = [];
      const totalFiles = swSupportUploadFiles.length;
      for (let index = 0; index < swSupportUploadFiles.length; index += 1) {
        const file = swSupportUploadFiles[index];
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const safeName = file.name.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '_').slice(0, 160);
        const storagePath = `admin_uploads/alft-sw-portal-support/${memberKey}/${ts}_${safeName}`;
        const storageRef = ref(storage, storagePath);

        const uploaded = await new Promise<{ downloadURL: string }>((resolve, reject) => {
          const contentType =
            String(file.type || '').trim() || (/\.pdf$/i.test(file.name) ? 'application/pdf' : '');
          const task = uploadBytesResumable(
            storageRef,
            file,
            contentType
              ? {
                  contentType,
                  customMetadata: {
                    label: toLabel(swSupportUploadLabel) || '',
                    originalFileName: file.name.slice(0, 180),
                  },
                }
              : undefined
          );
          task.on(
            'state_changed',
            (snap) => {
              const pct = snap.totalBytes > 0 ? (snap.bytesTransferred / snap.totalBytes) * 100 : 0;
              const overall = ((index + pct / 100) / totalFiles) * 100;
              setSwSupportUploadProgress(Math.max(1, Math.min(99, Math.round(overall))));
            },
            (err) => reject(err),
            async () => {
              const downloadURL = await getDownloadURL(task.snapshot.ref);
              resolve({ downloadURL });
            }
          );
        });

        uploadedSupportFiles.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          label: toLabel(swSupportUploadLabel) || null,
          fileName: file.name,
          downloadURL: uploaded.downloadURL,
          storagePath,
          uploadedAtIso: new Date().toISOString(),
          uploadedByName: toLabel((user as any)?.displayName) || null,
          uploadedByEmail: toLabel((user as any)?.email) || null,
        });
      }

      await updateDoc(doc(firestore, 'alft_assignments', memberKey), {
        swPortalSupportFiles: arrayUnion(...(uploadedSupportFiles as any[])),
        updatedAt: serverTimestamp(),
      } as any);

      try {
        const idToken = await auth.currentUser?.getIdToken?.();
        if (idToken) {
          await fetch('/api/alft/clinical-files-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              idToken,
              memberId: memberKey,
              swEmail: toLabel(row.assignedSwEmail) || undefined,
              swName: toLabel(row.assignedSwName) || undefined,
              files: uploadedSupportFiles.map((file) => ({
                fileName: file.fileName,
                label: file.label,
              })),
            }),
          });
        }
      } catch (notifyError) {
        console.warn('Clinical file notify error:', notifyError);
      }

      toast({
        title: uploadedSupportFiles.length > 1 ? 'Support files uploaded' : 'Support file uploaded',
        description: 'These files are now visible to the social worker. Note sent when SW email is on file.',
      });
      setSwSupportUploadFiles([]);
      setSwSupportUploadLabel('');
    } catch (e: any) {
      toast({ title: 'Upload failed', description: e?.message || 'Could not upload support file.', variant: 'destructive' });
    } finally {
      setSwSupportUploading(false);
      setSwSupportUploadProgress(0);
    }
  };

  const markSentForSignature = (row: StandaloneUpload) => {
    if (!requireEditConfirm('approving to RN')) return;
    if (managerActionsOnly) {
      setApprovePreviewRow(row);
      setApprovePreviewOpen(true);
      return;
    }
    void requestSignatures(row);
  };

  const confirmApproveToRn = async () => {
    if (!approvePreviewRow) return;
    if (!requireEditConfirm('approving to RN')) return;
    setApprovePreviewOpen(false);
    await requestSignatures(approvePreviewRow);
    setApprovePreviewRow(null);
    setEditConfirmEdits(false);
  };

  const saveEdit = async (opts?: { silent?: boolean }): Promise<boolean> => {
    if (!editRow) return false;
    if (!auth?.currentUser) {
      if (!opts?.silent) {
        toast({ title: 'Not signed in', description: 'Please sign in again to save ALFT edits.', variant: 'destructive' });
      }
      return false;
    }
    // Wait briefly if another save/autosave is in flight so Approve isn't blocked forever.
    if (editSavingRef.current) {
      for (let i = 0; i < 40 && editSavingRef.current; i += 1) {
        await new Promise((r) => setTimeout(r, 250));
      }
      if (editSavingRef.current) {
        if (!opts?.silent) {
          toast({
            variant: 'destructive',
            title: 'Save still in progress',
            description: 'Wait a moment for autosave to finish, then try Approved and download again.',
          });
        }
        return false;
      }
    }
    const summary =
      String(editTransitionSummary || '').trim() ||
      String((editExactAnswers as any)?.p13_commentary_section || '').trim() ||
      'ALFT form updated by Kaiser staff.';
    const actions =
      String(editRequestedActions || '').trim() ||
      'Review digital ALFT form. RN (Leslie) adds comments/signature, John completes final review, then the packet is sent/printed to Jocelyn.';
    try {
      editSavingRef.current = true;
      setEditSaving(true);
      if (opts?.silent) setEditAutosaveStatus('saving');
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/alft/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: editRow.id,
          exactPacketAnswers: { ...editExactAnswers, p1_agency: AGENCY_NAME },
          transitionSummary: summary,
          requestedActions: actions,
          barriersAndRisks: String(editBarriersAndRisks || '').trim() || null,
          additionalNotes: String(editAdditionalNotes || '').trim() || null,
          medListAttachment: editMedListAttachment || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || `Save failed (HTTP ${res.status})`));
      }
      setEditAutosaveAt(new Date().toISOString());
      setEditAutosaveStatus('saved');
      if (!opts?.silent) {
        toast({
          title: 'ALFT form updated',
          description: 'Changes saved to Firestore.',
        });
      }
      return true;
    } catch (e: any) {
      setEditAutosaveStatus('error');
      if (!opts?.silent) {
        toast({ title: 'Could not save ALFT form', description: e?.message || 'Save failed.', variant: 'destructive' });
      }
      return false;
    } finally {
      editSavingRef.current = false;
      setEditSaving(false);
    }
  };

  return {
    startWorkflowFromIntake,
    setVerificationForMember,
    openEdit,
    sendAssignmentNotification,
    saveAssignment,
    uploadRevision,
    uploadSwPortalSupportFile,
    markSentForSignature,
    confirmApproveToRn,
    saveEdit,
  } as const;
}
