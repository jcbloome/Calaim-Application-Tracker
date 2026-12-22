import type { AlftTrackerState } from './use-alft-tracker-state';
import { AlftAssignmentQueueRow, DEFAULT_PRE_REVIEW_MANAGER_EMAIL, DEFAULT_PRE_REVIEW_MANAGER_NAME, DEFAULT_SIGNATURE_PHONE, StaffOption, StandaloneUpload, fmtTimeline, hasRnElectronicallySigned, isAlft, matchesAllTokens, toLabel, toMs, toTitleCaseCity } from './components/alft-tracker-helpers';
import { SW_LOGIN_URL, SW_PORTAL_INVOICES_URL, SW_TIER_DEFINITIONS_URL } from '@/lib/app-urls';
import { swTierWordingInviteText } from '@/lib/alft-tier-wording-guide';
import { swIspInvoiceInviteText } from '@/lib/sw-isp-invoice';
import { alftActionAudience, overlayAlftAssignmentWorkflow } from '@/lib/alft-workflow-status';
import { collection, doc, getDoc, getDocs, onSnapshot } from 'firebase/firestore';
import { formatIspContactBlockForSwEmail } from '@/lib/isp-visit-location';
import { sanitizeRelationshipLabel } from '@/lib/sanitize-relationship-label';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth, useFirestore } from '@/firebase';
import { useCallback, useEffect, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useToast } from '@/hooks/use-toast';

