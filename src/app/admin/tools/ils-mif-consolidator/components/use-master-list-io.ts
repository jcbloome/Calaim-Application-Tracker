// Upload / save / load handlers for the ILS MIF consolidator master list (Firestore + Caspio).
// Extracted from page.tsx; handler bodies are unchanged. Shared page state arrives as `state`
// (see use-consolidator-state.ts); everything else is passed explicitly.
import type { RefObject } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { useToast } from '@/hooks/use-toast';
import type { useUser } from '@/firebase';
import { getDocs, collection, setDoc, doc, serverTimestamp, getDoc, query, orderBy, limit } from 'firebase/firestore';
import { ILS_MIF_UPLOADED_FILES_COLLECTION, ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION, summarizeIlsMifMembersForBrowse, IlsMifMasterRow, buildIlsMifUploadParsePreview, extractMifGeneratedDateKey, formatMifGeneratedDateLabel, type IlsMifCompanionSheet, parseIlsMifSpreadsheetWorkbook, mergeIlsMifCompanionSheets, findMifDateUploadOverlaps, findNewMembersNotInPriorList, sortMifFileNamesByGeneratedDate, companionSheetNamesLabel, summarizeIlsMifUploadIdentityStats, ilsMifNeedsStatusUpdate, ILS_MIF_MASTER_COLLECTION, isIlsMifSourcedMasterRow, dedupeIlsMifMasterRows, filterIlsMifNonDuplicateRows, mergeIlsMifSessionSnapshotIntoMasterRow, isNorthernCounty, isIlsMifCreateAppCandidate, isIlsMifRowSouthernNotInCaspio, resolveIlsMifAuthorizationFields, resolveIlsMifMasterRowDateLabel, ilsMifMonthKeyFromIso, mergeIlsMifMonthlyCounts, resolveIlsMifNeedsAuthorizedUpdate, isIlsMifT2038ReceivedStatus, mergeMifOriginalColumnsPreferNonEmpty, buildIlsMifFirestoreMasterPayload, withResolvedIlsMifMasterRowDate, resolveIlsMifMergeStatusForCaspioMatch, ILS_MIF_COMPANION_SHEETS_COLLECTION, parseIlsMifCompanionSheetsFromFirestore, isIlsMifPersistedMasterRow, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, ILS_MIF_RUN_MEMBERS_SUBCOLLECTION, mergeIlsMifMasterRowMaps, isIlsMifCaspioAuthorizedStatus, annotateIlsMifRowsWithCaspioMembers, isIlsMifRowInCaspio } from '@/lib/ils-mif-parse';
import { buildIlsMifDedupeKey, ConsolidationRunSummary } from './consolidator-types';
import { appConfirm } from '@/components/AppDialogHost';
import { memberKey, pickLatestIso, firestoreValueToIso, enrichMasterRowsWithMifDates, forDisplay, formatIsoLocal, stubMasterRowFromDeclinedIdentity, collectPossibleDeclinedDocIds } from './consolidator-helpers';
import { identityTokenLookupKeys } from '@/lib/member-identity';
import { fetchKaiserMembers } from '@/lib/fetch-kaiser-members';
import type { ConsolidatorState } from './use-consolidator-state';
import type { useCaspioSync } from './use-caspio-sync';
import { firebaseAuthHeaders } from '@/lib/admin-fetch';
import { saveIlsMifWorkbookCopy } from '@/lib/ils-mif-workbook-client';

type Toast = ReturnType<typeof useToast>['toast'];
type AuthUser = ReturnType<typeof useUser>['user'];
type CheckCaspio = ReturnType<typeof useCaspioSync>['checkCaspio'];

export type UseMasterListIoParams = {
  state: ConsolidatorState;
  toast: Toast;
  user: AuthUser;
  firestore: Firestore | null;
  loadRunsAndDeclined: () => Promise<unknown>;
  canManageMifMaster: boolean;
  latestRunMifFiles: string[];
  mergeParsedRows: (incoming: IlsMifMasterRow[]) => IlsMifMasterRow[];
  fileInputRef: RefObject<HTMLInputElement>;
  checkCaspio: CheckCaspio;
  scrollToMasterList: () => void;
  lastMifUploadedSummary: string;
};

