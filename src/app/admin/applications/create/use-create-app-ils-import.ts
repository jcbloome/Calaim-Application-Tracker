// Create Application: ILS spreadsheet parsing, MIF master / Caspio matching and consolidator import.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useSearchParams } from 'next/navigation';
import type { useFirestore, useUser, } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { KaiserIlsImportRow, toSpreadsheetTrackingMembers, normalizeUsZip, buildMemberLookupNameKey, pickIlsSheetName, getSpreadsheetValue, extractSpreadsheetMediCalNumber, toSpreadsheetDate, getSpreadsheetRawValue, normalizeSheetHeader, collectUnusedSpreadsheetNotes, getIlsRowCreateAppDedupeKey } from './components/kaiser-ils-import-helpers';
import { doc, serverTimestamp, setDoc, getDocs, collection, getDoc, query, orderBy, limit } from 'firebase/firestore';
import { useEffect } from 'react';
import { type IlsMifMasterRow, ILS_MIF_MASTER_COLLECTION, isIlsMifPersistedMasterRow, filterIlsMifNonDuplicateRows, dedupeIlsMifMasterRows, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, annotateIdentityRowsAgainstMasterMembers, findIlsMifMasterMemberMatch, resolveIlsMifAuthorizationFields, buildIlsMifDedupeKey, ILS_MIF_DECLINED_COLLECTION, ILS_MIF_REMOVED_COLLECTION, isIlsMifCreateAppCandidate, normalizeIlsMifCalAimStatus, pickIlsMifCaspioAuthorizationDates, resolveIlsMifNeedsAuthorizedUpdate, isIlsMifCaspioPendingStatus, readAndClearIlsMifConsolidatorHandoff, type IlsMifConsolidationRunRecord, ILS_MIF_UPLOADED_FILES_COLLECTION, type IlsMifUploadedFileRecord } from '@/lib/ils-mif-parse';
import { loadIlsMifMasterRowsCached } from '@/lib/ils-mif-master-cache';
import { parseMemberName, toNameCase, inferCountyFromCityZip, inferStateFromCityZip, mergeAdminNotes, stripTrailingNonNameTokens, normalizeMemberSex, parseAddressParts, normalizePhoneDigits, formatPhoneDashed } from './components/service-request-parsing';
import { sanitizeRelationshipLabel } from '@/lib/sanitize-relationship-label';
import { loadCreateAppExcludedDedupeKeys, findExistingApplicationsForMember, partitionExistingApplicationMatches, formatExistingApplicationMatchLabel, loadExistingApplicationIdentityIndex, matchIdentityToExistingApplications, markIlsMifMemberSkeletonCreated, markIlsMifMemberPushedToCaspio } from '@/lib/ils-mif-consolidator-sync';
import { buildDeclinedKeySet, buildRemovedKeySet, isServedCountyForDeclineExemption } from '@/lib/ils-create-app-declined';
import { extractIdentitySignals, identityTokenLookupKeys } from '@/lib/member-identity';
import { type SkeletonNeedsCaspioPushRow } from './components/create-application-types';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import type { CreateAppState } from './use-create-app-state';
import type { useCreateAppBasics } from './use-create-app-basics';
import type { useCreateAppIlsForm } from './use-create-app-ils-form';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppIlsImportParams = {
  state: CreateAppState;
  basics: ReturnType<typeof useCreateAppBasics>;
  ilsForm: ReturnType<typeof useCreateAppIlsForm>;
  searchParams: NonNullable<ReturnType<typeof useSearchParams>> | URLSearchParams;
  toast: Toast;
  firestore: ReturnType<typeof useFirestore>;
  user: ReturnType<typeof useUser>['user'];
};