export function useAlftTrackerQueue({ state, isAdmin, isSuperAdmin, user, firestore, auth, toast, searchParams }: { state: AlftTrackerState; isAdmin: boolean; isSuperAdmin: boolean; user: ReturnType<typeof useAdmin>['user']; firestore: ReturnType<typeof useFirestore>; auth: ReturnType<typeof useAuth>; toast: ReturnType<typeof useToast>['toast']; searchParams: ReturnType<typeof useSearchParams> }) {
  const { setFocusId, isKaiserStaff, isRnStaff, setSwEmailById, setIsKaiserAssignmentManager, setIsKaiserStaff, setIsRnStaff, setRows, setAssignmentRows, setStaffLoading, setStaffOptions, assignmentRows, swEmailById, search, rows, swEmailPreviewRow, isKaiserAssignmentManager, editConfirmEdits, sigRequestingId, setSigRequestingId, dummySendRnEmail, setSigDialog, setSigDialogOpen, editRow, swEmailPreviewEditableBody } = state;
  const editRouteId = String(searchParams?.get('edit') || '').trim();
  const isEditRoute = Boolean(editRouteId);
  const managerActionsOnly = String(searchParams?.get('managerActions') || '').trim() === '1';
  const rnActionsOnly = String(searchParams?.get('rnActions') || '').trim() === '1';
  const actionsQueueOnly = managerActionsOnly || rnActionsOnly;
  const actionsQueueQuery = managerActionsOnly
    ? '&managerActions=1'
    : rnActionsOnly
      ? '&rnActions=1'
      : '';
  const actionsQueueListHref = managerActionsOnly
    ? '/admin/alft-tracker?managerActions=1'
    : rnActionsOnly
      ? '/admin/alft-tracker?rnActions=1'
      : '/admin/alft-tracker';

  useEffect(() => {
    const focus = String(searchParams?.get('focus') || '').trim();
    if (focus) {
      setFocusId(focus);
    }
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!isAdmin && !isKaiserStaff && !isRnStaff) return;
      try {
        const res = await fetch('/api/caspio-staff', { cache: 'no-store' });
        const payload = (await res.json().catch(() => ({}))) as any;
        if (!res.ok || !payload?.success) return;
        const staff = Array.isArray(payload?.staff) ? payload.staff : [];
        const next: Record<string, string> = {};
        staff.forEach((row: any) => {
          const swId = toLabel(row?.sw_id).toLowerCase();
          const email = toLabel(row?.email).toLowerCase();
          if (swId && email && !next[swId]) next[swId] = email;
        });
        if (!cancelled) setSwEmailById(next);
      } catch {
        // best-effort only: queue still works without this fallback map.
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, isKaiserStaff, isRnStaff]);

  useEffect(() => {
    const run = async () => {
      if (!firestore || !user?.uid) {
        setIsKaiserAssignmentManager(false);
        setIsKaiserStaff(false);
        setIsRnStaff(false);
        return;
      }
      try {
        const meSnap = await getDoc(doc(firestore, 'users', user.uid));
        const me = meSnap.exists() ? (meSnap.data() as any) : null;
        setIsKaiserAssignmentManager(Boolean(me?.isKaiserAssignmentManager));
        setIsKaiserStaff(Boolean(me?.isKaiserStaff));
        setIsRnStaff(Boolean(me?.isRnStaff));
      } catch {
        setIsKaiserAssignmentManager(false);
        setIsKaiserStaff(false);
        setIsRnStaff(false);
      }
    };
    void run();
  }, [firestore, user?.uid]);

  useEffect(() => {
    if (!firestore || (!isAdmin && !isKaiserStaff && !isRnStaff)) return;
    const unsub = onSnapshot(
      collection(firestore, 'standalone_upload_submissions'),
      (snap) => {
        const next = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as any[];
        const mapped = next
          .map((r) => ({
            id: toLabel(r.id),
            status: toLabel(r.status || 'pending'),
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            toolCode: toLabel(r.toolCode) || undefined,
            documentType: toLabel(r.documentType),
            files: Array.isArray(r.files) ? r.files : [],
            uploaderName: toLabel(r.uploaderName) || undefined,
            uploaderEmail: toLabel(r.uploaderEmail) || undefined,
            uploaderUid: toLabel(r.uploaderUid) || null,
            memberName: toLabel(r.memberName),
            healthPlan: toLabel(r.healthPlan) || undefined,
            medicalRecordNumber: r.medicalRecordNumber ?? r.kaiserMrn ?? r.mediCalNumber ?? null,
            alftUploadDate: toLabel(r.alftUploadDate) || null,
            prefillPurpose: toLabel(r.prefillPurpose) || null,
            alftForm: (r as any)?.alftForm || null,
            alftCollaboration: (r as any)?.alftCollaboration || null,

            alftRnUid: toLabel(r.alftRnUid) || null,
            alftRnName: toLabel(r.alftRnName) || null,
            alftRnEmail: toLabel(r.alftRnEmail) || null,
            alftRnAssignedAt: r.alftRnAssignedAt,
            alftRnDownloadedAt: r.alftRnDownloadedAt,
            alftRnRevisionUploadedAt: r.alftRnRevisionUploadedAt,

            alftStaffUid: toLabel(r.alftStaffUid) || null,
            alftStaffName: toLabel(r.alftStaffName) || null,
            alftStaffEmail: toLabel(r.alftStaffEmail) || null,
            alftStaffAssignedAt: r.alftStaffAssignedAt,
            alftStaffReviewedAt: r.alftStaffReviewedAt,
            alftStaffDownloadedAt: r.alftStaffDownloadedAt,
            alftLastDownloadLogId: toLabel(r.alftLastDownloadLogId) || null,
            alftLastDownloadName: toLabel(r.alftLastDownloadName) || null,
            alftLastDownloadFileName: toLabel(r.alftLastDownloadFileName) || null,
            sentToIls: Boolean(
              r.sentToIls || r.coverSheetPackageSentAt || r.coverSheetPackageSentAtIso
            ),
            sentToIlsAtIso:
              toLabel(r.sentToIlsAtIso) || toLabel(r.coverSheetPackageSentAtIso) || null,
            sentToIlsManual: Boolean(r.sentToIlsManual),
            coverSheetPackageSentAt: r.coverSheetPackageSentAt || null,
            coverSheetPackageSentAtIso: toLabel(r.coverSheetPackageSentAtIso) || null,
            alftSignature: (r as any)?.alftSignature || null,
            alftManagerReview: (r as any)?.alftManagerReview || null,
            alftManagerPreReview: (r as any)?.alftManagerPreReview || null,
            alftRnTierRecommendation: (r as any)?.alftRnTierRecommendation || null,
            alftSwTierRecommendation: (r as any)?.alftSwTierRecommendation || null,
            alftTierLevelRequest: (r as any)?.alftTierLevelRequest || null,

            alftRevisions: Array.isArray(r.alftRevisions) ? r.alftRevisions : [],
            alftEditHistory: Array.isArray((r as any)?.alftEditHistory) ? (r as any).alftEditHistory : [],
            alftStatusNotes: Array.isArray((r as any)?.alftStatusNotes) ? (r as any).alftStatusNotes : [],
            workflowStatus: toLabel(r.workflowStatus) || null,
            workflowStage: toLabel(r.workflowStage) || null,
            workflowRouting: (r as any)?.workflowRouting || null,
            workflowSteps: (r as any)?.workflowSteps || null,
            workflowStepsAt: (r as any)?.workflowStepsAt || null,
            workflowUpdatedAt: (r as any)?.workflowUpdatedAt || null,
            assignedManager: (r as any)?.assignedManager || null,
            workflowEmailStatus: (r as any)?.workflowEmailStatus || null,
            alftCompletionEmail: (r as any)?.alftCompletionEmail || null,
          }))
          .filter((r) => isAlft(r)) as StandaloneUpload[];
        setRows(mapped);
      },
      () => setRows([])
    );
    return () => unsub();
  }, [firestore, isAdmin, isKaiserStaff, isRnStaff]);

  useEffect(() => {
    if (!firestore || (!isAdmin && !isKaiserStaff && !isRnStaff)) return;
    const unsub = onSnapshot(
      collection(firestore, 'alft_assignments'),
      (snap) => {
        const mapped = snap.docs
          .map((d) => {
            const r = d.data() as any;
            return {
              id: toLabel(d.id),
              memberId: toLabel(r.memberId || d.id),
              memberName: toLabel(r.memberName),
              memberMrn: toLabel(r.memberMrn) || null,
              assignedSwId: toLabel(r.assignedSwId) || null,
              assignedSwName: toLabel(r.assignedSwName) || null,
              assignedSwEmail: toLabel(r.assignedSwEmail) || null,
              memberFirstName: toLabel(r.memberFirstName) || null,
              memberLastName: toLabel(r.memberLastName) || null,
              birthDate: toLabel(r.birthDate) || null,
              memberSex: toLabel(r.memberSex) || null,
              memberPrimaryLanguage: toLabel(r.memberPrimaryLanguage) || null,
              memberPhone: toLabel(r.memberPhone) || null,
              alftPlanId: toLabel(r.alftPlanId) || null,
              ispCurrentAddressStreet: toLabel(r.ispCurrentAddressStreet) || null,
              ispCurrentAddressCity: toTitleCaseCity(toLabel(r.ispCurrentAddressCity)) || null,
              ispCurrentAddressState: toLabel(r.ispCurrentAddressState) || null,
              ispCurrentAddressZip: toLabel(r.ispCurrentAddressZip) || null,
              currentLocationType: toLabel(r.currentLocationType) || null,
              currentLocationTypeOther: toLabel(r.currentLocationTypeOther) || null,
              assessmentSite: toLabel(r.assessmentSite) || null,
              homeAddressStreet: toLabel(r.homeAddressStreet) || null,
              homeAddressCity: toTitleCaseCity(toLabel(r.homeAddressCity)) || null,
              homeAddressState: toLabel(r.homeAddressState) || null,
              homeAddressZip: toLabel(r.homeAddressZip) || null,
              ispFacilityName: toLabel(r.ispFacilityName) || null,
              ispCurrentLocation: toLabel(r.ispCurrentLocation) || null,
              ispContactName: toLabel(r.ispContactName) || null,
              ispContactRelationship: sanitizeRelationshipLabel(toLabel(r.ispContactRelationship)) || null,
              ispContactPhone: toLabel(r.ispContactPhone) || null,
              ispContactEmail: toLabel(r.ispContactEmail) || null,
              ispContactConfirmDate: toLabel(r.ispContactConfirmDate || r.ispContactConfirmField) || null,
              prefillSourceMode: toLabel(r.prefillSourceMode) || null,
              prefillPurpose: toLabel(r.prefillPurpose) || null,
              prefillSourceLabel: toLabel(r.prefillSourceLabel) || null,
              status: toLabel(r.status) || null,
              workflowStatus: toLabel(r.workflowStatus) || null,
              workflowStage: toLabel(r.workflowStage) || null,
              workflowInvites: (r.workflowInvites || null) as any,
              workflowStepsAt: (r.workflowStepsAt || null) as any,
              workflowSteps: (r.workflowSteps || null) as any,
              alftCompletionEmail: (r.alftCompletionEmail || null) as any,
              verificationSignoff: (r.verificationSignoff || null) as any,
              swEmailDeliveryLog: (Array.isArray(r.swEmailDeliveryLog) ? r.swEmailDeliveryLog : null) as any,
              swPortalSupportFiles: (Array.isArray(r.swPortalSupportFiles) ? r.swPortalSupportFiles : null) as any,
              prefillVerification: (r.prefillVerification || null) as any,
              sentToIls: Boolean(
                r.sentToIls || r.coverSheetPackageSentAt || r.coverSheetPackageSentAtIso
              ),
              sentToIlsAtIso:
                toLabel(r.sentToIlsAtIso) || toLabel(r.coverSheetPackageSentAtIso) || null,
              sentToIlsManual: Boolean(r.sentToIlsManual),
              coverSheetPackageSentAt: r.coverSheetPackageSentAt || null,
              coverSheetPackageSentAtIso: toLabel(r.coverSheetPackageSentAtIso) || null,
              updatedAt: r.updatedAt,
            } as AlftAssignmentQueueRow;
          })
          .filter((r) => Boolean(r.memberId) && String(r.status || '').toLowerCase() !== 'completed')
          .sort((a, b) => (toMs(b.updatedAt) || 0) - (toMs(a.updatedAt) || 0));
        setAssignmentRows(mapped);
      },
      () => setAssignmentRows([])
    );
    return () => unsub();
  }, [firestore, isAdmin, isKaiserStaff, isRnStaff]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!firestore || (!isAdmin && !isKaiserStaff && !isRnStaff)) return;
      setStaffLoading(true);
      try {
        const [adminRolesSnap, superAdminRolesSnap, usersSnap] = await Promise.all([
          getDocs(collection(firestore, 'roles_admin')).catch(() => null),
          getDocs(collection(firestore, 'roles_super_admin')).catch(() => null),
          getDocs(collection(firestore, 'users')).catch(() => null),
        ]);
        const adminIds = new Set((adminRolesSnap?.docs || []).map((d) => d.id));
        const superAdminIds = new Set((superAdminRolesSnap?.docs || []).map((d) => d.id));
        const users = (usersSnap?.docs || []).map((d) => ({ uid: d.id, ...(d.data() as any) }));
        const options: StaffOption[] = users
          .map((u: any) => {
            const uid = toLabel(u.uid);
            const email = toLabel(u.email);
            const first = toLabel(u.firstName);
            const last = toLabel(u.lastName);
            const display = toLabel(u.displayName);
            const label = (first || last) ? `${first} ${last}`.trim() : (display || email || uid);
            const role: StaffOption['role'] = superAdminIds.has(uid) ? 'Super Admin' : adminIds.has(uid) ? 'Admin' : 'Staff';
            return { uid, email, label, role };
          })
          .filter((o) => Boolean(o.uid && o.email))
          .sort((a, b) => a.label.localeCompare(b.label));
        if (!cancelled) setStaffOptions(options);
      } finally {
        if (!cancelled) setStaffLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [firestore, isAdmin, isKaiserStaff, isRnStaff]);

  const assignmentRowsWithResolvedSwEmail = useMemo(
    () =>
      assignmentRows.map((row) => {
        if (toLabel(row.assignedSwEmail)) return row;
        const swIdKey = toLabel(row.assignedSwId).toLowerCase();
        const email = swIdKey ? toLabel(swEmailById[swIdKey]).toLowerCase() : '';
        if (!email) return row;
        return { ...row, assignedSwEmail: email };
      }),
    [assignmentRows, swEmailById]
  );

  const assignmentLookup = useMemo(() => {
    const byMrn = new Map<string, AlftAssignmentQueueRow>();
    const byName = new Map<string, AlftAssignmentQueueRow>();
    assignmentRowsWithResolvedSwEmail.forEach((row) => {
      const mrnKey = toLabel(row.memberMrn).toLowerCase();
      const nameKey = toLabel(row.memberName).toLowerCase();
      if (mrnKey && !byMrn.has(mrnKey)) byMrn.set(mrnKey, row);
      if (nameKey && !byName.has(nameKey)) byName.set(nameKey, row);
    });
    return { byMrn, byName };
  }, [assignmentRowsWithResolvedSwEmail]);

  const findAssignmentForUpload = useCallback(
    (row: StandaloneUpload) => {
      const mrnKey = toLabel(row.medicalRecordNumber).toLowerCase();
      if (mrnKey && assignmentLookup.byMrn.has(mrnKey)) return assignmentLookup.byMrn.get(mrnKey) || null;
      const nameKey = toLabel(row.memberName).toLowerCase();
      if (nameKey && assignmentLookup.byName.has(nameKey)) return assignmentLookup.byName.get(nameKey) || null;
      return null;
    },
    [assignmentLookup]
  );

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows
      .map((r) => {
        const assignment = findAssignmentForUpload(r);
        const overlaid = overlayAlftAssignmentWorkflow(r, assignment);
        // Sent to ILS may live on intake and/or assignment — either clears admin queue.
        return {
          ...overlaid,
          sentToIls: Boolean(
            (overlaid as any)?.sentToIls ||
              (assignment as any)?.sentToIls ||
              (overlaid as any)?.coverSheetPackageSentAt ||
              (assignment as any)?.coverSheetPackageSentAt ||
              (overlaid as any)?.coverSheetPackageSentAtIso ||
              (assignment as any)?.coverSheetPackageSentAtIso
          ),
          sentToIlsAtIso:
            toLabel((overlaid as any)?.sentToIlsAtIso) ||
            toLabel((assignment as any)?.sentToIlsAtIso) ||
            toLabel((overlaid as any)?.coverSheetPackageSentAtIso) ||
            toLabel((assignment as any)?.coverSheetPackageSentAtIso) ||
            null,
          coverSheetPackageSentAt:
            (overlaid as any)?.coverSheetPackageSentAt || (assignment as any)?.coverSheetPackageSentAt || null,
          coverSheetPackageSentAtIso:
            toLabel((overlaid as any)?.coverSheetPackageSentAtIso) ||
            toLabel((assignment as any)?.coverSheetPackageSentAtIso) ||
            null,
        } as StandaloneUpload;
      })
      .filter((r) => {
        const statusLower = String((r as any)?.status || '').toLowerCase();
        const workflowStatus = String((r as any)?.workflowStatus || '').toLowerCase();
        if (statusLower === 'removed' || workflowStatus.includes('removed_from_tracker')) return false;
        if (
          Boolean((r as any)?.ispTrackerSoftDeleted) ||
          Boolean((r as any)?.supersededByIntakeId) ||
          workflowStatus.includes('superseded_by_sw_resubmit') ||
          Boolean((r as any)?.removedFromIspTrackerAt)
        ) {
          return false;
        }
        const audience = alftActionAudience(r);
        if (managerActionsOnly && audience !== 'admin') return false;
        if (rnActionsOnly && audience !== 'rn') return false;
        if (!s) return true;
        return matchesAllTokens(s, [
          r.id,
          r.memberName,
          r.medicalRecordNumber,
          r.uploaderName,
          r.uploaderEmail,
          r.alftRnName,
          r.alftStaffName,
        ]);
      })
      .sort((a, b) => {
        if (actionsQueueOnly) {
          const nameCmp = String(a.memberName || '').localeCompare(String(b.memberName || ''), undefined, {
            sensitivity: 'base',
          });
          if (nameCmp !== 0) return nameCmp;
        }
        const aMs = Math.max(toMs(a.updatedAt), toMs(a.createdAt));
        const bMs = Math.max(toMs(b.updatedAt), toMs(b.createdAt));
        return bMs - aMs;
      });
  }, [rows, search, managerActionsOnly, rnActionsOnly, actionsQueueOnly, findAssignmentForUpload]);

  const trackedMemberCount = filtered.length;

  const swEmailPreview = useMemo(() => {
    if (!swEmailPreviewRow) return null;
    const previewResolved =
      ((((swEmailPreviewRow as any)?.prefillVerification || {}) as any)?.resolvedFields || {}) as Record<string, unknown>;
    const pickPreview = (...keys: string[]) => {
      for (const key of keys) {
        const resolvedValue = String(previewResolved?.[key] || '').trim();
        if (resolvedValue) return resolvedValue;
        const rowValue = String((swEmailPreviewRow as any)?.[key] || '').trim();
        if (rowValue) return rowValue;
      }
      return '';
    };
    const memberName = String(swEmailPreviewRow.memberName || 'Member').trim();
    const mrn = String(swEmailPreviewRow.memberMrn || '').trim();
    const swName = String(swEmailPreviewRow.assignedSwName || 'Social Worker').trim();
    const swFirstName = String(swName.includes(',') ? swName.split(',', 2)[1] : swName.split(/\s+/, 2)[0])
      .trim()
      .split(/\s+/, 2)[0] || 'Social Worker';
    const swEmail = String(swEmailPreviewRow.assignedSwEmail || '').trim();
    const assignedByName = String((swEmailPreviewRow as any)?.assignedByName || '').trim();
    const assignedByEmail = String((swEmailPreviewRow as any)?.assignedByEmail || '').trim();
    const assignedByPhone = String((swEmailPreviewRow as any)?.assignedByPhone || '').trim();
    const signaturePhone = DEFAULT_SIGNATURE_PHONE || assignedByPhone;
    const signatureName = assignedByName || DEFAULT_PRE_REVIEW_MANAGER_NAME;
    const signatureEmail = assignedByEmail || DEFAULT_PRE_REVIEW_MANAGER_EMAIL;
    const verified = Boolean(swEmailPreviewRow.verificationSignoff?.verified);
    const contactFirst = pickPreview('isp_contact_first');
    const contactLast = pickPreview('isp_contact_last');
    const contactFromParts = [contactFirst, contactLast].filter(Boolean).join(' ').trim();
    const ispContactName = pickPreview('p1_other_responder_name', 'ispContactName') || contactFromParts;
    const ispContactRelationship = sanitizeRelationshipLabel(
      pickPreview('isp_contact_relationship', 'p1_other_responder_relationship', 'ispContactRelationship')
    );
    const ispFacilityNameRaw = pickPreview(
      'p2_facility_name',
      'isp_location_name',
      'ispFacilityName',
      'ispCurrentLocation'
    );
    const ispFacilityType = pickPreview('p2_current_type', 'isp_location_type', 'currentLocationType');
    const ispStreet = pickPreview('p2_current_street', 'isp_location_address', 'ispCurrentAddressStreet');
    const ispCity = pickPreview('p2_current_city', 'isp_location_city', 'ispCurrentAddressCity');
    const ispState =
      pickPreview('p2_current_state', 'isp_location_state', 'ispCurrentAddressState') || 'CA';
    const ispZip = pickPreview('p2_current_zip', 'isp_location_zip', 'ispCurrentAddressZip');
    const ispAddress = [ispStreet, ispCity, ispState, ispZip].filter(Boolean).join(', ');
    // Do not show a facility/location name when street+city are missing — avoids stale/app-invented names
    // (e.g. "100 Sterling Court") that are not a real Caspio ISP location for this member.
    // State defaults to CA when Caspio leaves ISP_Contact_State blank.
    const ispLocationComplete = Boolean(ispStreet && ispCity && ispZip);
    const ispFacilityName = ispLocationComplete ? ispFacilityNameRaw : '';
    const ispPhone = pickPreview('isp_contact_phone', 'ispContactPhone');
    const ispEmail = pickPreview('isp_contact_email', 'ispContactEmail');
    const ispContact2First = pickPreview('isp_contact_2_first', 'ispContact2First');
    const ispContact2Last = pickPreview('isp_contact_2_last', 'ispContact2Last');
    const ispContact2Relationship = sanitizeRelationshipLabel(
      pickPreview('isp_contact_2_relationship', 'ispContact2Relationship')
    );
    const ispContact2Phone = pickPreview('isp_contact_2_phone', 'ispContact2Phone');
    const ispContact2Email = pickPreview('isp_contact_2_email', 'ispContact2Email');
    const secondaryContactName = [ispContact2First, ispContact2Last].filter(Boolean).join(' ').trim();
    const hasSecondaryIspContact = Boolean(secondaryContactName || ispContact2Relationship || ispContact2Phone || ispContact2Email);
    const hasContactMethod = Boolean(ispPhone);
    const askCaregiverOnArrival = Boolean((swEmailPreviewRow as any)?.askCaregiverOnArrival);
    const ispContactBlock = formatIspContactBlockForSwEmail({
      contactName: ispContactName,
      contactFirst,
      contactLast,
      relationship: ispContactRelationship,
      phone: ispPhone,
      email: ispEmail,
      locationType: ispLocationComplete ? ispFacilityType : '',
      facilityName: ispFacilityName,
      visitLocationSource: String((swEmailPreviewRow as any)?.visitLocationSource || '').trim(),
      askCaregiverOnArrival,
    });
    const hasFacilityTypeOrName = Boolean(
      ispLocationComplete && (ispFacilityType || ispFacilityName)
    );
    const missingIspFields = [
      !ispLocationComplete ? 'ISP address (street, city, state, zip in Caspio)' : '',
      !hasFacilityTypeOrName ? 'Facility type or facility name (Caspio ISP_Contact_Location)' : '',
      !hasContactMethod ? 'ISP contact phone' : '',
    ].filter(Boolean);
    const sentAtMs = Math.max(
      toMs((swEmailPreviewRow as any)?.workflowStepsAt?.swInviteSentAt),
      toMs((swEmailPreviewRow as any)?.workflowInvites?.invitedAt)
    );
    const sentAtLabel = sentAtMs ? fmtTimeline(sentAtMs) : '';
    const alreadySent = Boolean((swEmailPreviewRow as any)?.workflowSteps?.swInviteSent) || sentAtMs > 0;
    const logoPath = '/calaimlogopdf.png';
    return {
      to: swEmail || 'Missing email',
      subject: `ALFT assigned: ${memberName}`,
      canSend: verified && missingIspFields.length === 0,
      alreadySent,
      sentAtLabel,
      missingIspFields,
      logoPath,
      ispContactName,
      ispContactRelationship,
      ispAddress,
      ispFacilityName,
      ispFacilityType,
      ispPhone,
      ispEmail,
      body: [
        `Hi ${swFirstName},`,
        '',
        'We have a client who needs a Kaiser ALFT Care Assessment.',
        '',
        'Client:',
        `${memberName || 'Not provided'}`,
        `Medical Record Number: ${mrn || 'Not provided'}`,
        '',
        'ISP Location:',
        `${ispFacilityName || (ispLocationComplete ? 'Not provided' : 'MISSING — fill ISP location in Caspio')}`,
        `Type: ${ispLocationComplete ? ispFacilityType || 'Not provided' : 'MISSING'}`,
        `Address: ${ispAddress || 'MISSING — no Caspio ISP address'}`,
        '',
        ...ispContactBlock.plainLines,
        ...(hasSecondaryIspContact
          ? [
              '',
              'Secondary ISP Contact:',
              `${secondaryContactName || 'Not provided'} (${ispContact2Relationship || 'Relationship not provided'})`,
              `Tel: ${ispContact2Phone || 'Not provided'}`,
              `Email: ${ispContact2Email || 'Not provided'}`,
            ]
          : []),
        '',
        'Please call the ISP contact to confirm the member is still at the RCFE before you visit.',
        '',
        'Please let me know about the assessment:',
        '- When it’s scheduled',
        '- When it’s completed',
        '',
        'After you submit the ALFT in the portal, it goes to Connections admin for review. It may be returned to you for additional edits. If approved, it goes to the RN at Connections for final sign-off and final approval.',
        '',
        'Each ALFT requires extensive commentary on the last page of the tool (Additional Details / Commentary). Include only information that is directly relevant to care needs and tier-level decisions — not general or non-clinical remarks. You must confirm this before you can submit.',
        '',
        swTierWordingInviteText(SW_TIER_DEFINITIONS_URL),
        '',
        swIspInvoiceInviteText(SW_PORTAL_INVOICES_URL),
        '',
        'To complete the ALFT and signature workflow, sign in here:',
        SW_LOGIN_URL,
        '',
        'Regards,',
        '—',
        `${signatureName}`,
        `${signatureEmail}`,
        `${signaturePhone || 'No sender phone listed'}`,
        'Connections Care Home Consultants',
      ].join('\n'),
    };
  }, [swEmailPreviewRow]);

  // Returns true for admins / Kaiser staff only — RN staff submit with suggested tier instead of reject.
  const canKickBackToSw = useCallback(
    (_row: StandaloneUpload) => {
      if (isSuperAdmin || isAdmin || isKaiserAssignmentManager || isKaiserStaff) return true;
      return false;
    },
    [isSuperAdmin, isAdmin, isKaiserAssignmentManager, isKaiserStaff]
  );

  const canRunManagerWorkflow = useMemo(
    () => Boolean(isSuperAdmin || isAdmin || isKaiserAssignmentManager || isKaiserStaff),
    [isSuperAdmin, isAdmin, isKaiserAssignmentManager, isKaiserStaff]
  );
  // Step gate requested by workflow owner:
  // SW submit -> Kaiser manager pre-review -> send to Leslie (RN) -> Kaiser manager final review -> email Jocelyn.
  const canSendToRnAfterPreReview = useCallback(
    (row: StandaloneUpload) => {
      if (!canRunManagerWorkflow) return false;
      const workflowStatus = String((row as any)?.workflowStatus || '').toLowerCase();
      if (workflowStatus.includes('completed_sent_to_jocelyn') || workflowStatus.includes('awaiting_kaiser_manager_final_review')) {
        return false;
      }
      // Already routed to RN — use Resend instead of Approve.
      const sigRequested = Boolean((row as any)?.alftSignature?.requestedAt);
      const rnAlreadySigned = hasRnElectronicallySigned(row);
      if (sigRequested || rnAlreadySigned || workflowStatus.includes('awaiting_rn')) {
        return false;
      }
      const hasAlftFormContent =
        Boolean((row as any)?.alftForm?.transitionSummary) ||
        Boolean((row as any)?.alftForm?.requestedActions) ||
        (typeof (row as any)?.alftForm?.exactPacketAnswers === 'object' &&
          Object.keys(((row as any)?.alftForm?.exactPacketAnswers || {}) as Record<string, unknown>).length > 0);
      return (
        workflowStatus.includes('awaiting_manager_review_pre_rn') ||
        workflowStatus.includes('returned_to_staff') ||
        workflowStatus.includes('returned_to_admin') ||
        workflowStatus.includes('waiting_staff_revision') ||
        workflowStatus.includes('manager_review_pre_rn_complete_ready_for_rn') ||
        hasAlftFormContent
      );
    },
    [canRunManagerWorkflow]
  );

  const canResendToRn = useCallback(
    (row: StandaloneUpload) => {
      if (!canRunManagerWorkflow) return false;
      const workflowStatus = String((row as any)?.workflowStatus || '').toLowerCase();
      if (workflowStatus.includes('completed_sent_to_jocelyn')) return false;
      // Allow resend while awaiting RN, and also after RN already signed (new signature after edits).
      return (
        Boolean((row as any)?.alftSignature?.requestedAt) ||
        workflowStatus.includes('awaiting_rn') ||
        hasRnElectronicallySigned(row) ||
        workflowStatus.includes('awaiting_kaiser_manager_final') ||
        workflowStatus.includes('manager_review_complete')
      );
    },
    [canRunManagerWorkflow]
  );

  const canEditAlftRow = useCallback(
    (row: StandaloneUpload) => {
      const uid = String(user?.uid || '').trim();
      if (!uid) return false;
      // Admins and Kaiser staff/managers can always edit
      if (isAdmin || isKaiserAssignmentManager || isKaiserStaff) return true;
      const collab = (row as any)?.alftCollaboration || {};
      if (Boolean(collab?.allowAllPartiesEdit)) {
        const editableUids = Array.isArray(collab?.editableUids) ? collab.editableUids.map((x: any) => String(x || '').trim()) : [];
        if (editableUids.includes(uid)) return true;
      }
      const userEmail = String(user?.email || '').toLowerCase();
      const rnEmail = String((row as any)?.alftRnEmail || '').toLowerCase();
      const staffEmail = String((row as any)?.alftStaffEmail || '').toLowerCase();
      const uploaderEmail = String(row.uploaderEmail || '').toLowerCase();
      if (userEmail && [rnEmail, staffEmail, uploaderEmail].includes(userEmail)) return true;
      return [row.uploaderUid, row.alftRnUid, row.alftStaffUid].map((v) => String(v || '').trim()).includes(uid);
    },
    [isAdmin, isKaiserAssignmentManager, isKaiserStaff, user?.uid, user?.email]
  );

  const requireEditConfirm = (actionLabel = 'the next step') => {
    if (editConfirmEdits) return true;
    toast({
      title: 'Confirm edits required',
      description: `Check “I confirm these edits” at the bottom before ${actionLabel}.`,
      variant: 'destructive',
    });
    return false;
  };

  const requestSignatures = async (
    row: StandaloneUpload,
    opts?: { isResend?: boolean; resendNote?: string }
  ) => {
    if (!auth?.currentUser) {
      toast({ title: 'Not signed in', description: 'Please sign in again.', variant: 'destructive' });
      return;
    }
    if (!row?.id) return;
    const assignmentRow = findAssignmentForUpload(row);
    const mswEmail =
      String(row.uploaderEmail || '').trim() ||
      String(assignmentRow?.assignedSwEmail || '').trim() ||
      '';
    if (!mswEmail) {
      toast({
        title: 'Missing MSW email',
        description: 'This intake is missing the social worker email needed to route the packet.',
        variant: 'destructive',
      });
      return;
    }
    if (opts?.isResend && !String(opts?.resendNote || '').trim()) {
      toast({
        title: 'Resend note required',
        description: 'Explain why you are resending this packet to RN before continuing.',
        variant: 'destructive',
      });
      return;
    }
    if (sigRequestingId) return;
    setSigRequestingId(row.id);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/alft/signatures/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idToken,
          intakeId: row.id,
          forceDefaultRn: true,
          overrideRnEmail: String(dummySendRnEmail || '').trim().toLowerCase() || undefined,
          overrideRnName: String(dummySendRnEmail || '').trim() ? 'Dummy Recipient' : undefined,
          isResend: Boolean(opts?.isResend),
          resendNote: String(opts?.resendNote || '').trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) {
        throw new Error(String(data?.error || `Request failed (HTTP ${res.status})`));
      }
      const requestId = String(data?.requestId || '').trim();
      const rnSignUrl = String(data?.rn?.signUrl || '').trim();
      const mswSignUrl = String(data?.msw?.signUrl || '').trim();
      setSigDialog({
        intakeId: row.id,
        requestId,
        rnSignUrl,
        mswSignUrl,
        rnEmailSent: Boolean(data?.rn?.emailSent),
        mswEmailSent: Boolean(data?.msw?.emailSent),
      });
      setSigDialogOpen(true);
      toast({
        title: opts?.isResend ? 'Re-sent to RN' : 'Signature request sent',
        description: opts?.isResend
          ? `Leslie was re-notified with your note. RN email: ${data?.rn?.emailSent ? 'sent' : 'not sent'}.`
          : `Pre-review complete. Next: ${String(data?.rnRecipient?.name || 'RN')} updates/signs, then John final review, then send step. RN email to ${String(data?.rnRecipient?.email || 'configured RN')}: ${data?.rn?.emailSent ? 'sent' : 'not sent'} • MSW email: ${data?.testMode ? 'skipped (test mode)' : data?.msw?.emailSent ? 'sent' : 'not sent'}`,
      });
      if (managerActionsOnly) {
        window.setTimeout(() => {
          window.location.assign('/admin/alft-tracker?managerActions=1');
        }, 1200);
      }
    } catch (e: any) {
      toast({ title: 'Could not request signatures', description: e?.message || 'Request failed.', variant: 'destructive' });
    } finally {
      setSigRequestingId('');
    }
  };

  const editRowLive = editRow?.id ? (rows.find((r) => r.id === editRow.id) || editRow) : editRow;

  const editAssignmentRow = editRow ? findAssignmentForUpload(editRow) : null;
  const swPreviewActionRow = useMemo(() => {
    if (isEditRoute && editAssignmentRow) return editAssignmentRow;
    if (!swEmailPreviewRow) return null;
    const memberKey = String(swEmailPreviewRow.memberId || swEmailPreviewRow.id || '').trim();
    if (!memberKey) return swEmailPreviewRow;
    return (
      assignmentRows.find(
        (row) => String(row.memberId || row.id || '').trim() === memberKey
      ) || swEmailPreviewRow
    );
  }, [assignmentRows, editAssignmentRow, isEditRoute, swEmailPreviewRow]);
  const swEmailPreviewRenderedBody = String(swEmailPreviewEditableBody || swEmailPreview?.body || '—');
  const closeEditorFocusId = String(editRow?.id || editRouteId || '').trim();
  const closeEditorHref = closeEditorFocusId
    ? `/admin/alft-tracker?focus=${encodeURIComponent(closeEditorFocusId)}${actionsQueueQuery}`
    : '/admin/alft-tracker';

  return {
    editRouteId,
    isEditRoute,
    managerActionsOnly,
    rnActionsOnly,
    actionsQueueOnly,
    actionsQueueQuery,
    actionsQueueListHref,
    assignmentRowsWithResolvedSwEmail,
    assignmentLookup,
    findAssignmentForUpload,
    filtered,
    trackedMemberCount,
    swEmailPreview,
    canKickBackToSw,
    canRunManagerWorkflow,
    canSendToRnAfterPreReview,
    canResendToRn,
    canEditAlftRow,
    requireEditConfirm,
    requestSignatures,
    editRowLive,
    editAssignmentRow,
    swPreviewActionRow,
    swEmailPreviewRenderedBody,
    closeEditorFocusId,
    closeEditorHref,
  } as const;
}
