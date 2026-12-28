// Create Application: ILS row selection, exclusion, Caspio refresh and populating the form from a row.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useSearchParams } from 'next/navigation';
import type { useFirestore, useUser, } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { useEffect } from 'react';
import { isIlsRowLockedForSkeletonCreate, KaiserIlsImportRow, getIlsRowCreateAppDedupeKey, isIlsRowCreated } from './components/kaiser-ils-import-helpers';
import { appConfirm } from '@/components/AppDialogHost';
import { excludeIlsMifMemberFromCreateApp, loadCreateAppExcludedDedupeKeys } from '@/lib/ils-mif-consolidator-sync';
import { buildDeclinedKeySet, isServedCountyForDeclineExemption } from '@/lib/ils-create-app-declined';
import { getDocs, collection } from 'firebase/firestore';
import { ILS_MIF_DECLINED_COLLECTION, buildIlsMifDedupeKey } from '@/lib/ils-mif-parse';
import type { CreateAppState } from './use-create-app-state';
import type { useCreateAppBasics } from './use-create-app-basics';
import type { useCreateAppIlsForm } from './use-create-app-ils-form';
import type { useCreateAppIlsImport } from './use-create-app-ils-import';
import type { useCreateAppMifNew } from './use-create-app-mif-new';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseCreateAppIlsRowsParams = {
  state: CreateAppState;
  basics: ReturnType<typeof useCreateAppBasics>;
  ilsForm: ReturnType<typeof useCreateAppIlsForm>;
  ilsImport: ReturnType<typeof useCreateAppIlsImport>;
  mifNew: ReturnType<typeof useCreateAppMifNew>;
  searchParams: NonNullable<ReturnType<typeof useSearchParams>> | URLSearchParams;
  toast: Toast;
  firestore: ReturnType<typeof useFirestore>;
  user: ReturnType<typeof useUser>['user'];
};

