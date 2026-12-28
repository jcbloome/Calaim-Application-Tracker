// Create Application: uploads, staff-assignment email, duplicate-authorization check and ILS picker counts.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useFirestore, useStorage } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import { ref, uploadBytesResumable, getDownloadURL, getStorage } from 'firebase/storage';
import { KaiserIlsImportRow, IlsDuplicateMatch, isIlsRowLockedForSkeletonCreate, normalizeLookupToken } from './components/kaiser-ils-import-helpers';
import { uploadMifServiceDeliveryForm } from '@/lib/mif-service-delivery-form';
import { getDocs, query, collection, where, collectionGroup } from 'firebase/firestore';
import { useMemo } from 'react';
import type { CreateAppState } from './use-create-app-state';


type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppBasicsParams = {
  state: CreateAppState;
  toast: Toast;
  firestore: ReturnType<typeof useFirestore>;
  storage: ReturnType<typeof useStorage>;
};

export function useCreateAppBasics({ state, toast, firestore, storage }: UseCreateAppBasicsParams) {
  const {
    kaiserStaffList,
    eligibilityScreenshotFiles,
    ilsSpreadsheetFileName,
    ilsImportRows,
    ilsImportSelected,
    showOnlyNotInCaspio,
    ilsPickerSearch,
    ilsPickerSearchMode,
    isCheckingCaspioExisting,
    consolidatorRuns,
    selectedConsolidatorRunId,
    createAppLoadedRunId,
    isLoadingCreateAppMifList,
    createAppLoadSkipStats,
    setCheckingRowDuplicates,
    setIlsRowDuplicateMatches,
    ilsDuplicateIndexWarningShownRef,
  } = state;

const sendStaffAssignmentWorkflowEmail = async (params: {
    applicationId: string;
    appUserId: string;
    staffId: string;
    staffName: string;
    memberName: string;
    memberMrn?: string;
    memberCounty?: string;
    serviceDeliveryFormUrl?: string;
    serviceDeliveryFormFileName?: string;
    serviceDeliveryFormFilePath?: string;
    kaiserStatus?: string;
    assignedBy: string;
    alreadyPushedToCaspio?: boolean;
  }) => {
    const staffEmail = String(
      kaiserStaffList.find((staff) => staff.uid === params.staffId)?.email || ''
    ).trim();
    const res = await fetch('/api/admin/send-staff-assignment-email', {
      method: 'POST',
      headers: { ...(await firebaseAuthHeaders()), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        applicationId: params.applicationId,
        appUserId: params.appUserId,
        staffId: params.staffId,
        staffName: params.staffName,
        to: staffEmail || undefined,
        memberName: params.memberName,
        memberMrn: params.memberMrn || '',
        memberCounty: params.memberCounty || '',
        serviceDeliveryFormUrl: String(params.serviceDeliveryFormUrl || '').trim(),
        serviceDeliveryFormFileName: String(params.serviceDeliveryFormFileName || '').trim(),
        serviceDeliveryFormFilePath: String(params.serviceDeliveryFormFilePath || '').trim(),
        kaiserStatus: String(params.kaiserStatus || '').trim(),
        calaimStatus: 'Authorized',
        assignedBy: params.assignedBy,
        alreadyPushedToCaspio: Boolean(params.alreadyPushedToCaspio),
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      throw new Error(String(data?.error || 'Failed to send staff assignment email.'));
    }
  };

  const uploadEligibilityFiles = async (applicationId: string) => {
    if (!storage || eligibilityScreenshotFiles.length === 0) return [];
    const uploads = eligibilityScreenshotFiles.map((file) => {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `applications/${applicationId}/eligibility-screenshots/${Date.now()}-${safeName}`;
      const storageRef = ref(storage, storagePath);
      const uploadTask = uploadBytesResumable(storageRef, file);
      return new Promise<{ fileName: string; filePath: string; downloadURL: string }>((resolve, reject) => {
        uploadTask.on(
          'state_changed',
          undefined,
          reject,
          async () => {
            try {
              const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
              resolve({ fileName: file.name, filePath: storagePath, downloadURL });
            } catch (error) {
              reject(error);
            }
          }
        );
      });
    });
    return Promise.all(uploads);
  };

  const uploadIntakeSourceFile = async (params: {
    applicationId: string;
    file: File;
    sourceLabel: string;
    sourceTag: string;
  }) => {
    if (!storage) return null;
    const safeFileName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `applications/${params.applicationId}/original-intake/${Date.now()}-${safeFileName}`;
    const storageRef = ref(storage, storagePath);
    const uploadTask = uploadBytesResumable(storageRef, params.file);
    await new Promise<void>((resolve, reject) => {
      uploadTask.on('state_changed', undefined, reject, () => resolve());
    });
    const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
    return {
      name: params.sourceLabel,
      status: 'Completed',
      type: 'Upload',
      href: '#',
      fileName: params.file.name,
      filePath: storagePath,
      downloadURL,
      dateCompleted: new Date().toISOString(),
      source: params.sourceTag,
      uploadedFiles: [{ fileName: params.file.name, filePath: storagePath, downloadURL }],
    } as any;
  };

  const createSpreadsheetServiceDeliveryPlaceholder = async (params: {
    applicationId: string;
    row: KaiserIlsImportRow;
  }) => {
    const storageClient = storage || getStorage();
    if (!storageClient) return null;
    const selectedRun = consolidatorRuns.find(
      (run) =>
        run.id ===
        String(selectedConsolidatorRunId || createAppLoadedRunId || '').trim()
    );
    const uploaded = await uploadMifServiceDeliveryForm({
      storage: storageClient,
      applicationId: params.applicationId,
      identity: {
        memberFirstName: params.row.memberFirstName,
        memberLastName: params.row.memberLastName,
        memberMrn: params.row.memberMrn,
        memberMediCalNum: params.row.memberMediCalNum,
        memberSex: params.row.memberSex,
        memberDob: params.row.memberDob,
        memberPhone: params.row.memberPhone,
        memberEmail: params.row.memberEmail,
        memberAddress: params.row.memberAddress,
        memberCity: params.row.memberCity,
        memberState: params.row.memberState,
        memberZip: params.row.memberZip,
        memberCounty: params.row.memberCounty,
        contactPhone: params.row.contactPhone,
        contactEmail: params.row.contactEmail,
        referringOrganization: params.row.referringOrganization,
        emergencyContactName: params.row.emergencyContactName,
        emergencyContactRelationship: params.row.emergencyContactRelationship,
        emergencyContactPhone: params.row.emergencyContactPhone,
        emergencyContactEmail: params.row.emergencyContactEmail,
        careManagerName: params.row.careManagerName,
        careManagerPhone: params.row.careManagerPhone,
        careManagerEmail: params.row.careManagerEmail,
        authorizationNumberT2038: params.row.authorizationNumberT2038,
        authorizationStartT2038: params.row.authorizationStartT2038,
        authorizationEndT2038: params.row.authorizationEndT2038,
        dateReceivedRequestForAuthorization: params.row.dateReceivedRequestForAuthorization,
        dateOfReferralAuthorizationDecision: params.row.dateOfReferralAuthorizationDecision,
        diagnosticCode: params.row.diagnosticCode,
        cptCode: params.row.cptCode,
        kaiserStatus: params.row.kaiserStatus,
        sourceFileName: params.row.sourceFileName,
        sourceType: params.row.sourceType,
        eligibilityCheckStatus: params.row.eligibilityCheckStatus,
        caspioExists: params.row.caspioExists,
        mifMasterExists: params.row.mifMasterExists,
      },
      extraFileNames:
        params.row.sourceType === 'single_auth_pdf'
          ? []
          : [
              ilsSpreadsheetFileName,
              ...(Array.isArray(selectedRun?.sourceFiles) ? selectedRun.sourceFiles : []),
            ],
    });
    return uploaded.formRecord as any;
  };

  const normalizeAuthorizationValue = (value: string) =>
    String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

  const checkRowDuplicateAuthorizationByMrn = async (row: KaiserIlsImportRow) => {
    const rowId = String(row?.rowId || '').trim();
    const mrn = String(row?.memberMrn || '').trim();
    const authNumber = String(row?.authorizationNumberT2038 || '').trim();
    const authStart = String(row?.authorizationStartT2038 || '').trim();
    const authEnd = String(row?.authorizationEndT2038 || '').trim();
    const normalizedAuth = normalizeAuthorizationValue(authNumber);
    const fallbackAuthKey =
      authStart && authEnd ? `${normalizeAuthorizationValue(authStart)}|${normalizeAuthorizationValue(authEnd)}` : '';
    if (!rowId) return;
    if (!firestore || !mrn || (!normalizedAuth && !fallbackAuthKey)) {
      setIlsRowDuplicateMatches((prev) => ({ ...prev, [rowId]: [] }));
      return;
    }

    setCheckingRowDuplicates((prev) => ({ ...prev, [rowId]: true }));
    try {
      const adminAppsSnap = await getDocs(query(collection(firestore, 'applications'), where('memberMrn', '==', mrn)));
      let userAppsDocs: Array<any> = [];
      try {
        const userAppsSnap = await getDocs(query(collectionGroup(firestore, 'applications'), where('memberMrn', '==', mrn)));
        userAppsDocs = userAppsSnap.docs;
      } catch (groupError: any) {
        const code = String(groupError?.code || '').trim().toLowerCase();
        const msg = String(groupError?.message || '').toLowerCase();
        const missingIndex = code === 'failed-precondition' || msg.includes('requires a collection_group') || msg.includes('index');
        if (!missingIndex) throw groupError;
        if (!ilsDuplicateIndexWarningShownRef.current) {
          ilsDuplicateIndexWarningShownRef.current = true;
          toast({
            title: 'Duplicate check limited',
            description: 'Cross-user duplicate checks are temporarily limited until the Firestore index is available.',
          });
        }
      }

      const matches: IlsDuplicateMatch[] = [];

      adminAppsSnap.docs.forEach((docSnap) => {
        const data = docSnap.data() as any;
        const existingAuth = String(data?.Authorization_Number_T038 || '').trim();
        const existingStart = String(data?.Authorization_Start_T2038 || '').trim();
        const existingEnd = String(data?.Authorization_End_T2038 || '').trim();
        const normalizedExistingAuth = normalizeAuthorizationValue(existingAuth);
        const existingFallbackAuthKey =
          existingStart && existingEnd
            ? `${normalizeAuthorizationValue(existingStart)}|${normalizeAuthorizationValue(existingEnd)}`
            : '';

        const authMatches =
          (normalizedAuth && normalizedExistingAuth && normalizedAuth === normalizedExistingAuth) ||
          (!normalizedAuth && fallbackAuthKey && existingFallbackAuthKey && fallbackAuthKey === existingFallbackAuthKey);
        if (!authMatches) return;
        matches.push({
          source: 'application',
          sourceId: docSnap.id,
          sourceLabel: `Application ${docSnap.id}`,
          matchedAuthorization: existingAuth || `${existingStart} - ${existingEnd}` || 'Authorization match',
        });
      });

      userAppsDocs.forEach((docSnap: any) => {
        const data = docSnap.data() as any;
        const existingAuth = String(data?.Authorization_Number_T038 || '').trim();
        const existingStart = String(data?.Authorization_Start_T2038 || '').trim();
        const existingEnd = String(data?.Authorization_End_T2038 || '').trim();
        const normalizedExistingAuth = normalizeAuthorizationValue(existingAuth);
        const existingFallbackAuthKey =
          existingStart && existingEnd
            ? `${normalizeAuthorizationValue(existingStart)}|${normalizeAuthorizationValue(existingEnd)}`
            : '';

        const authMatches =
          (normalizedAuth && normalizedExistingAuth && normalizedAuth === normalizedExistingAuth) ||
          (!normalizedAuth && fallbackAuthKey && existingFallbackAuthKey && fallbackAuthKey === existingFallbackAuthKey);
        if (!authMatches) return;
        matches.push({
          source: 'application',
          sourceId: docSnap.id,
          sourceLabel: `Application ${docSnap.id}`,
          matchedAuthorization: existingAuth || `${existingStart} - ${existingEnd}` || 'Authorization match',
        });
      });

      const dedup = new Map<string, IlsDuplicateMatch>();
      matches.forEach((match) => {
        dedup.set(`${match.source}:${match.sourceId}:${normalizeAuthorizationValue(match.matchedAuthorization)}`, match);
      });

      setIlsRowDuplicateMatches((prev) => ({ ...prev, [rowId]: Array.from(dedup.values()) }));
    } catch (error) {
      console.warn('Duplicate check failed:', error);
      setIlsRowDuplicateMatches((prev) => ({ ...prev, [rowId]: [] }));
    } finally {
      setCheckingRowDuplicates((prev) => ({ ...prev, [rowId]: false }));
    }
  };

  const selectedIlsRows = useMemo(
    () =>
      ilsImportRows.filter(
        (row) => Boolean(ilsImportSelected[row.rowId]) && !isIlsRowLockedForSkeletonCreate(row)
      ),
    [ilsImportRows, ilsImportSelected]
  );
  const selectedCreatedIlsRows = useMemo(
    () => selectedIlsRows.filter((row) => Boolean(String(row.applicationId || '').trim())),
    [selectedIlsRows]
  );
  const caspioExistingRowCount = useMemo(
    () => ilsImportRows.filter((row) => row.caspioExists).length,
    [ilsImportRows]
  );
  const pendingAuthUpdateRowCount = useMemo(
    () => ilsImportRows.filter((row) => row.needsAuthorizedUpdate).length,
    [ilsImportRows]
  );
  const nonCaspioRowCount = useMemo(
    () => ilsImportRows.filter((row) => !row.caspioExists).length,
    [ilsImportRows]
  );
  const hasLiveCreateAppCount = Boolean(createAppLoadedRunId) || ilsImportRows.length > 0;
  const notInCaspioNeedSkeletonCount = useMemo(() => {
    if (hasLiveCreateAppCount) return nonCaspioRowCount;
    return null;
  }, [hasLiveCreateAppCount, nonCaspioRowCount]);
  const notInCaspioHaveSkeletonCount = useMemo(() => {
    if (hasLiveCreateAppCount) return createAppLoadSkipStats.skippedSkeleton;
    return null;
  }, [hasLiveCreateAppCount, createAppLoadSkipStats.skippedSkeleton]);
  /** Match consolidator Not in Caspio: need skeleton + already have skeleton (still not in Caspio). */
  const notInCaspioCardCount = useMemo(() => {
    if (isLoadingCreateAppMifList || isCheckingCaspioExisting) return null;
    if (!hasLiveCreateAppCount) return null;
    return (notInCaspioNeedSkeletonCount || 0) + (notInCaspioHaveSkeletonCount || 0);
  }, [
    hasLiveCreateAppCount,
    notInCaspioNeedSkeletonCount,
    notInCaspioHaveSkeletonCount,
    isLoadingCreateAppMifList,
    isCheckingCaspioExisting,
  ]);
  const notInCaspioCardHint = useMemo(() => {
    const need = notInCaspioNeedSkeletonCount;
    const have = notInCaspioHaveSkeletonCount;
    if (isLoadingCreateAppMifList || isCheckingCaspioExisting) {
      return 'Still checking Caspio — count is not final yet';
    }
    if (hasLiveCreateAppCount) {
      return [
        need != null ? `${need} need skeleton` : null,
        have != null && have > 0 ? `${have} already have skeleton (still need Caspio push)` : null,
        'Picker loads need-skeleton only',
      ]
        .filter(Boolean)
        .join(' · ');
    }
    return 'Live Caspio count loads from the shared master list';
  }, [
    hasLiveCreateAppCount,
    notInCaspioNeedSkeletonCount,
    notInCaspioHaveSkeletonCount,
    isLoadingCreateAppMifList,
    isCheckingCaspioExisting,
  ]);
  const ilsPickerRows = useMemo(
    () => {
      const baseRows = showOnlyNotInCaspio ? ilsImportRows.filter((row) => !row.caspioExists) : ilsImportRows;
      const needle = normalizeLookupToken(ilsPickerSearch);
      if (!needle) return baseRows;
      return baseRows.filter((row) => {
        const first = String(row.memberFirstName || '').trim();
        const last = String(row.memberLastName || '').trim();
        const mrn = String(row.memberMrn || '').trim();
        const cin = String(row.memberMediCalNum || '').trim();
        if (ilsPickerSearchMode === 'lastName') {
          return normalizeLookupToken(last).includes(needle);
        }
        if (ilsPickerSearchMode === 'mrn') {
          return normalizeLookupToken(mrn).includes(needle);
        }
        const fullName = `${first} ${last}`.trim();
        const reverseName = `${last}, ${first}`.trim().replace(/^,\s*/, '');
        return [
          normalizeLookupToken(first),
          normalizeLookupToken(last),
          normalizeLookupToken(fullName),
          normalizeLookupToken(reverseName),
          normalizeLookupToken(mrn),
          normalizeLookupToken(cin),
        ].some((token) => token.includes(needle));
      });
    },
    [ilsImportRows, showOnlyNotInCaspio, ilsPickerSearch, ilsPickerSearchMode]
  );

  return {
    sendStaffAssignmentWorkflowEmail,
    uploadEligibilityFiles,
    uploadIntakeSourceFile,
    createSpreadsheetServiceDeliveryPlaceholder,
    normalizeAuthorizationValue,
    checkRowDuplicateAuthorizationByMrn,
    selectedIlsRows,
    selectedCreatedIlsRows,
    caspioExistingRowCount,
    pendingAuthUpdateRowCount,
    nonCaspioRowCount,
    hasLiveCreateAppCount,
    notInCaspioNeedSkeletonCount,
    notInCaspioHaveSkeletonCount,
    notInCaspioCardCount,
    notInCaspioCardHint,
    ilsPickerRows,
  };
}