export function useMasterListIo({
  state,
  toast,
  user,
  firestore,
  loadRunsAndDeclined,
  canManageMifMaster,
  latestRunMifFiles,
  mergeParsedRows,
  fileInputRef,
  checkCaspio,
  scrollToMasterList,
  lastMifUploadedSummary,
}: UseMasterListIoParams) {
  const {
    rows,
    setRows,
    sourceFiles,
    setSourceFiles,
    companionSheets,
    setCompanionSheets,
    setFilter,
    setNorthernOnly,
    setSelected,
    setIsParsing,
    setIsSaving,
    setIsLoadingSaved,
    hasCheckedCaspio,
    setHasCheckedCaspio,
    setLastMatchedLabel,
    setExpandedRunId,
    setUploadDateWarnings,
    setActiveRunId,
    runs,
    declinedMembers,
    declinedKeys,
    uploadedFiles,
    masterListCreatedAtIso,
    setMasterListCreatedAtIso,
    setLastCaspioCheckAtIso,
    setSessionNetNewFromUploads,
    setLastUploadStats,
    setLastUploadParsePreview,
    setSpreadsheetDuplicateLines,
    setDeclinedCaspioStatusById,
    setIsRefreshingDeclinedCaspio,
    expandedUploadId,
    setExpandedUploadId,
    uploadMembersById,
    setUploadMembersById,
    setLoadingUploadMembersId,
    removedKeys,
    setMasterPage,
  } = state;

  const loadUploadedMifMembers = async (uploadId: string) => {
    if (!firestore || !uploadId) return [];
    if (uploadMembersById[uploadId]?.length) return uploadMembersById[uploadId];
    setLoadingUploadMembersId(uploadId);
    try {
      const snap = await getDocs(
        collection(
          firestore,
          ILS_MIF_UPLOADED_FILES_COLLECTION,
          uploadId,
          ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION
        )
      );
      const members: Parameters<typeof summarizeIlsMifMembersForBrowse>[0] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const first = String(data.memberFirstName || '').trim();
        const last = String(data.memberLastName || '').trim();
        if (!first || !last) return;
        members.push({
          memberFirstName: first,
          memberLastName: last,
          memberMrn: String(data.memberMrn || '').trim(),
          memberMediCalNum: String(data.memberMediCalNum || '').trim(),
        });
      });
      const sorted = summarizeIlsMifMembersForBrowse(members);
      setUploadMembersById((prev) => ({ ...prev, [uploadId]: sorted }));
      return sorted;
    } catch (error) {
      console.warn('Failed to load uploaded MIF members:', error);
      toast({
        variant: 'destructive',
        title: 'Unable to load MIF members',
        description: 'Could not read saved members for this uploaded file.',
      });
      return [];
    } finally {
      setLoadingUploadMembersId('');
    }
  };

  const toggleUploadedMifMembers = async (uploadId: string) => {
    if (expandedUploadId === uploadId) {
      setExpandedUploadId('');
      return;
    }
    setExpandedUploadId(uploadId);
    await loadUploadedMifMembers(uploadId);
  };

  const persistUploadedMifFileHistory = async (
    parsedByFile: Map<string, IlsMifMasterRow[]>,
    fileNames: string[]
  ) => {
    if (!firestore || !fileNames.length) return;
    try {
      const uploadedAtIso = new Date().toISOString();
      for (let fileIndex = 0; fileIndex < fileNames.length; fileIndex += 1) {
        const fileName = fileNames[fileIndex];
        const parsedForFile = parsedByFile.get(fileName) || [];
        const parsePreview = buildIlsMifUploadParsePreview(parsedForFile);
        const safeId = `${Date.now()}_${fileIndex}_${fileName}`.replace(/[\/#?[\]]/g, '_').slice(0, 700);
        const mifDateKey = extractMifGeneratedDateKey(fileName);
        await setDoc(
          doc(firestore, ILS_MIF_UPLOADED_FILES_COLLECTION, safeId),
          {
            fileName,
            uploadedAtIso,
            uploadedAtServer: serverTimestamp(),
            rowCount: parsedForFile.length,
            uploadedBy: user?.email || user?.uid || '',
            runId: '',
            mifDateKey,
            mifDateLabel: formatMifGeneratedDateLabel(mifDateKey),
            mifSourceHeaders: parsedForFile[0]?.mifSourceHeaders || [],
            parsePreviewSample: parsePreview,
            membersStoredInFirestore: false,
          },
          { merge: true }
        );

        setUploadMembersById((prev) => ({
          ...prev,
          [safeId]: summarizeIlsMifMembersForBrowse(parsedForFile),
        }));
      }
      await loadRunsAndDeclined();
    } catch (uploadHistoryError: any) {
      const uploadMessage = String(uploadHistoryError?.message || 'Unknown upload save error');
      toast({
        variant: 'destructive',
        title: 'Upload file log saved partially',
        description: `${uploadMessage} Master list was still saved.`,
      });
    }
  };

  const assertCanManageMifMaster = (actionLabel = 'change the shared MIF master') => {
    if (canManageMifMaster) return true;
    toast({
      variant: 'destructive',
      title: 'Super admin only',
      description: `Only super admins can ${actionLabel}. Use Load Latest Master List to open the shared cache.`,
    });
    return false;
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!assertCanManageMifMaster('upload MIFs')) return;
    const files = Array.from(fileList || []).filter((file) =>
      /\.(xlsx|xls|csv)$/i.test(file.name)
    );
    if (!files.length) {
      toast({
        variant: 'destructive',
        title: 'No usable files',
        description: 'Upload one or more .xlsx / .xls / .csv MIF spreadsheets.',
      });
      return;
    }
    setIsParsing(true);
    let combinedForCheck: IlsMifMasterRow[] | null = null;
    let warningLines: string[] = [];
    let names: string[] = [];
    let uploadFileNames: string[] = [];
    let parsedByFileForHistory: Map<string, IlsMifMasterRow[]> | null = null;
    let uploadCompanionSheets: IlsMifCompanionSheet[] = [];
    try {
      const parsedByFile = new Map<string, IlsMifMasterRow[]>();
      names = [];
      for (const file of files) {
        const parsed = await parseIlsMifSpreadsheetWorkbook(file);
        if (!parsed.members.length) continue;
        parsedByFile.set(file.name, parsed.members);
        names.push(file.name);
        // Keep the original workbook (RTF return tab included) so the Monthly MIF → RTF report can
        // pull the latest one on demand. Best-effort; never blocks the consolidation.
        void saveIlsMifWorkbookCopy(file);
        if (parsed.companionSheets.length) {
          uploadCompanionSheets = mergeIlsMifCompanionSheets(
            uploadCompanionSheets,
            parsed.companionSheets
          );
        }
      }
      if (!names.length) {
        throw new Error('No usable member rows found in the uploaded spreadsheets.');
      }
      if (uploadCompanionSheets.length) {
        setCompanionSheets((prev) => mergeIlsMifCompanionSheets(prev, uploadCompanionSheets));
      }

      const knownNames = uploadedFiles.map((file) => file.fileName).filter(Boolean);
      const overlaps = findMifDateUploadOverlaps(names, knownNames);
      warningLines = [];
      overlaps.forEach((overlap) => {
        const datePart = overlap.dateLabel || overlap.dateKey || 'unknown date';
        if (overlap.exactNameMatches.length) {
          warningLines.push(
            `${overlap.fileName}: filename already uploaded for MIF date ${datePart}. We will compare members (same name can still contain new people).`
          );
        }
        if (overlap.sameDateDifferentNames.length) {
          warningLines.push(
            `${overlap.fileName}: MIF date ${datePart} already has different file(s): ${overlap.sameDateDifferentNames.join(', ')}.`
          );
        }
      });

      // Same-day / same-filename check: compare MEMBER content, not only file names.
      // Same filename can arrive twice with different members.
      for (const fileName of names) {
        if (!firestore) continue;
        const dateKey = extractMifGeneratedDateKey(fileName);
        const priorUploads = uploadedFiles.filter((file) => {
          const priorName = String(file.fileName || '').trim();
          const priorDate =
            file.mifDateKey || extractMifGeneratedDateKey(priorName);
          const sameName = priorName.toLowerCase() === fileName.toLowerCase();
          const sameDate = Boolean(dateKey) && priorDate === dateKey;
          return sameName || sameDate;
        });
        if (!priorUploads.length) continue;

        const priorMembers: IlsMifMasterRow[] = [];
        const seenPriorKeys = new Set<string>();
        for (const prior of priorUploads) {
          const snap = await getDocs(
            collection(
              firestore,
              ILS_MIF_UPLOADED_FILES_COLLECTION,
              prior.id,
              ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION
            )
          );
          snap.forEach((docSnap) => {
            const data = docSnap.data() as IlsMifMasterRow;
            if (!data?.memberFirstName || !data?.memberLastName) return;
            const key = buildIlsMifDedupeKey({
              clientId2: String(data.clientId2 || ''),
              memberMrn: String(data.memberMrn || ''),
              memberMediCalNum: String(data.memberMediCalNum || ''),
              memberFirstName: String(data.memberFirstName || ''),
              memberLastName: String(data.memberLastName || ''),
              memberDob: String(data.memberDob || ''),
            });
            if (key && seenPriorKeys.has(key)) return;
            if (key) seenPriorKeys.add(key);
            priorMembers.push(data);
          });
        }

        const incoming = parsedByFile.get(fileName) || [];
        const brandNew = findNewMembersNotInPriorList(incoming, priorMembers);
        const dateLabel = formatMifGeneratedDateLabel(dateKey) || dateKey || 'unknown date';
        const sameNamePriorCount = priorUploads.filter(
          (file) => String(file.fileName || '').toLowerCase() === fileName.toLowerCase()
        ).length;
        warningLines.push(
          `${fileName}: vs prior same-day/same-name upload(s) — ${brandNew.length} NEW member(s) to add` +
            ` (${incoming.length} in this file · ${priorMembers.length} already stored` +
            `${sameNamePriorCount ? ` · ${sameNamePriorCount} prior upload(s) with this exact filename` : ''}` +
            ` · MIF date ${dateLabel}).`
        );
      }

      if (latestRunMifFiles.length) {
        warningLines.unshift(
          `Latest consolidation run includes ${latestRunMifFiles.length} MIF file(s): ${latestRunMifFiles.slice(0, 8).join(', ')}${
            latestRunMifFiles.length > 8 ? '…' : ''
          }. Continuing merges overlapping members into one master row each (full MIFs that repeat people will not create duplicates), then re-checks Caspio and auto-saves the shared master.`
        );
      }

      if (warningLines.length) {
        const proceed = await appConfirm(
          `Upload review:\n\n${warningLines.join('\n\n')}\n\nContinue? New members merge into the running master total. The same MRN/CIN/Client ID is never listed twice.`
        );
        if (!proceed) {
          setUploadDateWarnings(warningLines);
          return;
        }
      }
      setUploadDateWarnings(warningLines.filter((line) => !line.startsWith('Latest consolidation run')));

      const priorMasterTotal = rows.length;
      const parsedBatches = Array.from(parsedByFile.values()).flat();
      setSourceFiles((prev) =>
        sortMifFileNamesByGeneratedDate(Array.from(new Set([...prev, ...names])), 'desc')
      );
      combinedForCheck = mergeParsedRows(parsedBatches);
      parsedByFileForHistory = parsedByFile;
      setLastUploadParsePreview(buildIlsMifUploadParsePreview(parsedBatches));
      const runningMasterTotal = combinedForCheck?.length || 0;
      const netAddedToMaster = Math.max(0, runningMasterTotal - priorMasterTotal);

      toast({
        title: 'MIFs parsed and merged into master list',
        description:
          (netAddedToMaster > 0
            ? `Running master total: ${runningMasterTotal} members (+${netAddedToMaster} NEW from this upload · ${names.length} file(s) · ${parsedBatches.length} row(s) parsed). Saving master + Caspio check next…`
            : `Running master total still ${runningMasterTotal} — this upload added 0 net new members (everyone was already on the master list or duplicated). Saving master + Caspio check next…`) +
          (uploadCompanionSheets.length
            ? ` Also captured sheet(s): ${companionSheetNamesLabel(uploadCompanionSheets)}.`
            : ''),
        className:
          netAddedToMaster > 0
            ? 'bg-green-100 text-green-900 border-green-200'
            : 'bg-amber-100 text-amber-950 border-amber-200',
      });
      uploadFileNames = names;
      const identityStats = summarizeIlsMifUploadIdentityStats(parsedBatches);
      setSpreadsheetDuplicateLines(identityStats.repeatLines);
      setLastUploadStats({
        netNew: netAddedToMaster,
        parsedRows: identityStats.parsedRows,
        uniqueParsed: identityStats.uniqueKeys,
        duplicateParsed: identityStats.repeatLines,
        fileCount: names.length,
      });
      if (
        identityStats.parsedRows >= 100 &&
        identityStats.uniqueKeys < identityStats.parsedRows * 0.25
      ) {
        toast({
          variant: 'destructive',
          title: 'Many spreadsheet rows share the same identity key',
          description:
            `${identityStats.parsedRows} rows parsed but only ${identityStats.uniqueKeys} unique people detected. ` +
            'If this file should have hundreds of different members, check MRN/CIN columns in Excel (numeric IDs can collapse). ' +
            'Re-upload after refresh; you may need to clear the session master and re-upload all MIFs.',
        });
      }
      setSessionNetNewFromUploads((prev) => prev + netAddedToMaster);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to parse MIF files',
        description: String(error?.message || 'Unknown parse error'),
      });
      combinedForCheck = null;
      setLastUploadParsePreview(null);
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }

    if (combinedForCheck?.length) {
      const annotated = await checkCaspio(combinedForCheck);
      if (annotated?.length) {
        const flaggedCount = annotated.filter((r) => ilsMifNeedsStatusUpdate(r)).length;
        const savedRunId = await saveMasterListAndRun({
          quiet: false,
          skipPartialConfirm: true,
          rowsOverride: annotated,
          sourceFilesOverride: sortMifFileNamesByGeneratedDate(
            Array.from(new Set([...sourceFiles, ...uploadFileNames])),
            'desc'
          ),
          companionSheetsOverride: mergeIlsMifCompanionSheets(
            companionSheets,
            uploadCompanionSheets
          ),
        });
        if (savedRunId && firestore && parsedByFileForHistory && uploadFileNames.length) {
          // File log only — large MIFs skip per-member history to avoid browser write-queue limits.
          await persistUploadedMifFileHistory(parsedByFileForHistory, uploadFileNames);
        }
        if (flaggedCount > 0) {
          setFilter('status-updates');
          scrollToMasterList();
        }
      }
    }
  };

  const saveMasterListAndRun = async (options?: {
    quiet?: boolean;
    skipPartialConfirm?: boolean;
    rowsOverride?: IlsMifMasterRow[];
    sourceFilesOverride?: string[];
    companionSheetsOverride?: IlsMifCompanionSheet[];
  }) => {
    if (!assertCanManageMifMaster('save or rewrite the shared MIF master')) return '';
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return '';
    }
    const sessionRows = options?.rowsOverride?.length ? options.rowsOverride : rows;
    const filesToSave = options?.sourceFilesOverride?.length
      ? options.sourceFilesOverride
      : sourceFiles;
    const companionSheetsToSave =
      options?.companionSheetsOverride != null ? options.companionSheetsOverride : companionSheets;
    if (!sessionRows.length) {
      toast({ variant: 'destructive', title: 'Nothing to save', description: 'Upload MIF files first.' });
      return '';
    }
    const checked =
      options?.rowsOverride?.length
        ? true
        : hasCheckedCaspio;
    if (!checked) {
      toast({
        variant: 'destructive',
        title: 'Check Caspio first',
        description: 'Consolidate/check Caspio before saving a dated master list for Create Application.',
      });
      return '';
    }
    setIsSaving(true);
    try {
      // Always merge session rows into the existing Firestore master so a partial
      // session (e.g. 35 new MIFs) cannot replace a 500+ member master list.
      const existingMasterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
      const existingMasterRows: IlsMifMasterRow[] = [];
      existingMasterSnap.forEach((docSnap) => {
        if (docSnap.id === '_meta') return;
        const data = docSnap.data() as IlsMifMasterRow;
        if (!data?.memberFirstName || !data?.memberLastName) return;
        if (data.mergeStatus === 'duplicate_in_batch') return;
        if (!isIlsMifSourcedMasterRow(data)) return;
        existingMasterRows.push({
          ...data,
          rowId: data.rowId || docSnap.id,
        });
      });
      const priorUnique = existingMasterRows.length;
      const sessionUnique = sessionRows.length;
      const sessionByDedupeKey = new Map<string, IlsMifMasterRow>();
      sessionRows.forEach((row) => {
        const key = buildIlsMifDedupeKey(row);
        if (key && !sessionByDedupeKey.has(key)) sessionByDedupeKey.set(key, row);
      });
      const mergedDeduped = dedupeIlsMifMasterRows([...sessionRows, ...existingMasterRows]);
      const spreadsheetDupes = mergedDeduped.filter(
        (row) => row.mergeStatus === 'duplicate_in_batch'
      ).length;
      setSpreadsheetDuplicateLines(spreadsheetDupes);
      const rowsToSave = filterIlsMifNonDuplicateRows(mergedDeduped).map((row) => {
        const key = buildIlsMifDedupeKey(row);
        const sessionHit = sessionByDedupeKey.get(key);
        if (!sessionHit) return row;
        // Latest uploaded MIF snapshot + Caspio flags win over stale master data.
        return mergeIlsMifSessionSnapshotIntoMasterRow(row, sessionHit);
      });
      const mergedUnique = rowsToSave.length;
      if (priorUnique > 0 && sessionUnique > 0 && sessionUnique < priorUnique * 0.5) {
        if (!options?.skipPartialConfirm) {
          const ok = await appConfirm(
            `Your session has ${sessionUnique} members, but the saved master already has ${priorUnique}.\n\n` +
              `Save will MERGE them into one master (~${mergedUnique} unique) so you do not lose the full list.\n\nContinue?`
          );
          if (!ok) {
            setIsSaving(false);
            return '';
          }
        }
      }

      const now = new Date();
      const createdAtIso = now.toISOString();
      const runId = `run_${now.getTime()}`;
      const runLabel = now.toLocaleString();
      const isNorthernReady = (r: IlsMifMasterRow) =>
        isNorthernCounty(r.memberCounty) &&
        !r.caspioExists &&
        r.mergeStatus !== 'already_in_caspio' &&
        !declinedKeys.has(memberKey(r));
      const createAppReadyCount = rowsToSave.filter(
        (r) =>
          !isNorthernCounty(r.memberCounty) &&
          isIlsMifCreateAppCandidate(r, declinedKeys.has(memberKey(r)))
      ).length;
      const notInCaspioAllCount = rowsToSave.filter(
        (r) => isIlsMifRowSouthernNotInCaspio(r) && !declinedKeys.has(memberKey(r))
      ).length;
      const alreadyHaveSkeletonCount = Math.max(0, notInCaspioAllCount - createAppReadyCount);
      const runTotals = {
        total: rowsToSave.length,
        unique: rowsToSave.filter(
          (r) => r.mergeStatus === 'unique' && !declinedKeys.has(memberKey(r))
        ).length,
        createApp: createAppReadyCount,
        notInCaspioAll: notInCaspioAllCount,
        alreadyHaveSkeleton: alreadyHaveSkeletonCount,
        caspio: rowsToSave.filter((r) => r.mergeStatus === 'already_in_caspio').length,
        duplicates: spreadsheetDupes,
        incomplete: rowsToSave.filter((r) => r.mergeStatus === 'incomplete').length,
        northern: rowsToSave.filter(isNorthernReady).length,
        declined: rowsToSave.filter((r) => declinedKeys.has(memberKey(r))).length,
      };
      const existingByKey = new Map<
        string,
        {
          skeletonApplicationId?: string;
          caspioExists?: boolean;
          mergeStatus?: string;
          firstSeenAtIso?: string;
          firstSeenMonthKey?: string;
          caspioCalAIMStatus?: string;
          caspioKaiserStatus?: string;
          caspioAuthorizationStartT2038?: string;
          caspioAuthorizationEndT2038?: string;
          needsAuthorizedUpdate?: boolean;
          needsT2038ReceivedUpdate?: boolean;
          sourceFileName?: string;
          mifDateKey?: string;
          mifDateLabel?: string;
          authorizationNumberT2038?: string;
          authorizationStartT2038?: string;
          authorizationEndT2038?: string;
          mifOriginalColumns?: Record<string, unknown>;
          mifSourceHeaders?: string[];
          markKaiserInactive?: boolean;
        }
      >();
      const existingMonthly: Record<string, number> = {};
      existingMasterSnap.forEach((docSnap) => {
        if (docSnap.id === '_meta') {
          const meta = docSnap.data() || {};
          const monthlyRaw = meta.monthlyNewMembers;
          if (monthlyRaw && typeof monthlyRaw === 'object' && !Array.isArray(monthlyRaw)) {
            Object.entries(monthlyRaw as Record<string, unknown>).forEach(([month, value]) => {
              const n = Number(value);
              if (/^\d{4}-\d{2}$/.test(month) && Number.isFinite(n) && n > 0) {
                existingMonthly[month] = Math.floor(n);
              }
            });
          }
          return;
        }
        const data = docSnap.data() || {};
        const existingAuth = resolveIlsMifAuthorizationFields(data as IlsMifMasterRow);
        const existingResolvedDate = resolveIlsMifMasterRowDateLabel(data as IlsMifMasterRow);
        const existingColumns =
          data.mifOriginalColumns && typeof data.mifOriginalColumns === 'object'
            ? (data.mifOriginalColumns as Record<string, unknown>)
            : undefined;
        const existingHeaders = Array.isArray(data.mifSourceHeaders)
          ? (data.mifSourceHeaders as string[])
          : undefined;
        const flags = {
          skeletonApplicationId: String(data.skeletonApplicationId || '').trim() || undefined,
          caspioExists: Boolean(data.caspioExists),
          mergeStatus: String(data.mergeStatus || ''),
          firstSeenAtIso: String(data.firstSeenAtIso || '').trim() || undefined,
          firstSeenMonthKey: String(data.firstSeenMonthKey || '').trim() || undefined,
          caspioCalAIMStatus: String(data.caspioCalAIMStatus || '').trim() || undefined,
          caspioKaiserStatus: String(data.caspioKaiserStatus || '').trim() || undefined,
          caspioAuthorizationStartT2038:
            String(data.caspioAuthorizationStartT2038 || '').trim() || undefined,
          caspioAuthorizationEndT2038:
            String(data.caspioAuthorizationEndT2038 || '').trim() || undefined,
          needsAuthorizedUpdate: Boolean(data.needsAuthorizedUpdate),
          needsT2038ReceivedUpdate: Boolean(data.needsT2038ReceivedUpdate),
          sourceFileName: String(data.sourceFileName || '').trim() || undefined,
          mifDateKey: existingResolvedDate.mifDateKey || undefined,
          mifDateLabel: existingResolvedDate.mifDateLabel || undefined,
          authorizationNumberT2038: existingAuth.authorizationNumberT2038 || undefined,
          authorizationStartT2038: existingAuth.authorizationStartT2038 || undefined,
          authorizationEndT2038: existingAuth.authorizationEndT2038 || undefined,
          mifOriginalColumns: existingColumns,
          mifSourceHeaders: existingHeaders?.length ? existingHeaders : undefined,
          markKaiserInactive: Boolean(data.markKaiserInactive),
        };
        const remember = (key: string) => {
          if (!key || existingByKey.has(key)) return;
          existingByKey.set(key, flags);
        };
        remember(docSnap.id);
        remember(String(data.dedupeKey || '').trim());
        remember(buildIlsMifDedupeKey({
          clientId2: String(data.clientId2 || ''),
          memberMrn: String(data.memberMrn || ''),
          memberMediCalNum: String(data.memberMediCalNum || ''),
          memberFirstName: String(data.memberFirstName || ''),
          memberLastName: String(data.memberLastName || ''),
          memberDob: String(data.memberDob || ''),
        }).replace(/[\/#?[\]]/g, '_').slice(0, 700));
        identityTokenLookupKeys(data.memberMrn).forEach((key) => remember(`mrn:${key}`));
        identityTokenLookupKeys(data.memberMediCalNum).forEach((key) => remember(`cin:${key}`));
      });
      const withExistingFlags = (row: IlsMifMasterRow) => {
        const key = buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700);
        const existing =
          existingByKey.get(key) ||
          existingByKey.get(row.rowId) ||
          identityTokenLookupKeys(row.memberMrn)
            .map((mrnKey) => existingByKey.get(`mrn:${mrnKey}`))
            .find(Boolean) ||
          identityTokenLookupKeys(row.memberMediCalNum)
            .map((cinKey) => existingByKey.get(`cin:${cinKey}`))
            .find(Boolean);
        const skeletonApplicationId =
          String(row.skeletonApplicationId || existing?.skeletonApplicationId || '').trim();
        const caspioExists = Boolean(row.caspioExists || existing?.caspioExists);
        return { row, key, skeletonApplicationId, caspioExists, existing };
      };
      const monthIncrements: Record<string, number> = {};
      const firstSeenByKey = new Map<string, { firstSeenAtIso: string; firstSeenMonthKey: string }>();
      // Only count as "new this month" members that were not already on the prior master.
      const priorMasterKeys = new Set(
        existingMasterRows.map((row) =>
          buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700)
        )
      );
      rowsToSave.forEach((row) => {
        if (row.mergeStatus === 'duplicate_in_batch') return;
        const { key, existing } = withExistingFlags(row);
        const alreadyOnMaster = priorMasterKeys.has(key) || Boolean(existing);
        if (alreadyOnMaster) {
          const firstSeenAtIso = existing?.firstSeenAtIso || createdAtIso;
          const firstSeenMonthKey =
            existing?.firstSeenMonthKey || ilsMifMonthKeyFromIso(firstSeenAtIso);
          firstSeenByKey.set(key, { firstSeenAtIso, firstSeenMonthKey });
          return;
        }
        const firstSeenAtIso = createdAtIso;
        const firstSeenMonthKey = ilsMifMonthKeyFromIso(createdAtIso);
        firstSeenByKey.set(key, { firstSeenAtIso, firstSeenMonthKey });
        monthIncrements[firstSeenMonthKey] = (monthIncrements[firstSeenMonthKey] || 0) + 1;
      });
      const monthlyNewMembersNext = mergeIlsMifMonthlyCounts(existingMonthly, monthIncrements);
      const brandNewThisSave = Object.values(monthIncrements).reduce((sum, n) => sum + n, 0);
      const newMembers = rowsToSave.filter((r) => {
        const { skeletonApplicationId, caspioExists } = withExistingFlags(r);
        return isIlsMifCreateAppCandidate(
          { ...r, caspioExists, skeletonApplicationId },
          declinedKeys.has(memberKey(r))
        );
      });
      const caspioMembers = rowsToSave.filter((r) => r.mergeStatus === 'already_in_caspio');
      const northernMembers = rowsToSave.filter(
        (r) =>
          r.mergeStatus !== 'duplicate_in_batch' &&
          isNorthernCounty(r.memberCounty) &&
          !r.caspioExists &&
          !r.caspioOtherPlanExists &&
          r.mergeStatus !== 'already_in_caspio' &&
          !declinedKeys.has(memberKey(r))
      );
      const declinedMemberRows = rowsToSave.filter(
        (r) => r.mergeStatus !== 'duplicate_in_batch' && declinedKeys.has(memberKey(r))
      );
      const sortedSources = sortMifFileNamesByGeneratedDate(filesToSave, 'desc');

      const rowPayloadEntries: Array<{ key: string; payload: Record<string, unknown> }> = [];
      rowsToSave.forEach((row) => {
        if (row.mergeStatus === 'duplicate_in_batch') return;
        const key = buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700);
        const isDeclined = declinedKeys.has(memberKey(row));
        const existing =
          existingByKey.get(key) ||
          existingByKey.get(row.rowId) ||
          identityTokenLookupKeys(row.memberMrn)
            .map((mrnKey) => existingByKey.get(`mrn:${mrnKey}`))
            .find(Boolean) ||
          identityTokenLookupKeys(row.memberMediCalNum)
            .map((cinKey) => existingByKey.get(`cin:${cinKey}`))
            .find(Boolean);
        const skeletonApplicationId = String(
          row.skeletonApplicationId || existing?.skeletonApplicationId || ''
        ).trim();
        const caspioExists = Boolean(row.caspioExists || existing?.caspioExists);
        const caspioCalAIMStatus = String(
          row.caspioCalAIMStatus || existing?.caspioCalAIMStatus || ''
        ).trim();
        const caspioKaiserStatus = String(
          row.caspioKaiserStatus || existing?.caspioKaiserStatus || ''
        ).trim();
        const caspioAuthorizationStartT2038 = String(
          row.caspioAuthorizationStartT2038 || existing?.caspioAuthorizationStartT2038 || ''
        ).trim();
        const caspioAuthorizationEndT2038 = String(
          row.caspioAuthorizationEndT2038 || existing?.caspioAuthorizationEndT2038 || ''
        ).trim();
        const needsAuthorizedUpdate = resolveIlsMifNeedsAuthorizedUpdate(
          caspioCalAIMStatus,
          caspioExists,
          {
            fallback: Boolean(row.needsAuthorizedUpdate || existing?.needsAuthorizedUpdate),
            mifAuthorizationEnd: row.authorizationEndT2038 || existing?.authorizationEndT2038,
            caspioAuthorizationEnd: caspioAuthorizationEndT2038,
            requireExtendedAuth: true,
          }
        );
        const needsT2038ReceivedUpdate = isIlsMifT2038ReceivedStatus(caspioKaiserStatus)
          ? false
          : Boolean(row.needsT2038ReceivedUpdate || existing?.needsT2038ReceivedUpdate);
        const firstSeen =
          firstSeenByKey.get(key) ||
          ({
            firstSeenAtIso: existing?.firstSeenAtIso || createdAtIso,
            firstSeenMonthKey:
              existing?.firstSeenMonthKey ||
              ilsMifMonthKeyFromIso(existing?.firstSeenAtIso || createdAtIso),
          } as const);
        // Never let a slim/partial row wipe auth, source file, MIF date, or original MIF columns.
        const rowForSave: IlsMifMasterRow = {
          ...row,
          sourceFileName: String(row.sourceFileName || existing?.sourceFileName || '').trim(),
          mifDateKey: String(row.mifDateKey || existing?.mifDateKey || '').trim() || undefined,
          mifDateLabel: String(row.mifDateLabel || existing?.mifDateLabel || '').trim() || undefined,
          authorizationNumberT2038: String(
            row.authorizationNumberT2038 || existing?.authorizationNumberT2038 || ''
          ).trim(),
          authorizationStartT2038: String(
            row.authorizationStartT2038 || existing?.authorizationStartT2038 || ''
          ).trim(),
          authorizationEndT2038: String(
            row.authorizationEndT2038 || existing?.authorizationEndT2038 || ''
          ).trim(),
          markKaiserInactive: Boolean(row.markKaiserInactive || existing?.markKaiserInactive),
          caspioOtherPlanExists: Boolean(row.caspioOtherPlanExists),
          caspioOtherPlanMco: String(row.caspioOtherPlanMco || '').trim(),
          caspioOtherPlanLabel: String(row.caspioOtherPlanLabel || '').trim(),
          caspioOtherPlanClientId2: String(row.caspioOtherPlanClientId2 || '').trim(),
          caspioOtherPlanCalAimStatus: String(row.caspioOtherPlanCalAimStatus || '').trim(),
          mifOriginalColumns: mergeMifOriginalColumnsPreferNonEmpty(
            existing?.mifOriginalColumns as Record<string, string> | undefined,
            row.mifOriginalColumns
          ),
          mifSourceHeaders:
            (row.mifSourceHeaders?.length || 0) >= (existing?.mifSourceHeaders?.length || 0)
              ? row.mifSourceHeaders && row.mifSourceHeaders.length
                ? row.mifSourceHeaders
                : existing?.mifSourceHeaders || row.mifSourceHeaders
              : existing?.mifSourceHeaders?.length
                ? existing.mifSourceHeaders
                : row.mifSourceHeaders,
        };
        const payload = buildIlsMifFirestoreMasterPayload(
          withResolvedIlsMifMasterRowDate(rowForSave),
          {
          dedupeKey: key,
          runId,
          runAtIso: createdAtIso,
          updatedAt: createdAtIso,
          updatedBy: user?.email || user?.uid || '',
          declined: isDeclined,
          northernCounty: isNorthernCounty(row.memberCounty),
          caspioExists,
          caspioCalAIMStatus,
          caspioKaiserStatus,
          caspioAuthorizationStartT2038,
          caspioAuthorizationEndT2038,
          needsAuthorizedUpdate,
          needsT2038ReceivedUpdate,
          mergeStatus: resolveIlsMifMergeStatusForCaspioMatch(
            { mergeStatus: row.mergeStatus, caspioCalAIMStatus },
            caspioExists
          ),
          firstSeenAtIso: firstSeen.firstSeenAtIso,
          firstSeenMonthKey: firstSeen.firstSeenMonthKey,
          ...(skeletonApplicationId ? { skeletonApplicationId } : {}),
        });
        rowPayloadEntries.push({ key: key || row.rowId, payload });
      });

      if (!user) {
        throw new Error('You must be signed in to save the master list.');
      }
      const idToken = await user.getIdToken();
      const saveHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      };
      const MEMBER_CHUNK = 75;
      const basePayload = {
        runId,
        createdAtIso,
        runLabel,
        updatedBy: user.email || user.uid || '',
        sourceFiles: sortedSources,
        totals: runTotals,
        monthlyNewMembers: monthlyNewMembersNext,
        companionSheets: companionSheetsToSave,
        runCounts: {
          newMemberCount: newMembers.length,
          brandNewMasterCount: brandNewThisSave,
          caspioMemberCount: caspioMembers.length,
          northernMemberCount: northernMembers.length,
          declinedMemberCount: declinedMemberRows.length,
        },
        uploadFileIds: uploadedFiles.filter((file) => !file.runId).map((file) => file.id),
      };

      const initResponse = await fetch('/api/admin/ils-mif/save-master', {
        method: 'POST',
        headers: saveHeaders,
        body: JSON.stringify({
          ...basePayload,
          phase: 'init',
          members: rowPayloadEntries.slice(0, MEMBER_CHUNK),
        }),
      });
      const initJson = await initResponse.json().catch(() => ({} as any));
      if (!initResponse.ok || !initJson?.success) {
        throw new Error(String(initJson?.error || `Server save init failed (${initResponse.status})`));
      }

      for (let i = MEMBER_CHUNK; i < rowPayloadEntries.length; i += MEMBER_CHUNK) {
        const chunk = rowPayloadEntries.slice(i, i + MEMBER_CHUNK);
        const chunkResponse = await fetch('/api/admin/ils-mif/save-master', {
          method: 'POST',
          headers: saveHeaders,
          body: JSON.stringify({
            phase: 'members',
            runId,
            members: chunk,
          }),
        });
        const chunkJson = await chunkResponse.json().catch(() => ({} as any));
        if (!chunkResponse.ok || !chunkJson?.success) {
          throw new Error(
            String(chunkJson?.error || `Server save members failed at ${i} (${chunkResponse.status})`)
          );
        }
      }

      const finalizeResponse = await fetch('/api/admin/ils-mif/save-master', {
        method: 'POST',
        headers: saveHeaders,
        body: JSON.stringify({
          ...basePayload,
          phase: 'finalize',
          members: [],
        }),
      });
      const finalizeJson = await finalizeResponse.json().catch(() => ({} as any));
      if (!finalizeResponse.ok || !finalizeJson?.success) {
        throw new Error(
          String(finalizeJson?.error || `Server save finalize failed (${finalizeResponse.status})`)
        );
      }

      if (options?.rowsOverride?.length || priorUnique > sessionUnique) {
        setRows(rowsToSave.map((row) => ({ ...row, ...resolveIlsMifAuthorizationFields(row) })));
        setHasCheckedCaspio(true);
      }
      setActiveRunId(runId);
      setMasterListCreatedAtIso(createdAtIso);
      setSourceFiles(sortedSources);
      setExpandedRunId(runId);
      setFilter('all');
      await loadRunsAndDeclined();
      if (!options?.quiet) {
        toast({
          title: 'Consolidation run saved in app',
          description: `Saved ${runLabel}: ${runTotals.total} unique on master` +
            (priorUnique ? ` (merged prior master ${priorUnique} + session ${sessionUnique})` : '') +
            ` · ${brandNewThisSave} first-time this save · ${newMembers.length} remaining for Create App.`,
          className: 'bg-green-100 text-green-900 border-green-200',
        });
      }
      return runId;
    } catch (error: any) {
      const message = String(error?.message || 'Unknown error');
      const isWriteQueueExhausted = /queued writes|resource-exhausted|write stream exhausted/i.test(message);
      toast({
        variant: 'destructive',
        title: isWriteQueueExhausted
          ? 'Browser Firestore queue was overloaded'
          : /two-factor|2fa/i.test(message)
            ? '2FA required to save'
            : 'Unable to save consolidation run',
        description: isWriteQueueExhausted
          ? 'Hard refresh this page (Ctrl+Shift+R), then click Save Consolidation Run. Saving now goes through the server and should not hit this queue limit.'
          : /two-factor|2fa/i.test(message)
            ? 'Re-verify admin two-factor authentication, then click Save Consolidation Run again. Your members stay on this screen until you leave or refresh.'
            : message,
      });
      return '';
    } finally {
      setIsSaving(false);
    }
  };

  /** Re-check Kaiser Caspio and auto-save master + dated consolidation run. */
  const recheckCaspioAndSaveMaster = async () => {
    if (!assertCanManageMifMaster('re-check Caspio and save the shared master')) return;
    const annotated = await checkCaspio();
    if (!annotated?.length) return;
    await saveMasterListAndRun({
      quiet: false,
      skipPartialConfirm: true,
      rowsOverride: annotated,
    });
  };

  const loadSavedMasterList = async (
    runId?: string,
    options?: { ignoreRemoved?: boolean }
  ) => {
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return;
    }
    setIsLoadingSaved(true);
    try {
      const explicitRunId = String(runId || '').trim();
      // Load Latest (no run id) always uses the FULL shared master collection —
      // not just the latest dated run snapshot (which can be a partial session save).
      const loadFullMaster = !explicitRunId;
      let preferredRunId = explicitRunId;
      const metaSnap = await getDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta'));
      const metaData = metaSnap.exists() ? metaSnap.data() || {} : {};
      if (!preferredRunId) {
        preferredRunId = String(metaData.latestRunId || '').trim();
        if (!preferredRunId && runs[0]?.id) preferredRunId = runs[0].id;
      }

      let loaded: IlsMifMasterRow[] = [];
      const files = new Set<string>();
      (Array.isArray(metaData.sourceFiles) ? metaData.sourceFiles : []).forEach((name: string) => {
        if (name) files.add(String(name));
      });
      {
        const savedIso = pickLatestIso(metaData.updatedAt, metaData.updatedAtServer, metaData.latestRunAtIso);
        if (savedIso) setMasterListCreatedAtIso(savedIso);
        const caspioIso = firestoreValueToIso(metaData.lastCaspioCheckAtIso);
        if (caspioIso) setLastCaspioCheckAtIso(caspioIso);
      }

      try {
        const companionSnap = await getDocs(collection(firestore, ILS_MIF_COMPANION_SHEETS_COLLECTION));
        const loadedCompanions: IlsMifCompanionSheet[] = [];
        companionSnap.forEach((docSnap) => {
          const parsed = parseIlsMifCompanionSheetsFromFirestore([docSnap.data()]);
          if (parsed[0]) loadedCompanions.push(parsed[0]);
        });
        if (loadedCompanions.length) {
          setCompanionSheets((prev) => mergeIlsMifCompanionSheets(prev, loadedCompanions));
        }
      } catch (companionLoadError) {
        console.warn('Failed to load ILS MIF companion sheets:', companionLoadError);
      }

      if (loadFullMaster) {
        const snap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
        snap.forEach((docSnap) => {
          if (docSnap.id === '_meta') return;
          const data = docSnap.data() as IlsMifMasterRow;
          if (!isIlsMifPersistedMasterRow(data)) return;
          loaded.push({
            ...data,
            rowId: data.rowId || docSnap.id,
          });
          if (data.sourceFileName) files.add(data.sourceFileName);
        });

        const masterUniqueNow = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(loaded)).length;

        // Fetch runs fresh — stale React state can skip recovery; header counts can lie after partial saves.
        const freshRunsSnap = await getDocs(
          query(
            collection(firestore, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION),
            orderBy('createdAtIso', 'desc'),
            limit(25)
          )
        );
        const freshRuns: ConsolidationRunSummary[] = [];
        freshRunsSnap.forEach((docSnap) => {
          const data = docSnap.data() || {};
          freshRuns.push({
            id: docSnap.id,
            createdAtIso: String(data.createdAtIso || ''),
            label: String(data.label || docSnap.id),
            sourceFiles: Array.isArray(data.sourceFiles) ? data.sourceFiles.map(String) : [],
            totals: {
              total: Number(data?.totals?.total || 0),
              unique: Number(data?.totals?.unique || 0),
              caspio: Number(data?.totals?.caspio || 0),
              duplicates: Number(data?.totals?.duplicates || 0),
              incomplete: Number(data?.totals?.incomplete || 0),
              northern: Number(data?.totals?.northern || 0),
            },
            newMemberCount: Number(data.newMemberCount || data?.totals?.unique || 0),
            memberCount: Number(data.memberCount || data?.totals?.total || 0),
            caspioMemberCount: Number(data.caspioMemberCount || data?.totals?.caspio || 0),
            northernMemberCount: Number(data.northernMemberCount || data?.totals?.northern || 0),
            declinedMemberCount: Number(data.declinedMemberCount || 0),
          });
        });

        const runsByReportedSize = [...freshRuns].sort(
          (a, b) =>
            (b.memberCount || 0) - (a.memberCount || 0) ||
            String(b.createdAtIso).localeCompare(String(a.createdAtIso))
        );

        let recoveredFromRuns = 0;
        let recoverySource = '';
        for (const run of runsByReportedSize.slice(0, 15)) {
          const reported = Number(run.memberCount || run.totals?.total || 0);
          const currentUnique = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(loaded)).length;
          if (reported && reported <= currentUnique + 15) continue;

          const runMemberSnap = await getDocs(
            collection(
              firestore,
              ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
              run.id,
              ILS_MIF_RUN_MEMBERS_SUBCOLLECTION
            )
          );
          const runRows: IlsMifMasterRow[] = [];
          runMemberSnap.forEach((docSnap) => {
            const data = docSnap.data() as IlsMifMasterRow;
            if (!isIlsMifPersistedMasterRow(data)) return;
            runRows.push({ ...data, rowId: data.rowId || docSnap.id });
          });
          const runUnique = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(runRows)).length;
          if (runUnique <= currentUnique + 15) continue;

          const before = currentUnique;
          loaded = mergeIlsMifMasterRowMaps(loaded, runRows, { preferIncoming: true });
          (Array.isArray(run.sourceFiles) ? run.sourceFiles : []).forEach((name) => {
            if (name) files.add(String(name));
          });
          const after = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(loaded)).length;
          const added = Math.max(0, after - before);
          if (added > 0) {
            recoveredFromRuns += added;
            recoverySource = run.label || run.id;
          }
        }

        const finalUnique = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(loaded)).length;
        if (recoveredFromRuns > 0) {
          toast({
            title: 'Recovered members from consolidation runs',
            description: `Shared master had ${masterUniqueNow}; loaded ${finalUnique} after merging larger run snapshot${recoverySource ? ` (${recoverySource})` : ''}. Click Save master now if you want to persist this list to Firestore.`,
            className: 'bg-amber-100 text-amber-950 border-amber-200',
          });
        } else if (masterUniqueNow < 300 && freshRuns.some((r) => (r.memberCount || 0) > masterUniqueNow + 50)) {
          toast({
            variant: 'destructive',
            title: 'Saved master looks incomplete',
            description: `Only ${masterUniqueNow} members in Firestore, but a consolidation run reports ${Math.max(...freshRuns.map((r) => r.memberCount || 0))}. Open that run with "Open Run" or re-upload MIFs and save again.`,
          });
        }
      } else if (preferredRunId) {
        const [runSnap, memberSnap] = await Promise.all([
          getDoc(doc(firestore, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, preferredRunId)),
          getDocs(
            collection(
              firestore,
              ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
              preferredRunId,
              ILS_MIF_RUN_MEMBERS_SUBCOLLECTION
            )
          ),
        ]);
        if (runSnap.exists()) {
          const runData = runSnap.data() || {};
          (Array.isArray(runData.sourceFiles) ? runData.sourceFiles : []).forEach((name: string) => {
            if (name) files.add(String(name));
          });
          {
            const runCreatedIso = firestoreValueToIso(runData.createdAtIso);
            if (runCreatedIso) setMasterListCreatedAtIso(runCreatedIso);
          }
        }
        memberSnap.forEach((docSnap) => {
          const data = docSnap.data() as IlsMifMasterRow;
          if (!isIlsMifPersistedMasterRow(data)) return;
          loaded.push({
            ...data,
            rowId: data.rowId || docSnap.id,
          });
          if (data.sourceFileName) files.add(data.sourceFileName);
        });

        // If this dated run is a partial snapshot, merge the full master so Open Run
        // does not drop hundreds of members that still live on the shared master list.
        const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
        const masterRows: IlsMifMasterRow[] = [];
        masterSnap.forEach((docSnap) => {
          if (docSnap.id === '_meta') return;
          const data = docSnap.data() as IlsMifMasterRow;
          if (!isIlsMifPersistedMasterRow(data)) return;
          masterRows.push(withResolvedIlsMifMasterRowDate({ ...data, rowId: data.rowId || docSnap.id }));
          if (data.sourceFileName) files.add(data.sourceFileName);
        });
        const runUnique = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(loaded)).length;
        const masterUnique = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(masterRows)).length;
        if (masterUnique > runUnique + 25) {
          loaded = mergeIlsMifMasterRowMaps(loaded, masterRows, { preferIncoming: false });
        } else if (runUnique > masterUnique + 25) {
          loaded = mergeIlsMifMasterRowMaps(masterRows, loaded, { preferIncoming: true });
        }
      }

      if (!loaded.length) {
        toast({
          title: 'No saved members found',
          description: preferredRunId
            ? 'That consolidation run has no saved member rows yet. Upload MIFs again to refresh the master.'
            : 'Upload MIF files first (they auto-save to the shared master).',
        });
        return;
      }

      const sessionUniqueBeforeLoad = rows.filter((r) => r.mergeStatus !== 'duplicate_in_batch').length;
      const savedUniquePreview = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(loaded)).length;
      if (sessionUniqueBeforeLoad > savedUniquePreview + 25) {
        const ok = await appConfirm(
          `Your current session has ${sessionUniqueBeforeLoad} members, but the saved Firestore master only has ${savedUniquePreview}.\n\n` +
            `Load Latest will REPLACE this screen with the smaller saved list (often from a failed/partial save earlier).\n\n` +
            `If you still see the full list here, click Cancel and use Save Consolidation Run instead.\n\n` +
            `Replace session with ${savedUniquePreview} saved members?`
        );
        if (!ok) {
          toast({
            title: 'Load cancelled',
            description: `Kept your ${sessionUniqueBeforeLoad} session members. Save Consolidation Run to write them to Firestore.`,
          });
          return;
        }
      }

      const dedupedBase = dedupeIlsMifMasterRows(loaded).filter((row) => {
        if (options?.ignoreRemoved) return true;
        const key = buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700);
        return !removedKeys.has(key) && !removedKeys.has(row.rowId) && !removedKeys.has(String(key || ''));
      });

      // Uploads not yet linked to a consolidation run were never locked into Load Latest.
      // Merge those members so recent MIF uploads are not lost when opening the last saved run.
      const orphanUploads = uploadedFiles.filter((file) => !String(file.runId || '').trim());
      const orphanRows: IlsMifMasterRow[] = [];
      for (const upload of orphanUploads) {
        const snap = await getDocs(
          collection(
            firestore,
            ILS_MIF_UPLOADED_FILES_COLLECTION,
            upload.id,
            ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION
          )
        );
        snap.forEach((docSnap) => {
          const data = docSnap.data() || {};
          if (!data?.memberFirstName || !data?.memberLastName) return;
          orphanRows.push({
            ...(data as IlsMifMasterRow),
            rowId: String(data.rowId || docSnap.id),
            sourceFileName: String(data.sourceFileName || upload.fileName || ''),
            mergeStatus: 'unique',
            statusNote: String(data.statusNote || '').trim() || 'Merged from upload not yet in a dated run',
          });
        });
        if (upload.fileName) files.add(upload.fileName);
      }
      const beforeOrphanMerge = dedupedBase.filter((r) => r.mergeStatus !== 'duplicate_in_batch').length;
      const deduped = dedupeIlsMifMasterRows([...dedupedBase, ...orphanRows]);
      const afterOrphanMerge = deduped.filter((r) => r.mergeStatus !== 'duplicate_in_batch').length;
      const orphanNetAdded = Math.max(0, afterOrphanMerge - beforeOrphanMerge);
      // Dated runs are saved after Caspio check — keep those flags so Create App / Not in Caspio
      // cards work immediately. Overlay latest skeleton IDs from the shared master collection.
      const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
      const skeletonByKey = new Map<string, string>();
      masterSnap.forEach((docSnap) => {
        if (docSnap.id === '_meta') return;
        const data = docSnap.data() || {};
        const skeletonId = String(data.skeletonApplicationId || '').trim();
        if (!skeletonId) return;
        const remember = (key: string) => {
          if (key && !skeletonByKey.has(key)) skeletonByKey.set(key, skeletonId);
        };
        remember(docSnap.id);
        remember(String(data.dedupeKey || '').trim());
        remember(
          buildIlsMifDedupeKey({
            clientId2: String(data.clientId2 || ''),
            memberMrn: String(data.memberMrn || ''),
            memberMediCalNum: String(data.memberMediCalNum || ''),
            memberFirstName: String(data.memberFirstName || ''),
            memberLastName: String(data.memberLastName || ''),
            memberDob: String(data.memberDob || ''),
          })
            .replace(/[\/#?[\]]/g, '_')
            .slice(0, 700)
        );
      });
      const withSkeletons = deduped.map((row) => {
        const key = buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700);
        const skeletonApplicationId =
          String(row.skeletonApplicationId || skeletonByKey.get(key) || skeletonByKey.get(row.rowId) || '').trim();
        const caspioAuthorized =
          Boolean(row.caspioExists) && isIlsMifCaspioAuthorizedStatus(row.caspioCalAIMStatus);
        const mergeStatus =
          (row.mergeStatus === 'duplicate_in_batch' && row.batchDuplicate) || row.mergeStatus === 'incomplete'
            ? row.mergeStatus
            : caspioAuthorized
              ? ('already_in_caspio' as const)
              : ('unique' as const);
        return {
          ...row,
          caspioExists: Boolean(row.caspioExists),
          mergeStatus,
          ...(skeletonApplicationId ? { skeletonApplicationId } : {}),
        };
      });
      let finalRows = withSkeletons;
      // Always re-check Caspio against the full master so past MIFs get status-update flags.
      const rechecked = await checkCaspio(withSkeletons);
      if (rechecked?.length) finalRows = rechecked;
      finalRows = enrichMasterRowsWithMifDates(finalRows, [
        ...uploadedFiles.map((file) => ({
          fileName: file.fileName,
          mifDateKey: file.mifDateKey,
          mifDateLabel: file.mifDateLabel,
        })),
        ...Array.from(files).map((fileName) => ({
          fileName,
          mifDateKey: extractMifGeneratedDateKey(fileName),
          mifDateLabel: formatMifGeneratedDateLabel(extractMifGeneratedDateKey(fileName)),
        })),
      ]);
      const createAppReady = finalRows.filter(
        (r) =>
          !isNorthernCounty(r.memberCounty) &&
          isIlsMifCreateAppCandidate(r, declinedKeys.has(memberKey(r)))
      ).length;
      const notInCaspioAll = finalRows.filter(
        (r) => isIlsMifRowSouthernNotInCaspio(r) && !declinedKeys.has(memberKey(r))
      ).length;
      const inCaspioCount = finalRows.filter((r) => r.mergeStatus === 'already_in_caspio').length;
      const alreadyHaveSkeleton = Math.max(0, notInCaspioAll - createAppReady);
      const statusUpdateCount = finalRows.filter((r) => ilsMifNeedsStatusUpdate(r)).length;
      setRows(
        finalRows
          .filter((row) => row.mergeStatus !== 'duplicate_in_batch')
          .map((row) => forDisplay(row))
      );
      setSourceFiles(sortMifFileNamesByGeneratedDate(Array.from(files), 'desc'));
      setActiveRunId(preferredRunId || '');
      setHasCheckedCaspio(true);
      const caspioCheckedAtIso = new Date().toISOString();
      setLastCaspioCheckAtIso(caspioCheckedAtIso);
      const caspioCheckedLabel = formatIsoLocal(caspioCheckedAtIso);
      setLastMatchedLabel(
        orphanNetAdded > 0
          ? `Merged ${orphanNetAdded} from unsaved upload(s) + Caspio status scan · ${caspioCheckedLabel}`
          : loadFullMaster
            ? `Full shared master list + Caspio status scan · ${caspioCheckedLabel}`
            : preferredRunId
              ? `From saved run ${preferredRunId} + Caspio status scan · ${caspioCheckedLabel}`
              : `From saved master list + Caspio status scan · ${caspioCheckedLabel}`
      );
      void setDoc(
        doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta'),
        { lastCaspioCheckAtIso: caspioCheckedAtIso },
        { merge: true }
      ).catch((err) => console.warn('Failed to persist lastCaspioCheckAtIso:', err));
      setFilter(statusUpdateCount > 0 ? 'status-updates' : 'new');
      setNorthernOnly(false);
      setMasterPage(0);
      if (preferredRunId) setExpandedRunId(preferredRunId);
      setSelected((prev) => {
        const next: Record<string, boolean> = {};
        finalRows.forEach((row) => {
          next[row.rowId] = isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))
            ? Boolean(prev[row.rowId] ?? true)
            : false;
        });
        return next;
      });
      const uniqueLoaded = finalRows.filter((r) => r.mergeStatus !== 'duplicate_in_batch').length;
      const authMissingOnStatusUpdates = finalRows.filter(
        (r) =>
          ilsMifNeedsStatusUpdate(r) &&
          !String(resolveIlsMifAuthorizationFields(r).authorizationNumberT2038 || '').trim()
      ).length;
      const sourceMissing = finalRows.filter(
        (r) => r.mergeStatus !== 'duplicate_in_batch' && !String(r.sourceFileName || '').trim()
      ).length;
      // Load Latest rechecks Caspio but does NOT rewrite the master save stamp.
      const masterUpdatedAtIso =
        pickLatestIso(metaData.updatedAt, metaData.updatedAtServer, metaData.latestRunAtIso) ||
        masterListCreatedAtIso;
      if (masterUpdatedAtIso) {
        setMasterListCreatedAtIso(masterUpdatedAtIso);
      }
      const masterUpdatedLabel = formatIsoLocal(masterUpdatedAtIso);
      toast({
        title: loadFullMaster ? 'Full master list loaded + Caspio refreshed' : 'Consolidation run loaded + Caspio refreshed',
        description:
          (masterUpdatedLabel ? `Master last saved: ${masterUpdatedLabel}. ` : '') +
          (caspioCheckedLabel ? `Caspio checked: ${caspioCheckedLabel}. ` : '') +
          (lastMifUploadedSummary ? `Last MIF uploaded: ${lastMifUploadedSummary}. ` : '') +
          `${uniqueLoaded} unique members from Firestore` +
          (loadFullMaster ? ' (shared master)' : ` · run ${preferredRunId}`) +
          ` · ${files.size} MIF file(s) · ${createAppReady} need skeleton` +
          (alreadyHaveSkeleton ? ` (${alreadyHaveSkeleton} already have skeleton)` : '') +
          (orphanNetAdded > 0 ? ` · +${orphanNetAdded} from uploads not yet in a dated run` : '') +
          (inCaspioCount ? ` · ${inCaspioCount} already in Caspio` : '') +
          (statusUpdateCount
            ? ` · ${statusUpdateCount} Caspio update(s) (new/extended auth or T2038)`
            : ' · Caspio status scanned') +
          (authMissingOnStatusUpdates > 0 || sourceMissing > Math.max(10, uniqueLoaded * 0.25)
            ? `. Auth # / MIF date empty for many rows — re-upload the MIF Excel files to refill (Load Latest alone cannot restore wiped auth).`
            : '') +
          (uniqueLoaded < 300
            ? '. If you expected 500+, this saved master is incomplete — re-upload MIFs and wait for auto-save to finish.'
            : ''),
        className:
          uniqueLoaded < 300 || authMissingOnStatusUpdates > 0
            ? 'bg-amber-100 text-amber-950 border-amber-200'
            : 'bg-green-100 text-green-900 border-green-200',
      });
      scrollToMasterList();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to load saved list',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsLoadingSaved(false);
    }
  };

    const refreshDeclinedCaspioStatus = async (options?: { silent?: boolean }) => {
    if (!declinedMembers.length) {
      setDeclinedCaspioStatusById({});
      return;
    }
    setIsRefreshingDeclinedCaspio(true);
    try {
      const authHeaders = await firebaseAuthHeaders().catch(() => ({}));
      const { members: kaiserMembers } = await fetchKaiserMembers({
        requireNonEmpty: true,
        headers: authHeaders,
        retryAction: 'click Check Caspio on Declined again',
      });
      const stubs = declinedMembers.map((row, index) =>
        stubMasterRowFromDeclinedIdentity({
          memberFirstName: row.memberFirstName,
          memberLastName: row.memberLastName,
          memberMrn: row.memberMrn,
          memberCounty: row.memberCounty,
          memberMediCalNum: row.memberMediCalNum,
          sourceFileName: row.sourceFileName,
          rowId: `declined_caspio_${row.id}_${index}`,
        })
      );
      const annotated = annotateIlsMifRowsWithCaspioMembers(stubs, kaiserMembers);
      const next: Record<string, { inCaspio: boolean; label: string }> = {};
      let inCaspioCount = 0;
      annotated.forEach((row, index) => {
        const declined = declinedMembers[index];
        if (!declined) return;
        const inCaspio = isIlsMifRowInCaspio(row);
        if (inCaspio) inCaspioCount += 1;
        next[declined.id] = {
          inCaspio,
          label: inCaspio
            ? String(
                row.caspioMatchLabel ||
                  row.caspioMatchedClientId2 ||
                  row.caspioCalAIMStatus ||
                  'In Caspio'
              )
            : 'Not in Caspio',
        };
      });
      setDeclinedCaspioStatusById(next);
      setHasCheckedCaspio(true);
      setLastMatchedLabel(new Date().toLocaleString());

      // Keep master list flags current for matched declined identities.
      setRows((prev) => {
        const byKey = new Map<string, IlsMifMasterRow>();
        annotated.forEach((row, index) => {
          const declined = declinedMembers[index];
          if (!declined) return;
          collectPossibleDeclinedDocIds(declined).forEach((key) => byKey.set(key, row));
          const rawKey = memberKey(row);
          if (rawKey) byKey.set(rawKey, row);
        });
        let changed = false;
        const nextRows = prev.map((row): IlsMifMasterRow => {
          const hit =
            collectPossibleDeclinedDocIds({
              clientId2: row.clientId2 || row.caspioMatchedClientId2,
              memberMrn: row.memberMrn,
              memberMediCalNum: row.memberMediCalNum,
              memberFirstName: row.memberFirstName,
              memberLastName: row.memberLastName,
              memberDob: row.memberDob,
            })
              .map((key) => byKey.get(key))
              .find(Boolean) || byKey.get(memberKey(row));
          if (!hit) return row;
          const inCaspio = isIlsMifRowInCaspio(hit);
          if (Boolean(row.caspioExists) === inCaspio) return row;
          changed = true;
          return {
            ...row,
            caspioExists: inCaspio,
            mergeStatus: inCaspio
              ? 'already_in_caspio'
              : row.mergeStatus === 'already_in_caspio'
                ? 'unique'
                : row.mergeStatus,
            caspioMatchLabel: hit.caspioMatchLabel || row.caspioMatchLabel,
            caspioMatchedClientId2: hit.caspioMatchedClientId2 || row.caspioMatchedClientId2,
            caspioMatchedBy: hit.caspioMatchedBy || row.caspioMatchedBy,
            caspioCalAIMStatus: hit.caspioCalAIMStatus || row.caspioCalAIMStatus,
            caspioKaiserStatus: hit.caspioKaiserStatus || row.caspioKaiserStatus,
          };
        });
        return changed ? nextRows : prev;
      });

      if (!options?.silent) {
        toast({
          title: 'Declined list Caspio status updated',
          description: `${inCaspioCount} of ${declinedMembers.length} declined member(s) are already in Kaiser Caspio.`,
          className:
            inCaspioCount > 0
              ? 'bg-amber-100 text-amber-950 border-amber-200'
              : 'bg-green-100 text-green-900 border-green-200',
        });
      }
    } catch (error: any) {
      if (!options?.silent) {
        toast({
          variant: 'destructive',
          title: 'Unable to check Caspio for declined members',
          description: String(error?.message || 'Unknown error'),
        });
      }
    } finally {
      setIsRefreshingDeclinedCaspio(false);
    }
  };

  return {
    toggleUploadedMifMembers,
    assertCanManageMifMaster,
    handleUploadFiles,
    saveMasterListAndRun,
    recheckCaspioAndSaveMaster,
    loadSavedMasterList,
    refreshDeclinedCaspioStatus,
  };
}