export function useCreateAppIlsImport({ state, basics, ilsForm, searchParams, toast, firestore, user }: UseCreateAppIlsImportParams) {
  const {
    setIntakeType,
    setIlsRowEligibilityFiles,
    ilsSpreadsheetFileName,
    setIlsSpreadsheetFileName,
    ilsImportRows,
    setIlsImportRows,
    setIlsImportSelected,
    setPickedIlsRowId,
    activeSpreadsheetUploadLogId,
    setActiveSpreadsheetUploadLogId,
    setShowOnlyNotInCaspio,
    setIlsPickerSearch,
    setIlsPickerSearchMode,
    setIsParsingIlsSpreadsheet,
    beginCaspioExistingCheck,
    endCaspioExistingCheck,
    hasMifCaspioRefresh,
    setHasMifCaspioRefresh,
    setMifLastCaspioRefreshAtIso,
    consolidatorRuns,
    setConsolidatorRuns,
    setConsolidatorUploadedFiles,
    setSelectedConsolidatorRunId,
    setCreateAppLoadedRunId,
    setCreateAppLoadedAtIso,
    setIsLoadingConsolidatorRuns,
    mifMasterSearchMrn,
    mifMasterSearchLastName,
    mifMasterSearchFirstName,
    mifMasterSearchMediCal,
    setIsSearchingMifMaster,
    setMifMasterSearchResult,
    setSingleAuthMifMasterHit,
    setCheckingRowDuplicates,
    setIlsRowDuplicateMatches,
    setIlsDecisionLogByRowId,
    setPendingIlsDecisionDraft,
    ilsSpreadsheetInputRef,
    parsedSingleAuthFilesRef,
    ilsSpreadsheetSourceFileRef,
    spreadsheetLogPermissionWarnedRef,
    setMemberData,
  } = state;
  const {
    checkRowDuplicateAuthorizationByMrn,
  } = basics;
  const {
    populateMemberDataFromIlsRow,
  } = ilsForm;

const syncSpreadsheetUploadLog = async (params: {
    uploadLogId: string;
    fileName: string;
    rows: KaiserIlsImportRow[];
    isNewUpload?: boolean;
  }) => {
    if (!firestore || !params.uploadLogId) return;
    const logRef = doc(firestore, 'ils_spreadsheet_upload_logs', params.uploadLogId);
    const uploadedBy = String(user?.displayName || user?.email || 'Unknown').trim();
    const trackedMembers = toSpreadsheetTrackingMembers(params.rows);
    const payload: Record<string, unknown> = {
      uploadLogId: params.uploadLogId,
      fileName: params.fileName || 'Unknown Spreadsheet',
      uploadedBy,
      uploadedByUid: String(user?.uid || '').trim() || '',
      members: trackedMembers,
      totalMembers: trackedMembers.length,
      caspioMatchedMembers: trackedMembers.filter((row) => Boolean(row.caspioExists)).length,
      skeletonCreatedMembers: trackedMembers.filter((row) => Boolean(row.skeletonCreated)).length,
      lastSyncedAt: serverTimestamp(),
    };
    if (params.isNewUpload) {
      payload.createdAt = serverTimestamp();
    }
    try {
      await setDoc(logRef, payload, { merge: true });
    } catch (error: any) {
      const code = String(error?.code || '').trim().toLowerCase();
      const message = String(error?.message || '').toLowerCase();
      const isPermissionError =
        code.includes('permission-denied') ||
        message.includes('permission-denied') ||
        message.includes('missing or insufficient permissions');
      if (isPermissionError && !spreadsheetLogPermissionWarnedRef.current) {
        spreadsheetLogPermissionWarnedRef.current = true;
        toast({
          title: 'Spreadsheet status tracking is blocked',
          description:
            'Your upload and skeleton workflow still works. Spreadsheet history logging is disabled until Firestore permissions are updated.',
          variant: 'default',
        });
      } else if (!isPermissionError) {
        console.warn('Spreadsheet upload log sync failed:', error);
      }
    }
  };

  useEffect(() => {
    if (!activeSpreadsheetUploadLogId || !ilsSpreadsheetFileName) return;
    const timeout = setTimeout(() => {
      void syncSpreadsheetUploadLog({
        uploadLogId: activeSpreadsheetUploadLogId,
        fileName: ilsSpreadsheetFileName,
        rows: ilsImportRows,
      });
    }, 300);
    return () => clearTimeout(timeout);
  }, [activeSpreadsheetUploadLogId, ilsSpreadsheetFileName, ilsImportRows]);

  const loadSharedMasterMemberRows = async (): Promise<IlsMifMasterRow[]> => {
    if (!firestore) return [];
    const rows = await loadIlsMifMasterRowsCached(async () => {
      const snap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
      const loaded: IlsMifMasterRow[] = [];
      snap.forEach((docSnap) => {
        if (docSnap.id === '_meta') return;
        const data = docSnap.data() as IlsMifMasterRow;
        if (!isIlsMifPersistedMasterRow(data)) return;
        loaded.push({
          ...data,
          rowId: String(data.rowId || docSnap.id),
        });
      });
      return filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(loaded));
    });
    return rows.slice();
  };

  const loadLatestIlsMifMasterMembers = async () => {
    if (!firestore) {
      return { members: [] as Array<Partial<IlsMifMasterRow>>, runId: '', runLabel: '' };
    }
    // Same source as consolidator Load Latest: the shared master, not a dated run snapshot.
    const metaSnap = await getDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta'));
    const metaRunId = String(metaSnap.exists() ? metaSnap.data()?.latestRunId || '' : '').trim();
    const runId = metaRunId || String(consolidatorRuns[0]?.id || '').trim();
    let runLabel = 'shared master list';
    if (runId) {
      const runSnap = await getDoc(doc(firestore, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, runId));
      if (runSnap.exists()) {
        const data = runSnap.data() || {};
        const createdAtIso = String(data.createdAtIso || '').trim();
        runLabel =
          String(data.label || '').trim() ||
          (createdAtIso ? new Date(createdAtIso).toLocaleString() : runId);
      }
    }
    const members = await loadSharedMasterMemberRows();
    return { members, runId, runLabel };
  };

  const annotateRowsWithMifMasterList = async (rows: KaiserIlsImportRow[]): Promise<KaiserIlsImportRow[]> => {
    if (!rows.length) return rows;
    if (!firestore) {
      return rows.map((row) => ({
        ...row,
        mifMasterExists: false,
        mifMasterMatchLabel: '',
        mifMasterMatchedBy: '' as const,
      }));
    }
    try {
      const { members } = await loadLatestIlsMifMasterMembers();
      return annotateIdentityRowsAgainstMasterMembers(rows, members);
    } catch (error) {
      console.warn('Failed to annotate rows against consolidated MIF master list:', error);
      toast({
        title: 'MIF master check unavailable',
        description: 'Could not check the latest consolidated MIF master list. Caspio matching still applies.',
      });
      return rows.map((row) => ({
        ...row,
        mifMasterExists: Boolean(row.mifMasterExists),
        mifMasterMatchLabel: String(row.mifMasterMatchLabel || ''),
        mifMasterMatchedBy: row.mifMasterMatchedBy || '',
      }));
    }
  };

  const lookupIdentityOnMifMaster = async (identity: {
    memberFirstName?: string;
    memberLastName?: string;
    memberMrn?: string;
    memberMediCalNum?: string;
    clientId2?: string;
    memberDob?: string;
  }) => {
    if (!firestore) {
      throw new Error('Firestore unavailable');
    }
    const { members, runLabel } = await loadLatestIlsMifMasterMembers();
    const probe = {
      memberFirstName: String(identity.memberFirstName || '').trim(),
      memberLastName: String(identity.memberLastName || '').trim(),
      memberMrn: String(identity.memberMrn || '').trim(),
      memberMediCalNum: String(identity.memberMediCalNum || '').trim(),
      clientId2: String(identity.clientId2 || '').trim(),
    };
    if (!probe.memberFirstName && !probe.memberLastName && !probe.memberMrn && !probe.memberMediCalNum && !probe.clientId2) {
      return {
        exists: false,
        matchLabel: '',
        matchedBy: '' as const,
        queriedAs: '',
        runLabel,
        member: null as Partial<IlsMifMasterRow> | null,
      };
    }
    const hit = findIlsMifMasterMemberMatch(probe, members);
    const queriedAs = [
      probe.memberLastName || probe.memberFirstName
        ? `${probe.memberLastName || ''}, ${probe.memberFirstName || ''}`.replace(/^,\s*|,\s*$/g, '').trim()
        : '',
      probe.memberMrn ? `MRN ${probe.memberMrn}` : '',
      probe.memberMediCalNum ? `CIN ${probe.memberMediCalNum}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      exists: Boolean(hit),
      matchLabel: hit?.matchLabel || '',
      matchedBy: hit?.matchedBy || '',
      queriedAs,
      runLabel,
      member: hit?.member || null,
    };
  };

  const preferMifValue = (...values: Array<unknown>) => {
    for (const value of values) {
      const text = String(value ?? '').trim();
      if (text) return text;
    }
    return '';
  };

  /** When single-auth PDF member is also on the consolidator list, prefer MIF master fields. */
  const applyPreferredIlsMifMasterFieldsToForm = (
    master: Partial<IlsMifMasterRow>,
    options?: { matchLabel?: string; matchedBy?: string; runLabel?: string }
  ) => {
    const auth = resolveIlsMifAuthorizationFields(master as IlsMifMasterRow);
    const emergencyName = parseMemberName(String(master.emergencyContactName || ''));
    const emergencyPhone = String(master.emergencyContactPhone || '').trim();
    const emergencyEmail = String(master.emergencyContactEmail || '').trim().toLowerCase();
    const referringEmail = String(master.careManagerEmail || '').trim().toLowerCase();
    const contactEmail =
      emergencyEmail ||
      (String(master.contactEmail || '').trim().toLowerCase() !== referringEmail
        ? String(master.contactEmail || '').trim().toLowerCase()
        : '');
    const address = toNameCase(
      String(master.memberResidentialAddress || master.memberAddress || '').trim()
    );
    const city = toNameCase(
      String(master.memberResidentialCity || master.memberCity || master.memberMailingCity || '').trim()
    );
    const zip = normalizeUsZip(
      String(master.memberResidentialZip || master.memberZip || master.memberMailingZip || '').trim()
    );
    const county = toNameCase(
      String(
        master.memberCounty ||
          inferCountyFromCityZip({ city, zip }) ||
          ''
      ).trim()
    );
    const state = String(
      inferStateFromCityZip({ city, zip }) || master.memberState || ''
    )
      .trim()
      .toUpperCase();
    const priorityNote = [
      'Prioritized fields from consolidated MIF master',
      options?.matchedBy ? `(matched by ${options.matchedBy})` : '',
      options?.matchLabel ? `· ${options.matchLabel}` : '',
      options?.runLabel ? `· ${options.runLabel}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    setMemberData((prev) => ({
      ...prev,
      memberFirstName: preferMifValue(master.memberFirstName, prev.memberFirstName),
      memberLastName: preferMifValue(master.memberLastName, prev.memberLastName),
      memberMrn: preferMifValue(master.memberMrn, prev.memberMrn),
      memberMediCalNum: preferMifValue(master.memberMediCalNum, prev.memberMediCalNum),
      confirmMemberMediCalNum: preferMifValue(
        master.memberMediCalNum,
        prev.confirmMemberMediCalNum,
        prev.memberMediCalNum
      ),
      memberSex: preferMifValue(master.memberSex, prev.memberSex),
      memberDob: preferMifValue(master.memberDob, prev.memberDob),
      memberPhone: preferMifValue(master.memberPhone, prev.memberPhone),
      memberEmail: preferMifValue(master.memberEmail, prev.memberEmail),
      memberCustomaryAddress: preferMifValue(address, prev.memberCustomaryAddress),
      memberCustomaryCity: preferMifValue(city, prev.memberCustomaryCity),
      memberCustomaryZip: preferMifValue(zip, prev.memberCustomaryZip),
      memberCustomaryCounty: preferMifValue(county, prev.memberCustomaryCounty),
      memberCustomaryState: preferMifValue(state, prev.memberCustomaryState),
      careManagerName: preferMifValue(master.careManagerName, prev.careManagerName),
      careManagerPhone: preferMifValue(master.careManagerPhone, prev.careManagerPhone),
      careManagerEmail: preferMifValue(master.careManagerEmail, prev.careManagerEmail),
      Authorization_Number_T038: preferMifValue(
        auth.authorizationNumberT2038,
        prev.Authorization_Number_T038
      ),
      Authorization_Start_T2038: preferMifValue(
        auth.authorizationStartT2038,
        prev.Authorization_Start_T2038
      ),
      Authorization_End_T2038: preferMifValue(
        auth.authorizationEndT2038,
        prev.Authorization_End_T2038
      ),
      contactFirstName: preferMifValue(emergencyName.firstName, prev.contactFirstName),
      contactLastName: preferMifValue(emergencyName.lastName, prev.contactLastName),
      contactPhone: preferMifValue(emergencyPhone, master.contactPhone, prev.contactPhone),
      contactEmail: preferMifValue(contactEmail, prev.contactEmail),
      contactRelationship: preferMifValue(
        sanitizeRelationshipLabel(String(master.emergencyContactRelationship || '')),
        prev.contactRelationship
      ),
      notes: mergeAdminNotes(prev.notes, priorityNote),
    }));
  };

  const searchMifMasterList = async () => {
    const identity = {
      memberFirstName: mifMasterSearchFirstName,
      memberLastName: mifMasterSearchLastName,
      memberMrn: mifMasterSearchMrn,
      memberMediCalNum: mifMasterSearchMediCal,
    };
    if (
      !String(identity.memberFirstName || '').trim() &&
      !String(identity.memberLastName || '').trim() &&
      !String(identity.memberMrn || '').trim() &&
      !String(identity.memberMediCalNum || '').trim()
    ) {
      toast({
        title: 'Enter search criteria',
        description: 'Use MRN, Medi-Cal/CIN, and/or first + last name to check the consolidated MIF master list.',
      });
      return;
    }
    setIsSearchingMifMaster(true);
    try {
      const result = await lookupIdentityOnMifMaster(identity);
      let createAppEligible = false;
      let createAppExcludeReason = '';
      let caspioExists = false;
      let skeletonApplicationId = '';
      if (result.exists && result.member) {
        const member = result.member;
        const mergeStatus = String(member.mergeStatus || 'unique');
        caspioExists =
          Boolean(member.caspioExists) || mergeStatus === 'already_in_caspio';
        skeletonApplicationId = String(member.skeletonApplicationId || '').trim();
        // Saved run flags can say In Caspio after the consolidator live recheck no longer finds them.
        if (caspioExists) {
          try {
            const probe = {
              rowId: String(member.rowId || 'mif-master-search'),
              memberFirstName: String(member.memberFirstName || ''),
              memberLastName: String(member.memberLastName || ''),
              memberMrn: String(member.memberMrn || ''),
              memberMediCalNum: String(member.memberMediCalNum || ''),
              clientId2: String(member.clientId2 || ''),
              caspioExists: false,
            } as KaiserIlsImportRow;
            const [annotated] = await annotateRowsWithCaspioExists([probe]);
            const identityMatch =
              Boolean(annotated?.caspioExists) &&
              (annotated?.caspioMatchedBy === 'mrn' || annotated?.caspioMatchedBy === 'medi_cal');
            if (identityMatch) {
              caspioExists = true;
            } else {
              const targeted = await verifySkeletonExistsInCaspio({
                skeletonApplicationId: skeletonApplicationId || 'search',
                memberFirstName: String(member.memberFirstName || ''),
                memberLastName: String(member.memberLastName || ''),
                memberMrn: String(member.memberMrn || ''),
                memberMediCalNum: String(member.memberMediCalNum || ''),
                memberCounty: String(member.memberCounty || ''),
                clientId2: '',
              });
              const isKaiser =
                !targeted.mco || String(targeted.mco).toLowerCase().includes('kaiser');
              caspioExists = Boolean(targeted.exists && isKaiser);
            }
          } catch (liveSearchError) {
            console.warn('Live Caspio check during MIF master search failed:', liveSearchError);
          }
        }
        const dedupeKey = buildIlsMifDedupeKey({
          clientId2: String(member.clientId2 || ''),
          memberMrn: String(member.memberMrn || ''),
          memberMediCalNum: String(member.memberMediCalNum || ''),
          memberFirstName: String(member.memberFirstName || ''),
          memberLastName: String(member.memberLastName || ''),
          memberDob: String(member.memberDob || ''),
          memberAddress: '',
          memberZip: '',
          authorizationNumberT2038: '',
        })
          .replace(/[\/#?[\]]/g, '_')
          .slice(0, 700);
        const rowId = String(member.rowId || '').trim();

        let isDeclined = false;
        let isRemoved = false;
        let isCreateAppHidden = false;
        if (firestore) {
          const [declinedSnap, removedSnap, createAppExcludedKeys] = await Promise.all([
            getDocs(collection(firestore, ILS_MIF_DECLINED_COLLECTION)),
            getDocs(collection(firestore, ILS_MIF_REMOVED_COLLECTION)),
            loadCreateAppExcludedDedupeKeys(firestore),
          ]);
          const declinedKeys = buildDeclinedKeySet(declinedSnap);
          const removedKeys = buildRemovedKeySet(removedSnap);
          isDeclined =
            (rowId ? declinedKeys.has(rowId) : false) || (dedupeKey ? declinedKeys.has(dedupeKey) : false);
          // Sacramento is served — do not treat older northern-decline marks as create blockers.
          if (
            isDeclined &&
            isServedCountyForDeclineExemption(member.memberCounty, member.memberCity)
          ) {
            isDeclined = false;
          }
          isRemoved =
            (rowId ? removedKeys.has(rowId) : false) || (dedupeKey ? removedKeys.has(dedupeKey) : false);
          isCreateAppHidden =
            (rowId ? createAppExcludedKeys.has(rowId) : false) ||
            (dedupeKey ? createAppExcludedKeys.has(dedupeKey) : false);
        }

        if (caspioExists) {
          createAppExcludeReason = 'Already in Caspio — use Caspio/auth tools, not Create App picker.';
        } else if (skeletonApplicationId) {
          createAppExcludeReason =
            'Skeleton already created. Open the application pathway to finish the Caspio push.';
        } else if (isDeclined) {
          createAppExcludeReason = 'Marked declined / Northern decline — excluded from Create App.';
        } else if (isRemoved) {
          createAppExcludeReason = 'Removed from consolidator — excluded from Create App.';
        } else if (isCreateAppHidden) {
          createAppExcludeReason = 'Hidden from Create App (Hide Selected) — still on MIF master.';
        } else if (mergeStatus === 'duplicate_in_batch') {
          createAppExcludeReason = 'Duplicate in batch — not a Create App candidate.';
        } else if (
          !isIlsMifCreateAppCandidate(
            {
              mergeStatus: (caspioExists
                ? mergeStatus
                : mergeStatus === 'already_in_caspio'
                  ? 'unique'
                  : mergeStatus) as IlsMifMasterRow['mergeStatus'],
              caspioExists,
              skeletonApplicationId,
            },
            false
          )
        ) {
          createAppExcludeReason = `Not a Create App candidate (status: ${mergeStatus || 'unknown'}).`;
        } else {
          createAppEligible = true;
        }

        // Prefer showing them in the picker search when eligible (or even when not — staff can see empty).
        const lastName = String(member.memberLastName || identity.memberLastName || '').trim();
        if (lastName) {
          setIlsPickerSearchMode('lastName');
          setIlsPickerSearch(lastName);
        }
      }

      setMifMasterSearchResult({
        exists: result.exists,
        matchLabel: result.matchLabel,
        matchedBy: result.matchedBy,
        queriedAs: result.queriedAs,
        runLabel: result.runLabel,
        createAppEligible,
        createAppExcludeReason,
        skeletonApplicationId:
          !caspioExists && skeletonApplicationId ? skeletonApplicationId : undefined,
      });
      toast({
        title: result.exists ? 'On latest consolidated MIF master' : 'Not on latest consolidated MIF master',
        description: result.exists
          ? `Matched by ${result.matchedBy || 'identity'}${result.matchLabel ? `: ${result.matchLabel}` : ''}${
              result.runLabel ? ` · ${result.runLabel}` : ''
            }.${
              createAppEligible
                ? ' Eligible for Create App picker — click Refresh Consolidated Run if the list is empty.'
                : createAppExcludeReason
                  ? ` Not in picker: ${createAppExcludeReason}`
                  : ''
            }`
          : `No master-list match for ${result.queriedAs || 'that search'}${
              result.runLabel ? ` (${result.runLabel})` : ''
            }.`,
        className: result.exists
          ? createAppEligible
            ? 'bg-indigo-100 text-indigo-950 border-indigo-200'
            : 'bg-amber-100 text-amber-950 border-amber-200'
          : 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'MIF master search failed',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsSearchingMifMaster(false);
    }
  };

  const checkParsedIdentityAgainstMifAndCaspio = async (identity: {
    memberFirstName?: string;
    memberLastName?: string;
    memberMrn?: string;
    memberMediCalNum?: string;
    clientId2?: string;
  }) => {
    try {
      const mif = await lookupIdentityOnMifMaster(identity);
      const probeRow = {
        rowId: 'single-auth-probe',
        sourceType: 'single_auth_pdf',
        sourceFileName: '',
        memberFirstName: String(identity.memberFirstName || '').trim(),
        memberLastName: String(identity.memberLastName || '').trim(),
        memberMrn: String(identity.memberMrn || '').trim(),
        memberMediCalNum: String(identity.memberMediCalNum || '').trim(),
        clientId2: String(identity.clientId2 || '').trim(),
        memberDob: '',
        memberSex: '',
        memberAddress: '',
        memberCity: '',
        memberZip: '',
        memberState: '',
        memberCounty: '',
        memberPhone: '',
        memberEmail: '',
        contactPhone: '',
        contactEmail: '',
        referringOrganization: '',
        emergencyContactName: '',
        emergencyContactRelationship: '',
        emergencyContactPhone: '',
        emergencyContactEmail: '',
        careManagerName: '',
        careManagerPhone: '',
        careManagerEmail: '',
        eligibilityCheckStatus: 'Pending',
        authorizationNumberT2038: '',
        authorizationStartT2038: '',
        authorizationEndT2038: '',
        kaiserStatus: '',
        dateReceivedRequestForAuthorization: '',
        dateOfReferralAuthorizationDecision: '',
        cptCode: '',
        diagnosticCode: '',
        assignedStaffId: '',
        assignedStaffName: '',
        createStatus: 'idle',
        pushStatus: 'idle',
        deleteStatus: 'idle',
        statusNote: '',
        applicationId: '',
        pushedClientId2: '',
        caspioExists: false,
        caspioMatchLabel: '',
        caspioMatchedClientId2: '',
        caspioMatchedBy: '',
        mifMasterExists: mif.exists,
        mifMasterMatchLabel: mif.matchLabel,
        mifMasterMatchedBy: mif.matchedBy,
      } as KaiserIlsImportRow;
      const [caspio] = await annotateRowsWithCaspioExists([probeRow]);
      let existing: Awaited<ReturnType<typeof findExistingApplicationsForMember>> = [];
      if (firestore) {
        existing = await findExistingApplicationsForMember(firestore, {
          memberMrn: identity.memberMrn,
          memberMediCalNum: identity.memberMediCalNum,
        });
      }
      const { samePersonMatches, differentNameMatches } = partitionExistingApplicationMatches(existing, {
        memberFirstName: identity.memberFirstName,
        memberLastName: identity.memberLastName,
      });
      setSingleAuthMifMasterHit({
        exists: mif.exists,
        matchLabel: mif.matchLabel,
        matchedBy: mif.matchedBy,
        runLabel: mif.runLabel,
        caspioExists: Boolean(caspio?.caspioExists),
        caspioMatchLabel: String(caspio?.caspioMatchLabel || ''),
        alreadyInApp: samePersonMatches.length > 0,
        existingApplicationIds: samePersonMatches.map((item) => item.applicationId),
        existingApplicationLabels: samePersonMatches.map((item) => formatExistingApplicationMatchLabel(item)),
        mrnNameConflict: differentNameMatches.length > 0,
        mrnNameConflictIds: differentNameMatches.map((item) => item.applicationId),
        mrnNameConflictLabels: differentNameMatches.map((item) => formatExistingApplicationMatchLabel(item)),
      });
      if (mif.exists && mif.member) {
        applyPreferredIlsMifMasterFieldsToForm(mif.member, {
          matchLabel: mif.matchLabel,
          matchedBy: mif.matchedBy,
          runLabel: mif.runLabel,
        });
      }
      const hits: string[] = [];
      if (caspio?.caspioExists) {
        hits.push(`Caspio${caspio.caspioMatchLabel ? ` (${caspio.caspioMatchLabel})` : ''}`);
      }
      if (samePersonMatches.length) {
        hits.push(`application ${samePersonMatches[0].applicationId}`);
      }
      if (differentNameMatches.length) {
        hits.push(
          `MRN/CIN also on differently named app ${formatExistingApplicationMatchLabel(differentNameMatches[0])}`
        );
      }
      if (mif.exists) {
        hits.push(
          `latest MIF master${mif.matchLabel ? ` (${mif.matchLabel})` : ''}${
            mif.runLabel ? ` · ${mif.runLabel}` : ''
          }`
        );
      }
      if (hits.length) {
        const hardDuplicate = Boolean(caspio?.caspioExists) || samePersonMatches.length > 0;
        const onlyNameConflict =
          !hardDuplicate && differentNameMatches.length > 0 && !mif.exists;
        toast({
          variant: hardDuplicate ? 'destructive' : 'default',
          title: onlyNameConflict
            ? 'MRN/CIN matches a differently named application'
            : mif.exists && !hardDuplicate
              ? 'On consolidated MIF master — form prioritized from MIF'
              : 'Possible duplicate — review before skeleton create',
          description: onlyNameConflict
            ? `Parsed MRN/CIN also appears on ${formatExistingApplicationMatchLabel(
                differentNameMatches[0]
              )}. Names do not match — verify the MRN on the PDF before creating.`
            : mif.exists && !hardDuplicate
              ? `Matched ${mif.matchLabel || 'member'} on the latest consolidator list${
                  mif.matchedBy ? ` by ${mif.matchedBy}` : ''
                }. MIF fields filled the form where available (richer than single-auth PDF alone).`
              : `This member already appears in ${hits.join(' and ')}.`,
          className: hardDuplicate ? undefined : 'bg-amber-100 text-amber-950 border-amber-200',
        });
      }
    } catch (error) {
      console.warn('Single-auth duplicate check failed:', error);
      setSingleAuthMifMasterHit(null);
    }
  };

  const annotateRowsWithCaspioAndMifMaster = async (rows: KaiserIlsImportRow[]) => {
    const withCaspio = await annotateRowsWithCaspioExists(rows);
    return annotateRowsWithMifMasterList(withCaspio);
  };

  const loadKaiserMembersForMatch = async (): Promise<{ members: any[]; source: 'live' | 'cache' }> => {
    // Prefer live Caspio, but never fail open as "not in Caspio" on 429 — fall back to cache.
    try {
      const liveResponse = await fetch('/api/kaiser-members?source=caspio&refresh=1', {
        cache: 'no-store',
      });
      const liveData = await liveResponse.json().catch(() => ({} as any));
      if (liveResponse.ok && liveData?.success && Array.isArray(liveData?.members)) {
        return { members: liveData.members, source: 'live' };
      }
      console.warn(
        'Live Kaiser Caspio refresh unavailable for match:',
        liveData?.error || `HTTP ${liveResponse.status}`
      );
    } catch (liveError) {
      console.warn('Live Kaiser Caspio refresh failed for match:', liveError);
    }

    const cacheResponse = await fetch('/api/kaiser-members', { cache: 'no-store' });
    const cacheData = await cacheResponse.json().catch(() => ({} as any));
    if (!cacheResponse.ok || !cacheData?.success || !Array.isArray(cacheData?.members)) {
      throw new Error(
        cacheData?.error || `Failed to load Kaiser members cache (HTTP ${cacheResponse.status})`
      );
    }
    return { members: cacheData.members, source: 'cache' };
  };

  const annotateRowsWithCaspioExists = async (rows: KaiserIlsImportRow[]) => {
    if (!rows.length) return rows;
    beginCaspioExistingCheck();
    try {
      const { members, source: memberSource } = await loadKaiserMembersForMatch();
      if (memberSource === 'cache') {
        toast({
          title: 'Using cached Kaiser members',
          description: 'Live Caspio refresh was rate-limited or unavailable. Matching against the last synced cache.',
        });
      }

      const byMrn = new Map<
        string,
        { label: string; clientId2: string; calAimStatus: string; calaimMco: string; authorizationEndT2038?: string }
      >();
      const byMediCal = new Map<
        string,
        { label: string; clientId2: string; calAimStatus: string; calaimMco: string; authorizationEndT2038?: string }
      >();
      const byName = new Map<
        string,
        { label: string; clientId2: string; calAimStatus: string; calaimMco: string; authorizationEndT2038?: string }
      >();
      const byClientId2 = new Map<
        string,
        { label: string; clientId2: string; calAimStatus: string; calaimMco: string; authorizationEndT2038?: string }
      >();

      members.forEach((member) => {
        const raw = (member?.caspioRaw || {}) as Record<string, unknown>;
        const firstName = String(member?.memberFirstName || member?.Senior_First || '').trim();
        const lastName = String(member?.memberLastName || member?.Senior_Last || '').trim();
        const label = `${lastName}, ${firstName}`.trim().replace(/^,\s*/, '') || 'Caspio Member';
        const clientId2 = String(member?.client_ID2 || member?.Client_ID2 || '').trim();
        const calAimStatus = normalizeIlsMifCalAimStatus(
          member?.CalAIM_Status ||
            member?.calaimStatus ||
            member?.calAimStatus ||
            raw?.CalAIM_Status ||
            raw?.calaimStatus ||
            ''
        );
        const calaimMco = String(
          member?.CalAIM_MCO || member?.calaimMco || raw?.CalAIM_MCO || raw?.calaimMco || ''
        ).trim();
        const caspioAuthDates = pickIlsMifCaspioAuthorizationDates(member);
        const matchPayload = {
          label,
          clientId2,
          calAimStatus,
          calaimMco,
          authorizationEndT2038: caspioAuthDates.authorizationEndT2038,
        };
        const signals = extractIdentitySignals(
          {
            ...raw,
            ...member,
            memberFirstName: firstName,
            memberLastName: lastName,
            clientId2,
          },
          {
            firstNameFields: ['memberFirstName', 'Senior_First', 'First_Name'],
            lastNameFields: ['memberLastName', 'Senior_Last', 'Last_Name'],
            mrnFields: ['Member_MRN', 'Kaiser_MRN', 'MRN', 'Medical_Record_Number', 'memberMrn'],
            mediCalFields: [
              'memberMediCalNum',
              'MediCal_Number',
              'MCP_CIN',
              'Medical_Number',
              'CIN',
              'Medi_Cal_Number',
              'memberMrn',
            ],
            clientId2Fields: ['clientId2', 'client_ID2', 'Client_ID2'],
          }
        );
        identityTokenLookupKeys(signals.mrnToken).forEach((key) => {
          if (key && !byMrn.has(key)) byMrn.set(key, matchPayload);
        });
        identityTokenLookupKeys(signals.mediCalToken).forEach((key) => {
          if (key && !byMediCal.has(key)) byMediCal.set(key, matchPayload);
        });
        // Dual-index explicit Kaiser MRN + CIN when both exist on the Caspio row.
        // MCP_CIN sometimes holds the Kaiser MRN (Linda Biddle) while MediCal_Number holds CIN.
        identityTokenLookupKeys(
          raw?.Member_MRN ||
            raw?.Kaiser_MRN ||
            raw?.MRN ||
            raw?.Medical_Record_Number ||
            member?.Member_MRN ||
            raw?.MCP_CIN ||
            member?.MCP_CIN ||
            member?.memberMrn
        ).forEach((key) => {
          if (key && !byMrn.has(key)) byMrn.set(key, matchPayload);
        });
        identityTokenLookupKeys(
          raw?.MediCal_Number ||
            raw?.Medical_Number ||
            raw?.MCP_CIN ||
            member?.MediCal_Number ||
            member?.memberMediCalNum ||
            member?.MCP_CIN
        ).forEach((key) => {
          if (key && !byMediCal.has(key)) byMediCal.set(key, matchPayload);
        });
        const nameKey = buildMemberLookupNameKey(firstName, lastName);
        const clientId2Key = signals.clientId2Token;
        if (clientId2Key && !byClientId2.has(clientId2Key)) {
          byClientId2.set(clientId2Key, matchPayload);
        }
        if (nameKey !== '|' && !byName.has(nameKey)) {
          byName.set(nameKey, matchPayload);
        }
      });

      return rows.map((row) => {
        const rowSignals = extractIdentitySignals(
          {
            memberFirstName: row.memberFirstName,
            memberLastName: row.memberLastName,
            memberMrn: row.memberMrn,
            memberMediCalNum: row.memberMediCalNum,
            clientId2: (row as any).clientId2 || (row as any).caspioMatchedClientId2,
          },
          {
            mrnFields: ['memberMrn'],
            mediCalFields: ['memberMediCalNum'],
            clientId2Fields: ['clientId2', 'caspioMatchedClientId2'],
          }
        );

        const nameKey = buildMemberLookupNameKey(row.memberFirstName, row.memberLastName);
        const clientId2Match = rowSignals.clientId2Token ? byClientId2.get(rowSignals.clientId2Token) : undefined;
        const mrnMatch = !clientId2Match
          ? identityTokenLookupKeys(rowSignals.mrnToken)
              .map((key) => byMrn.get(key) || byMediCal.get(key))
              .find(Boolean)
          : undefined;
        const mediCalMatch =
          !clientId2Match && !mrnMatch
            ? identityTokenLookupKeys(rowSignals.mediCalToken)
                .map((key) => byMediCal.get(key))
                .find(Boolean)
            : undefined;
        // Do not treat name-only as In Caspio (duplicate common names).
        const match = clientId2Match || mrnMatch || mediCalMatch;
        if (!match) {
          const nameHint =
            !clientId2Match && !mrnMatch && !mediCalMatch && nameKey !== '|'
              ? byName.get(nameKey)
              : undefined;
          return {
            ...row,
            caspioExists: false,
            caspioMatchLabel: '',
            caspioMatchedClientId2: '',
            caspioMatchedBy: '' as const,
            caspioCalAIMStatus: '',
            caspioCalAIM_MCO: '',
            needsAuthorizedUpdate: false,
            statusNote: nameHint
              ? `Name-only Caspio hint (not In Caspio): ${nameHint.label} — confirm MRN/CIN`
              : row.statusNote || '',
          };
        }
        const matchedBy = clientId2Match
          ? 'client_id2'
          : mrnMatch
            ? 'mrn'
            : 'medi_cal';
        const calAimStatus = normalizeIlsMifCalAimStatus(match.calAimStatus);
        const calaimMco = String((match as any).calaimMco || '').trim();
        const needsAuthorizedUpdate = resolveIlsMifNeedsAuthorizedUpdate(calAimStatus, true, {
          fallback: isIlsMifCaspioPendingStatus(calAimStatus),
          mifAuthorizationEnd: (row as any).authorizationEndT2038,
          caspioAuthorizationEnd: (match as any).authorizationEndT2038,
          requireExtendedAuth: true,
        });
        return {
          ...row,
          caspioExists: true,
          caspioMatchLabel: match.label,
          caspioMatchedClientId2: match.clientId2,
          caspioMatchedBy: matchedBy as KaiserIlsImportRow['caspioMatchedBy'],
          caspioCalAIMStatus: calAimStatus,
          caspioCalAIM_MCO: calaimMco,
          needsAuthorizedUpdate,
          statusNote: needsAuthorizedUpdate
            ? `In Caspio · CalAIM_Status Pending — MIF auth extends past current Caspio auth`
            : isIlsMifCaspioPendingStatus(calAimStatus)
              ? row.statusNote ||
                `In Caspio · CalAIM_Status Pending (no newer MIF auth end than Caspio)`
              : row.statusNote || `In Caspio (${matchedBy.replace('_', ' ')}): ${match.label}`,
        };
      });
    } catch (error) {
      console.warn('Failed to annotate rows with existing Caspio members:', error);
      toast({
        title: 'Caspio match check unavailable',
        description: 'Could not verify existing Caspio members. You can still choose rows and import.',
      });
      // Keep prior flags — do not force everyone to "not in Caspio" on API/rate-limit failure.
      return rows;
    } finally {
      endCaspioExistingCheck();
    }
  };

  const verifySkeletonExistsInCaspio = async (
    skeleton: SkeletonNeedsCaspioPushRow
  ): Promise<{ exists: boolean; clientId2: string; mco: string }> => {
    try {
      const response = await fetch('/api/admin/caspio/pre-push-exists', {
        method: 'POST',
        headers: {
          ...(await firebaseAuthHeaders()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          applicationData: {
            memberFirstName: skeleton.memberFirstName,
            memberLastName: skeleton.memberLastName,
            memberMrn: skeleton.memberMrn,
            memberMediCalNum: skeleton.memberMediCalNum,
            clientId2: skeleton.clientId2 || '',
          },
        }),
      });
      const data = await response.json().catch(() => ({} as any));
      if (!response.ok || !data?.success) {
        return { exists: false, clientId2: '', mco: '' };
      }
      return {
        exists: Boolean(data.exists),
        clientId2: String(data?.match?.clientId2 || '').trim(),
        mco: String(data?.match?.mco || '').trim(),
      };
    } catch (error) {
      console.warn('Targeted Caspio skeleton verify failed:', error);
      return { exists: false, clientId2: '', mco: '' };
    }
  };

  const parseIlsSpreadsheetFile = async (file: File) => {
    if (!hasMifCaspioRefresh) {
      toast({
        title: 'Refresh Caspio first',
        description: 'Run "1) Refresh Caspio Members" before uploading a MIF spreadsheet.',
        variant: 'destructive',
      });
      if (ilsSpreadsheetInputRef.current) {
        ilsSpreadsheetInputRef.current.value = '';
      }
      return;
    }
    setIsParsingIlsSpreadsheet(true);
    setIlsSpreadsheetFileName(String(file?.name || '').trim());
    ilsSpreadsheetSourceFileRef.current = file;
    try {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
      const sheetName = pickIlsSheetName(wb.SheetNames);
      if (!sheetName) throw new Error('No worksheet found in spreadsheet.');
      const ws = wb.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      if (!rows.length) throw new Error('Spreadsheet has no data rows.');

      const parsed: KaiserIlsImportRow[] = rows
        .map((raw, idx) => {
          // CS_MIF import: pull only approved column headers.
          const memberFirstNameRaw = getSpreadsheetValue(raw, ['Member First Name']);
          const memberLastNameRaw = getSpreadsheetValue(raw, ['Member Last Name']);
          const memberFirstName = toNameCase(memberFirstNameRaw);
          const memberLastName = toNameCase(stripTrailingNonNameTokens(memberLastNameRaw));
          const memberMrn = getSpreadsheetValue(raw, [
            'Medical Record Number (MRN)',
          ]);
          const memberMediCalNum = extractSpreadsheetMediCalNumber(raw);
          const memberSex = normalizeMemberSex(
            getSpreadsheetValue(raw, [
              'Member Gender Code',
              'Member Gender',
              'Member Sex',
              'Gender',
              'Sex',
            ])
          );
          const clientId2 = getSpreadsheetValue(raw, ['Client_ID2', 'Client ID2', 'client_ID2']);
          const residentialAddress = getSpreadsheetValue(raw, ['Member Residential Address']);
          const residentialCity = getSpreadsheetValue(raw, [
            'Member Residential City',
          ]);
          const residentialZip = getSpreadsheetValue(raw, [
            'Member Residential Zip Code',
            'Member Resdidential Zip Code',
            'Member Resdential Zip Code',
            'Member Residential Zip',
            'Residential Zip Code',
            'Residential Zip',
          ]);
          const mailingAddress = getSpreadsheetValue(raw, [
            'Member Mailing Address',
          ]);
          const mailingCity = getSpreadsheetValue(raw, ['Member Mailing City']);
          const mailingZip = getSpreadsheetValue(raw, ['Member Mailing Zip Code']);
          const memberResidentialAddress = toNameCase(residentialAddress);
          const memberAddress = toNameCase(mailingAddress);
          const parsedAddress = parseAddressParts(memberAddress);
          const mailingCityNorm = toNameCase(mailingCity);
          const residentialCityNorm = toNameCase(residentialCity);
          const mailingZipNorm = normalizeUsZip(mailingZip);
          const residentialZipNorm = normalizeUsZip(residentialZip);
          const memberCity =
            mailingCityNorm ||
            residentialCityNorm ||
            toNameCase(parsedAddress.city) ||
            '';
          const memberZip = mailingCityNorm
            ? mailingZipNorm || residentialZipNorm || normalizeUsZip(parsedAddress.zip)
            : residentialCityNorm
              ? residentialZipNorm || mailingZipNorm || normalizeUsZip(parsedAddress.zip)
              : mailingZipNorm || residentialZipNorm || normalizeUsZip(parsedAddress.zip) || '';
          const memberState = inferStateFromCityZip({ city: memberCity, zip: memberZip });
          const memberCountyRaw = String(
            getSpreadsheetValue(raw, [
              'Medi-Cal Coverage County',
              'Member County',
              'County',
            ]) || ''
          )
            .replace(/\s+county$/i, '')
            .trim();
          const memberCountyLooksValid =
            memberCountyRaw.length >= 3 && !/^\d+$/.test(memberCountyRaw);
          const memberCounty = toNameCase(
            (memberCountyLooksValid ? memberCountyRaw : '') ||
              inferCountyFromCityZip({ city: memberCity, zip: memberZip }) ||
              ''
          );
          const memberDob = toSpreadsheetDate(getSpreadsheetRawValue(raw, ['Member Date of Birth']));
          const primaryPhone = getSpreadsheetValue(raw, ['Primary Phone Number']);
          const homePhone = getSpreadsheetValue(raw, ['Home Phone Number']);
          const memberPhone = primaryPhone || homePhone;
          const referringOrganization = getSpreadsheetValue(raw, ['Referring Organization']);
          const referringIndividualName = getSpreadsheetValue(raw, ['Referring Individual Name']);
          const referringIndividualPhone = getSpreadsheetValue(raw, [
            'Referring Individual Phone Number',
          ]);
          const referringIndividualEmail = getSpreadsheetValue(raw, [
            'Referring Individual Email Address',
          ]);
          const emergencyContactName = getSpreadsheetValue(raw, [
            'Emergency/ Alternate Contact Name',
            'Emergency/Alternate Contact Name',
          ]);
          const emergencyContactRelationship = getSpreadsheetValue(raw, [
            'Emergency/Alternate Contact Relation',
            'Emergency/ Alternate Contact Relation',
          ]);
          const emergencyContactPhone =
            getSpreadsheetValue(raw, [
              'Emergency/Alternate Contact Phone Number',
              'Emergency/ Alternate Contact Phone Number',
              'Emergency/Contact Alternate Contact Phone Number',
            ]) ||
            Object.entries(raw || {}).reduce((found, [key, value]) => {
              if (found) return found;
              const nk = normalizeSheetHeader(key);
              if (
                nk.includes('emergency') &&
                nk.includes('phone') &&
                !nk.includes('referring') &&
                !nk.includes('primary') &&
                !nk.includes('home')
              ) {
                return String(value ?? '').trim();
              }
              return '';
            }, '');
          const emergencyContactEmail = String(
            getSpreadsheetValue(raw, [
              'Emergency/Alternate Contact Email Address',
              'Emergency/ Alternate Contact Email Address',
              'Emergency/Alternate Contact Email',
              'Emergency Contact Email Address',
              'Emergency Contact Email',
            ]) ||
              Object.entries(raw || {}).reduce((found, [key, value]) => {
                if (found) return found;
                const nk = normalizeSheetHeader(key);
                if (nk.includes('emergency') && nk.includes('email') && !nk.includes('referring')) {
                  return String(value ?? '').trim();
                }
                return '';
              }, '') ||
              ''
          )
            .trim()
            .toLowerCase();
          const contactPhone = emergencyContactPhone || referringIndividualPhone;
          // Primary contact email is emergency/alternate only — never referring individual.
          const contactEmail = emergencyContactEmail;
          const careManagerName = referringIndividualName;
          const careManagerPhone = referringIndividualPhone;
          const careManagerEmail = referringIndividualEmail;
          const memberEmail = String(
            getSpreadsheetValue(raw, ['Member Email Address']) || ''
          )
            .trim()
            .toLowerCase();
          const eligibilityCheckStatus = 'Pending' as const;
          const authorizationNumberT2038 = getSpreadsheetValue(raw, ['Authorization Number']);
          const authorizationStartT2038 = toSpreadsheetDate(
            getSpreadsheetRawValue(raw, ['Authorization Start Date'])
          );
          const authorizationEndT2038 = toSpreadsheetDate(
            getSpreadsheetRawValue(raw, ['Authorizatin End Date', 'Authorization End Date'])
          );
          const dateReceivedRequestForAuthorization = toSpreadsheetDate(
            getSpreadsheetRawValue(raw, ['Date Received Request for Authorization'])
          );
          const dateOfReferralAuthorizationDecision = toSpreadsheetDate(
            getSpreadsheetRawValue(raw, ['Date of Referral Authorization Decision'])
          );
          const cptCode = '';
          const diagnosticCode = '';
          const ready = Boolean(memberFirstName && memberLastName && memberMediCalNum);
          const kaiserStatus = '';
          const extraAdminNotesLines = collectUnusedSpreadsheetNotes(raw);
          const extraAdminNotes = extraAdminNotesLines.join('\n');
          const primaryPhoneNumber = normalizePhoneDigits(primaryPhone)
            ? formatPhoneDashed(normalizePhoneDigits(primaryPhone))
            : '';
          const homePhoneNumber = normalizePhoneDigits(homePhone)
            ? formatPhoneDashed(normalizePhoneDigits(homePhone))
            : '';
          return {
            rowId: `ils-${Date.now()}-${idx}`,
            sourceType: 'spreadsheet',
            sourceFileName: String(file?.name || '').trim(),
            memberFirstName,
            memberLastName,
            memberMrn,
            memberMediCalNum,
            memberSex,
            clientId2,
            memberAddress,
            memberResidentialAddress,
            memberResidentialCity: residentialCityNorm,
            memberResidentialZip: residentialZipNorm,
            memberMailingCity: mailingCityNorm,
            memberMailingZip: mailingZipNorm,
            memberCity: String(memberCity || '').trim(),
            memberZip: String(memberZip || '').trim(),
            memberState: String(memberState || '').trim().toUpperCase(),
            memberCounty,
            memberDob,
            memberPhone,
            primaryPhoneNumber,
            homePhoneNumber,
            memberEmail,
            contactPhone: normalizePhoneDigits(contactPhone)
              ? formatPhoneDashed(normalizePhoneDigits(contactPhone))
              : '',
            contactEmail: String(contactEmail || '').trim().toLowerCase(),
            referringOrganization: toNameCase(String(referringOrganization || '').trim()),
            emergencyContactName: toNameCase(String(emergencyContactName || '').trim()),
            emergencyContactRelationship: toNameCase(String(emergencyContactRelationship || '').trim()),
            emergencyContactPhone: normalizePhoneDigits(emergencyContactPhone)
              ? formatPhoneDashed(normalizePhoneDigits(emergencyContactPhone))
              : '',
            emergencyContactEmail,
            careManagerName: toNameCase(String(careManagerName || '').trim()),
            careManagerPhone: normalizePhoneDigits(careManagerPhone)
              ? formatPhoneDashed(normalizePhoneDigits(careManagerPhone))
              : '',
            careManagerEmail: String(careManagerEmail || '').trim().toLowerCase(),
            eligibilityCheckStatus,
            authorizationNumberT2038,
            authorizationStartT2038,
            authorizationEndT2038,
            kaiserStatus,
            dateReceivedRequestForAuthorization,
            dateOfReferralAuthorizationDecision,
            cptCode,
            diagnosticCode,
            assignedStaffId: '',
            assignedStaffName: '',
            createStatus: 'idle',
            pushStatus: 'idle',
            deleteStatus: 'idle',
            statusNote: ready ? '' : 'Missing member name or Medi-Cal/CIN',
            applicationId: '',
            pushedClientId2: '',
            caspioExists: false,
            caspioMatchLabel: '',
            caspioMatchedClientId2: '',
            caspioMatchedBy: '',
            mifMasterExists: false,
            mifMasterMatchLabel: '',
            mifMasterMatchedBy: '',
            extraAdminNotes,
          } as KaiserIlsImportRow;
        })
        .filter((row) => Boolean(row.memberFirstName && row.memberLastName));

      if (!parsed.length) {
        throw new Error('No usable rows found. Make sure spreadsheet has member first/last name columns.');
      }
      const annotated = await annotateRowsWithCaspioAndMifMaster(parsed);
      let createAppExcludedKeys = new Set<string>();
      try {
        if (firestore) createAppExcludedKeys = await loadCreateAppExcludedDedupeKeys(firestore);
      } catch {
        createAppExcludedKeys = new Set();
      }
      const visibleAnnotated = annotated.filter((row) => {
        const key = getIlsRowCreateAppDedupeKey(row);
        return !(key && createAppExcludedKeys.has(key));
      });
      const nextSelected: Record<string, boolean> = {};
      visibleAnnotated.forEach((row) => {
        nextSelected[row.rowId] = false;
      });
      const uploadLogId = `ils_upload_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setIlsImportRows(visibleAnnotated);
      setIlsImportSelected(nextSelected);
      setPickedIlsRowId('');
      setActiveSpreadsheetUploadLogId(uploadLogId);
      await syncSpreadsheetUploadLog({
        uploadLogId,
        fileName: String(file?.name || '').trim(),
        rows: annotated,
        isNewUpload: true,
      });
      void Promise.all(annotated.map((row) => checkRowDuplicateAuthorizationByMrn(row)));
      const existingCount = visibleAnnotated.filter((row) => row.caspioExists).length;
      const importDefaultCount = visibleAnnotated.filter((row) => !row.caspioExists).length;
      const mifMasterCount = visibleAnnotated.filter((row) => row.mifMasterExists).length;
      const hiddenCount = annotated.length - visibleAnnotated.length;
      setHasMifCaspioRefresh(false);
      toast({
        title: 'Spreadsheet parsed',
        description: `Loaded ${visibleAnnotated.length} row(s): ${importDefaultCount} new, ${existingCount} already in Caspio, ${mifMasterCount} also on consolidated MIF master${
          hiddenCount ? ` (${hiddenCount} hidden from Create App)` : ''
        }.`,
      });
    } catch (error: any) {
      toast({
        title: 'Spreadsheet parse failed',
        description: String(error?.message || 'Unable to parse this spreadsheet.'),
        variant: 'destructive',
      });
    } finally {
      setIsParsingIlsSpreadsheet(false);
    }
  };

  const clearIlsSpreadsheetImport = () => {
    setIlsImportRows([]);
    setIlsImportSelected({});
    setPickedIlsRowId('');
    setActiveSpreadsheetUploadLogId('');
    setShowOnlyNotInCaspio(false);
    setIlsPickerSearch('');
    setIlsRowEligibilityFiles({});
    setIlsRowDuplicateMatches({});
    setCheckingRowDuplicates({});
    setIlsSpreadsheetFileName('');
    setHasMifCaspioRefresh(false);
    setMifLastCaspioRefreshAtIso('');
    setCreateAppLoadedRunId('');
    setCreateAppLoadedAtIso('');
    setIlsDecisionLogByRowId({});
    setPendingIlsDecisionDraft(null);
    ilsSpreadsheetSourceFileRef.current = null;
    parsedSingleAuthFilesRef.current = {};
    if (ilsSpreadsheetInputRef.current) {
      ilsSpreadsheetInputRef.current.value = '';
    }
    toast({
      title: 'Spreadsheet upload removed',
      description: 'Spreadsheet rows were cleared. You can upload again and start over.',
    });
  };

  const applyIlsRowsFromConsolidator = async (
    incomingRows: KaiserIlsImportRow[],
    sourceLabel: string,
    options?: { skippedDeclined?: number; silent?: boolean; runId?: string; autoParseRowId?: string }
  ): Promise<KaiserIlsImportRow[]> => {
    if (!incomingRows.length) {
      if (options?.silent) {
        setIlsImportRows([]);
        setIlsImportSelected({});
        setPickedIlsRowId('');
        toast({
          title: 'Picker updated',
          description: 'No remaining new members in this consolidation run.',
        });
        return [];
      }
      toast({
        variant: 'destructive',
        title: 'No members to load',
        description: 'The consolidator handoff did not include any rows.',
      });
      return [];
    }
    const withCaspio = await annotateRowsWithCaspioExists(incomingRows);
    let liveAppHits = 0;
    const liveCaspioHits = withCaspio.filter((row) => row.caspioExists).length;
    const pendingAuthHits = withCaspio.filter((row) => row.needsAuthorizedUpdate).length;
    // Create Application list: only members not already in Caspio (for new skeleton creates).
    let remaining = withCaspio.filter((row) => !row.caspioExists);
    if (firestore && remaining.length) {
      try {
        const appIndex = await loadExistingApplicationIdentityIndex(firestore);
        const stillNew: KaiserIlsImportRow[] = [];
        for (const row of remaining) {
          const existing = matchIdentityToExistingApplications(appIndex, row);
          if (existing.length) {
            liveAppHits += 1;
            try {
              await markIlsMifMemberSkeletonCreated(firestore, {
                memberFirstName: row.memberFirstName,
                memberLastName: row.memberLastName,
                memberMrn: row.memberMrn,
                memberMediCalNum: row.memberMediCalNum,
                memberDob: row.memberDob,
                clientId2: row.clientId2,
                consolidatorRunId: options?.runId,
                applicationId: existing[0].applicationId,
                actor: user?.email || user?.uid || '',
              });
            } catch (flagError) {
              console.warn('Failed to mark existing app member on consolidator list:', flagError);
            }
            continue;
          }
          stillNew.push(row);
        }
        remaining = stillNew;
      } catch (appLookupError) {
        console.warn('Live application match during consolidator refresh failed:', appLookupError);
      }
    }
    if (firestore && liveCaspioHits > 0) {
      await Promise.all(
        withCaspio
          .filter((row) => row.caspioExists)
          .map(async (row) => {
            try {
              await markIlsMifMemberPushedToCaspio(firestore, {
                memberFirstName: row.memberFirstName,
                memberLastName: row.memberLastName,
                memberMrn: row.memberMrn,
                memberMediCalNum: row.memberMediCalNum,
                memberDob: row.memberDob,
                clientId2: row.clientId2 || row.caspioMatchedClientId2,
                consolidatorRunId: options?.runId,
                actor: user?.email || user?.uid || '',
              });
            } catch (flagError) {
              console.warn('Failed to mark Caspio member on consolidator list:', flagError);
            }
          })
      );
    }
    if (!remaining.length) {
      setIlsImportRows([]);
      setIlsImportSelected({});
      setPickedIlsRowId('');
      setCreateAppLoadedAtIso(new Date().toISOString());
      toast({
        title: options?.silent ? 'Picker updated' : 'Loaded from ILS MIF Consolidator',
        description:
          liveAppHits > 0 || liveCaspioHits > 0
            ? `No remaining members to create. Excluded ${liveCaspioHits} already in Caspio and ${liveAppHits} already in the app.`
            : 'No remaining new members in this consolidation run.',
      });
      return [];
    }
    const annotatedRows = await annotateRowsWithMifMasterList(
      remaining.map((row) => ({
        ...row,
        mifMasterExists: Boolean(row.mifMasterExists),
        mifMasterMatchLabel: String(row.mifMasterMatchLabel || ''),
        mifMasterMatchedBy: row.mifMasterMatchedBy || '',
      }))
    );
    const nextSelected: Record<string, boolean> = {};
    annotatedRows.forEach((row) => {
      // Leave all picks off so staff choose one member at a time (parse → skeleton → assign).
      nextSelected[row.rowId] = false;
    });
    setIntakeType('kaiser_auth_received_via_ils');
    setIlsImportRows(annotatedRows);
    setIlsImportSelected(nextSelected);
    setPickedIlsRowId('');
    setIlsSpreadsheetFileName(sourceLabel);
    setHasMifCaspioRefresh(true);
    setMifLastCaspioRefreshAtIso(new Date().toISOString());
    if (options?.runId) {
      setCreateAppLoadedRunId(String(options.runId).trim());
    }
    setCreateAppLoadedAtIso(new Date().toISOString());
    // Default to not-in-Caspio only — this list is for creating applications.
    setShowOnlyNotInCaspio(true);

    const autoParseRowId = String(options?.autoParseRowId || '').trim();
    if (autoParseRowId && annotatedRows.length) {
      const target =
        annotatedRows.find((row) => String(row.rowId || '') === autoParseRowId) || annotatedRows[0];
      if (target) {
        setIlsImportSelected(() => {
          const next: Record<string, boolean> = {};
          annotatedRows.forEach((row) => {
            next[row.rowId] = row.rowId === target.rowId;
          });
          return next;
        });
        setPickedIlsRowId(target.rowId);
        window.setTimeout(() => {
          try {
            populateMemberDataFromIlsRow(target);
          } catch (parseError) {
            console.warn('Auto-parse from consolidator failed:', parseError);
          }
        }, 0);
      }
    }

    const declinedNote =
      options?.skippedDeclined && options.skippedDeclined > 0
        ? ` Excluded ${options.skippedDeclined} declined / removed / already-skeleton / in-Caspio row(s).`
        : '';
    const appSkipNote =
      liveAppHits > 0 ? ` Excluded ${liveAppHits} already in the app.` : '';
    const caspioSkipNote =
      liveCaspioHits > 0
        ? ` Removed ${liveCaspioHits} already in Caspio${
            pendingAuthHits > 0 ? ` (${pendingAuthHits} Pending CalAIM — use Caspio/auth tools for updates)` : ''
          }.`
        : '';
    toast({
      title: options?.silent ? 'Picker refreshed' : 'Loaded from ILS MIF Consolidator',
      description: options?.silent
        ? `${annotatedRows.length} member(s) not in Caspio from this run.${declinedNote}${appSkipNote}${caspioSkipNote}`
        : autoParseRowId
          ? `${annotatedRows.length} member(s) loaded from consolidator. Parsed into the form — review fields, then create the skeleton.`
          : `${annotatedRows.length} members not in Caspio loaded (ready to create applications). All picks are off — select one, parse into the form, create skeleton, then assign staff.${declinedNote}${appSkipNote}${caspioSkipNote}`,
      className: options?.silent ? undefined : 'bg-green-100 text-green-900 border-green-200',
    });
    if (!options?.silent && typeof window !== 'undefined') {
      window.setTimeout(() => {
        document.getElementById('kaiser-ils-datapage')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 160);
    }
    return annotatedRows;
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (searchParams.get('fromConsolidator') !== '1') return;
    try {
      const parsed = readAndClearIlsMifConsolidatorHandoff();
      if (!parsed?.rows?.length) return;
      const sourceLabel =
        Array.isArray(parsed.sourceFiles) && parsed.sourceFiles.length
          ? `MIF Consolidator (${parsed.sourceFiles.join(', ')})`
          : 'MIF Consolidator handoff';
      if (parsed.runId) {
        setSelectedConsolidatorRunId(String(parsed.runId));
        setCreateAppLoadedRunId(String(parsed.runId));
      }
      const autoParseRowId =
        String(parsed.autoParseRowId || '').trim() ||
        (searchParams.get('autoParse') === '1' && parsed.rows.length === 1
          ? String(parsed.rows[0]?.rowId || '').trim()
          : '');
      void applyIlsRowsFromConsolidator(parsed.rows as KaiserIlsImportRow[], sourceLabel, {
        runId: String(parsed.runId || ''),
        autoParseRowId: autoParseRowId || undefined,
      });
    } catch (error) {
      console.warn('Failed to load consolidator handoff:', error);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const loadConsolidatorRunsForCreate = async () => {
    if (!firestore) return [] as IlsMifConsolidationRunRecord[];
    setIsLoadingConsolidatorRuns(true);
    try {
      const [runsSnap, uploadsSnap] = await Promise.all([
        getDocs(
          query(
            collection(firestore, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION),
            orderBy('createdAtIso', 'desc'),
            limit(25)
          )
        ),
        getDocs(
          query(
            collection(firestore, ILS_MIF_UPLOADED_FILES_COLLECTION),
            orderBy('uploadedAtIso', 'desc'),
            limit(100)
          )
        ),
      ]);
      const nextRuns: IlsMifConsolidationRunRecord[] = [];
      runsSnap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        nextRuns.push({
          id: docSnap.id,
          createdAtIso: String(data.createdAtIso || ''),
          label: String(data.label || docSnap.id),
          sourceFiles: Array.isArray(data.sourceFiles) ? data.sourceFiles.map(String) : [],
          newMemberCount: Number(data.newMemberCount || data?.totals?.unique || 0),
          totals: data.totals || {},
        });
      });
      setConsolidatorRuns(nextRuns);

      const nextUploads: IlsMifUploadedFileRecord[] = [];
      uploadsSnap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        nextUploads.push({
          id: docSnap.id,
          fileName: String(data.fileName || docSnap.id),
          uploadedAtIso: String(data.uploadedAtIso || ''),
          rowCount: Number(data.rowCount || 0),
          uploadedBy: String(data.uploadedBy || ''),
          runId: String(data.runId || ''),
        });
      });
      setConsolidatorUploadedFiles(nextUploads);
      return nextRuns;
    } catch (error) {
      console.warn('Failed to load consolidator runs for create page:', error);
      return [] as IlsMifConsolidationRunRecord[];
    } finally {
      setIsLoadingConsolidatorRuns(false);
    }
  };

  return {
    syncSpreadsheetUploadLog,
    loadSharedMasterMemberRows,
    loadLatestIlsMifMasterMembers,
    annotateRowsWithMifMasterList,
    lookupIdentityOnMifMaster,
    preferMifValue,
    applyPreferredIlsMifMasterFieldsToForm,
    searchMifMasterList,
    checkParsedIdentityAgainstMifAndCaspio,
    annotateRowsWithCaspioAndMifMaster,
    loadKaiserMembersForMatch,
    annotateRowsWithCaspioExists,
    verifySkeletonExistsInCaspio,
    parseIlsSpreadsheetFile,
    clearIlsSpreadsheetImport,
    applyIlsRowsFromConsolidator,
    loadConsolidatorRunsForCreate,
  };
}
