'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  Loader2,
  Mail,
  Search,
  ExternalLink,
  History,
  ChevronDown,
  ChevronRight,
  FileText,
} from 'lucide-react';
import { collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, type QuerySnapshot } from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { commitWriteBatchThrottled, writeBatch } from '@/lib/firestore-batch-throttle';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { compareMifFileNamesByGeneratedDate, diffIlsMifMemberLists, isIlsMifRowCaspioCalAimPending, ilsMifRowPendingAuthAlreadyOnFile, isIlsMifRowInCaspio, isIlsMifRowSouthernNotInCaspio, extractMifGeneratedDateKey, formatMifGeneratedDateLabel, ilsMifNeedsStatusUpdate, ilsMifRowNeedsT2038ReceivedUpdate, ilsMifRowNeedsAuthExtensionUpdate, ilsMifRowHasCaspioAuthDates, ilsMifRowNeedsAuthorizedUpdate, isIlsMifCaspioAuthorizedStatus, isIlsMifRowNotInterested, resolveIlsMifAuthorizationFields, withResolvedIlsMifMasterRowDate, ilsMifRowHasMifSourceData, ILS_MIF_TARGET_T2038_RECEIVED_STATUS, mergeFreshIlsMifUploadIntoRows, ILS_MIF_FIRESTORE_REMOVE_BATCH_SIZE, ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE, ILS_MIF_AUDIT_COLLECTION, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, ILS_MIF_DECLINED_COLLECTION, ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION, ILS_MIF_MASTER_COLLECTION, ILS_MIF_REMOVED_COLLECTION, ILS_MIF_RUN_MEMBERS_SUBCOLLECTION, ILS_MIF_RUN_REMOVED_SUBCOLLECTION, ILS_MIF_UPLOADED_FILES_COLLECTION, ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION, IlsMifMasterRow, IlsMifUploadedFileRecord, isIlsMifCreateAppCandidate, isNorthernCounty, masterRowToCreateAppImportShape, writeIlsMifConsolidatorHandoff, sortMifFileNamesByGeneratedDate, type IlsMifAuditAction } from '@/lib/ils-mif-parse';
import { ILS_DECISION_CC, ILS_DECISION_TO } from '@/lib/ils-decision-email';
import { appConfirm } from '@/components/AppDialogHost';
import { CaspioUpdateLog } from './components/CaspioUpdateLog';
import { addIlsMifAuditDoc } from '@/lib/log-change-event';
import {
  buildIlsMifDedupeKey,
  FilterMode,
  MASTER_FILTER_LABELS,
  MASTER_FILTER_HELP,
  ConsolidationRunSummary,
  DeclinedMemberRecord,
  NorthernDeclineBatchMember,
  NorthernDeclineBatchRecord,
} from './components/consolidator-types';
import { ConsolidatorWorkflowCard } from './components/ConsolidatorWorkflowCard';
import { UploadedFilesCard } from './components/UploadedFilesCard';
import { ConsolidationRunsCard } from './components/ConsolidationRunsCard';
import { DeclinedMembersPanel } from './components/DeclinedMembersPanel';
import { MasterRowsToolbar } from './components/MasterRowsToolbar';
import { MasterRowsTable } from './components/MasterRowsTable';
import { DeclineComposerDialog } from './components/DeclineComposerDialog';
import { DeclinedMemberEmailDialog } from './components/DeclinedMemberEmailDialog';
import { NorthernBatchEmailDialog } from './components/NorthernBatchEmailDialog';
import { AuthDetailDialog } from './components/AuthDetailDialog';
import { useMifDownloads } from './components/use-mif-downloads';
import { useDeclineComposer } from './components/use-decline-composer';
import { useCaspioSync } from './components/use-caspio-sync';
import { useConsolidatorState } from './components/use-consolidator-state';
import { useMasterListIo } from './components/use-master-list-io';
import { memberKey, mifDateLabelForRow, forDisplay, collectPossibleDeclinedDocIds, isServiceDeliveryEligibleRow, declinedDocIdForRow, firestoreValueToIso, pickLatestIso, formatIsoLocal } from './components/consolidator-helpers';