export function useCreateAppIlsRows({ state, basics, ilsForm, ilsImport, mifNew, searchParams, toast, firestore, user }: UseCreateAppIlsRowsParams) {
  const {
    intakeType,
    setKaiserIlsPath,
    ilsImportRows,
    setIlsImportRows,
    ilsImportSelected,
    setIlsImportSelected,
    pickedIlsRowId,
    setPickedIlsRowId,
    showOnlyNotInCaspio,
    setShowOnlyNotInCaspio,
    setIlsPickerSearch,
    setIsExcludingFromCreateApp,
    beginCaspioExistingCheck,
    endCaspioExistingCheck,
    setHasMifCaspioRefresh,
    setMifLastCaspioRefreshAtIso,
    selectedConsolidatorRunId,
    createAppLoadedRunId,
    setNotInCaspioCardActive,
    ilsDecisionLogByRowId,
    focusNotInCaspioHandledRef,
  } = state;
  const {
    ilsPickerRows,
  } = basics;
  const {
    populateMemberDataFromIlsRow,
  } = ilsForm;
  const {
    annotateRowsWithCaspioAndMifMaster,
  } = ilsImport;
  const {
    loadNewMembersFromMifMasterList,
  } = mifNew;

useEffect(() => {
    if (typeof window === 'undefined') return;
    if (intakeType !== 'kaiser_auth_received_via_ils') return;

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (!createAppLoadedRunId) return;
      void loadNewMembersFromMifMasterList(undefined, { silent: true, preferLatest: true });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intakeType, createAppLoadedRunId, firestore]);

  const selectAllVisibleIlsRows = () => {
    setIlsImportSelected((prev) => {
      const next = { ...prev };
      ilsPickerRows.forEach((row) => {
        next[row.rowId] = !isIlsRowLockedForSkeletonCreate(row);
      });
      return next;
    });
  };

  const clearAllVisibleIlsSelections = () => {
    setIlsImportSelected((prev) => {
      const next = { ...prev };
      ilsPickerRows.forEach((row) => {
        next[row.rowId] = false;
      });
      return next;
    });
  };

  const selectOnlyNotInCaspio = (rowsOverride?: KaiserIlsImportRow[]) => {
    const rows = rowsOverride || ilsImportRows;
    setIlsImportSelected((prev) => {
      const next = { ...prev };
      rows.forEach((row) => {
        next[row.rowId] = !row.caspioExists && !isIlsRowLockedForSkeletonCreate(row);
      });
      return next;
    });
    const firstNotInCaspio = rows.find((row) => !row.caspioExists);
    setPickedIlsRowId(firstNotInCaspio?.rowId || '');
    setShowOnlyNotInCaspio(true);
    setNotInCaspioCardActive(true);
  };

  const focusNotInCaspioMembers = async (options?: { forceReload?: boolean }) => {
    setNotInCaspioCardActive(true);
    // The picker only renders on the "Pull from MIF" path; make sure it is visible.
    setKaiserIlsPath('pull_from_mif');
    let rows = ilsImportRows;
    if (options?.forceReload || rows.length === 0) {
      // Pull the latest run so the list reflects work done since the last visit
      // (skeletons created, members declined or removed on other pages).
      rows = await loadNewMembersFromMifMasterList(undefined, { preferLatest: true });
    }
    setShowOnlyNotInCaspio(true);
    setIlsPickerSearch('');
    const firstNotInCaspio = rows.find((row) => !row.caspioExists) || rows[0];
    if (firstNotInCaspio) {
      setPickedIlsRowId(firstNotInCaspio.rowId);
      setIlsImportSelected((prev) => {
        const next: Record<string, boolean> = { ...prev };
        rows.forEach((row) => {
          next[row.rowId] = row.rowId === firstNotInCaspio.rowId;
        });
        return next;
      });
    }
    window.setTimeout(() => {
      document.getElementById('create-app-mif-member-picker')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
  };
  useEffect(() => {
    if (focusNotInCaspioHandledRef.current) return;
    if (searchParams.get('focus') !== 'not-in-caspio') return;
    if (!firestore || intakeType !== 'kaiser_auth_received_via_ils') return;
    focusNotInCaspioHandledRef.current = true;
    void focusNotInCaspioMembers({ forceReload: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, firestore, intakeType]);

  const selectOnlyInCaspio = () => {
    setIlsImportSelected((prev) => {
      const next = { ...prev };
      ilsImportRows.forEach((row) => {
        next[row.rowId] = false;
      });
      return next;
    });
    setPickedIlsRowId('');
    setShowOnlyNotInCaspio(false);
    setNotInCaspioCardActive(false);
    toast({
      title: 'Rows already in Caspio are locked',
      description:
        'To create a new skeleton from these rows again, delete the member in both Application records and Caspio, then re-upload/re-check.',
    });
  };

  const excludeRowsFromCreateApp = async (rows: KaiserIlsImportRow[]) => {
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return;
    }
    if (!rows.length) {
      toast({
        title: 'Nothing selected',
        description: 'Select one or more members, or use Hide on a single row.',
      });
      return;
    }
    const label =
      rows.length === 1
        ? `${rows[0].memberFirstName || ''} ${rows[0].memberLastName || ''}`.trim() || 'this member'
        : `${rows.length} members`;
    const ok = await appConfirm(
      `Hide ${label} from Create Application runs?\n\nThey stay on the full consolidator / master list. They just will not appear here again.`
    );
    if (!ok) return;

    setIsExcludingFromCreateApp(true);
    try {
      const excludedRowIds = new Set<string>();
      for (const row of rows) {
        await excludeIlsMifMemberFromCreateApp(firestore, {
          memberFirstName: row.memberFirstName,
          memberLastName: row.memberLastName,
          memberMrn: row.memberMrn,
          memberMediCalNum: row.memberMediCalNum,
          memberDob: row.memberDob,
          clientId2: row.clientId2 || row.pushedClientId2,
          ilsMifDedupeKey: getIlsRowCreateAppDedupeKey(row),
          reason: 'Hidden from Create Application (kept on consolidator master list)',
          actor: user?.email || user?.uid || '',
          consolidatorRunId: selectedConsolidatorRunId || createAppLoadedRunId || '',
        });
        excludedRowIds.add(row.rowId);
      }
      setIlsImportRows((prev) => prev.filter((row) => !excludedRowIds.has(row.rowId)));
      setIlsImportSelected((prev) => {
        const next = { ...prev };
        excludedRowIds.forEach((id) => {
          delete next[id];
        });
        return next;
      });
      if (pickedIlsRowId && excludedRowIds.has(pickedIlsRowId)) {
        setPickedIlsRowId('');
      }
      toast({
        title: 'Hidden from Create Application',
        description: `${rows.length} member${rows.length === 1 ? '' : 's'} will stay on the consolidator list but no longer appear in Create App runs.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not hide member',
        description: String(error?.message || 'Unable to exclude from Create Application.'),
      });
    } finally {
      setIsExcludingFromCreateApp(false);
    }
  };

  const excludeSelectedFromCreateApp = async () => {
    const selected = ilsImportRows.filter((row) => ilsImportSelected[row.rowId]);
    await excludeRowsFromCreateApp(selected);
  };

  const refreshIlsRowsFromCaspio = async () => {
    if (!ilsImportRows.length) {
      toast({
        title: 'No rows to refresh',
        description: 'Upload or parse spreadsheet rows first, then run Caspio refresh.',
      });
      return;
    }
    const annotatedRows = await annotateRowsWithCaspioAndMifMaster(ilsImportRows);
    let createAppExcludedKeys = new Set<string>();
    try {
      if (firestore) createAppExcludedKeys = await loadCreateAppExcludedDedupeKeys(firestore);
    } catch {
      createAppExcludedKeys = new Set();
    }
    // Members we declined (ILS notified) drop out of the picker on refresh.
    let declinedKeys = new Set<string>();
    try {
      if (firestore) declinedKeys = buildDeclinedKeySet(await getDocs(collection(firestore, ILS_MIF_DECLINED_COLLECTION)));
    } catch {
      declinedKeys = new Set<string>();
    }
    const visibleRows = annotatedRows.filter((row) => {
      const key = getIlsRowCreateAppDedupeKey(row);
      if (key && createAppExcludedKeys.has(key)) return false;
      if (ilsDecisionLogByRowId[row.rowId]?.choice === 'decline') return false;
      const rowKey = buildIlsMifDedupeKey(row)
        .replace(/[\/#?[\]]/g, '_')
        .slice(0, 700);
      const isDeclined =
        (key && declinedKeys.has(key)) || (rowKey && declinedKeys.has(rowKey)) || declinedKeys.has(row.rowId);
      if (isDeclined && isServedCountyForDeclineExemption(row.memberCounty, row.memberCity)) {
        return true;
      }
      return !isDeclined;
    });
    setIlsImportRows(visibleRows);
    setIlsImportSelected((prev) => {
      const next: Record<string, boolean> = {};
      visibleRows.forEach((row) => {
        const isLocked = isIlsRowLockedForSkeletonCreate(row);
        next[row.rowId] = isLocked ? false : Boolean(prev[row.rowId]);
      });
      return next;
    });
    if (pickedIlsRowId && !visibleRows.some((row) => row.rowId === pickedIlsRowId)) {
      setPickedIlsRowId('');
    } else if (showOnlyNotInCaspio && pickedIlsRowId) {
      const pickedRow = visibleRows.find((row) => row.rowId === pickedIlsRowId);
      if (pickedRow?.caspioExists) {
        const firstNotInCaspio = visibleRows.find((row) => !row.caspioExists);
        setPickedIlsRowId(firstNotInCaspio?.rowId || '');
      }
    }
    const existingCount = visibleRows.filter((row) => row.caspioExists).length;
    const pendingAuthCount = visibleRows.filter((row) => row.needsAuthorizedUpdate).length;
    const newCount = visibleRows.length - existingCount;
    const mifMasterCount = visibleRows.filter((row) => row.mifMasterExists).length;
    setHasMifCaspioRefresh(true);
    setMifLastCaspioRefreshAtIso(new Date().toISOString());
    toast({
      title: 'Caspio + MIF master match refreshed',
      description: `${visibleRows.length} row(s): ${newCount} new to Caspio, ${existingCount} in Caspio${
        pendingAuthCount > 0 ? ` (${pendingAuthCount} Pending — auth update needed)` : ''
      }, ${mifMasterCount} on consolidated MIF master.`,
    });
  };

  const refreshCaspioBeforeSpreadsheetParse = async () => {
    beginCaspioExistingCheck();
    try {
      const response = await fetch('/api/kaiser-members?source=caspio&refresh=1', { cache: 'no-store' });
      const data = await response.json().catch(() => ({} as any));
      if (!response.ok || !data?.success || !Array.isArray(data?.members)) {
        throw new Error(String(data?.error || `Failed to refresh Caspio members (HTTP ${response.status})`));
      }
      setHasMifCaspioRefresh(true);
      setMifLastCaspioRefreshAtIso(new Date().toISOString());
      toast({
        title: 'Caspio refresh complete',
        description: `Fetched ${data.members.length} current member record(s). You can now upload the MIF spreadsheet for parsing.`,
      });
    } catch (error: any) {
      toast({
        title: 'Caspio refresh failed',
        description: String(error?.message || 'Could not refresh Caspio members right now.'),
        variant: 'destructive',
      });
    } finally {
      endCaspioExistingCheck();
    }
  };

  const parsePickedIlsRowToForm = () => {
    const pickedById = ilsImportRows.find((row) => row.rowId === pickedIlsRowId) || null;
    const firstChecked = ilsImportRows.find((row) => Boolean(ilsImportSelected[row.rowId])) || null;
    const targetRow = pickedById || firstChecked;
    if (!targetRow) {
      toast({
        title: 'No row picked',
        description: 'Pick a spreadsheet row first, then click Parse Picked Row.',
        variant: 'destructive',
      });
      return;
    }
    if (isIlsRowCreated(targetRow)) {
      toast({
        title: 'Row already created',
        description: 'This row already has a skeleton application and is locked from re-picking.',
      });
      return;
    }
    setPickedIlsRowId(targetRow.rowId);
    populateMemberDataFromIlsRow(targetRow);
  };

  return {
    selectAllVisibleIlsRows,
    clearAllVisibleIlsSelections,
    selectOnlyNotInCaspio,
    focusNotInCaspioMembers,
    selectOnlyInCaspio,
    excludeRowsFromCreateApp,
    excludeSelectedFromCreateApp,
    refreshIlsRowsFromCaspio,
    refreshCaspioBeforeSpreadsheetParse,
    parsePickedIlsRowToForm,
  };
}