export default function IlsMifConsolidatorPage() {
  const { toast } = useToast();
  const firestore = useFirestore();
  const { user } = useUser();
  const { isSuperAdmin } = useAdmin();
  /** Only super admins may upload MIFs or rewrite the shared Firestore master. Staff can Load Latest. */
  const canManageMifMaster = Boolean(isSuperAdmin);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const masterListAnchorRef = useRef<HTMLDivElement>(null);

    const consolidatorState = useConsolidatorState();
  const {
    rows,
    setRows,
    sourceFiles,
    setSourceFiles,
    companionSheets,
    setCompanionSheets,
    queryText,
    setQueryText,
    filter,
    setFilter,
    northernOnly,
    setNorthernOnly,
    selected,
    setSelected,
    isParsing,
    isMatching,
    setIsMatching,
    isSaving,
    isLoadingSaved,
    singleCaspioSdFirstName,
    setSingleCaspioSdFirstName,
    singleCaspioSdLastName,
    setSingleCaspioSdLastName,
    deletingRunId,
    setDeletingRunId,
    deletingUploadId,
    setDeletingUploadId,
    hasCheckedCaspio,
    setHasCheckedCaspio,
    lastMatchedLabel,
    setLastMatchedLabel,
    expandedRunId,
    setExpandedRunId,
    sessionFilesExpanded,
    setSessionFilesExpanded,
    latestRunMifsExpanded,
    setLatestRunMifsExpanded,
    uploadedFilesSectionExpanded,
    setUploadedFilesSectionExpanded,
    consolidationRunsSectionExpanded,
    setConsolidationRunsSectionExpanded,
    uploadDateWarningsExpanded,
    setUploadDateWarningsExpanded,
    parsePreviewExpanded,
    setParsePreviewExpanded,
    uploadDateWarnings,
    setUploadDateWarnings,
    mifDateSortDesc,
    setMifDateSortDesc,
    activeRunId,
    setActiveRunId,
    runs,
    setRuns,
    declinedMembers,
    setDeclinedMembers,
    declinedKeys,
    setDeclinedKeys,
    northernDeclineBatches,
    setNorthernDeclineBatches,
    viewedNorthernBatch,
    setViewedNorthernBatch,
    uploadedFiles,
    setUploadedFiles,
    masterListCreatedAtIso,
    setMasterListCreatedAtIso,
    lastCaspioCheckAtIso,
    setLastCaspioCheckAtIso,
    sessionNetNewFromUploads,
    setSessionNetNewFromUploads,
    lastUploadStats,
    setLastUploadStats,
    lastUploadParsePreview,
    spreadsheetDuplicateLines,
    setSpreadsheetDuplicateLines,
    selectedDeclinedMemberIds,
    setSelectedDeclinedMemberIds,
    declinedCaspioStatusById,
    setDeclinedCaspioStatusById,
    isRefreshingDeclinedCaspio,
    expandedUploadId,
    setExpandedUploadId,
    uploadMembersById,
    setUploadMembersById,
    loadingUploadMembersId,
    removedKeys,
    setRemovedKeys,
    masterPage,
    setMasterPage,
    masterPageSize,
    setMasterPageSize,
    isRemovingSelected,
    setIsRemovingSelected,
    isUndeclining,
    setIsUndeclining,
    isRestoringRemoved,
    setIsRestoringRemoved,
    restoringRunId,
    setRestoringRunId,
    runDiff,
    setRunDiff,
    isComparingRuns,
    setIsComparingRuns,
    auditEvents,
    setAuditEvents,
    auditLogOpen,
    setAuditLogOpen,
    selectedAuditEvent,
    setSelectedAuditEvent,
  } = consolidatorState;

  const copyText = async (label: string, value: string) => {
    const textValue = String(value || '').trim();
    if (!textValue) {
      toast({
        variant: 'destructive',
        title: 'Nothing to copy',
        description: `${label} is empty on this MIF line.`,
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(textValue);
      toast({ title: 'Copied', description: `${label}: ${textValue}` });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Copy failed',
        description: 'Clipboard permission was denied.',
      });
    }
  };

  const scrollToMasterList = () => {
    window.setTimeout(() => {
      masterListAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

          const patchMasterRowAuthFields = (
    rowId: string,
    patch: Partial<
      Pick<
        IlsMifMasterRow,
        | 'authorizationNumberT2038'
        | 'authorizationStartT2038'
        | 'authorizationEndT2038'
        | 'sourceFileName'
        | 'markKaiserInactive'
      >
    >
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const next = { ...row, ...patch };
        return { ...next, ...resolveIlsMifAuthorizationFields(next) };
      })
    );
  };

      const writeIlsMifAudit = async (
    action: IlsMifAuditAction,
    summary: string,
    extra?: Record<string, unknown>
  ) => {
    if (!firestore) return;
    try {
      const atIso = new Date().toISOString();
      const actor = user?.email || user?.uid || '';
      const details = { ...(extra || {}) };
      const ref = await addIlsMifAuditDoc(firestore, {
        action,
        summary,
        atIso,
        atServer: serverTimestamp(),
        actor,
        ...details,
      });
      setAuditEvents((prev) =>
        [{ id: ref.id, action, summary, atIso, actor, details }, ...prev].slice(0, 40)
      );
    } catch (error) {
      console.warn('ILS MIF audit log write failed:', error);
    }
  };

  /**
   * Caspio-matched but not Authorized, with no MIF auth and no MIF file data — only requested in
   * Caspio (tracked under T2038 Requested in the Kaiser Tracker), so not consolidator work.
   */
  const listedRows = useMemo(
    () =>
      rows.filter((row) => {
        if (!row.caspioExists || isIlsMifCaspioAuthorizedStatus(row.caspioCalAIMStatus)) return true;
        if (resolveIlsMifAuthorizationFields(row).authorizationNumberT2038) return true;
        return ilsMifRowHasMifSourceData(row);
      }),
    [rows]
  );

  const declinedAtByKey = useMemo(() => {
    const map = new Map<string, { declinedAtIso: string; sourceType: string }>();
    declinedMembers.forEach((declined) => {
      const info = {
        declinedAtIso: declined.declinedAtIso || '',
        sourceType: declined.sourceType || '',
      };
      collectPossibleDeclinedDocIds(declined).forEach((id) => {
        if (!id) return;
        const existing = map.get(id);
        if (!existing || (info.declinedAtIso && info.declinedAtIso > (existing.declinedAtIso || ''))) {
          map.set(id, info);
        }
      });
      const rawKey = buildIlsMifDedupeKey({
        clientId2: declined.clientId2,
        memberMrn: declined.memberMrn,
        memberMediCalNum: declined.memberMediCalNum,
        memberFirstName: declined.memberFirstName,
        memberLastName: declined.memberLastName,
        memberDob: declined.memberDob,
      });
      if (rawKey) {
        const existing = map.get(rawKey);
        if (!existing || (info.declinedAtIso && info.declinedAtIso > (existing.declinedAtIso || ''))) {
          map.set(rawKey, info);
        }
      }
    });
    return map;
  }, [declinedMembers]);

  const declinedInfoForRow = (row: Pick<
    IlsMifMasterRow,
    'rowId' | 'memberMrn' | 'memberMediCalNum' | 'memberFirstName' | 'memberLastName' | 'memberDob' | 'clientId2'
  >) => {
    for (const id of collectPossibleDeclinedDocIds({
      id: row.rowId,
      dedupeKey: memberKey(row),
      clientId2: row.clientId2,
      memberMrn: row.memberMrn,
      memberMediCalNum: row.memberMediCalNum,
      memberFirstName: row.memberFirstName,
      memberLastName: row.memberLastName,
      memberDob: row.memberDob,
    })) {
      const hit = declinedAtByKey.get(id);
      if (hit) return hit;
    }
    return declinedAtByKey.get(memberKey(row)) || null;
  };

  const totals = useMemo(() => {
    const duplicateSpreadsheetLines = spreadsheetDuplicateLines;
    const incomplete = listedRows.filter((r) => r.mergeStatus === 'incomplete').length;
    // Include already-denied Northern members so monthly MIF updates still list them.
    const isNorthernOnList = (r: IlsMifMasterRow) =>
      isNorthernCounty(r.memberCounty) &&
      !r.caspioExists &&
      !r.caspioOtherPlanExists &&
      r.mergeStatus !== 'already_in_caspio';
    const northern = hasCheckedCaspio ? listedRows.filter(isNorthernOnList).length : 0;
    const northernNeedingDenial = hasCheckedCaspio
      ? listedRows.filter((r) => isNorthernOnList(r) && !declinedKeys.has(memberKey(r))).length
      : 0;
    const declined = listedRows.filter((r) => declinedKeys.has(memberKey(r))).length;
    const total = listedRows.length;
    const unique = hasCheckedCaspio
      ? listedRows.filter(
          (r) =>
            r.mergeStatus === 'unique' &&
            !r.caspioOtherPlanExists &&
            !declinedKeys.has(memberKey(r))
        ).length
      : 0;
    // S. California + Sacramento only — Northern CA is counted under Northern not in Caspio.
    const createApp = hasCheckedCaspio
      ? listedRows.filter(
          (r) =>
            !isNorthernCounty(r.memberCounty) &&
            isIlsMifCreateAppCandidate(r, declinedKeys.has(memberKey(r)))
        ).length
      : 0;
    const caspio = hasCheckedCaspio
      ? listedRows.filter((r) => r.mergeStatus === 'already_in_caspio').length
      : 0;
    const needsAuthorized = hasCheckedCaspio
      ? listedRows.filter((r) => ilsMifRowNeedsAuthorizedUpdate(r)).length
      : 0;
    const needsT2038Received = hasCheckedCaspio
      ? listedRows.filter((r) => ilsMifRowNeedsT2038ReceivedUpdate(r)).length
      : 0;
    const statusUpdates = hasCheckedCaspio
      ? listedRows.filter((r) => ilsMifNeedsStatusUpdate(r)).length
      : 0;
    // Create App candidates only — denied members belong under Northern not in Caspio / Declined, not here.
    const notInCaspioIncludingSkeleton = hasCheckedCaspio
      ? listedRows.filter(
          (r) => isIlsMifRowSouthernNotInCaspio(r) && !declinedKeys.has(memberKey(r))
        ).length
      : 0;
    const notInCaspioAll = notInCaspioIncludingSkeleton;
    const alreadyHaveSkeleton = Math.max(0, notInCaspioIncludingSkeleton - createApp);
    const caspioPending = hasCheckedCaspio
      ? listedRows.filter((r) => isIlsMifRowCaspioCalAimPending(r)).length
      : 0;
    return {
      total,
      unique,
      createApp,
      caspio,
      notInCaspioAll,
      alreadyHaveSkeleton,
      caspioPending,
      needsAuthorized,
      needsT2038Received,
      statusUpdates,
      duplicateSpreadsheetLines,
      incomplete,
      northern,
      northernNeedingDenial,
      declined,
    };
  }, [listedRows, declinedKeys, hasCheckedCaspio, spreadsheetDuplicateLines]);

  const visibleRows = useMemo(() => {
    const needle = queryText.trim().toLowerCase();
    const matchesSearch = (row: IlsMifMasterRow) => {
      if (!needle) return true;
      const fullName = `${row.memberFirstName} ${row.memberLastName}`.trim();
      const reverseName = `${row.memberLastName} ${row.memberFirstName}`.trim();
      const haystack = [
        row.memberFirstName,
        row.memberLastName,
        fullName,
        reverseName,
        row.memberMrn,
        row.memberMediCalNum,
        row.memberDob,
        row.memberCounty,
        row.clientId2,
        row.memberPhone,
        row.memberEmail,
        row.sourceFileName,
        row.caspioMatchLabel,
        row.statusNote,
        row.skeletonApplicationId,
        row.authorizationNumberT2038,
        row.authorizationStartT2038,
        row.authorizationEndT2038,
        row.dateReceivedRequestForAuthorization,
        row.dateOfReferralAuthorizationDecision,
      ]
        .join(' ')
        .toLowerCase();
      // Allow multi-token search (e.g. "smith 12345")
      return needle.split(/\s+/).filter(Boolean).every((token) => haystack.includes(token));
    };

    return listedRows.filter((row) => {
      // Member search looks across the full master (not only the active status filter).
      if (needle) {
        if (filter === 'duplicates') {
          return row.mergeStatus === 'duplicate_in_batch' && matchesSearch(row);
        }
        if (row.mergeStatus === 'duplicate_in_batch') return false;
        return matchesSearch(row);
      }

      if (northernOnly) {
        if (!isNorthernCounty(row.memberCounty)) return false;
        if (hasCheckedCaspio && (row.caspioExists || row.mergeStatus === 'already_in_caspio')) return false;
        // Keep already-denied Northern members visible with Denied badge + date.
      }
      // "Total" / All = full master list (one row per member)
      if (filter === 'duplicates') return false;
      if (filter === 'not-in-caspio' || filter === 'new') {
        if (!hasCheckedCaspio) return false;
        // Denied members are listed under Northern not in Caspio / Declined — not here.
        if (declinedKeys.has(memberKey(row))) return false;
        // Include Create App candidates and not-in-Caspio rows that already have a skeleton.
        // Southern California + Sacramento only; Northern CA stays under Northern not in Caspio.
        if (!isIlsMifRowSouthernNotInCaspio(row) || row.mergeStatus === 'duplicate_in_batch') return false;
      }
      if (filter === 'caspio') {
        if (!hasCheckedCaspio || row.mergeStatus !== 'already_in_caspio') return false;
      }
      if (filter === 'caspio-pending') {
        if (!hasCheckedCaspio || !isIlsMifRowCaspioCalAimPending(row)) return false;
      }
      if (filter === 'status-updates') {
        if (!hasCheckedCaspio || !ilsMifNeedsStatusUpdate(row) || row.mergeStatus === 'duplicate_in_batch') {
          return false;
        }
      }
      if (filter === 'incomplete' && row.mergeStatus !== 'incomplete') return false;
      if (filter === 'northern') {
        if (row.mergeStatus === 'duplicate_in_batch' || !isNorthernCounty(row.memberCounty)) return false;
        if (!hasCheckedCaspio) return false;
        if (row.caspioExists || row.caspioOtherPlanExists || row.mergeStatus === 'already_in_caspio') {
          return false;
        }
        // Include denied members so monthly consolidator updates still show them with date.
      }
      if (filter === 'declined') {
        if (row.mergeStatus === 'duplicate_in_batch' || !declinedKeys.has(memberKey(row))) return false;
      }
      return true;
    });
  }, [listedRows, filter, queryText, northernOnly, declinedKeys, hasCheckedCaspio]);

  useEffect(() => {
    setMasterPage(0);
  }, [filter, queryText, northernOnly, rows.length, masterPageSize]);

  const effectiveMasterPageSize =
    masterPageSize === 'all' ? Math.max(visibleRows.length, 1) : masterPageSize;
  const masterPageCount = Math.max(1, Math.ceil(visibleRows.length / effectiveMasterPageSize));
  const pagedVisibleRows = useMemo(() => {
    const start = masterPage * effectiveMasterPageSize;
    return visibleRows.slice(start, start + effectiveMasterPageSize);
  }, [visibleRows, masterPage, effectiveMasterPageSize]);

  const selectedNorthernForDecline = useMemo(
    () =>
      rows.filter(
        (row) =>
          selected[row.rowId] &&
          isNorthernCounty(row.memberCounty) &&
          !row.caspioExists &&
          !row.caspioOtherPlanExists &&
          row.mergeStatus !== 'already_in_caspio' &&
          !declinedKeys.has(memberKey(row))
      ),
    [rows, selected, declinedKeys]
  );

  const selectedDeclinedRows = useMemo(
    () => rows.filter((row) => selected[row.rowId] && declinedKeys.has(memberKey(row))),
    [rows, selected, declinedKeys]
  );

  const declinedCaspioDisplayById = useMemo(() => {
    const masterByKey = new Map<string, IlsMifMasterRow>();
    rows.forEach((row) => {
      const keys = collectPossibleDeclinedDocIds({
        clientId2: row.clientId2 || row.caspioMatchedClientId2,
        memberMrn: row.memberMrn,
        memberMediCalNum: row.memberMediCalNum,
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberDob: row.memberDob,
      });
      keys.forEach((key) => masterByKey.set(key, row));
      const rawKey = memberKey(row);
      if (rawKey) masterByKey.set(rawKey, row);
    });

    const out: Record<string, { inCaspio: boolean | null; label: string }> = {};
    declinedMembers.forEach((declined) => {
      const probed = declinedCaspioStatusById[declined.id];
      if (probed) {
        out[declined.id] = probed;
        return;
      }
      const hit =
        collectPossibleDeclinedDocIds(declined)
          .map((key) => masterByKey.get(key))
          .find(Boolean) ||
        masterByKey.get(
          memberKey({
            memberMrn: declined.memberMrn,
            memberMediCalNum: declined.memberMediCalNum,
            memberFirstName: declined.memberFirstName,
            memberLastName: declined.memberLastName,
          })
        );
      if (hit) {
        const inCaspio = isIlsMifRowInCaspio(hit);
        out[declined.id] = {
          inCaspio,
          label: inCaspio
            ? String(
                hit.caspioMatchLabel ||
                  hit.caspioMatchedClientId2 ||
                  hit.caspioCalAIMStatus ||
                  'In Caspio'
              )
            : 'Not in Caspio',
        };
        return;
      }
      out[declined.id] = {
        inCaspio: null,
        label: 'Check Caspio',
      };
    });
    return out;
  }, [rows, declinedMembers, declinedCaspioStatusById]);

  const selectedNewRows = useMemo(
    () =>
      rows.filter(
        (row) => selected[row.rowId] && isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))
      ),
    [rows, selected, declinedKeys]
  );

  /** All remaining Create App candidates (no skeleton yet) — not only currently selected. */
  const remainingNewForCreateApp = useMemo(
    () => rows.filter((row) => isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))),
    [rows, declinedKeys]
  );

  const selectedVisibleRows = useMemo(
    () => visibleRows.filter((row) => selected[row.rowId]),
    [visibleRows, selected]
  );

  const selectedServiceDeliveryRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          selected[row.rowId] &&
          row.mergeStatus !== 'duplicate_in_batch' &&
          row.mergeStatus !== 'incomplete'
      ),
    [rows, selected]
  );

    const pendingAuthorizeCandidates = useMemo(
    () =>
      rows.filter(
        (row) =>
          row.mergeStatus !== 'duplicate_in_batch' &&
          row.mergeStatus !== 'incomplete' &&
          ilsMifRowNeedsAuthorizedUpdate(row)
      ),
    [rows]
  );

  const pendingT2038ReceivedCandidates = useMemo(
    () =>
      rows.filter(
        (row) =>
          row.mergeStatus !== 'duplicate_in_batch' &&
          row.mergeStatus !== 'incomplete' &&
          ilsMifRowNeedsT2038ReceivedUpdate(row)
      ),
    [rows]
  );

  const allVisibleSelected =
    visibleRows.length > 0 && selectedVisibleRows.length === visibleRows.length;
  const someVisibleSelected =
    selectedVisibleRows.length > 0 && selectedVisibleRows.length < visibleRows.length;

  const selectAllVisibleMasterRows = () => {
    setSelected((prev) => {
      const next = { ...prev };
      visibleRows.forEach((row) => {
        next[row.rowId] = true;
      });
      return next;
    });
  };

  const deselectAllMasterRows = () => {
    setSelected({});
  };

  const deselectVisibleMasterRows = () => {
    setSelected((prev) => {
      const next = { ...prev };
      visibleRows.forEach((row) => {
        delete next[row.rowId];
      });
      return next;
    });
  };

  const removeSelectedFromSessionList = async () => {
    const selectedIds = Object.keys(selected).filter((id) => selected[id]);
    if (!selectedIds.length) {
      toast({
        title: 'Nothing selected',
        description: 'Select one or more master-list rows first.',
      });
      return;
    }
    const toRemove = rows.filter((row) => selectedIds.includes(row.rowId));
    const ok = await appConfirm(
      `Remove ${toRemove.length} selected member(s) from the session/run and persist the removal?\n\nUse “Restore removed · Start over” anytime to put them back and reload the run (typical after Northern CA / RCFE cleanup).`
    );
    if (!ok) return;

    setIsRemovingSelected(true);
    try {
      const nextRemoved = new Set(removedKeys);
      if (firestore) {
        for (let i = 0; i < toRemove.length; i += ILS_MIF_FIRESTORE_REMOVE_BATCH_SIZE) {
          const chunk = toRemove.slice(i, i + ILS_MIF_FIRESTORE_REMOVE_BATCH_SIZE);
          const batch = writeBatch(firestore);
          chunk.forEach((row) => {
            const key = buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700) || row.rowId;
            nextRemoved.add(key);
            batch.set(
              doc(firestore, ILS_MIF_REMOVED_COLLECTION, key),
              {
                ...row,
                dedupeKey: key,
                removedAtIso: new Date().toISOString(),
                removedAtServer: serverTimestamp(),
                removedBy: user?.email || user?.uid || '',
                runId: activeRunId || '',
              },
              { merge: true }
            );
            batch.delete(doc(firestore, ILS_MIF_MASTER_COLLECTION, key));
            if (activeRunId) {
              batch.delete(
                doc(
                  firestore,
                  ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                  activeRunId,
                  ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                  key
                )
              );
              batch.set(
                doc(
                  firestore,
                  ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                  activeRunId,
                  ILS_MIF_RUN_REMOVED_SUBCOLLECTION,
                  key
                ),
                {
                  dedupeKey: key,
                  memberFirstName: row.memberFirstName,
                  memberLastName: row.memberLastName,
                  memberMrn: row.memberMrn,
                  memberMediCalNum: row.memberMediCalNum,
                  removedAtIso: new Date().toISOString(),
                },
                { merge: true }
              );
            }
          });
          await commitWriteBatchThrottled(firestore, batch);
        }
      }
      setRemovedKeys(nextRemoved);
      const removeSet = new Set(selectedIds);
      setRows((prev) => prev.filter((row) => !removeSet.has(row.rowId)));
      setSelected({});
      await writeIlsMifAudit('session_member_remove', `Removed ${toRemove.length} member(s) from session/run`, {
        count: toRemove.length,
        runId: activeRunId || '',
      });
      toast({
        title: 'Members removed',
        description: `Removed ${toRemove.length} member(s) from this list${activeRunId ? ' and the active run' : ''}.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to remove members',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsRemovingSelected(false);
    }
  };

    const undeclineMembersByDocIds = async (
    docIds: string[],
    options?: { clearSelected?: boolean; label?: string }
  ): Promise<boolean> => {
    const uniqueIds = Array.from(new Set(docIds.map((id) => String(id || '').trim()).filter(Boolean)));
    if (!uniqueIds.length) {
      toast({
        title: 'Nothing to undecline',
        description: 'Select one or more Declined members first.',
      });
      return false;
    }
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return false;
    }
    const label = options?.label || `${uniqueIds.length} member(s)`;
    const ok = await appConfirm(
      `Undecline ${label}?\n\nThis removes them from the Declined list so they show again in Northern not in Caspio and Create Application. The denial email already sent is not recalled.`
    );
    if (!ok) return false;

    setIsUndeclining(true);
    try {
      const undeclinedAtIso = new Date().toISOString();
      const undeclinedBy = user?.email || user?.uid || '';
      const clearDeclinedPayload = { declined: false, undeclinedAtIso, undeclinedBy };

      // Expand IDs with any matching declined docs still in the current list.
      const expandedIds = new Set(uniqueIds);
      declinedMembers.forEach((row) => {
        const candidates = collectPossibleDeclinedDocIds(row);
        if (candidates.some((id) => uniqueIds.includes(id) || uniqueIds.includes(row.id))) {
          candidates.forEach((id) => expandedIds.add(id));
          expandedIds.add(row.id);
        }
      });
      const idsToClear = Array.from(expandedIds);

      for (let i = 0; i < idsToClear.length; i += ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE) {
        const chunk = idsToClear.slice(i, i + ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE);
        const existence = await Promise.all(
          chunk.map(async (id) => {
            const [declinedSnap, masterSnap, runSnap] = await Promise.all([
              getDoc(doc(firestore, ILS_MIF_DECLINED_COLLECTION, id)),
              getDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, id)),
              activeRunId
                ? getDoc(
                    doc(
                      firestore,
                      ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                      activeRunId,
                      ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                      id
                    )
                  )
                : Promise.resolve(null),
            ]);
            return {
              id,
              declinedExists: declinedSnap.exists(),
              masterExists: masterSnap.exists(),
              runExists: Boolean(runSnap?.exists()),
            };
          })
        );
        const batch = writeBatch(firestore);
        let writes = 0;
        existence.forEach(({ id, declinedExists, masterExists, runExists }) => {
          if (declinedExists) {
            writes += 1;
            batch.delete(doc(firestore, ILS_MIF_DECLINED_COLLECTION, id));
          }
          if (masterExists) {
            writes += 1;
            batch.set(doc(firestore, ILS_MIF_MASTER_COLLECTION, id), clearDeclinedPayload, { merge: true });
          }
          if (activeRunId && runExists) {
            writes += 1;
            batch.set(
              doc(
                firestore,
                ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                activeRunId,
                ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                id
              ),
              clearDeclinedPayload,
              { merge: true }
            );
          }
        });
        if (writes > 0) await commitWriteBatchThrottled(firestore, batch);
      }

      // Also clear declined on the latest saved run if it differs from the active session run.
      try {
        const metaSnap = await getDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta'));
        const latestRunId = String(metaSnap.exists() ? metaSnap.data()?.latestRunId || '' : '').trim();
        if (latestRunId && latestRunId !== activeRunId) {
          for (let i = 0; i < idsToClear.length; i += ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE) {
            const chunk = idsToClear.slice(i, i + ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE);
            const existence = await Promise.all(
              chunk.map(async (id) => {
                const runSnap = await getDoc(
                  doc(
                    firestore,
                    ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                    latestRunId,
                    ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                    id
                  )
                );
                return { id, exists: runSnap.exists() };
              })
            );
            const batch = writeBatch(firestore);
            let writes = 0;
            existence.forEach(({ id, exists }) => {
              if (!exists) return;
              writes += 1;
              batch.set(
                doc(
                  firestore,
                  ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                  latestRunId,
                  ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                  id
                ),
                clearDeclinedPayload,
                { merge: true }
              );
            });
            if (writes > 0) await commitWriteBatchThrottled(firestore, batch);
          }
        }
      } catch (latestRunError) {
        console.warn('Undecline: unable to clear declined flag on latest run snapshot:', latestRunError);
      }

      if (options?.clearSelected !== false) {
        setSelected((prev) => {
          const next = { ...prev };
          rows.forEach((row) => {
            if (idsToClear.includes(declinedDocIdForRow(row)) || idsToClear.includes(memberKey(row))) {
              delete next[row.rowId];
            }
          });
          return next;
        });
      }
      setSelectedDeclinedMemberIds({});
      await loadRunsAndDeclined();
      await writeIlsMifAudit('member_undecline', `Undeclined ${uniqueIds.length} member(s)`, {
        count: uniqueIds.length,
        docIds: uniqueIds.slice(0, 40),
        runId: activeRunId || '',
      });
      toast({
        title: 'Members undeclined',
        description: `Removed Declined status for ${label}. They can appear again in Northern not in Caspio and Create Application (reload Create App list if it is already open).`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      return true;
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to undecline members',
        description: String(error?.message || 'Unknown error'),
      });
      return false;
    } finally {
      setIsUndeclining(false);
    }
  };

  const undeclineDeclinedRecords = async (
    records: DeclinedMemberRecord[],
    options?: { label?: string }
  ): Promise<boolean> => {
    const docIds = records.flatMap((row) => collectPossibleDeclinedDocIds(row));
    return undeclineMembersByDocIds(docIds, {
      clearSelected: false,
      label: options?.label || `${records.length} declined member(s)`,
    });
  };

  const undeclineNorthernBatchMembers = async (batch: NorthernDeclineBatchRecord): Promise<boolean> => {
    const fromBatch = (batch.members || []).flatMap((member) => collectPossibleDeclinedDocIds(member));
    const matchedFromList = declinedMembers.filter((row) => {
      const rowIds = new Set(collectPossibleDeclinedDocIds(row));
      return (batch.members || []).some((member) =>
        collectPossibleDeclinedDocIds(member).some((id) => rowIds.has(id))
      );
    });
    const docIds = [...fromBatch, ...matchedFromList.map((row) => row.id)];
    const ok = await undeclineMembersByDocIds(docIds, {
      clearSelected: false,
      label: `${batch.memberCount || batch.members.length || docIds.length} member(s) from this bulk denial`,
    });
    if (ok) setViewedNorthernBatch(null);
    return ok;
  };

  const undeclineSelectedDeclinedMembersFromList = async () => {
    const selectedRows = declinedMembers.filter((row) => selectedDeclinedMemberIds[row.id]);
    if (!selectedRows.length) {
      toast({
        title: 'No declined members selected',
        description: 'Check one or more rows in Declined members, then Undecline selected.',
      });
      return;
    }
    await undeclineDeclinedRecords(selectedRows, {
      label: `${selectedRows.length} selected declined member(s)`,
    });
  };

  const undeclineSelectedMembers = async () => {
    const toUndecline = selectedDeclinedRows;
    if (!toUndecline.length) {
      toast({
        title: 'No declined members selected',
        description: 'Select one or more rows with Declined status, then Undecline.',
      });
      return;
    }
    await undeclineMembersByDocIds(
      toUndecline.flatMap((row) => collectPossibleDeclinedDocIds({
        id: declinedDocIdForRow(row),
        memberMrn: row.memberMrn,
        memberMediCalNum: row.memberMediCalNum,
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberDob: row.memberDob,
        clientId2: row.clientId2,
      })),
      {
        label: `${toUndecline.length} selected Declined member(s)`,
      }
    );
  };

  const restoreRemovedAndStartOver = async (runId?: string) => {
    if (!assertCanManageMifMaster('restore removals / start over on the shared master')) return;
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return;
    }
    const targetRunId = String(runId || activeRunId || '').trim();
    const ok = await appConfirm(
      targetRunId
        ? `Restore previously removed members for run ${targetRunId} and reload from scratch?\n\nThis puts Northern CA / RCFE removals (and any other session removals for that run) back into the run, then opens it awaiting Re-check Caspio.`
        : `Restore all previously removed members and clear removal history?\n\nOpen a run afterward (or Load Latest Master List) to see the restored list.`
    );
    if (!ok) return;

    setIsRestoringRemoved(true);
    setRestoringRunId(targetRunId);
    try {
      const removedSnap = await getDocs(query(collection(firestore, ILS_MIF_REMOVED_COLLECTION), limit(2000)));
      const toRestore = removedSnap.docs.filter((docSnap) => {
        if (!targetRunId) return true;
        const data = docSnap.data() as { runId?: string };
        return String(data?.runId || '') === targetRunId || !String(data?.runId || '').trim();
      });

      if (!toRestore.length) {
        toast({
          title: 'Nothing to restore',
          description: targetRunId
            ? 'No removed members are stored for this run. Open Run to reload the saved list.'
            : 'No removed-member history found.',
        });
        if (targetRunId) await loadSavedMasterList(targetRunId, { ignoreRemoved: true });
        return;
      }

      for (let i = 0; i < toRestore.length; i += ILS_MIF_FIRESTORE_REMOVE_BATCH_SIZE) {
        const chunk = toRestore.slice(i, i + ILS_MIF_FIRESTORE_REMOVE_BATCH_SIZE);
        const batch = writeBatch(firestore);
        chunk.forEach((docSnap) => {
          const data = docSnap.data() as IlsMifMasterRow & { runId?: string; dedupeKey?: string };
          const key = String(data.dedupeKey || docSnap.id).replace(/[\/#?[\]]/g, '_').slice(0, 700) || docSnap.id;
          const rowRunId = String(data.runId || targetRunId || '').trim();
          const restoredRow: IlsMifMasterRow & { runId?: string; restoredAtIso?: string } = {
            ...data,
            rowId: data.rowId || key,
            runId: rowRunId || data.runId,
            restoredAtIso: new Date().toISOString(),
          };
          batch.set(doc(firestore, ILS_MIF_MASTER_COLLECTION, key), restoredRow, { merge: true });
          if (rowRunId) {
            batch.set(
              doc(
                firestore,
                ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                rowRunId,
                ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                key
              ),
              restoredRow,
              { merge: true }
            );
            batch.delete(
              doc(
                firestore,
                ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                rowRunId,
                ILS_MIF_RUN_REMOVED_SUBCOLLECTION,
                key
              )
            );
          }
          batch.delete(doc(firestore, ILS_MIF_REMOVED_COLLECTION, docSnap.id));
        });
        await commitWriteBatchThrottled(firestore, batch);
      }

      const restoredIds = new Set(toRestore.map((d) => d.id));
      setRemovedKeys((prev) => {
        const next = new Set(prev);
        restoredIds.forEach((id) => next.delete(id));
        toRestore.forEach((docSnap) => {
          const data = docSnap.data() as { dedupeKey?: string; rowId?: string };
          if (data.dedupeKey) next.delete(String(data.dedupeKey));
          if (data.rowId) next.delete(String(data.rowId));
          next.delete(docSnap.id);
        });
        return next;
      });

      await writeIlsMifAudit(
        'session_member_restore',
        `Restored ${toRestore.length} previously removed member(s)${targetRunId ? ` for ${targetRunId}` : ''}`,
        { count: toRestore.length, runId: targetRunId || '' }
      );

      toast({
        title: 'Removed members restored',
        description: `Put back ${toRestore.length} member(s). Reloading${targetRunId ? ' the run' : ''} so you can start over.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });

      if (targetRunId) {
        await loadSavedMasterList(targetRunId, { ignoreRemoved: true });
      } else {
        setSelected({});
        setHasCheckedCaspio(false);
        setLastMatchedLabel('');
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to restore removed members',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsRestoringRemoved(false);
      setRestoringRunId('');
    }
  };

  const mifDateSortDirection = mifDateSortDesc ? 'desc' : 'asc';

  const latestConsolidationRun = runs[0] || null;
  const latestRunMifFiles = useMemo(
    () => sortMifFileNamesByGeneratedDate(latestConsolidationRun?.sourceFiles || [], mifDateSortDirection),
    [latestConsolidationRun, mifDateSortDirection]
  );

  const sortedUploadedFiles = useMemo(() => {
    const sorted = [...uploadedFiles].sort((a, b) =>
      compareMifFileNamesByGeneratedDate(a.fileName, b.fileName)
    );
    return mifDateSortDesc ? sorted.reverse() : sorted;
  }, [uploadedFiles, mifDateSortDesc]);

  const sortedSessionFiles = useMemo(
    () => sortMifFileNamesByGeneratedDate(sourceFiles, mifDateSortDirection),
    [sourceFiles, mifDateSortDirection]
  );

  const toggleMifDateSort = () => setMifDateSortDesc((prev) => !prev);

  const loadRunsAndDeclined = async () => {
    if (!firestore) return;
    try {
      const [runsSnap, declinedSnap, uploadsSnap, metaSnap, removedSnap, auditSnap] = await Promise.all([
        getDocs(
          query(collection(firestore, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION), orderBy('createdAtIso', 'desc'), limit(25))
        ),
        getDocs(
          query(collection(firestore, ILS_MIF_DECLINED_COLLECTION), orderBy('declinedAtIso', 'desc'), limit(500))
        ),
        getDocs(
          query(collection(firestore, ILS_MIF_UPLOADED_FILES_COLLECTION), orderBy('uploadedAtIso', 'desc'), limit(200))
        ),
        getDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta')),
        getDocs(query(collection(firestore, ILS_MIF_REMOVED_COLLECTION), limit(2000))),
        getDocs(query(collection(firestore, ILS_MIF_AUDIT_COLLECTION), orderBy('atIso', 'desc'), limit(40))),
      ]);

      let declineBatchesSnap: QuerySnapshot | null = null;
      try {
        declineBatchesSnap = await getDocs(
          query(
            collection(firestore, ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION),
            orderBy('sentAtIso', 'desc'),
            limit(100)
          )
        );
      } catch (error) {
        console.warn('Unable to load northern decline batch log (deploy firestore rules if needed):', error);
      }
      const nextRemoved = new Set<string>();
      removedSnap.forEach((docSnap) => {
        nextRemoved.add(docSnap.id);
        const dedupeKey = String(docSnap.data()?.dedupeKey || '').trim();
        if (dedupeKey) nextRemoved.add(dedupeKey);
      });
      setRemovedKeys(nextRemoved);

      const nextAudit: Array<{
        id: string;
        action: string;
        summary: string;
        atIso: string;
        actor: string;
        details: Record<string, unknown>;
      }> = [];
      auditSnap.forEach((docSnap) => {
        const data = (docSnap.data() || {}) as Record<string, unknown>;
        const {
          action,
          summary,
          atIso,
          actor,
          atServer: _atServer,
          ...rest
        } = data;
        nextAudit.push({
          id: docSnap.id,
          action: String(action || ''),
          summary: String(summary || ''),
          atIso: String(atIso || ''),
          actor: String(actor || ''),
          details: rest,
        });
      });
      setAuditEvents(nextAudit);

      const nextRuns: ConsolidationRunSummary[] = [];
      runsSnap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        nextRuns.push({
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
      setRuns(nextRuns);

      const nextDeclined: DeclinedMemberRecord[] = [];
      const keys = new Set<string>();
      declinedSnap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const record: DeclinedMemberRecord = {
          id: docSnap.id,
          memberFirstName: String(data.memberFirstName || ''),
          memberLastName: String(data.memberLastName || ''),
          memberMrn: String(data.memberMrn || ''),
          memberCounty: String(data.memberCounty || ''),
          memberMediCalNum: String(data.memberMediCalNum || ''),
          memberDob: String(data.memberDob || ''),
          clientId2: String(data.clientId2 || data.caspioMatchedClientId2 || ''),
          dedupeKey: String(data.dedupeKey || ''),
          sourceFileName: String(data.sourceFileName || ''),
          sourceType: String(data.sourceType || (data.bulkDecline ? 'mif_consolidator_bulk' : '')),
          declinedAtIso: String(data.declinedAtIso || ''),
          emailSubject: String(data.emailSubject || ''),
          emailBodyText: String(data.emailBodyText || ''),
          customText: String(data.customText || ''),
          actedByEmail: String(data.actedByEmail || ''),
          to: Array.isArray(data.to) ? data.to.map(String) : [...ILS_DECISION_TO],
          cc: Array.isArray(data.cc) ? data.cc.map(String) : [...ILS_DECISION_CC],
        };
        nextDeclined.push(record);
        collectPossibleDeclinedDocIds(record).forEach((id) => keys.add(id));
        // Keep consolidator northern filters keyed by raw memberKey as well.
        const rawKey = buildIlsMifDedupeKey({
          clientId2: record.clientId2,
          memberMrn: record.memberMrn,
          memberMediCalNum: record.memberMediCalNum,
          memberFirstName: record.memberFirstName,
          memberLastName: record.memberLastName,
          memberDob: record.memberDob,
        });
        if (rawKey) keys.add(rawKey);
      });
      setDeclinedMembers(nextDeclined);
      setDeclinedKeys(keys);
      setSelectedDeclinedMemberIds((prev) => {
        const next: Record<string, boolean> = {};
        nextDeclined.forEach((row) => {
          if (prev[row.id]) next[row.id] = true;
        });
        return next;
      });
      setDeclinedCaspioStatusById((prev) => {
        const next: Record<string, { inCaspio: boolean; label: string }> = {};
        nextDeclined.forEach((row) => {
          if (prev[row.id]) next[row.id] = prev[row.id];
        });
        return next;
      });

      const nextBatches: NorthernDeclineBatchRecord[] = [];
      declineBatchesSnap?.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const members: NorthernDeclineBatchMember[] = Array.isArray(data.members)
          ? data.members.map((member: any) => ({
              memberFirstName: String(member?.memberFirstName || ''),
              memberLastName: String(member?.memberLastName || ''),
              memberMrn: String(member?.memberMrn || ''),
              memberCounty: String(member?.memberCounty || ''),
              memberMediCalNum: String(member?.memberMediCalNum || ''),
              dedupeKey: String(member?.dedupeKey || ''),
            }))
          : [];
        nextBatches.push({
          id: docSnap.id,
          sentAtIso: String(data.sentAtIso || ''),
          subject: String(data.subject || data.emailSubject || ''),
          emailBodyText: String(data.emailBodyText || ''),
          customText: String(data.customText || ''),
          memberCount: Number(data.memberCount || members.length || 0),
          members,
          actedByEmail: String(data.actedByEmail || ''),
          to: Array.isArray(data.to) ? data.to.map(String) : [...ILS_DECISION_TO],
          cc: Array.isArray(data.cc) ? data.cc.map(String) : [...ILS_DECISION_CC],
          runId: String(data.runId || ''),
        });
      });
      setNorthernDeclineBatches(nextBatches);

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
          mifDateKey: String(data.mifDateKey || extractMifGeneratedDateKey(data.fileName || '')),
          mifDateLabel:
            String(data.mifDateLabel || '') ||
            formatMifGeneratedDateLabel(String(data.mifDateKey || extractMifGeneratedDateKey(data.fileName || ''))),
        });
      });
      setUploadedFiles(nextUploads);
      if (!nextUploads.length) setUploadDateWarnings([]);

      const metaData = metaSnap.exists() ? metaSnap.data() || {} : {};
      setMasterListCreatedAtIso(
        pickLatestIso(metaData.updatedAt, metaData.updatedAtServer, metaData.latestRunAtIso, nextRuns[0]?.createdAtIso)
      );
      setLastCaspioCheckAtIso(firestoreValueToIso(metaData.lastCaspioCheckAtIso));
    } catch (error) {
      console.warn('Failed to load consolidator history:', error);
    }
  };

  useEffect(() => {
    void loadRunsAndDeclined();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firestore]);

  const lastMifUpload = useMemo((): IlsMifUploadedFileRecord | null => {
    let latestMs = 0;
    let latest: IlsMifUploadedFileRecord | null = null;
    for (const file of uploadedFiles) {
      const iso = String(file.uploadedAtIso || '').trim();
      if (!iso) continue;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms) || ms < latestMs) continue;
      // Prefer newer upload time; if equal, keep the first seen (list is often desc-sorted).
      if (ms === latestMs && latest) continue;
      latestMs = ms;
      latest = file;
    }
    return latest;
  }, [uploadedFiles]);
  const lastMifUploadedAtIso = String(lastMifUpload?.uploadedAtIso || '').trim();
  const lastMifUploadedFileName = String(lastMifUpload?.fileName || '').trim();
  const lastMifUploadedRowCount = Number(lastMifUpload?.rowCount || 0);
  const lastMifUploadedLabel = useMemo(() => {
    if (!lastMifUploadedAtIso) return '';
    try {
      return new Date(lastMifUploadedAtIso).toLocaleString();
    } catch {
      return lastMifUploadedAtIso;
    }
  }, [lastMifUploadedAtIso]);
  const lastMifUploadedSummary = useMemo(() => {
    if (!lastMifUploadedLabel) return '';
    const name = lastMifUploadedFileName || 'Unknown MIF file';
    const members =
      Number.isFinite(lastMifUploadedRowCount) && lastMifUploadedRowCount > 0
        ? ` · ${lastMifUploadedRowCount} member${lastMifUploadedRowCount === 1 ? '' : 's'}`
        : '';
    return `${name} · ${lastMifUploadedLabel}${members}`;
  }, [lastMifUploadedFileName, lastMifUploadedLabel, lastMifUploadedRowCount]);
  const masterListUpdatedLabel = useMemo(
    () => formatIsoLocal(masterListCreatedAtIso),
    [masterListCreatedAtIso]
  );
  const lastCaspioCheckLabel = useMemo(
    () => formatIsoLocal(lastCaspioCheckAtIso),
    [lastCaspioCheckAtIso]
  );
  const rawMembersAcrossUploadedMifs = useMemo(
    () => uploadedFiles.reduce((sum, file) => sum + (Number(file.rowCount) || 0), 0),
    [uploadedFiles]
  );

  const mergeParsedRows = (incoming: IlsMifMasterRow[]) => {
    const { masterRows, spreadsheetDuplicateLines: duplicateLines } = mergeFreshIlsMifUploadIntoRows(
      rows,
      incoming
    );
    setSpreadsheetDuplicateLines(duplicateLines);
    setRows(masterRows.map((row) => withResolvedIlsMifMasterRowDate({ ...row, ...resolveIlsMifAuthorizationFields(row) })));
    setHasCheckedCaspio(false);
    setLastMatchedLabel('');
    if (filter === 'new' || filter === 'caspio' || filter === 'status-updates' || filter === 'not-in-caspio' || filter === 'caspio-pending' || filter === 'duplicates') {
      setFilter('all');
    }
    setSelected((prev) => {
      const next = { ...prev };
      masterRows.forEach((row) => {
        if (next[row.rowId] === undefined) {
          next[row.rowId] = false;
        }
      });
      return next;
    });
    return masterRows;
  };

  const {
    authDetailRow,
    setAuthDetailRow,
    pushingAuthRowId,
    authPushDialogRow,
    setAuthPushDialogRow,
    authPushAssignment,
    setAuthPushAssignment,
    staffAssignmentOptions,
    staffAssignmentLoading,
    caspioLogRefreshKey,
    refreshingCaspioRowId,
    checkCaspio,
    canPushAuthToCaspio,
    pushAuthFieldsToCaspio,
    executePushAuthFieldsToCaspio,
    refreshMemberRowFromCaspio,
  } = useCaspioSync({
    toast,
    user,
    firestore,
    rows,
    setRows,
    setSelected,
    setIsMatching,
    setSpreadsheetDuplicateLines,
    setLastMatchedLabel,
    hasCheckedCaspio,
    setHasCheckedCaspio,
    setFilter,
    scrollToMasterList,
    activeRunId,
  });

  const {
    toggleUploadedMifMembers,
    assertCanManageMifMaster,
    handleUploadFiles,
    saveMasterListAndRun,
    recheckCaspioAndSaveMaster,
    loadSavedMasterList,
    refreshDeclinedCaspioStatus,
  } = useMasterListIo({
    state: consolidatorState,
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
  });

  useEffect(() => {
    if (filter !== 'declined') return;
    if (!declinedMembers.length) return;
    void refreshDeclinedCaspioStatus({ silent: true });
    // Re-check when opening Declined or when the declined count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, declinedMembers.length]);

  const {
    isSendingDeclines,
    declineComposerOpen,
    setDeclineComposerOpen,
    declineComposerRows,
    setDeclineComposerRows,
    declineComposerSubject,
    setDeclineComposerSubject,
    declineComposerBody,
    setDeclineComposerBody,
    declineComposerIsResend,
    setDeclineComposerIsResend,
    declineComposerShowEditor,
    setDeclineComposerShowEditor,
    declineComposerCaspioBlocked,
    setDeclineComposerCaspioBlocked,
    isCheckingDeclineCaspio,
    declinePreviewApproved,
    setDeclinePreviewApproved,
    viewedDeclineEmail,
    setViewedDeclineEmail,
    declineConfirmTyped,
    setDeclineConfirmTyped,
    openNorthernDeclineComposer,
    openResendNorthernBatchComposer,
    openResendDeclinedMemberComposer,
    openResendSelectedDeclinedMembersComposer,
    bulkSendNorthernDeclines,
    openDeclinedEmailViewer,
  } = useDeclineComposer({
    toast,
    user,
    firestore,
    rows,
    setRows,
    hasCheckedCaspio,
    setHasCheckedCaspio,
    selectedNorthernForDecline,
    declinedKeys,
    declinedMembers,
    selectedDeclinedMemberIds,
    setSelectedDeclinedMemberIds,
    setViewedNorthernBatch,
    setFilter,
    setNorthernOnly,
    activeRunId,
    loadRunsAndDeclined,
    writeIlsMifAudit,
  });

  const clearSessionList = async () => {
    if (!rows.length && !sourceFiles.length && !companionSheets.length) return;
    const ok = await appConfirm(
      'Clear the current session master list from this screen?\n\nSaved consolidation runs in Firestore are not deleted.'
    );
    if (!ok) return;
    setRows([]);
    setSourceFiles([]);
    setCompanionSheets([]);
    setSelected({});
    setActiveRunId('');
    setMasterListCreatedAtIso('');
    setLastCaspioCheckAtIso('');
    setQueryText('');
    setFilter('all');
    setHasCheckedCaspio(false);
    setLastMatchedLabel('');
    setUploadDateWarnings([]);
    setSessionNetNewFromUploads(0);
    setLastUploadStats(null);
    setSpreadsheetDuplicateLines(0);
    toast({
      title: 'Session list cleared',
      description: 'Saved consolidation runs are still available below.',
    });
  };

  const deleteConsolidationRun = async (run: ConsolidationRunSummary) => {
    if (!assertCanManageMifMaster('delete consolidation runs')) return;
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return;
    }
    const label = run.label || run.createdAtIso || run.id;
    const ok = await appConfirm(
      `Delete consolidation run "${label}"?\n\nThis permanently removes:\n• The run record\n• Master-list members saved under this run\n\nUploaded file history and declined-member emails are kept. Linked uploads will be unlinked from this run.`
    );
    if (!ok) return;

    setDeletingRunId(run.id);
    try {
      const runMembersSnap = await getDocs(
        collection(
          firestore,
          ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
          run.id,
          ILS_MIF_RUN_MEMBERS_SUBCOLLECTION
        )
      );
      const runMemberIds = runMembersSnap.docs.map((docSnap) => docSnap.id);

      const CHUNK = ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE;
      for (let i = 0; i < runMemberIds.length; i += CHUNK) {
        const batch = writeBatch(firestore);
        runMemberIds.slice(i, i + CHUNK).forEach((id) => {
          batch.delete(
            doc(
              firestore,
              ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
              run.id,
              ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
              id
            )
          );
        });
        await commitWriteBatchThrottled(firestore, batch);
      }

      // Also clear matching docs from the shared latest master list if they still point at this run.
      const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
      const masterIds: string[] = [];
      masterSnap.forEach((docSnap) => {
        if (docSnap.id === '_meta') return;
        const data = docSnap.data() || {};
        if (String(data.runId || '') === run.id) masterIds.push(docSnap.id);
      });
      for (let i = 0; i < masterIds.length; i += CHUNK) {
        const batch = writeBatch(firestore);
        masterIds.slice(i, i + CHUNK).forEach((id) => {
          batch.delete(doc(firestore, ILS_MIF_MASTER_COLLECTION, id));
        });
        await commitWriteBatchThrottled(firestore, batch);
      }

      await deleteDoc(doc(firestore, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, run.id));

      const linkedUploads = uploadedFiles.filter((file) => file.runId === run.id);
      for (let i = 0; i < linkedUploads.length; i += CHUNK) {
        const batch = writeBatch(firestore);
        linkedUploads.slice(i, i + CHUNK).forEach((file) => {
          batch.set(
            doc(firestore, ILS_MIF_UPLOADED_FILES_COLLECTION, file.id),
            { runId: '', linkedRunAtIso: '' },
            { merge: true }
          );
        });
        await commitWriteBatchThrottled(firestore, batch);
      }

      const metaRef = doc(firestore, ILS_MIF_MASTER_COLLECTION, '_meta');
      const metaSnap = await getDoc(metaRef);
      if (metaSnap.exists() && String(metaSnap.data()?.latestRunId || '') === run.id) {
        const nextLatest = runs.find((item) => item.id !== run.id);
        await setDoc(
          metaRef,
          {
            latestRunId: nextLatest?.id || '',
            latestRunAtIso: nextLatest?.createdAtIso || '',
            memberCount: nextLatest ? Number(nextLatest.memberCount || nextLatest.totals.total || 0) : 0,
            sourceFiles: nextLatest?.sourceFiles || [],
            totals: nextLatest?.totals || {},
            updatedAt: new Date().toISOString(),
            updatedAtServer: serverTimestamp(),
            updatedBy: user?.email || user?.uid || '',
          },
          { merge: true }
        );
      }

      if (activeRunId === run.id) {
        setRows([]);
        setSourceFiles([]);
        setSelected({});
        setActiveRunId('');
        setMasterListCreatedAtIso('');
        setHasCheckedCaspio(false);
        setLastMatchedLabel('');
        setFilter('all');
      }

      await loadRunsAndDeclined();
      toast({
        title: 'Consolidation run deleted',
        description: `Removed "${label}" and ${runMemberIds.length} saved member row(s) from that run.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to delete consolidation run',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setDeletingRunId('');
    }
  };

  const deleteUploadedFileRecord = async (file: IlsMifUploadedFileRecord) => {
    if (!assertCanManageMifMaster('delete upload history')) return;
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return;
    }
    const ok = await appConfirm(
      `Remove uploaded file record "${file.fileName}"?\n\nThis only deletes the upload history row, not consolidation runs or member master rows.`
    );
    if (!ok) return;
    setDeletingUploadId(file.id);
    try {
      const membersSnap = await getDocs(
        collection(
          firestore,
          ILS_MIF_UPLOADED_FILES_COLLECTION,
          file.id,
          ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION
        )
      );
      const CHUNK = ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE;
      const memberIds = membersSnap.docs.map((docSnap) => docSnap.id);
      for (let i = 0; i < memberIds.length; i += CHUNK) {
        const batch = writeBatch(firestore);
        memberIds.slice(i, i + CHUNK).forEach((id) => {
          batch.delete(
            doc(
              firestore,
              ILS_MIF_UPLOADED_FILES_COLLECTION,
              file.id,
              ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION,
              id
            )
          );
        });
        await commitWriteBatchThrottled(firestore, batch);
      }
      await deleteDoc(doc(firestore, ILS_MIF_UPLOADED_FILES_COLLECTION, file.id));
      setUploadMembersById((prev) => {
        const next = { ...prev };
        delete next[file.id];
        return next;
      });
      if (expandedUploadId === file.id) setExpandedUploadId('');
      await loadRunsAndDeclined();
      setUploadDateWarnings((prev) =>
        prev.filter((line) => !line.toLowerCase().includes(file.fileName.toLowerCase()))
      );
      toast({
        title: 'Uploaded MIF removed',
        description: `Deleted ${file.fileName} and its ${memberIds.length} saved member row(s).`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to delete upload record',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setDeletingUploadId('');
    }
  };

  const clearAllUploadedFileRecords = async () => {
    if (!assertCanManageMifMaster('clear upload history')) return;
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return;
    }
    if (!uploadedFiles.length) return;
    const ok = await appConfirm(
      `Delete all ${uploadedFiles.length} uploaded MIF file history records?\n\nThis clears overlap-warning history only. Session master rows and consolidation runs are not deleted.`
    );
    if (!ok) return;
    setDeletingUploadId('__all__');
    try {
      const CHUNK = ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE;
      for (const file of uploadedFiles) {
        const membersSnap = await getDocs(
          collection(
            firestore,
            ILS_MIF_UPLOADED_FILES_COLLECTION,
            file.id,
            ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION
          )
        );
        const memberIds = membersSnap.docs.map((docSnap) => docSnap.id);
        for (let i = 0; i < memberIds.length; i += CHUNK) {
          const batch = writeBatch(firestore);
          memberIds.slice(i, i + CHUNK).forEach((id) => {
            batch.delete(
              doc(
                firestore,
                ILS_MIF_UPLOADED_FILES_COLLECTION,
                file.id,
                ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION,
                id
              )
            );
          });
          await commitWriteBatchThrottled(firestore, batch);
        }
      }
      for (let i = 0; i < uploadedFiles.length; i += CHUNK) {
        const batch = writeBatch(firestore);
        uploadedFiles.slice(i, i + CHUNK).forEach((file) => {
          batch.delete(doc(firestore, ILS_MIF_UPLOADED_FILES_COLLECTION, file.id));
        });
        await commitWriteBatchThrottled(firestore, batch);
      }
      setUploadMembersById({});
      setExpandedUploadId('');
      setUploadDateWarnings([]);
      await loadRunsAndDeclined();
      toast({
        title: 'Upload history cleared',
        description: 'Deleted uploaded MIF records and their saved member lists. Re-upload to rebuild.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to clear upload history',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setDeletingUploadId('');
    }
  };

  const {
    isDownloading,
    isDownloadingServiceDeliveryPdf,
    isDownloadingSingleCaspioSd,
    downloadMasterAsCsMif,
    downloadServiceDeliveryPdfForMembers,
    downloadServiceDeliveryPdfForDeclinedMembers,
    downloadServiceDeliveryForSingleCaspioMember,
  } = useMifDownloads({ toast, firestore, rows, visibleRows, declinedKeys, companionSheets, setCompanionSheets, masterListCreatedAtIso, sourceFiles, latestConsolidationRun, writeIlsMifAudit, singleCaspioSdFirstName, singleCaspioSdLastName });

  const compareActiveRunToPrevious = async () => {
    if (!firestore) {
      toast({ variant: 'destructive', title: 'Firestore unavailable' });
      return;
    }
    const current = runs.find((run) => run.id === activeRunId) || runs[0];
    if (!current) {
      toast({ title: 'No runs to compare', description: 'Save or open a consolidation run first.' });
      return;
    }
    const prior = runs.find((run) => run.id !== current.id);
    if (!prior) {
      toast({ title: 'Need two runs', description: 'Upload another MIF batch (auto-saves a run) to compare against the previous one.' });
      return;
    }
    setIsComparingRuns(true);
    try {
      const loadMembers = async (runId: string) => {
        const snap = await getDocs(
          collection(
            firestore,
            ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
            runId,
            ILS_MIF_RUN_MEMBERS_SUBCOLLECTION
          )
        );
        const list: IlsMifMasterRow[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as IlsMifMasterRow;
          if (!data?.memberFirstName || !data?.memberLastName) return;
          const key = buildIlsMifDedupeKey(data).replace(/[\/#?[\]]/g, '_').slice(0, 700);
          if (removedKeys.has(key) || removedKeys.has(docSnap.id)) return;
          list.push({ ...data, rowId: data.rowId || docSnap.id });
        });
        return list;
      };
      const [currentMembers, priorMembers] = await Promise.all([
        loadMembers(current.id),
        loadMembers(prior.id),
      ]);
      const summary = diffIlsMifMemberLists(currentMembers, priorMembers);
      setRunDiff({
        currentRunId: current.id,
        priorRunId: prior.id,
        currentLabel: current.label || current.createdAtIso,
        priorLabel: prior.label || prior.createdAtIso,
        summary,
      });
      await writeIlsMifAudit(
        'run_compare',
        `Compared ${current.label || current.id} vs ${prior.label || prior.id}: +${summary.added.length} / -${summary.removed.length}`,
        {
          currentRunId: current.id,
          priorRunId: prior.id,
          added: summary.added.length,
          removed: summary.removed.length,
        }
      );
      scrollToMasterList();
      toast({
        title: 'Run comparison ready',
        description: `+${summary.added.length} new · −${summary.removed.length} gone · ${summary.unchangedCount} unchanged`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Compare failed',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsComparingRuns(false);
    }
  };

  const sendSelectedToCreateApplication = async (
    runId?: string,
    options?: { rows?: IlsMifMasterRow[]; autoParseRowId?: string }
  ) => {
    if (!hasCheckedCaspio && !runId) {
      toast({
        variant: 'destructive',
        title: 'Consolidate / Check Caspio first',
        description: 'Upload MIFs so the master list can be Caspio-checked before sending new members to Create Application.',
      });
      return;
    }
    const payloadRows =
      options?.rows && options.rows.length
        ? options.rows.filter((row) => isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row))))
        : selectedNewRows.length
          ? selectedNewRows
          : remainingNewForCreateApp;
    if (!payloadRows.length) {
      toast({
        variant: 'destructive',
        title: 'No remaining new members',
        description:
          'Everyone in this list is already in Caspio, declined, or already has a skeleton application. Incomplete rows missing CIN can still be sent if they are not in Caspio. Upload new MIFs or Load Latest Master List to refresh remaining Create App candidates.',
      });
      return;
    }
    try {
      let handoffRunId = String(runId || activeRunId || '').trim();
      if (!handoffRunId) {
        handoffRunId = await saveMasterListAndRun({ quiet: true });
        if (!handoffRunId) return;
      }
      const autoParseRowId = String(options?.autoParseRowId || '').trim();
      const handoff = {
        createdAt: new Date().toISOString(),
        sourceFiles,
        runId: handoffRunId,
        rows: payloadRows.map(masterRowToCreateAppImportShape),
        ...(autoParseRowId ? { autoParseRowId } : {}),
      };
      writeIlsMifConsolidatorHandoff(handoff);
      await writeIlsMifAudit(
        'create_app_load',
        `Staged ${payloadRows.length} new member(s) for Create Application`,
        { runId: handoffRunId, count: payloadRows.length, autoParseRowId: autoParseRowId || null }
      );
      toast({
        title: 'New members ready on Create Application',
        description: autoParseRowId
          ? `${payloadRows.length} member staged — Create Application will parse into the form. Use Parse Row again anytime if needed.`
          : `${payloadRows.length} member(s) without a skeleton staged. On Create Application, pick a member and click Parse Row, then create the skeleton.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
      const autoParseQs = autoParseRowId ? '&autoParse=1' : '';
      window.open(
        `/admin/applications/create?intakeSource=ils_spreadsheet_batch&fromConsolidator=1${autoParseQs}${
          handoff.runId ? `&consolidatorRunId=${encodeURIComponent(handoff.runId)}` : ''
        }#kaiser-ils-datapage`,
        '_blank',
        'noopener,noreferrer'
      );
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to stage members',
        description: String(error?.message || 'Unknown error'),
      });
    }
  };

  const sendOneMemberToCreateApplication = (row: IlsMifMasterRow) => {
    if (!isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))) {
      toast({
        variant: 'destructive',
        title: 'Cannot send to Create Application',
        description:
          'Member must be not in Caspio, not declined, and without an existing skeleton. Incomplete (missing CIN) is OK.',
      });
      return;
    }
    void sendSelectedToCreateApplication(undefined, {
      rows: [row],
      autoParseRowId: row.rowId,
    });
  };

  const statusBadge = (row: IlsMifMasterRow) => {
    if (declinedKeys.has(memberKey(row))) {
      const denied = declinedInfoForRow(row);
      const deniedDate = denied?.declinedAtIso
        ? new Date(denied.declinedAtIso).toLocaleDateString()
        : '';
      return (
        <div className="space-y-0.5">
          <Badge className="bg-rose-100 text-rose-900 hover:bg-rose-100">Denied service</Badge>
          {deniedDate ? (
            <div className="text-[11px] font-medium text-rose-900/90">Denied {deniedDate}</div>
          ) : (
            <div className="text-[11px] text-rose-900/80">On Declined list</div>
          )}
        </div>
      );
    }
    if (row.mergeStatus === 'duplicate_in_batch') {
      return <Badge className="bg-slate-200 text-slate-800 hover:bg-slate-200">Batch duplicate</Badge>;
    }
    if (row.mergeStatus === 'incomplete') {
      return <Badge variant="destructive">Incomplete</Badge>;
    }
    if (!hasCheckedCaspio) {
      return <Badge className="bg-slate-100 text-slate-700 hover:bg-slate-100">Awaiting Caspio check</Badge>;
    }
    if (isIlsMifRowNotInterested(row)) {
      return (
        <Badge className="bg-slate-200 text-slate-900 hover:bg-slate-200">
          Not interested · services discontinued
        </Badge>
      );
    }
    if (
      ilsMifRowNeedsAuthorizedUpdate(row) ||
      ilsMifRowNeedsT2038ReceivedUpdate(row) ||
      ilsMifRowNeedsAuthExtensionUpdate(row)
    ) {
      return (
        <div className="flex flex-wrap gap-1">
          {ilsMifRowNeedsAuthorizedUpdate(row) ? (
            <Badge className="bg-violet-100 text-violet-950 hover:bg-violet-100">
              {ilsMifRowHasCaspioAuthDates(row)
                ? 'Pending → Authorized · MIF auth extends past Caspio'
                : 'Pending → Authorized'}
            </Badge>
          ) : null}
          {ilsMifRowNeedsAuthExtensionUpdate(row) ? (
            <Badge className="bg-indigo-100 text-indigo-950 hover:bg-indigo-100">
              {ilsMifRowHasCaspioAuthDates(row)
                ? 'Authorized · MIF auth extends past Caspio'
                : 'Authorized · no auth dates in Caspio'}
            </Badge>
          ) : null}
          {ilsMifRowNeedsT2038ReceivedUpdate(row) ? (
            <Badge className="bg-fuchsia-100 text-fuchsia-950 hover:bg-fuchsia-100">
              T2038 Requested → Received, doc collection
            </Badge>
          ) : null}
          {ilsMifRowPendingAuthAlreadyOnFile(row) && !ilsMifRowNeedsAuthorizedUpdate(row) ? (
            <Badge className="bg-slate-100 text-slate-800 hover:bg-slate-100">
              Pending · auth already in Caspio (set CalAIM Authorized)
            </Badge>
          ) : null}
        </div>
      );
    }
    if (ilsMifRowPendingAuthAlreadyOnFile(row)) {
      return (
        <Badge className="bg-slate-100 text-slate-800 hover:bg-slate-100">
          Pending · auth already in Caspio (set CalAIM Authorized)
        </Badge>
      );
    }
    if (row.mergeStatus === 'already_in_caspio') {
      return <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">In Caspio</Badge>;
    }
    if (row.caspioOtherPlanExists) {
      return (
        <div className="flex flex-wrap gap-1">
          <Badge className="bg-amber-100 text-amber-950 hover:bg-amber-100">
            Other plan · {row.caspioOtherPlanMco || 'non-Kaiser'}
          </Badge>
          {row.markKaiserInactive ? (
            <Badge className="bg-slate-200 text-slate-900 hover:bg-slate-200">Kaiser Inactive</Badge>
          ) : null}
        </div>
      );
    }
    if (row.markKaiserInactive) {
      return <Badge className="bg-slate-200 text-slate-900 hover:bg-slate-200">Kaiser Inactive</Badge>;
    }
    const hasSkeleton = Boolean(String(row.skeletonApplicationId || '').trim());
    if (hasSkeleton) {
      return (
        <div className="space-y-0.5">
          <Badge className="bg-sky-100 text-sky-950 hover:bg-sky-100">Skeleton on file</Badge>
          <div className="text-[11px] font-normal text-sky-900/80">Not in Caspio yet</div>
        </div>
      );
    }
    return <Badge className="bg-emerald-100 text-emerald-900 hover:bg-emerald-100">New</Badge>;
  };

  const clickableStat = (
    mode: FilterMode,
    label: string,
    value: number | string,
    className: string,
    options?: { disabled?: boolean; hint?: string }
  ) => (
    <button
      type="button"
      disabled={options?.disabled}
      onClick={() => {
        if (options?.disabled) return;
        setFilter(mode);
        if (mode === 'northern') setNorthernOnly(true);
        else setNorthernOnly(false);
        scrollToMasterList();
      }}
      className={`rounded-lg border bg-white p-3 text-left transition hover:border-slate-400 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none ${
        filter === mode ? 'ring-2 ring-blue-500' : ''
      }`}
    >
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={`text-xl font-semibold ${className}`}>{value}</div>
      <div className="mt-1 text-[11px] text-blue-700">
        {options?.disabled
          ? options.hint || 'Check Caspio first'
          : [options?.hint, 'Jump to Master list'].filter(Boolean).join(' · ')}
      </div>
    </button>
  );

  const masterFilterPill = (mode: FilterMode, count?: number | string) => {
    const disabled =
      (mode === 'not-in-caspio' ||
        mode === 'new' ||
        mode === 'caspio' ||
        mode === 'caspio-pending' ||
        mode === 'status-updates' ||
        mode === 'northern') &&
      !hasCheckedCaspio;
    return (
      <Button
        key={mode}
        type="button"
        size="sm"
        variant={filter === mode ? 'default' : 'outline'}
        className="h-8"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setFilter(mode);
          if (mode === 'northern') setNorthernOnly(true);
          else setNorthernOnly(false);
          scrollToMasterList();
        }}
      >
        {MASTER_FILTER_LABELS[mode]}
        {count !== undefined && count !== '—' ? ` (${count})` : ''}
      </Button>
    );
  };

  return (
    <div className="space-y-6 w-full min-w-0">
      <ConsolidatorWorkflowCard
        canManageMifMaster={canManageMifMaster}
        fileInputRef={fileInputRef}
        handleUploadFiles={handleUploadFiles}
        isParsing={isParsing}
        isMatching={isMatching}
        isSaving={isSaving}
        isSendingDeclines={isSendingDeclines}
        isCheckingDeclineCaspio={isCheckingDeclineCaspio}
        rows={rows}
        hasCheckedCaspio={hasCheckedCaspio}
        openNorthernDeclineComposer={openNorthernDeclineComposer}
        remainingNewForCreateApp={remainingNewForCreateApp}
        sendSelectedToCreateApplication={sendSelectedToCreateApplication}
        isDownloading={isDownloading}
        downloadMasterAsCsMif={downloadMasterAsCsMif}
        totals={totals}
        visibleRows={visibleRows}
        filter={filter}
        isComparingRuns={isComparingRuns}
        runs={runs}
        compareActiveRunToPrevious={compareActiveRunToPrevious}
        sourceFiles={sourceFiles}
        clearSessionList={clearSessionList}
        isLoadingSaved={isLoadingSaved}
        loadSavedMasterList={loadSavedMasterList}
        masterListCreatedAtIso={masterListCreatedAtIso}
        lastMifUploadedAtIso={lastMifUploadedAtIso}
        masterListUpdatedLabel={masterListUpdatedLabel}
        lastCaspioCheckAtIso={lastCaspioCheckAtIso}
        lastCaspioCheckLabel={lastCaspioCheckLabel}
        lastMifUploadedSummary={lastMifUploadedSummary}
        lastMifUploadedFileName={lastMifUploadedFileName}
        lastMifUploadedLabel={lastMifUploadedLabel}
        lastMifUploadedRowCount={lastMifUploadedRowCount}
        mifDateSortDesc={mifDateSortDesc}
        sortedSessionFiles={sortedSessionFiles}
        setSessionFilesExpanded={setSessionFilesExpanded}
        sessionFilesExpanded={sessionFilesExpanded}
        toggleMifDateSort={toggleMifDateSort}
        lastMatchedLabel={lastMatchedLabel}
        activeRunId={activeRunId}
        uploadDateWarnings={uploadDateWarnings}
        setUploadDateWarningsExpanded={setUploadDateWarningsExpanded}
        uploadDateWarningsExpanded={uploadDateWarningsExpanded}
        lastUploadParsePreview={lastUploadParsePreview}
        setParsePreviewExpanded={setParsePreviewExpanded}
        parsePreviewExpanded={parsePreviewExpanded}
        recheckCaspioAndSaveMaster={recheckCaspioAndSaveMaster}
        saveMasterListAndRun={saveMasterListAndRun}
        sessionNetNewFromUploads={sessionNetNewFromUploads}
        lastUploadStats={lastUploadStats}
        rawMembersAcrossUploadedMifs={rawMembersAcrossUploadedMifs}
        clickableStat={clickableStat}
        declinedMembers={declinedMembers}
        northernDeclineBatches={northernDeclineBatches}
        queryText={queryText}
        setQueryText={setQueryText}
        scrollToMasterList={scrollToMasterList}
        northernOnly={northernOnly}
        setNorthernOnly={setNorthernOnly}
        setFilter={setFilter}
        pendingAuthorizeCandidates={pendingAuthorizeCandidates}
        pendingT2038ReceivedCandidates={pendingT2038ReceivedCandidates}
      />

      {latestConsolidationRun ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4" />
              MIFs in Latest Consolidation Run
            </CardTitle>
            <CardDescription>
              Before uploading another MIF, review what is already in{' '}
              {latestConsolidationRun.label || latestConsolidationRun.createdAtIso}. Then upload to add into the master
              list, re-check Caspio, and save a new run for Create Application.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {latestRunMifFiles.length === 0 ? (
              <div className="text-sm text-muted-foreground">No MIF filenames stored on the latest run.</div>
            ) : (
              <>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-sm text-blue-700 underline-offset-2 hover:underline"
                  onClick={() => setLatestRunMifsExpanded((prev) => !prev)}
                >
                  {latestRunMifsExpanded ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                  {latestRunMifsExpanded
                    ? `Hide ${latestRunMifFiles.length} MIF file(s)`
                    : `Show ${latestRunMifFiles.length} MIF file(s)`}
                </button>
                {latestRunMifsExpanded ? (
                  <ul className="divide-y rounded border bg-white max-h-[220px] overflow-auto">
                    {latestRunMifFiles.map((fileName) => {
                      const dateKey = extractMifGeneratedDateKey(fileName);
                      return (
                        <li
                          key={`latest-run-mif-${fileName}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs"
                        >
                          <span className="font-medium">{fileName}</span>
                          <span className="text-muted-foreground">
                            {formatMifGeneratedDateLabel(dateKey) || dateKey || 'No date in name'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <UploadedFilesCard
        canManageMifMaster={canManageMifMaster}
        setUploadedFilesSectionExpanded={setUploadedFilesSectionExpanded}
        uploadedFilesSectionExpanded={uploadedFilesSectionExpanded}
        uploadedFiles={uploadedFiles}
        masterListCreatedAtIso={masterListCreatedAtIso}
        deletingUploadId={deletingUploadId}
        clearAllUploadedFileRecords={clearAllUploadedFileRecords}
        toggleMifDateSort={toggleMifDateSort}
        mifDateSortDesc={mifDateSortDesc}
        sortedUploadedFiles={sortedUploadedFiles}
        expandedUploadId={expandedUploadId}
        uploadMembersById={uploadMembersById}
        toggleUploadedMifMembers={toggleUploadedMifMembers}
        loadingUploadMembersId={loadingUploadMembersId}
        deleteUploadedFileRecord={deleteUploadedFileRecord}
      />

      <ConsolidationRunsCard
        canManageMifMaster={canManageMifMaster}
        setConsolidationRunsSectionExpanded={setConsolidationRunsSectionExpanded}
        consolidationRunsSectionExpanded={consolidationRunsSectionExpanded}
        runs={runs}
        mifDateSortDirection={mifDateSortDirection}
        expandedRunId={expandedRunId}
        latestConsolidationRun={latestConsolidationRun}
        setExpandedRunId={setExpandedRunId}
        isLoadingSaved={isLoadingSaved}
        isRestoringRemoved={isRestoringRemoved}
        deletingRunId={deletingRunId}
        loadSavedMasterList={loadSavedMasterList}
        restoreRemovedAndStartOver={restoreRemovedAndStartOver}
        restoringRunId={restoringRunId}
        sendSelectedToCreateApplication={sendSelectedToCreateApplication}
        deleteConsolidationRun={deleteConsolidationRun}
        mifDateSortDesc={mifDateSortDesc}
        toggleMifDateSort={toggleMifDateSort}
      />

      <CaspioUpdateLog user={user} refreshKey={caspioLogRefreshKey} />

      {filter === 'declined' ? (
        <Card ref={masterListAnchorRef} id="mif-master-list">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="text-base">Northern Denials Sent to ILS</CardTitle>
                <CardDescription>
                  Bulk emails and single-member denials are logged here. Denied members still appear on the monthly MIF
                  master and Northern not in Caspio lists with Denied service + date (not under Not in Caspio), and stay
                  out of Create Application until you Undecline them. The emailed denial is not recalled. To{' '}
                  {ILS_DECISION_TO[0]} · CC {ILS_DECISION_CC[0]}.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={isSendingDeclines || isCheckingDeclineCaspio || !rows.length || !hasCheckedCaspio}
                onClick={() => openNorthernDeclineComposer()}
              >
                {isSendingDeclines || isCheckingDeclineCaspio ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="mr-2 h-4 w-4" />
                )}
                {isCheckingDeclineCaspio ? 'Checking Caspio…' : 'Bulk Email Denial'}
              </Button>
            </div>
          </CardHeader>
          <DeclinedMembersPanel
            northernDeclineBatches={northernDeclineBatches}
            setViewedNorthernBatch={setViewedNorthernBatch}
            isSendingDeclines={isSendingDeclines}
            isCheckingDeclineCaspio={isCheckingDeclineCaspio}
            openResendNorthernBatchComposer={openResendNorthernBatchComposer}
            isUndeclining={isUndeclining}
            undeclineNorthernBatchMembers={undeclineNorthernBatchMembers}
            declinedMembers={declinedMembers}
            declinedCaspioDisplayById={declinedCaspioDisplayById}
            isRefreshingDeclinedCaspio={isRefreshingDeclinedCaspio}
            refreshDeclinedCaspioStatus={refreshDeclinedCaspioStatus}
            isDownloadingServiceDeliveryPdf={isDownloadingServiceDeliveryPdf}
            selectedDeclinedMemberIds={selectedDeclinedMemberIds}
            downloadServiceDeliveryPdfForDeclinedMembers={downloadServiceDeliveryPdfForDeclinedMembers}
            openResendSelectedDeclinedMembersComposer={openResendSelectedDeclinedMembersComposer}
            undeclineSelectedDeclinedMembersFromList={undeclineSelectedDeclinedMembersFromList}
            setSelectedDeclinedMemberIds={setSelectedDeclinedMemberIds}
            openDeclinedEmailViewer={openDeclinedEmailViewer}
            openResendDeclinedMemberComposer={openResendDeclinedMemberComposer}
            undeclineDeclinedRecords={undeclineDeclinedRecords}
          />
        </Card>
      ) : (
        <Card ref={masterListAnchorRef} id="mif-master-list">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {filter === 'northern' && !queryText.trim()
                ? 'Bulk Northern Denial Email'
                : queryText.trim()
                  ? 'Master List · Search results'
                  : `Master List · ${MASTER_FILTER_LABELS[filter]}`}
            </CardTitle>
            <CardDescription>
              {queryText.trim()
                ? `${visibleRows.length} member(s) matching “${queryText.trim()}” across the full master list`
                : filter === 'northern'
                  ? `${totals.northern} northern member(s) still need denial (already emailed excluded). Preview the full email, then approve and send.`
                  : `${visibleRows.length} in this view · ${totals.total} on master · ${selectedVisibleRows.length} selected${
                      removedKeys.size ? ` · ${removedKeys.size} removed (restorable)` : ''
                    }`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="rounded-lg border-2 border-sky-400 bg-sky-50 p-3 shadow-sm ring-1 ring-sky-200">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="master-member-search" className="text-sm font-semibold text-sky-950">
                  Search member on master MIF list
                </Label>
                <span className="rounded-full bg-sky-200/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-900">
                  Name · MRN · CIN
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="relative min-w-[260px] max-w-xl flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-700" />
                  <Input
                    id="master-member-search"
                    value={queryText}
                    onChange={(event) => setQueryText(event.target.value)}
                    placeholder="Name, MRN, CIN, DOB, county, phone, file, auth #…"
                    className="border-sky-300 bg-white pl-9 shadow-sm focus-visible:ring-sky-400"
                  />
                </div>
                {queryText.trim() ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => setQueryText('')}>
                    Clear
                  </Button>
                ) : null}
              </div>
              <p className="mt-1.5 text-[11px] text-sky-900/80">
                Search finds members across the whole master (not only the active filter). Use spaces for multiple
                terms (e.g. last name + MRN). For <span className="font-medium">one</span> Service Request Form, click
                the row <span className="font-medium">PDF</span> button — do not use Select all + bulk download unless
                you want multiple files.
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
              <div className="text-xs font-medium text-emerald-950">One member from Caspio (Service Request Form)</div>
              <p className="text-[11px] text-emerald-900/90">
                Member already in Caspio but you only need one form? Enter their name — no batch, no skeleton create.
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="single-caspio-sd-first" className="text-[11px]">
                    First name
                  </Label>
                  <Input
                    id="single-caspio-sd-first"
                    className="h-8 w-[140px] bg-white text-xs"
                    value={singleCaspioSdFirstName}
                    onChange={(e) => setSingleCaspioSdFirstName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="single-caspio-sd-last" className="text-[11px]">
                    Last name
                  </Label>
                  <Input
                    id="single-caspio-sd-last"
                    className="h-8 w-[140px] bg-white text-xs"
                    value={singleCaspioSdLastName}
                    onChange={(e) => setSingleCaspioSdLastName(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8"
                  disabled={isDownloadingSingleCaspioSd}
                  onClick={() => void downloadServiceDeliveryForSingleCaspioMember()}
                >
                  {isDownloadingSingleCaspioSd ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FileText className="mr-1 h-3.5 w-3.5" />
                  )}
                  Download one PDF
                </Button>
              </div>
            </div>
            <div className="rounded-lg border border-blue-100 bg-blue-50/60 p-2 space-y-2">
              <div className="text-xs font-medium text-blue-950">Browse master list by category</div>
              <div className="flex flex-wrap gap-2">
                {masterFilterPill('all', totals.total)}
                {masterFilterPill('new', hasCheckedCaspio ? totals.notInCaspioAll : '—')}
                {masterFilterPill('caspio', hasCheckedCaspio ? totals.caspio : '—')}
                {masterFilterPill('caspio-pending', hasCheckedCaspio ? totals.caspioPending : '—')}
                {masterFilterPill('status-updates', hasCheckedCaspio ? totals.statusUpdates : '—')}
                {masterFilterPill('incomplete', totals.incomplete)}
              </div>
              {!hasCheckedCaspio ? (
                <p className="text-[11px] text-blue-900/80">
                  Re-check Caspio to enable Not in Caspio, CalAIM Pending, and status filters.
                </p>
              ) : null}
            </div>
            {!queryText.trim() ? (
              <div
                className="rounded-lg border-2 border-indigo-400 bg-indigo-50 px-3 py-2.5 shadow-sm ring-1 ring-indigo-200"
                role="status"
                aria-live="polite"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-800">
                    Viewing category
                  </span>
                  <Badge className="bg-indigo-700 text-white hover:bg-indigo-700">
                    {MASTER_FILTER_LABELS[filter]}
                    {filter === 'caspio-pending' && hasCheckedCaspio ? ` (${totals.caspioPending})` : ''}
                    {filter === 'status-updates' && hasCheckedCaspio ? ` (${totals.statusUpdates})` : ''}
                    {filter === 'new' || filter === 'not-in-caspio'
                      ? hasCheckedCaspio
                        ? ` (${totals.notInCaspioAll})`
                        : ''
                      : ''}
                    {filter === 'caspio' && hasCheckedCaspio ? ` (${totals.caspio})` : ''}
                    {filter === 'incomplete' ? ` (${totals.incomplete})` : ''}
                    {filter === 'all' ? ` (${totals.total})` : ''}
                  </Badge>
                  <span className="text-xs text-indigo-950/80">
                    {visibleRows.length} member{visibleRows.length === 1 ? '' : 's'} in this list
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-indigo-950/90">
                  {MASTER_FILTER_HELP[filter]}
                </p>
              </div>
            ) : null}
            {(filter === 'new' || filter === 'not-in-caspio') && !queryText.trim() ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3">
                <div className="text-sm">
                  <div className="font-medium text-emerald-950">
                    {remainingNewForCreateApp.length} member
                    {remainingNewForCreateApp.length === 1 ? '' : 's'} ready for Create Application
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Opens Create Application with these members. Use <span className="font-medium">Parse Row</span> (or
                    row <span className="font-medium">Create App</span> for one member auto-parse) then create the
                    skeleton. Incomplete rows (missing CIN) are included.
                  </div>
                </div>
                <Button
                  type="button"
                  disabled={
                    !hasCheckedCaspio ||
                    isSaving ||
                    isParsing ||
                    isMatching ||
                    remainingNewForCreateApp.length < 1
                  }
                  onClick={() => void sendSelectedToCreateApplication()}
                >
                  <ExternalLink className="mr-2 h-4 w-4" />
                  Send to Create Application
                  {selectedNewRows.length
                    ? ` (${selectedNewRows.length} selected)`
                    : ` (${remainingNewForCreateApp.length})`}
                </Button>
              </div>
            ) : null}
            {filter === 'northern' && !queryText.trim() ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3">
                <div className="text-sm">
                  <div className="font-medium text-slate-900">
                    Ready to email {totals.northern} member{totals.northern === 1 ? '' : 's'} to ILS
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Live Kaiser Caspio check first — anyone already in Caspio is flagged and excluded. Then preview /
                    edit / approve one email.
                  </div>
                </div>
                <Button
                  type="button"
                  disabled={isSendingDeclines || isCheckingDeclineCaspio || !hasCheckedCaspio || totals.northern < 1}
                  onClick={() => openNorthernDeclineComposer()}
                >
                  {isSendingDeclines || isCheckingDeclineCaspio ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="mr-2 h-4 w-4" />
                  )}
                  {isCheckingDeclineCaspio ? 'Checking Caspio…' : 'Bulk Email Denial'}
                </Button>
              </div>
            ) : null}
            <MasterRowsToolbar
              visibleRows={visibleRows}
              selectAllVisibleMasterRows={selectAllVisibleMasterRows}
              selectedVisibleRows={selectedVisibleRows}
              deselectVisibleMasterRows={deselectVisibleMasterRows}
              selected={selected}
              deselectAllMasterRows={deselectAllMasterRows}
              isDownloadingServiceDeliveryPdf={isDownloadingServiceDeliveryPdf}
              selectedServiceDeliveryRows={selectedServiceDeliveryRows}
              downloadServiceDeliveryPdfForMembers={downloadServiceDeliveryPdfForMembers}
              hasCheckedCaspio={hasCheckedCaspio}
              isSaving={isSaving}
              isParsing={isParsing}
              isMatching={isMatching}
              selectedNewRows={selectedNewRows}
              remainingNewForCreateApp={remainingNewForCreateApp}
              sendSelectedToCreateApplication={sendSelectedToCreateApplication}
              isSendingDeclines={isSendingDeclines}
              isCheckingDeclineCaspio={isCheckingDeclineCaspio}
              selectedNorthernForDecline={selectedNorthernForDecline}
              totals={totals}
              openNorthernDeclineComposer={openNorthernDeclineComposer}
              isUndeclining={isUndeclining}
              selectedDeclinedRows={selectedDeclinedRows}
              undeclineSelectedMembers={undeclineSelectedMembers}
              isRemovingSelected={isRemovingSelected}
              isRestoringRemoved={isRestoringRemoved}
              removeSelectedFromSessionList={removeSelectedFromSessionList}
              removedKeys={removedKeys}
              activeRunId={activeRunId}
              restoreRemovedAndStartOver={restoreRemovedAndStartOver}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Page {Math.min(masterPage + 1, masterPageCount)} of {masterPageCount} · showing{' '}
                {pagedVisibleRows.length} of {visibleRows.length}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5">
                  <span>Rows per page</span>
                  <select
                    className="h-7 rounded border bg-white px-2 text-xs"
                    value={String(masterPageSize)}
                    onChange={(event) => {
                      const value = event.target.value;
                      setMasterPageSize(value === 'all' ? 'all' : Number(value));
                      setMasterPage(0);
                    }}
                  >
                    <option value="50">50</option>
                    <option value="100">100</option>
                    <option value="250">250</option>
                    <option value="all">All</option>
                  </select>
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7"
                  disabled={masterPage <= 0}
                  onClick={() => setMasterPage((prev) => Math.max(0, prev - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7"
                  disabled={masterPage + 1 >= masterPageCount}
                  onClick={() => setMasterPage((prev) => Math.min(masterPageCount - 1, prev + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
            <MasterRowsTable
              allVisibleSelected={allVisibleSelected}
              someVisibleSelected={someVisibleSelected}
              visibleRows={visibleRows}
              selectAllVisibleMasterRows={selectAllVisibleMasterRows}
              deselectVisibleMasterRows={deselectVisibleMasterRows}
              pagedVisibleRows={pagedVisibleRows}
              forDisplay={forDisplay}
              masterPage={masterPage}
              effectiveMasterPageSize={effectiveMasterPageSize}
              mifDateLabelForRow={mifDateLabelForRow}
              selected={selected}
              setSelected={setSelected}
              statusBadge={statusBadge}
              isMatching={isMatching}
              isSaving={isSaving}
              isParsing={isParsing}
              refreshingCaspioRowId={refreshingCaspioRowId}
              refreshMemberRowFromCaspio={refreshMemberRowFromCaspio}
              canPushAuthToCaspio={canPushAuthToCaspio}
              pushingAuthRowId={pushingAuthRowId}
              pushAuthFieldsToCaspio={pushAuthFieldsToCaspio}
              hasCheckedCaspio={hasCheckedCaspio}
              isDownloadingServiceDeliveryPdf={isDownloadingServiceDeliveryPdf}
              isServiceDeliveryEligibleRow={isServiceDeliveryEligibleRow}
              downloadServiceDeliveryPdfForMembers={downloadServiceDeliveryPdfForMembers}
              patchMasterRowAuthFields={patchMasterRowAuthFields}
              declinedKeys={declinedKeys}
              memberKey={memberKey}
              sendOneMemberToCreateApplication={sendOneMemberToCreateApplication}
              setAuthDetailRow={setAuthDetailRow}
            />
          </CardContent>
        </Card>
      )}

      {runDiff ? (
        <Card id="mif-run-diff">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <History className="h-4 w-4" />
              Run comparison
            </CardTitle>
            <CardDescription>
              {runDiff.currentLabel} vs previous {runDiff.priorLabel}: +{runDiff.summary.added.length} new · −
              {runDiff.summary.removed.length} gone · {runDiff.summary.unchangedCount} unchanged
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2">
            <div className="rounded border max-h-[240px] overflow-auto">
              <div className="sticky top-0 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-900">
                Added in current run ({runDiff.summary.added.length})
              </div>
              <ul className="divide-y text-xs">
                {runDiff.summary.added.length === 0 ? (
                  <li className="px-3 py-2 text-muted-foreground">None</li>
                ) : (
                  runDiff.summary.added.slice(0, 200).map((row, index) => (
                    <li key={`added-${row.memberMrn || index}`} className="px-3 py-1.5">
                      {row.memberLastName}, {row.memberFirstName}
                      {row.memberMrn ? ` · MRN ${row.memberMrn}` : ''}
                      {row.memberCounty ? ` · ${row.memberCounty}` : ''}
                    </li>
                  ))
                )}
              </ul>
            </div>
            <div className="rounded border max-h-[240px] overflow-auto">
              <div className="sticky top-0 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-900">
                Removed since previous run ({runDiff.summary.removed.length})
              </div>
              <ul className="divide-y text-xs">
                {runDiff.summary.removed.length === 0 ? (
                  <li className="px-3 py-2 text-muted-foreground">None</li>
                ) : (
                  runDiff.summary.removed.slice(0, 200).map((row, index) => (
                    <li key={`removed-${row.memberMrn || index}`} className="px-3 py-1.5">
                      {row.memberLastName}, {row.memberFirstName}
                      {row.memberMrn ? ` · MRN ${row.memberMrn}` : ''}
                      {row.memberCounty ? ` · ${row.memberCounty}` : ''}
                    </li>
                  ))
                )}
              </ul>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <button
            type="button"
            className="flex w-full items-start gap-2 text-left"
            onClick={() => setAuditLogOpen((open) => !open)}
            aria-expanded={auditLogOpen}
          >
            <ChevronRight
              className={`mt-0.5 h-4 w-4 shrink-0 text-slate-500 transition-transform${auditLogOpen ? ' rotate-90' : ''}`}
              aria-hidden
            />
            <div>
              <CardTitle className="text-base">MIF audit log</CardTitle>
              <CardDescription>
                {auditLogOpen
                  ? 'Recent declines, Create App loads, removals, exports, and run saves. Click a row for details.'
                  : `Click to open. ${auditEvents.length} recent event(s).`}
              </CardDescription>
            </div>
          </button>
        </CardHeader>
        {auditLogOpen ? (
        <CardContent>
          {auditEvents.length === 0 ? (
            <div className="text-sm text-muted-foreground">No audit events yet.</div>
          ) : (
            <ul className="divide-y rounded border max-h-[220px] overflow-auto text-xs">
              {auditEvents.map((event) => {
                const when = event.atIso ? new Date(event.atIso).toLocaleString() : '—';
                const meta = [when, event.actor].filter(Boolean).join(' · ');
                return (
                  <li key={event.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedAuditEvent(event)}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400"
                      title="Open audit event details"
                    >
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium">{event.action}</span>
                        <span className="text-slate-500"> — {event.summary}</span>
                      </span>
                      <span className="shrink-0 truncate text-muted-foreground max-w-[42%] text-right">
                        {meta}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
        ) : null}
      </Card>

      <Dialog
        open={Boolean(selectedAuditEvent)}
        onOpenChange={(open) => {
          if (!open) setSelectedAuditEvent(null);
        }}
      >
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-mono text-base">
              {selectedAuditEvent?.action || 'Audit event'}
            </DialogTitle>
            <DialogDescription>
              {selectedAuditEvent?.atIso
                ? new Date(selectedAuditEvent.atIso).toLocaleString()
                : '—'}
              {selectedAuditEvent?.actor ? ` · ${selectedAuditEvent.actor}` : ''}
            </DialogDescription>
          </DialogHeader>
          {selectedAuditEvent ? (
            <div className="space-y-3 text-sm">
              <div>
                <div className="text-xs font-medium text-muted-foreground">Summary</div>
                <p className="mt-1 whitespace-pre-wrap break-words">{selectedAuditEvent.summary || '—'}</p>
              </div>
              {Object.keys(selectedAuditEvent.details || {}).length ? (
                <div>
                  <div className="text-xs font-medium text-muted-foreground">Details</div>
                  <dl className="mt-1 space-y-1.5 rounded border bg-slate-50 p-3 text-xs">
                    {Object.entries(selectedAuditEvent.details).map(([key, value]) => (
                      <div key={key} className="grid grid-cols-[7.5rem_1fr] gap-2">
                        <dt className="font-medium text-slate-600 break-all">{key}</dt>
                        <dd className="break-words text-slate-900 whitespace-pre-wrap">
                          {typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
                            ? String(value)
                            : value == null
                              ? '—'
                              : JSON.stringify(value, null, 2)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSelectedAuditEvent(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="text-sm">
        <Link
          href="/admin/applications/create?intakeSource=ils_spreadsheet_batch#kaiser-ils-datapage"
          className="text-blue-700 underline"
        >
          Open Create Application (Kaiser Auth Received via ILS)
        </Link>
      </div>

      <DeclineComposerDialog
        declineComposerOpen={declineComposerOpen}
        isSendingDeclines={isSendingDeclines}
        isCheckingDeclineCaspio={isCheckingDeclineCaspio}
        setDeclineComposerOpen={setDeclineComposerOpen}
        setDeclineComposerRows={setDeclineComposerRows}
        setDeclineComposerSubject={setDeclineComposerSubject}
        setDeclineComposerBody={setDeclineComposerBody}
        setDeclineComposerIsResend={setDeclineComposerIsResend}
        setDeclineComposerShowEditor={setDeclineComposerShowEditor}
        setDeclineComposerCaspioBlocked={setDeclineComposerCaspioBlocked}
        setDeclinePreviewApproved={setDeclinePreviewApproved}
        setDeclineConfirmTyped={setDeclineConfirmTyped}
        declineComposerIsResend={declineComposerIsResend}
        declineComposerRows={declineComposerRows}
        declineComposerCaspioBlocked={declineComposerCaspioBlocked}
        declineComposerShowEditor={declineComposerShowEditor}
        declineComposerSubject={declineComposerSubject}
        declineComposerBody={declineComposerBody}
        declineConfirmTyped={declineConfirmTyped}
        declinePreviewApproved={declinePreviewApproved}
        bulkSendNorthernDeclines={bulkSendNorthernDeclines}
      />

      <DeclinedMemberEmailDialog
        viewedDeclineEmail={viewedDeclineEmail}
        setViewedDeclineEmail={setViewedDeclineEmail}
        isUndeclining={isUndeclining}
        undeclineDeclinedRecords={undeclineDeclinedRecords}
        isSendingDeclines={isSendingDeclines}
        openResendDeclinedMemberComposer={openResendDeclinedMemberComposer}
      />

      <NorthernBatchEmailDialog
        viewedNorthernBatch={viewedNorthernBatch}
        setViewedNorthernBatch={setViewedNorthernBatch}
        isUndeclining={isUndeclining}
        undeclineNorthernBatchMembers={undeclineNorthernBatchMembers}
        isSendingDeclines={isSendingDeclines}
        openResendNorthernBatchComposer={openResendNorthernBatchComposer}
      />


      <AuthDetailDialog
        authDetailRow={authDetailRow}
        setAuthDetailRow={setAuthDetailRow}
        copyText={copyText}
        canPushAuthToCaspio={canPushAuthToCaspio}
        pushingAuthRowId={pushingAuthRowId}
        pushAuthFieldsToCaspio={pushAuthFieldsToCaspio}
      />

      <Dialog
        open={Boolean(authPushDialogRow)}
        onOpenChange={(open) => {
          if (!open) {
            setAuthPushDialogRow(null);
            setAuthPushAssignment('');
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Update Caspio
              {authPushDialogRow
                ? ` · ${authPushDialogRow.memberLastName}, ${authPushDialogRow.memberFirstName}`
                : ''}
            </DialogTitle>
            <DialogDescription>
              Push MIF auth # / dates, set CalAIM_Status Pending → Authorized, set Kaiser_Status to
              T2038 received, doc collection (with today&apos;s Kaiser_T2038_Received date), email
              assigned staff, and notify alberto@carehomefinders.com to begin submitting claims.
            </DialogDescription>
          </DialogHeader>
          {authPushDialogRow ? (
            <div className="space-y-4 text-sm">
              <div className="rounded-md border bg-slate-50 px-3 py-2 space-y-1">
                <div>
                  Auth #: <span className="font-medium">{authPushDialogRow.authorizationNumberT2038 || '—'}</span>
                </div>
                <div>
                  Dates:{' '}
                  <span className="font-medium">
                    {authPushDialogRow.authorizationStartT2038 || '—'} –{' '}
                    {authPushDialogRow.authorizationEndT2038 || '—'}
                  </span>
                </div>
                <div>
                  Current CalAIM_Status:{' '}
                  <span className="font-medium">{authPushDialogRow.caspioCalAIMStatus || 'Pending'}</span>
                  {' → '}
                  <span className="font-medium text-violet-800">Authorized</span>
                </div>
                <div>
                  Kaiser_Status:{' '}
                  <span className="font-medium">
                    {authPushDialogRow.caspioKaiserStatus || 'T2038 Requested'}
                  </span>
                  {' → '}
                  <span className="font-medium text-fuchsia-800">
                    {ILS_MIF_TARGET_T2038_RECEIVED_STATUS}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  Kaiser_T2038_Received date will be set to today&apos;s push date.
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="mif-kaiser-assignment">Kaiser_User_Assignment</Label>
                {authPushAssignment ? (
                  <p className="text-xs text-emerald-800">
                    Assigned: <span className="font-medium">{authPushAssignment}</span>
                  </p>
                ) : (
                  <p className="text-xs text-amber-800 font-medium">
                    No staff assigned — select staff before updating Caspio.
                  </p>
                )}
                <Select
                  value={authPushAssignment || undefined}
                  onValueChange={(value) => setAuthPushAssignment(value)}
                  disabled={staffAssignmentLoading || Boolean(pushingAuthRowId)}
                >
                  <SelectTrigger id="mif-kaiser-assignment">
                    <SelectValue
                      placeholder={
                        staffAssignmentLoading ? 'Loading staff…' : 'Select assigned staff'
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {authPushAssignment &&
                    !staffAssignmentOptions.some((s) => s.name === authPushAssignment) ? (
                      <SelectItem value={authPushAssignment}>
                        {authPushAssignment} (from Caspio)
                      </SelectItem>
                    ) : null}
                    {staffAssignmentOptions.map((staff) => (
                      <SelectItem key={staff.id || staff.email} value={staff.name}>
                        {staff.name}
                        {staff.email ? ` · ${staff.email}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={Boolean(pushingAuthRowId)}
              onClick={() => {
                setAuthPushDialogRow(null);
                setAuthPushAssignment('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-fuchsia-700 hover:bg-fuchsia-800"
              disabled={
                !authPushDialogRow ||
                !authPushAssignment.trim() ||
                Boolean(pushingAuthRowId)
              }
              onClick={() => {
                if (!authPushDialogRow) return;
                void executePushAuthFieldsToCaspio(authPushDialogRow, {
                  setAuthorizedWhenPending: true,
                  kaiserUserAssignment: authPushAssignment.trim(),
                });
              }}
            >
              {pushingAuthRowId && authPushDialogRow?.rowId === pushingAuthRowId ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Update Caspio · Authorize
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
