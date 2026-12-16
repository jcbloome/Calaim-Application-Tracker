'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type QuerySnapshot,
} from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { commitWriteBatchThrottled, writeBatch } from '@/lib/firestore-batch-throttle';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { identityTokenLookupKeys } from '@/lib/member-identity';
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
import {
  annotateIlsMifRowsWithCaspioMembers,
  annotateIlsMifRowsWithOtherPlanMembers,
  compareMifFileNamesByGeneratedDate,
  dedupeIlsMifMasterRows,
  diffIlsMifMemberLists,
  downloadIlsMifMasterAsCsMifWorkbook,
  filterIlsMifNonDuplicateRows,
  isIlsMifRowCaspioCalAimPending,
  ilsMifRowPendingAuthAlreadyOnFile,
  isIlsMifRowInCaspio,
  isIlsMifRowSouthernNotInCaspio,
  extractMifGeneratedDateKey,
  findMifDateUploadOverlaps,
  formatMifGeneratedDateLabel,
  ilsMifMonthKeyFromIso,
  ilsMifNeedsStatusUpdate,
  ilsMifRowNeedsT2038ReceivedUpdate,
  ilsMifRowNeedsAuthExtensionUpdate,
  ilsMifRowHasCaspioAuthDates,
  ilsMifRowHasT2038AuthForPush,
  mifAuthorizationExtendsPastCaspio,
  ilsMifRowNeedsAuthorizedUpdate,
  isIlsMifCaspioAuthorizedStatus,
  isIlsMifRowNotInterested,
  isIlsMifSourcedMasterRow,
  isIlsMifPersistedMasterRow,
  mergeIlsMifCompanionSheets,
  mergeIlsMifMasterRowMaps,
  mergeMifOriginalColumnsPreferNonEmpty,
  companionSheetNamesLabel,
  parseIlsMifCompanionSheetsFromFirestore,
  resolveIlsMifNeedsAuthorizedUpdate,
  isIlsMifT2038ReceivedStatus,
  resolveIlsMifMergeStatusForCaspioMatch,
  resolveIlsMifAuthorizationFields,
  resolveIlsMifMasterRowDateLabel,
  withResolvedIlsMifMasterRowDate,
  hydrateIlsMifRowFromOriginalColumns,
  ilsMifRowHasMifSourceData,
  recoverIlsMifRowProvenance,
  ILS_MIF_TARGET_T2038_RECEIVED_STATUS,
  mergeIlsMifMonthlyCounts,
  mergeIlsMifSessionSnapshotIntoMasterRow,
  mergeFreshIlsMifUploadIntoRows,
  buildIlsMifUploadParsePreview,
  buildIlsMifFirestoreMasterPayload,
  ilsMifIdentityAliasKeys,
  ILS_MIF_FIRESTORE_REMOVE_BATCH_SIZE,
  ILS_MIF_FIRESTORE_DECLINE_BATCH_SIZE,
  ILS_MIF_FIRESTORE_DELETE_BATCH_SIZE,
  type IlsMifUploadParsePreview,
  type IlsMifCompanionSheet,
  ILS_MIF_AUDIT_COLLECTION,
  ILS_MIF_COMPANION_SHEETS_COLLECTION,
  ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
  ILS_MIF_DECLINED_COLLECTION,
  ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION,
  ILS_MIF_MASTER_COLLECTION,
  ILS_MIF_REMOVED_COLLECTION,
  ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
  ILS_MIF_RUN_REMOVED_SUBCOLLECTION,
  ILS_MIF_UPLOADED_FILES_COLLECTION,
  ILS_MIF_UPLOADED_MEMBERS_SUBCOLLECTION,
  IlsMifMasterRow,
  type IlsMifMemberDiffSummary,
  IlsMifMemberIdentitySummary,
  IlsMifUploadedFileRecord,
  isIlsMifCreateAppCandidate,
  isNorthernCounty,
  findNewMembersNotInPriorList,
  masterRowToCreateAppImportShape,
  writeIlsMifConsolidatorHandoff,
  NORTHERN_DECLINE_CONFIRM_THRESHOLD,
  parseIlsMifSpreadsheetWorkbook,
  sortMifFileNamesByGeneratedDate,
  summarizeIlsMifMembersForBrowse,
  summarizeIlsMifUploadIdentityStats,
  type IlsMifAuditAction,
} from '@/lib/ils-mif-parse';
import {
  ILS_DECISION_CC,
  ILS_DECISION_TO,
  buildIlsBulkOutOfCountyDeclineSubject,
  buildIlsBulkOutOfCountyDeclineTextBody,
  buildIlsDecisionSubject,
  buildIlsDecisionTextBody,
} from '@/lib/ils-decision-email';
import { fetchKaiserMembers } from '@/lib/fetch-kaiser-members';
import { adminFetch, firebaseAuthHeaders } from '@/lib/admin-fetch';
import { API_PATHS } from '@/lib/api-paths';
import {
  downloadMifServiceDeliveryPdfToBrowser,
  masterRowToMifServiceDeliveryIdentity,
  caspioCachedMemberToMifServiceDeliveryIdentity,
} from '@/lib/mif-service-delivery-form';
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

/** Parse Firestore Timestamp / ISO / Date into an ISO string (avoids String(Timestamp) → "[object Object]"). */
function firestoreValueToIso(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const s = value.trim();
    if (!s || s === '[object Object]') return '';
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  }
  if (typeof value === 'object') {
    const v = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof v.toDate === 'function') {
      try {
        const d = v.toDate();
        if (d && Number.isFinite(d.getTime())) return d.toISOString();
      } catch {
        /* ignore */
      }
    }
    const seconds = Number(v._seconds ?? v.seconds ?? 0);
    if (Number.isFinite(seconds) && seconds > 0) return new Date(seconds * 1000).toISOString();
  }
  return '';
}

function pickLatestIso(...values: unknown[]): string {
  let best = '';
  let bestMs = 0;
  for (const value of values) {
    const iso = firestoreValueToIso(value);
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms) || ms < bestMs) continue;
    bestMs = ms;
    best = iso;
  }
  return best;
}

function formatIsoLocal(iso: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export default function IlsMifConsolidatorPage() {
  const { toast } = useToast();
  const firestore = useFirestore();
  const { user } = useUser();
  const { isSuperAdmin } = useAdmin();
  /** Only super admins may upload MIFs or rewrite the shared Firestore master. Staff can Load Latest. */
  const canManageMifMaster = Boolean(isSuperAdmin);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const masterListAnchorRef = useRef<HTMLDivElement>(null);

  const [rows, setRows] = useState<IlsMifMasterRow[]>([]);
  const [sourceFiles, setSourceFiles] = useState<string[]>([]);
  /** Extra worksheets from uploads (RFT, etc.) retained for master Excel download. */
  const [companionSheets, setCompanionSheets] = useState<IlsMifCompanionSheet[]>([]);
  const [queryText, setQueryText] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [northernOnly, setNorthernOnly] = useState(false);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [isParsing, setIsParsing] = useState(false);
  const [isMatching, setIsMatching] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [isSendingDeclines, setIsSendingDeclines] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadingServiceDeliveryPdf, setIsDownloadingServiceDeliveryPdf] = useState(false);
  const [singleCaspioSdFirstName, setSingleCaspioSdFirstName] = useState('');
  const [singleCaspioSdLastName, setSingleCaspioSdLastName] = useState('');
  const [isDownloadingSingleCaspioSd, setIsDownloadingSingleCaspioSd] = useState(false);
  const [deletingRunId, setDeletingRunId] = useState('');
  const [deletingUploadId, setDeletingUploadId] = useState('');
  const [hasCheckedCaspio, setHasCheckedCaspio] = useState(false);
  const [lastMatchedLabel, setLastMatchedLabel] = useState('');
  const [expandedRunId, setExpandedRunId] = useState('');
  const [sessionFilesExpanded, setSessionFilesExpanded] = useState(false);
  const [latestRunMifsExpanded, setLatestRunMifsExpanded] = useState(false);
  const [uploadedFilesSectionExpanded, setUploadedFilesSectionExpanded] = useState(false);
  const [consolidationRunsSectionExpanded, setConsolidationRunsSectionExpanded] = useState(false);
  const [uploadDateWarningsExpanded, setUploadDateWarningsExpanded] = useState(false);
  const [parsePreviewExpanded, setParsePreviewExpanded] = useState(false);
  const [uploadDateWarnings, setUploadDateWarnings] = useState<string[]>([]);
  const [mifDateSortDesc, setMifDateSortDesc] = useState(true);
  const [activeRunId, setActiveRunId] = useState('');
  const [runs, setRuns] = useState<ConsolidationRunSummary[]>([]);
  const [declinedMembers, setDeclinedMembers] = useState<DeclinedMemberRecord[]>([]);
  const [declinedKeys, setDeclinedKeys] = useState<Set<string>>(new Set());
  const [northernDeclineBatches, setNorthernDeclineBatches] = useState<NorthernDeclineBatchRecord[]>([]);
  const [viewedNorthernBatch, setViewedNorthernBatch] = useState<NorthernDeclineBatchRecord | null>(null);
  const [uploadedFiles, setUploadedFiles] = useState<IlsMifUploadedFileRecord[]>([]);
  const [masterListCreatedAtIso, setMasterListCreatedAtIso] = useState('');
  /** Last time Load Latest / Re-check finished a Caspio scan (may be newer than master save). */
  const [lastCaspioCheckAtIso, setLastCaspioCheckAtIso] = useState('');
  /** Net-new unique members added to the session master from uploads this session. */
  const [sessionNetNewFromUploads, setSessionNetNewFromUploads] = useState(0);
  const [lastUploadStats, setLastUploadStats] = useState<{
    netNew: number;
    parsedRows: number;
    uniqueParsed: number;
    duplicateParsed: number;
    fileCount: number;
  } | null>(null);
  const [lastUploadParsePreview, setLastUploadParsePreview] = useState<IlsMifUploadParsePreview | null>(null);
  const [spreadsheetDuplicateLines, setSpreadsheetDuplicateLines] = useState(0);
  const [declineComposerOpen, setDeclineComposerOpen] = useState(false);
  const [declineComposerRows, setDeclineComposerRows] = useState<IlsMifMasterRow[]>([]);
  const [declineComposerSubject, setDeclineComposerSubject] = useState('');
  const [declineComposerBody, setDeclineComposerBody] = useState('');
  const [declineComposerIsResend, setDeclineComposerIsResend] = useState(false);
  /** false = read-only preview; true = editable subject/body */
  const [declineComposerShowEditor, setDeclineComposerShowEditor] = useState(false);
  const [declineComposerCaspioBlocked, setDeclineComposerCaspioBlocked] = useState<IlsMifMasterRow[]>([]);
  const [isCheckingDeclineCaspio, setIsCheckingDeclineCaspio] = useState(false);
  const [declinePreviewApproved, setDeclinePreviewApproved] = useState(false);
  const [viewedDeclineEmail, setViewedDeclineEmail] = useState<DeclinedMemberRecord | null>(null);
  const [selectedDeclinedMemberIds, setSelectedDeclinedMemberIds] = useState<Record<string, boolean>>({});
  const [declinedCaspioStatusById, setDeclinedCaspioStatusById] = useState<
    Record<string, { inCaspio: boolean; label: string }>
  >({});
  const [isRefreshingDeclinedCaspio, setIsRefreshingDeclinedCaspio] = useState(false);
  const [expandedUploadId, setExpandedUploadId] = useState('');
  const [uploadMembersById, setUploadMembersById] = useState<Record<string, IlsMifMemberIdentitySummary[]>>({});
  const [loadingUploadMembersId, setLoadingUploadMembersId] = useState('');
  const [removedKeys, setRemovedKeys] = useState<Set<string>>(new Set());
  const [masterPage, setMasterPage] = useState(0);
  const [masterPageSize, setMasterPageSize] = useState<number | 'all'>(50);
  const [declineConfirmTyped, setDeclineConfirmTyped] = useState('');
  const [isRemovingSelected, setIsRemovingSelected] = useState(false);
  const [isUndeclining, setIsUndeclining] = useState(false);
  const [isRestoringRemoved, setIsRestoringRemoved] = useState(false);
  const [restoringRunId, setRestoringRunId] = useState('');
  const [runDiff, setRunDiff] = useState<{
    currentRunId: string;
    priorRunId: string;
    currentLabel: string;
    priorLabel: string;
    summary: IlsMifMemberDiffSummary;
  } | null>(null);
  const [isComparingRuns, setIsComparingRuns] = useState(false);
  const [auditEvents, setAuditEvents] = useState<
    Array<{
      id: string;
      action: string;
      summary: string;
      atIso: string;
      actor: string;
      details: Record<string, unknown>;
    }>
  >([]);
  const [auditLogOpen, setAuditLogOpen] = useState(false);
  const [selectedAuditEvent, setSelectedAuditEvent] = useState<{
    id: string;
    action: string;
    summary: string;
    atIso: string;
    actor: string;
    details: Record<string, unknown>;
  } | null>(null);
  const [authDetailRow, setAuthDetailRow] = useState<IlsMifMasterRow | null>(null);
  const [pushingAuthRowId, setPushingAuthRowId] = useState('');
  const [authPushDialogRow, setAuthPushDialogRow] = useState<IlsMifMasterRow | null>(null);
  const [authPushAssignment, setAuthPushAssignment] = useState('');
  const [staffAssignmentOptions, setStaffAssignmentOptions] = useState<
    Array<{ id: string; name: string; email: string }>
  >([]);
  const [staffAssignmentLoading, setStaffAssignmentLoading] = useState(false);
  const [caspioLogRefreshKey, setCaspioLogRefreshKey] = useState(0);
  const [refreshingCaspioRowId, setRefreshingCaspioRowId] = useState('');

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

  const memberKey = (row: Pick<IlsMifMasterRow, 'memberMrn' | 'memberMediCalNum' | 'memberFirstName' | 'memberLastName'>) =>
    buildIlsMifDedupeKey(row);

  const mifDateLabelForRow = (
    row: Pick<
      IlsMifMasterRow,
      | 'sourceFileName'
      | 'mifDateKey'
      | 'mifDateLabel'
      | 'dateReceivedRequestForAuthorization'
      | 'dateOfReferralAuthorizationDecision'
      | 'mifOriginalColumns'
    >
  ) => resolveIlsMifMasterRowDateLabel(row).mifDateLabel;

  /** Restore auth / Service Delivery fields from saved original MIF columns before display. */
  const forDisplay = (row: IlsMifMasterRow): IlsMifMasterRow =>
    withResolvedIlsMifMasterRowDate({
      ...hydrateIlsMifRowFromOriginalColumns(row),
      ...resolveIlsMifAuthorizationFields(row),
    });

  /** Prefer file-name / upload-history dates when a saved row lost mifDate* fields. */
  const enrichMasterRowsWithMifDates = (
    masterRows: IlsMifMasterRow[],
    fileHints: Array<{ fileName?: string; mifDateKey?: string; mifDateLabel?: string }> = []
  ): IlsMifMasterRow[] => {
    const byFile = new Map<string, { mifDateKey: string; mifDateLabel: string }>();
    fileHints.forEach((file) => {
      const name = String(file.fileName || '').trim().toLowerCase();
      if (!name) return;
      const key =
        String(file.mifDateKey || '').trim() || extractMifGeneratedDateKey(file.fileName || '');
      const label =
        String(file.mifDateLabel || '').trim() || formatMifGeneratedDateLabel(key) || key;
      if (!key && !label) return;
      byFile.set(name, { mifDateKey: key, mifDateLabel: label });
    });
    return masterRows.map((row) => {
      const resolved = resolveIlsMifMasterRowDateLabel(row);
      if (resolved.mifDateLabel) {
        return withResolvedIlsMifMasterRowDate({
          ...row,
          mifDateKey: resolved.mifDateKey || row.mifDateKey,
          mifDateLabel: resolved.mifDateLabel,
        });
      }
      const fileName = String(row.sourceFileName || '').trim().toLowerCase();
      const hint = fileName ? byFile.get(fileName) : undefined;
      if (!hint) return withResolvedIlsMifMasterRowDate(row);
      return withResolvedIlsMifMasterRowDate({
        ...row,
        mifDateKey: hint.mifDateKey || row.mifDateKey,
        mifDateLabel: hint.mifDateLabel || row.mifDateLabel,
      });
    });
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

  const sanitizeIlsMifDocId = (key: string) =>
    String(key || '')
      .replace(/[\/#?[\]]/g, '_')
      .slice(0, 700);

  const collectPossibleDeclinedDocIds = (input: {
    id?: string;
    dedupeKey?: string;
    clientId2?: string;
    memberMrn?: string;
    memberMediCalNum?: string;
    memberFirstName?: string;
    memberLastName?: string;
    memberDob?: string;
  }) => {
    const ids = new Set<string>();
    const add = (value: unknown) => {
      const raw = String(value || '').trim();
      if (!raw) return;
      ids.add(raw);
      const sanitized = sanitizeIlsMifDocId(raw);
      if (sanitized) ids.add(sanitized);
    };
    add(input.id);
    add(input.dedupeKey);
    add(
      buildIlsMifDedupeKey({
        clientId2: input.clientId2 || '',
        memberMrn: input.memberMrn || '',
        memberMediCalNum: input.memberMediCalNum || '',
        memberFirstName: input.memberFirstName || '',
        memberLastName: input.memberLastName || '',
        memberDob: input.memberDob || '',
      })
    );
    return Array.from(ids);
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

  const isServiceDeliveryEligibleRow = (row: IlsMifMasterRow) =>
    row.mergeStatus !== 'duplicate_in_batch' && row.mergeStatus !== 'incomplete';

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

  const declinedDocIdForRow = (row: Pick<IlsMifMasterRow, 'rowId' | 'memberMrn' | 'memberMediCalNum' | 'memberFirstName' | 'memberLastName' | 'memberDob' | 'clientId2'>) =>
    sanitizeIlsMifDocId(buildIlsMifDedupeKey(row)) || row.rowId;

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

  const isCaspioTokenError = (error: unknown) => {
    const message = String((error as { message?: string })?.message || error || '').toLowerCase();
    return (
      message.includes('failed to get caspio token') ||
      message.includes('invalid_client') ||
      message.includes('/oauth/token')
    );
  };

  const isFirebaseCredentialError = (error: unknown) => {
    const message = String((error as { message?: string })?.message || error || '').toLowerCase();
    return (
      message.includes('could not load the default credentials') ||
      message.includes('default firebase app does not exist')
    );
  };

  const fetchKaiserMembersForConsolidator = async (
    retryAction: string,
    options?: { clientId2?: string }
  ) => {
    try {
      return await fetchKaiserMembers({
        source: 'caspio',
        refresh: true,
        requireNonEmpty: true,
        ...(options?.clientId2 ? { clientId2: options.clientId2 } : {}),
        retryAction,
      });
    } catch (error) {
      if (!isCaspioTokenError(error)) throw error;
      toast({
        variant: 'destructive',
        title: 'Live Caspio auth failed — using saved cache',
        description:
          'Caspio token request failed (invalid client). Re-check continues with cached Kaiser members so you can keep working.',
      });
      try {
        return await fetchKaiserMembers({
          source: 'cache',
          requireNonEmpty: true,
          ...(options?.clientId2 ? { clientId2: options.clientId2 } : {}),
          retryAction,
        });
      } catch (cacheError) {
        // Keep the original Caspio auth error as the primary cause if both live + cache fail.
        throw error instanceof Error ? error : cacheError;
      }
    }
  };

  const checkCaspio = async (rowsOverride?: IlsMifMasterRow[]) => {
    const workingRows = rowsOverride && rowsOverride.length ? rowsOverride : rows;
    if (!workingRows.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to check',
        description: 'Upload MIF spreadsheets first.',
      });
      return null;
    }
    setIsMatching(true);
    try {
      // Primary match: Kaiser Caspio only (ILS Kaiser intake workflow).
      const { members: kaiserMembers } = await fetchKaiserMembersForConsolidator(
        'click Re-check Caspio again'
      );
      // Secondary: full members cache to flag rows already in Caspio under Health Net / other MCO.
      let allMembers: any[] = [];
      let otherPlanScanNote = '';
      try {
        const allRes = await fetch(API_PATHS.allMembers, { cache: 'no-store', headers: await firebaseAuthHeaders() });
        const allData = (await allRes.json().catch(() => ({}))) as {
          success?: boolean;
          members?: any[];
          error?: string;
        };
        if (allRes.ok && allData?.success && Array.isArray(allData.members)) {
          allMembers = allData.members;
        } else {
          otherPlanScanNote = String(
            allData?.error || 'Members cache unavailable — other health-plan scan skipped'
          );
          console.warn('ILS MIF other-plan Caspio scan skipped:', otherPlanScanNote);
        }
      } catch (otherPlanError) {
        otherPlanScanNote = 'Other health-plan scan failed';
        console.warn('ILS MIF other-plan Caspio scan skipped:', otherPlanError);
      }
      const deduped = dedupeIlsMifMasterRows(workingRows);
      const canonical = filterIlsMifNonDuplicateRows(deduped);
      setSpreadsheetDuplicateLines(
        Math.max(0, deduped.length - canonical.length)
      );

      // Rebuild MIF file/auth/service-delivery fields from Firestore master when the
      // session row only has identity + Caspio flags (common after partial saves).
      const provenanceByAlias = new Map<string, IlsMifMasterRow>();
      if (firestore) {
        try {
          const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
          masterSnap.forEach((docSnap) => {
            if (docSnap.id === '_meta') return;
            const data = docSnap.data() as IlsMifMasterRow;
            if (!isIlsMifPersistedMasterRow(data)) return;
            const richer = withResolvedIlsMifMasterRowDate({
              ...data,
              rowId: data.rowId || docSnap.id,
            });
            if (!ilsMifRowHasMifSourceData(richer) && !String(richer.authorizationNumberT2038 || '').trim()) {
              return;
            }
            for (const alias of ilsMifIdentityAliasKeys(richer)) {
              const existing = provenanceByAlias.get(alias);
              if (!existing) {
                provenanceByAlias.set(alias, richer);
                continue;
              }
              provenanceByAlias.set(
                alias,
                recoverIlsMifRowProvenance(existing, richer)
              );
            }
          });
        } catch (provenanceError) {
          console.warn('Unable to load MIF provenance from master for Caspio check:', provenanceError);
        }
      }

      const kaiserAnnotated = annotateIlsMifRowsWithCaspioMembers(canonical, kaiserMembers);
      const annotated = annotateIlsMifRowsWithOtherPlanMembers(kaiserAnnotated, allMembers).map((row) => {
        let next = row;
        // Preserve staff-marked Kaiser Inactive across re-check.
        const prior = workingRows.find((r) => r.rowId === row.rowId);
        if (prior?.markKaiserInactive) next = { ...next, markKaiserInactive: true };
        for (const alias of ilsMifIdentityAliasKeys(row)) {
          const richer = provenanceByAlias.get(alias);
          if (richer) {
            next = recoverIlsMifRowProvenance(next, richer);
            if (richer.markKaiserInactive) next = { ...next, markKaiserInactive: true };
            break;
          }
        }
        return forDisplay(next);
      });
      setRows(annotated);
      setSelected((prev) => {
        const next: Record<string, boolean> = {};
        annotated.forEach((row) => {
          next[row.rowId] = row.mergeStatus === 'unique' && !row.caspioOtherPlanExists
            ? Boolean(prev[row.rowId] ?? true)
            : false;
        });
        return next;
      });
      setLastMatchedLabel(new Date().toLocaleString());
      setHasCheckedCaspio(true);
      const newCount = annotated.filter((r) => r.mergeStatus === 'unique' && !r.caspioOtherPlanExists).length;
      const caspioCount = annotated.filter((r) => r.mergeStatus === 'already_in_caspio').length;
      const otherPlanCount = annotated.filter((r) => Boolean(r.caspioOtherPlanExists)).length;
      const northernCount = annotated.filter((r) => isNorthernCounty(r.memberCounty)).length;
      const needsAuthorizedCount = annotated.filter((r) => ilsMifRowNeedsAuthorizedUpdate(r)).length;
      const needsT2038Count = annotated.filter((r) => ilsMifRowNeedsT2038ReceivedUpdate(r)).length;
      const statusUpdateCount = annotated.filter((r) => ilsMifNeedsStatusUpdate(r)).length;
      if (statusUpdateCount > 0) {
        setFilter('status-updates');
        scrollToMasterList();
      } else {
        setFilter('all');
      }
      const needsAuthExtensionCount = annotated.filter((r) => ilsMifRowNeedsAuthExtensionUpdate(r)).length;
      const statusParts: string[] = [];
      if (needsAuthorizedCount > 0) {
        statusParts.push(`${needsAuthorizedCount} Pending → Authorized`);
      }
      if (needsAuthExtensionCount > 0) {
        statusParts.push(`${needsAuthExtensionCount} Authorized · MIF auth extends past Caspio`);
      }
      if (needsT2038Count > 0) {
        statusParts.push(
          `${needsT2038Count} Kaiser_Status T2038 Requested → ${ILS_MIF_TARGET_T2038_RECEIVED_STATUS}`
        );
      }
      if (otherPlanCount > 0) {
        statusParts.push(`${otherPlanCount} in Caspio under another health plan`);
      }
      if (otherPlanScanNote) {
        statusParts.push(otherPlanScanNote);
      }
      toast({
        title: 'Master list consolidated + Caspio checked',
        description:
          `Running master total: ${annotated.length} members · ${newCount} new · ${caspioCount} already in Caspio (Kaiser) · ${northernCount} northern.` +
          (statusParts.length ? ` · ${statusParts.join(' · ')}.` : ''),
        className:
          statusUpdateCount > 0 || otherPlanCount > 0
            ? 'bg-violet-100 text-violet-950 border-violet-200'
            : 'bg-green-100 text-green-900 border-green-200',
      });
      return annotated;
    } catch (error: any) {
      if (isCaspioTokenError(error) || isFirebaseCredentialError(error)) {
        toast({
          title: 'Caspio check skipped',
          description:
            'Could not refresh Caspio right now (credentials unavailable). Kept current on-screen statuses so you can still save the master.',
          className: 'bg-amber-100 text-amber-950 border-amber-200',
        });
        return filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(workingRows));
      }
      toast({
        variant: 'destructive',
        title: 'Caspio check failed',
        description: String(error?.message || 'Unknown error'),
      });
      return null;
    } finally {
      setIsMatching(false);
    }
  };

  /** Pending members that still need CalAIM_Status → Authorized (newer MIF end or auth already on file). */
  const needsAuthorizeStatusPush = (row: IlsMifMasterRow) =>
    ilsMifRowNeedsAuthorizedUpdate(row) || ilsMifRowPendingAuthAlreadyOnFile(row);

  /** Newer MIF auth to push, and/or Pending that should become Authorized (even when dates already match). */
  const canPushAuthToCaspio = (row: IlsMifMasterRow) =>
    hasCheckedCaspio &&
    Boolean(row.caspioExists) &&
    row.mergeStatus !== 'duplicate_in_batch' &&
    ilsMifRowHasT2038AuthForPush(row) &&
    (needsAuthorizeStatusPush(row) ||
      mifAuthorizationExtendsPastCaspio({
        mifAuthorizationEnd: row.authorizationEndT2038,
        caspioAuthorizationEnd: row.caspioAuthorizationEndT2038,
      }));

  const loadStaffAssignmentOptions = async () => {
    if (staffAssignmentOptions.length || staffAssignmentLoading) return;
    setStaffAssignmentLoading(true);
    try {
      const res = await fetch(
        '/api/staff-members?includeFirebaseAdmins=true&includeCaspioStaff=false',
        { cache: 'no-store', headers: await firebaseAuthHeaders() }
      );
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        staff?: Array<{ id?: string; name?: string; email?: string }>;
      };
      const options = (Array.isArray(data.staff) ? data.staff : [])
        .map((s) => ({
          id: String(s.id || s.email || s.name || '').trim(),
          name: String(s.name || '').trim(),
          email: String(s.email || '').trim(),
        }))
        .filter((s) => s.name && s.email)
        .sort((a, b) => a.name.localeCompare(b.name));
      setStaffAssignmentOptions(options);
    } catch {
      toast({
        variant: 'destructive',
        title: 'Could not load staff list',
        description: 'Assign staff in Caspio manually, or retry Update Caspio.',
      });
    } finally {
      setStaffAssignmentLoading(false);
    }
  };

  const executePushAuthFieldsToCaspio = async (
    row: IlsMifMasterRow,
    options?: { setAuthorizedWhenPending?: boolean; kaiserUserAssignment?: string }
  ) => {
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    const setAuthorizedWhenPending = Boolean(options?.setAuthorizedWhenPending);
    const kaiserUserAssignment = String(
      options?.kaiserUserAssignment || row.caspioKaiserUserAssignment || ''
    ).trim();
    if (setAuthorizedWhenPending && !kaiserUserAssignment) {
      toast({
        variant: 'destructive',
        title: 'Staff assignment required',
        description: 'Assign Kaiser_User_Assignment before setting CalAIM_Status to Authorized.',
      });
      return;
    }

    setPushingAuthRowId(row.rowId);
    try {
      const body = await adminFetch('/api/admin/ils-mif/push-auth-fields', {
        method: 'POST',
        user,
        json: {
          members: [
            {
              rowId: row.rowId,
              memberFirstName: row.memberFirstName,
              memberLastName: row.memberLastName,
              memberMrn: row.memberMrn,
              memberMediCalNum: row.memberMediCalNum,
              clientId2: row.clientId2,
              caspioMatchedClientId2: row.caspioMatchedClientId2,
              caspioMatchedBy: row.caspioMatchedBy,
              authorizationNumberT2038: row.authorizationNumberT2038,
              authorizationStartT2038: row.authorizationStartT2038,
              authorizationEndT2038: row.authorizationEndT2038,
              caspioCalAIMStatus: row.caspioCalAIMStatus,
              caspioKaiserStatus: row.caspioKaiserStatus,
              caspioKaiserUserAssignment: row.caspioKaiserUserAssignment,
              sourceFileName: row.sourceFileName,
              setAuthorizedWhenPending,
              kaiserUserAssignment,
            },
          ],
        },
      });
      const updated = Array.isArray(body.updated) ? body.updated : [];
      const skipped = Array.isArray(body.skipped) ? body.skipped : [];
      const failed = Array.isArray(body.failed) ? body.failed : [];
      const notifications = Array.isArray(body.notifications) ? body.notifications : [];
      const hit = updated.find((entry: any) => entry.rowId === row.rowId);
      if (hit) {
        const notify = notifications.find((entry: any) => entry.rowId === row.rowId);
        const authorizedBit = hit.calaimStatusUpdated
          ? ` CalAIM_Status → Authorized.`
          : '';
        const kaiserBit = hit.kaiserStatusUpdated
          ? ` Kaiser_Status → T2038 received, doc collection${
              hit.kaiserT2038ReceivedDate ? ` (${hit.kaiserT2038ReceivedDate})` : ''
            }.`
          : '';
        const noteBit =
          (hit.calaimStatusUpdated || hit.kaiserStatusUpdated) && hit.noteStatus === 'inserted'
            ? ' Member note added.'
            : (hit.calaimStatusUpdated || hit.kaiserStatusUpdated) && hit.noteStatus === 'failed'
              ? ` Member note failed: ${hit.noteError || 'unknown error'}.`
              : '';
        const notifyBit = hit.calaimStatusUpdated
          ? [
              notify?.emailed
                ? `Emailed ${notify.email || kaiserUserAssignment}.`
                : notify?.error
                  ? `Staff email not sent: ${notify.error}.`
                  : kaiserUserAssignment
                    ? `Assigned to ${kaiserUserAssignment}.`
                    : '',
              notify?.claimsEmailed
                ? `Claims notice sent to ${notify.claimsEmail || 'alberto@carehomefinders.com'}.`
                : notify?.claimsEmailError
                  ? `Claims notice failed: ${notify.claimsEmailError}.`
                  : '',
            ]
              .filter(Boolean)
              .map((part) => ` ${part}`)
              .join('')
          : '';
        setRows((prev) =>
          prev.map((r) =>
            r.rowId === row.rowId
              ? {
                  ...r,
                  caspioKaiserUserAssignment: kaiserUserAssignment || r.caspioKaiserUserAssignment,
                  caspioCalAIMStatus: hit.calaimStatusUpdated
                    ? 'Authorized'
                    : r.caspioCalAIMStatus,
                  caspioKaiserStatus: hit.kaiserStatusUpdated
                    ? ILS_MIF_TARGET_T2038_RECEIVED_STATUS
                    : r.caspioKaiserStatus,
                  needsAuthorizedUpdate: hit.calaimStatusUpdated ? false : r.needsAuthorizedUpdate,
                  needsT2038ReceivedUpdate: hit.kaiserStatusUpdated
                    ? false
                    : r.needsT2038ReceivedUpdate,
                  statusNote: hit.calaimStatusUpdated
                    ? `MIF auth pushed · CalAIM_Status Authorized · Kaiser T2038 Received · assigned ${
                        kaiserUserAssignment || 'staff'
                      }${hit.noteStatus === 'inserted' ? ' · member note added' : ''}`
                    : hit.kaiserStatusUpdated
                      ? `MIF auth pushed · Kaiser_Status → ${ILS_MIF_TARGET_T2038_RECEIVED_STATUS}`
                      : 'MIF auth # and dates pushed to Caspio.',
                }
              : r
          )
        );
        toast({
          title: hit.calaimStatusUpdated ? 'Caspio authorized' : 'Caspio auth updated',
          description:
            `${hit.memberName}: ${hit.authorizationNumberT2038 ? `#${hit.authorizationNumberT2038} ` : ''}` +
            `(${hit.authorizationStartT2038} – ${hit.authorizationEndT2038}).` +
            authorizedBit +
            kaiserBit +
            noteBit +
            notifyBit +
            (!hit.calaimStatusUpdated && !hit.kaiserStatusUpdated && hit.noteError
              ? ` ${hit.noteError}.`
              : ''),
          className: 'bg-green-100 text-green-900 border-green-200',
        });
        setAuthPushDialogRow(null);
        setAuthPushAssignment('');
        await refreshMemberRowFromCaspio(row);
      } else {
        toast({
          variant: 'destructive',
          title: 'Caspio not updated',
          description: skipped[0]?.reason || failed[0]?.reason || 'No changes applied.',
        });
      }
    } catch (error: any) {
      const raw = String(error?.message || 'Unknown error');
      const isNetwork =
        raw === 'Failed to fetch' ||
        /networkerror|network error|load failed|fetch failed/i.test(raw);
      toast({
        variant: 'destructive',
        title: 'Caspio auth update failed',
        description: isNetwork
          ? 'Could not reach the server (network / timeout). Wait a moment and try Update Caspio again. If it keeps failing, refresh the page and retry.'
          : raw,
      });
    } finally {
      setPushingAuthRowId('');
      setCaspioLogRefreshKey((key) => key + 1);
    }
  };

  const pushAuthFieldsToCaspio = async (row: IlsMifMasterRow) => {
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    if (needsAuthorizeStatusPush(row)) {
      setAuthPushDialogRow(row);
      setAuthPushAssignment(String(row.caspioKaiserUserAssignment || '').trim());
      void loadStaffAssignmentOptions();
      return;
    }

    const ok = await appConfirm({
      title: `Update ${row.memberLastName}, ${row.memberFirstName} in Caspio?`,
      description:
        `Authorization Number (T2038): ${row.authorizationNumberT2038}\n` +
        `Authorization Start: ${row.authorizationStartT2038}\n` +
        `Authorization End: ${row.authorizationEndT2038}\n\n` +
        'CalAIM_Status is not Pending needing Authorized — only auth # and dates will be updated.',
      confirmText: 'Update Caspio',
    });
    if (!ok) return;
    await executePushAuthFieldsToCaspio(row, { setAuthorizedWhenPending: false });
  };

  const refreshMemberRowFromCaspio = async (targetRow: IlsMifMasterRow) => {
    const rowId = String(targetRow.rowId || '').trim();
    if (!rowId) return;
    setRefreshingCaspioRowId(rowId);
    try {
      // Use the latest in-memory row so edited auth / identity fields are included.
      const liveRow = rows.find((row) => row.rowId === rowId) || targetRow;
      const liveClientId2 = String(
        liveRow.caspioMatchedClientId2 || liveRow.clientId2 || ''
      ).trim();
      const { members: kaiserMembers } = await fetchKaiserMembersForConsolidator(
        'click Re-check Caspio on this row again',
        liveClientId2 ? { clientId2: liveClientId2 } : undefined
      );
      let allMembers: any[] = [];
      try {
        const allRes = await fetch(API_PATHS.allMembers, { cache: 'no-store', headers: await firebaseAuthHeaders() });
        const allData = (await allRes.json().catch(() => ({}))) as {
          success?: boolean;
          members?: any[];
        };
        if (allRes.ok && allData?.success && Array.isArray(allData.members)) {
          allMembers = allData.members;
        }
      } catch (otherPlanError) {
        console.warn('Single-row other-plan Caspio scan skipped:', otherPlanError);
      }

      const kaiserAnnotated = annotateIlsMifRowsWithCaspioMembers([liveRow], kaiserMembers);
      const annotated = annotateIlsMifRowsWithOtherPlanMembers(kaiserAnnotated, allMembers);
      let refreshed = forDisplay(annotated[0] || liveRow);
      const aliasSet = new Set(ilsMifIdentityAliasKeys(liveRow));
      let richerProvenance: IlsMifMasterRow | null = null;
      // First, try to recover MIF provenance from rows already loaded in memory.
      for (const candidate of rows) {
        if (candidate.rowId === rowId) continue;
        const hasCandidateProvenance =
          ilsMifRowHasMifSourceData(candidate) ||
          Boolean(String(candidate.authorizationNumberT2038 || '').trim());
        if (!hasCandidateProvenance) continue;
        if (!ilsMifIdentityAliasKeys(candidate).some((alias) => aliasSet.has(alias))) continue;
        richerProvenance = richerProvenance
          ? recoverIlsMifRowProvenance(richerProvenance, candidate)
          : candidate;
      }
      // If needed, fall back to persisted master rows so old uploads can restore MIF date/source.
      if (!richerProvenance && firestore) {
        try {
          const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
          masterSnap.forEach((docSnap) => {
            if (docSnap.id === '_meta') return;
            const data = docSnap.data() as IlsMifMasterRow;
            if (!isIlsMifPersistedMasterRow(data)) return;
            const candidate = withResolvedIlsMifMasterRowDate({
              ...data,
              rowId: data.rowId || docSnap.id,
            });
            const hasCandidateProvenance =
              ilsMifRowHasMifSourceData(candidate) ||
              Boolean(String(candidate.authorizationNumberT2038 || '').trim());
            if (!hasCandidateProvenance) return;
            if (!ilsMifIdentityAliasKeys(candidate).some((alias) => aliasSet.has(alias))) return;
            richerProvenance = richerProvenance
              ? recoverIlsMifRowProvenance(richerProvenance, candidate)
              : candidate;
          });
        } catch (provenanceError) {
          console.warn('Single-row Caspio refresh provenance lookup failed:', provenanceError);
        }
      }
      if (richerProvenance) {
        refreshed = recoverIlsMifRowProvenance(refreshed, richerProvenance);
      }
      // Keep staff-marked Kaiser Inactive across single-row refresh.
      if (liveRow.markKaiserInactive) {
        refreshed = { ...refreshed, markKaiserInactive: true };
      }
      // Preserve locally edited auth / source fields (annotate updates Caspio flags + may fill blank CIN).
      refreshed = {
        ...refreshed,
        sourceFileName: liveRow.sourceFileName,
        sourceSheetName: liveRow.sourceSheetName || refreshed.sourceSheetName,
        mifDateKey: liveRow.mifDateKey || refreshed.mifDateKey,
        mifDateLabel: liveRow.mifDateLabel || refreshed.mifDateLabel,
        mifSourceHeaders:
          liveRow.mifSourceHeaders?.length
            ? liveRow.mifSourceHeaders
            : refreshed.mifSourceHeaders,
        mifOriginalColumns: mergeMifOriginalColumnsPreferNonEmpty(
          refreshed.mifOriginalColumns,
          liveRow.mifOriginalColumns
        ),
        extraAdminNotes: liveRow.extraAdminNotes,
        // Prefer Caspio-filled CIN when the live row was blank; keep staff-entered CIN otherwise.
        memberMediCalNum:
          String(liveRow.memberMediCalNum || '').trim() ||
          String(refreshed.memberMediCalNum || '').trim(),
        ...resolveIlsMifAuthorizationFields({
          ...refreshed,
          authorizationNumberT2038: liveRow.authorizationNumberT2038,
          authorizationStartT2038: liveRow.authorizationStartT2038,
          authorizationEndT2038: liveRow.authorizationEndT2038,
        }),
      };
      refreshed = withResolvedIlsMifMasterRowDate(hydrateIlsMifRowFromOriginalColumns(refreshed));
      const cinFilledFromCaspio =
        !String(liveRow.memberMediCalNum || '').trim() &&
        Boolean(String(refreshed.memberMediCalNum || '').trim());
      if (cinFilledFromCaspio && refreshed.mergeStatus === 'incomplete') {
        // annotate should already clear incomplete; belt-and-suspenders for PDF eligibility.
        refreshed = {
          ...refreshed,
          mergeStatus: isIlsMifCaspioAuthorizedStatus(refreshed.caspioCalAIMStatus)
            ? 'already_in_caspio'
            : 'unique',
          statusNote: refreshed.statusNote?.includes('Missing Medi-Cal')
            ? `Medi-Cal/CIN filled from Caspio (${refreshed.memberMediCalNum})`
            : refreshed.statusNote,
        };
      }

      setRows((prev) => prev.map((row) => (row.rowId === rowId ? refreshed : row)));
      setAuthDetailRow((prev) => (prev?.rowId === rowId ? refreshed : prev));
      setHasCheckedCaspio(true);
      setLastMatchedLabel(new Date().toLocaleString());

      if (firestore) {
        const docId = declinedDocIdForRow(refreshed);
        const caspioPatch = {
          caspioExists: Boolean(refreshed.caspioExists),
          caspioOtherPlanExists: Boolean(refreshed.caspioOtherPlanExists),
          caspioOtherPlanLabel: refreshed.caspioOtherPlanLabel || '',
          caspioOtherPlanMco: refreshed.caspioOtherPlanMco || '',
          caspioMatchLabel: refreshed.caspioMatchLabel || '',
          caspioMatchedClientId2: refreshed.caspioMatchedClientId2 || '',
          caspioMatchedBy: refreshed.caspioMatchedBy || '',
          caspioCalAIMStatus: refreshed.caspioCalAIMStatus || '',
          caspioKaiserStatus: refreshed.caspioKaiserStatus || '',
          needsAuthorizedUpdate: Boolean(refreshed.needsAuthorizedUpdate),
          needsT2038ReceivedUpdate: Boolean(refreshed.needsT2038ReceivedUpdate),
          mergeStatus: refreshed.mergeStatus,
          statusNote: refreshed.statusNote || '',
          memberCounty: refreshed.memberCounty || '',
          memberMediCalNum: refreshed.memberMediCalNum || '',
          authorizationNumberT2038: refreshed.authorizationNumberT2038 || '',
          authorizationStartT2038: refreshed.authorizationStartT2038 || '',
          authorizationEndT2038: refreshed.authorizationEndT2038 || '',
          markKaiserInactive: Boolean(refreshed.markKaiserInactive),
          caspioCheckedAtIso: new Date().toISOString(),
        };
        try {
          await setDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, docId), caspioPatch, { merge: true });
          if (activeRunId) {
            await setDoc(
              doc(
                firestore,
                ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                activeRunId,
                ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                docId
              ),
              caspioPatch,
              { merge: true }
            );
          }
        } catch (persistError) {
          console.warn('Single-row Caspio refresh persist failed:', persistError);
        }
      }

      const name = `${refreshed.memberLastName}, ${refreshed.memberFirstName}`.trim();
      const statusLabel = refreshed.caspioOtherPlanExists
        ? `Other plan${refreshed.caspioOtherPlanMco ? ` (${refreshed.caspioOtherPlanMco})` : ''}`
        : isIlsMifRowInCaspio(refreshed)
          ? `In Caspio · ${refreshed.caspioCalAIMStatus || refreshed.caspioMatchLabel || 'matched'}`
          : 'Not in Caspio';
      const cinNote = cinFilledFromCaspio
        ? ` · CIN filled from Caspio (${refreshed.memberMediCalNum})`
        : !String(refreshed.memberMediCalNum || '').trim()
          ? ' · CIN still missing in Caspio'
          : '';
      toast({
        title: `Caspio refreshed · ${name}`,
        description:
          statusLabel +
          cinNote +
          (refreshed.needsAuthorizedUpdate ? ' · Authorize still needed' : ''),
        className: isIlsMifRowInCaspio(refreshed)
          ? 'bg-amber-100 text-amber-950 border-amber-200'
          : 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      if (isCaspioTokenError(error) || isFirebaseCredentialError(error)) {
        toast({
          title: 'Row Caspio refresh skipped',
          description:
            'Could not refresh this row from Caspio right now (credentials unavailable). Existing row values were kept.',
          className: 'bg-amber-100 text-amber-950 border-amber-200',
        });
        return;
      }
      toast({
        variant: 'destructive',
        title: 'Row Caspio refresh failed',
        description: String(error?.message || 'Could not refresh this member from Caspio.'),
      });
    } finally {
      setRefreshingCaspioRowId('');
    }
  };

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

  const stubMasterRowFromDeclinedIdentity = (input: {
    memberFirstName?: string;
    memberLastName?: string;
    memberMrn?: string;
    memberCounty?: string;
    memberMediCalNum?: string;
    sourceFileName?: string;
    rowId?: string;
  }): IlsMifMasterRow => {
    const memberFirstName = String(input.memberFirstName || '').trim();
    const memberLastName = String(input.memberLastName || '').trim();
    const memberMrn = String(input.memberMrn || '').trim();
    const memberCounty = String(input.memberCounty || '').trim();
    const rowId =
      String(input.rowId || '').trim() ||
      `resend_${memberMrn || `${memberLastName}_${memberFirstName}`}_${Date.now()}`;
    return {
      rowId,
      sourceFileName: String(input.sourceFileName || 'resend'),
      memberFirstName,
      memberLastName,
      memberMrn,
      memberMediCalNum: String(input.memberMediCalNum || ''),
      memberSex: '',
      clientId2: '',
      memberAddress: '',
      memberCity: '',
      memberZip: '',
      memberState: '',
      memberCounty,
      memberDob: '',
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
      authorizationNumberT2038: '',
      authorizationStartT2038: '',
      authorizationEndT2038: '',
      dateReceivedRequestForAuthorization: '',
      dateOfReferralAuthorizationDecision: '',
      extraAdminNotes: '',
      caspioExists: false,
      caspioMatchLabel: '',
      caspioMatchedClientId2: '',
      caspioMatchedBy: '',
      batchDuplicate: false,
      mergeStatus: 'unique',
      statusNote: '',
    };
  };

  const refreshDeclinedCaspioStatus = async (options?: { silent?: boolean }) => {
    if (!declinedMembers.length) {
      setDeclinedCaspioStatusById({});
      return;
    }
    setIsRefreshingDeclinedCaspio(true);
    try {
      const { members: kaiserMembers } = await fetchKaiserMembers({
        requireNonEmpty: true,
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

  useEffect(() => {
    if (filter !== 'declined') return;
    if (!declinedMembers.length) return;
    void refreshDeclinedCaspioStatus({ silent: true });
    // Re-check when opening Declined or when the declined count changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, declinedMembers.length]);

  const openNorthernDeclineComposer = () => {
    if (!hasCheckedCaspio) {
      toast({
        variant: 'destructive',
        title: 'Consolidate / Check Caspio first',
        description: 'Upload MIFs and wait for the Caspio check so New vs existing is known before sending northern denials.',
      });
      return;
    }
    const toSend =
      selectedNorthernForDecline.length > 0
        ? selectedNorthernForDecline
        : rows.filter(
            (row) =>
              isNorthernCounty(row.memberCounty) &&
              !row.caspioExists &&
              !row.caspioOtherPlanExists &&
              row.mergeStatus !== 'already_in_caspio' &&
              row.mergeStatus !== 'duplicate_in_batch' &&
              !declinedKeys.has(memberKey(row))
          );
    if (!toSend.length) {
      toast({
        variant: 'destructive',
        title: 'No northern members to decline',
        description:
          'Only Northern California members not already in Caspio (and not previously declined) are eligible. Check Caspio, then filter Northern not in Caspio.',
      });
      return;
    }
    void prepareDeclineComposer(toSend, { isResend: false });
  };

  const prepareDeclineComposer = async (
    candidates: IlsMifMasterRow[],
    options: {
      isResend: boolean;
      subject?: string;
      body?: string;
    }
  ) => {
    if (!candidates.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to decline',
        description: 'No members were provided for the denial email.',
      });
      return;
    }

    setIsCheckingDeclineCaspio(true);
    try {
      const { members: kaiserMembers } = await fetchKaiserMembers({
        requireNonEmpty: true,
        retryAction: 'try Bulk Email Denial again',
      });
      const annotated = annotateIlsMifRowsWithCaspioMembers(candidates, kaiserMembers);

      // Keep master list Caspio flags current for anyone we just probed.
      setRows((prev) => {
        const byRowId = new Map(annotated.map((row) => [row.rowId, row]));
        const byKey = new Map(annotated.map((row) => [memberKey(row), row]));
        let changed = false;
        const next = prev.map((row): IlsMifMasterRow => {
          const hit = byRowId.get(row.rowId) || byKey.get(memberKey(row));
          if (!hit) return row;
          if (
            Boolean(row.caspioExists) === Boolean(hit.caspioExists) &&
            row.mergeStatus === hit.mergeStatus &&
            String(row.caspioMatchLabel || '') === String(hit.caspioMatchLabel || '') &&
            String(row.caspioMatchedClientId2 || '') === String(hit.caspioMatchedClientId2 || '')
          ) {
            return row;
          }
          changed = true;
          return {
            ...row,
            caspioExists: Boolean(hit.caspioExists),
            mergeStatus:
              hit.mergeStatus === 'already_in_caspio' || hit.caspioExists
                ? 'already_in_caspio'
                : row.mergeStatus === 'duplicate_in_batch'
                  ? row.mergeStatus
                  : hit.mergeStatus || row.mergeStatus,
            caspioMatchLabel: hit.caspioMatchLabel || row.caspioMatchLabel,
            caspioMatchedClientId2: hit.caspioMatchedClientId2 || row.caspioMatchedClientId2,
            caspioMatchedBy: hit.caspioMatchedBy || row.caspioMatchedBy,
            caspioCalAIMStatus: hit.caspioCalAIMStatus || row.caspioCalAIMStatus,
            caspioKaiserStatus: hit.caspioKaiserStatus || row.caspioKaiserStatus,
          };
        });
        return changed ? next : prev;
      });
      setHasCheckedCaspio(true);

      const blocked = annotated.filter((row) => isIlsMifRowInCaspio(row));
      const eligible = annotated.filter((row) => !isIlsMifRowInCaspio(row));

      if (!eligible.length) {
        toast({
          variant: 'destructive',
          title: 'All selected members are already in Caspio',
          description:
            blocked.length === 1
              ? `${blocked[0].memberLastName}, ${blocked[0].memberFirstName} matched Kaiser Caspio — denial skipped.`
              : `${blocked.length} members matched Kaiser Caspio — none left to decline.`,
        });
        setDeclineComposerCaspioBlocked([]);
        return;
      }

      const members = eligible.map((row) => ({
        memberName: `${row.memberFirstName} ${row.memberLastName}`.trim(),
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
      }));
      const defaultSubject = buildIlsBulkOutOfCountyDeclineSubject(members.length);
      const defaultBody = buildIlsBulkOutOfCountyDeclineTextBody({ members });

      // If the prior subject/body still matches the original candidate count, rebuild for eligible set.
      const priorSubject = String(options.subject || '').trim();
      const priorBody = String(options.body || '').trim();
      const shouldRebuildDefaults =
        !options.isResend ||
        !priorSubject ||
        !priorBody ||
        blocked.length > 0 ||
        candidates.length !== eligible.length;

      setViewedDeclineEmail(null);
      setViewedNorthernBatch(null);
      setDeclineComposerIsResend(options.isResend);
      setDeclineComposerShowEditor(false);
      setDeclineComposerRows(eligible);
      setDeclineComposerCaspioBlocked(blocked);
      setDeclineComposerSubject(
        shouldRebuildDefaults
          ? defaultSubject
          : priorSubject || defaultSubject
      );
      setDeclineComposerBody(shouldRebuildDefaults ? defaultBody : priorBody || defaultBody);
      setDeclinePreviewApproved(false);
      setDeclineConfirmTyped('');
      setDeclineComposerOpen(true);

      if (blocked.length) {
        toast({
          title: `Excluded ${blocked.length} already in Caspio`,
          description: `Live Kaiser check flagged ${blocked.length} member(s). They are listed in the preview and left out of this denial email.`,
          className: 'bg-amber-100 text-amber-950 border-amber-200',
        });
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to verify Caspio before denial',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsCheckingDeclineCaspio(false);
    }
  };

  const openResendNorthernBatchComposer = (batch: NorthernDeclineBatchRecord) => {
    const toSend = (batch.members || []).map((member, index) =>
      stubMasterRowFromDeclinedIdentity({
        ...member,
        rowId: `resend_batch_${batch.id}_${index}`,
        sourceFileName: batch.runId || 'northern_resend',
      })
    );
    if (!toSend.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to resend',
        description: 'This bulk send has no stored members.',
      });
      return;
    }
    void prepareDeclineComposer(toSend, {
      isResend: true,
      subject: String(batch.subject || '').trim(),
      body: String(batch.emailBodyText || '').trim(),
    });
  };

  const openResendDeclinedMemberComposer = (row: DeclinedMemberRecord) => {
    const memberName = `${row.memberFirstName} ${row.memberLastName}`.trim();
    const rebuiltBody =
      row.emailBodyText ||
      buildIlsDecisionTextBody({
        choice: 'decline',
        memberName,
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
        customText: row.customText,
        declineReason: 'out_of_county',
      });
    const rebuiltSubject = row.emailSubject || buildIlsDecisionSubject(memberName, row.memberMrn);
    void prepareDeclineComposer(
      [
        stubMasterRowFromDeclinedIdentity({
          memberFirstName: row.memberFirstName,
          memberLastName: row.memberLastName,
          memberMrn: row.memberMrn,
          memberCounty: row.memberCounty,
          memberMediCalNum: row.memberMediCalNum,
          sourceFileName: row.sourceFileName,
          rowId: `resend_${row.id}`,
        }),
      ],
      {
        isResend: true,
        subject: rebuiltSubject,
        body: rebuiltBody,
      }
    );
  };

  const openResendSelectedDeclinedMembersComposer = () => {
    const selectedRows = declinedMembers.filter((row) => selectedDeclinedMemberIds[row.id]);
    if (!selectedRows.length) {
      toast({
        title: 'No declined members selected',
        description: 'Check one or more Declined members, then Bulk Email Denial.',
      });
      return;
    }
    const toSend = selectedRows.map((row, index) =>
      stubMasterRowFromDeclinedIdentity({
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
        memberMediCalNum: row.memberMediCalNum,
        sourceFileName: row.sourceFileName,
        rowId: `resend_selected_${row.id}_${index}`,
      })
    );
    const sharedBodies = Array.from(
      new Set(selectedRows.map((row) => String(row.emailBodyText || '').trim()).filter(Boolean))
    );
    const sharedSubjects = Array.from(
      new Set(selectedRows.map((row) => String(row.emailSubject || '').trim()).filter(Boolean))
    );
    void prepareDeclineComposer(toSend, {
      isResend: true,
      subject:
        sharedSubjects.length === 1
          ? sharedSubjects[0]
          : buildIlsBulkOutOfCountyDeclineSubject(toSend.length),
      body:
        sharedBodies.length === 1
          ? sharedBodies[0]
          : buildIlsBulkOutOfCountyDeclineTextBody({
              members: toSend.map((row) => ({
                memberName: `${row.memberFirstName} ${row.memberLastName}`.trim(),
                memberMrn: row.memberMrn,
                memberCounty: row.memberCounty,
              })),
            }),
    });
  };

  const bulkSendNorthernDeclines = async () => {
    const toSend = declineComposerRows;
    if (!toSend.length) {
      toast({
        variant: 'destructive',
        title: 'No northern members to decline',
        description: 'Only Northern California members not already in Caspio (and not previously declined) are eligible.',
      });
      return;
    }
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    if (!declinePreviewApproved) {
      toast({
        variant: 'destructive',
        title: 'Approve the preview',
        description: 'Check the required box to confirm you reviewed the email before sending.',
      });
      return;
    }
    const subject = String(declineComposerSubject || '').trim();
    const emailBodyText = String(declineComposerBody || '').trim();
    if (!subject || !emailBodyText) {
      toast({
        variant: 'destructive',
        title: 'Message incomplete',
        description: 'Subject and email body are required before sending.',
      });
      return;
    }
    if (toSend.length >= NORTHERN_DECLINE_CONFIRM_THRESHOLD) {
      if (String(declineConfirmTyped || '').trim() !== String(toSend.length)) {
        toast({
          variant: 'destructive',
          title: 'Confirm the send count',
          description: `Type ${toSend.length} in the confirmation box before sending one decline email covering ${toSend.length} members.`,
        });
        return;
      }
    }

    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    setIsSendingDeclines(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/ils-service-delivery-decision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          sourceType: 'mif_consolidator_bulk',
          sourceFileName: activeRunId || toSend[0]?.sourceFileName || '',
          choice: 'decline',
          declineReason: 'out_of_county',
          emailSubject: subject,
          emailBodyText,
          idempotencyKey,
          members: toSend.map((row) => ({
            rowId: row.rowId,
            memberName: `${row.memberFirstName} ${row.memberLastName}`.trim(),
            memberFirstName: row.memberFirstName,
            memberLastName: row.memberLastName,
            memberMrn: row.memberMrn,
            memberCounty: row.memberCounty,
            memberClientId: row.clientId2 || row.caspioMatchedClientId2 || '',
            sourceFileName: row.sourceFileName,
          })),
        }),
      });
      const body = await response.json().catch(() => ({} as any));
      if (!response.ok || !body?.success) {
        throw new Error(body?.error || `HTTP ${response.status}`);
      }

      const sharedSubject = String(body?.log?.subject || subject);
      const sharedBody = String(body?.log?.message || emailBodyText);

      if (firestore) {
        const CHUNK = ILS_MIF_FIRESTORE_DECLINE_BATCH_SIZE;
        for (let i = 0; i < toSend.length; i += CHUNK) {
          const chunk = toSend.slice(i, i + CHUNK);
          const batch = writeBatch(firestore);
          chunk.forEach((row) => {
            const key = buildIlsMifDedupeKey(row).replace(/[\/#?[\]]/g, '_').slice(0, 700);
            const memberName = `${row.memberFirstName} ${row.memberLastName}`.trim();
            const skeletonApplicationId = String(row.skeletonApplicationId || '').trim();
            batch.set(
              doc(firestore, ILS_MIF_DECLINED_COLLECTION, key || row.rowId),
              {
                rowId: row.rowId,
                dedupeKey: key,
                sourceFileName: row.sourceFileName || '',
                memberName,
                memberFirstName: row.memberFirstName || '',
                memberLastName: row.memberLastName || '',
                memberMrn: row.memberMrn || '',
                memberMediCalNum: row.memberMediCalNum || '',
                memberDob: row.memberDob || '',
                memberCounty: row.memberCounty || '',
                clientId2: row.clientId2 || '',
                caspioMatchedClientId2: row.caspioMatchedClientId2 || '',
                caspioExists: Boolean(row.caspioExists),
                mergeStatus: row.mergeStatus || 'unique',
                declinedAtIso: new Date().toISOString(),
                declinedAtServer: serverTimestamp(),
                emailSubject: sharedSubject,
                emailBodyText: sharedBody,
                customText: '',
                declineReason: 'out_of_county',
                sourceType: 'mif_consolidator_bulk',
                bulkDecline: true,
                bulkMemberCount: toSend.length,
                actedByEmail: user.email || '',
                actedByUid: user.uid || '',
                to: [...ILS_DECISION_TO],
                cc: [...ILS_DECISION_CC],
                ...(skeletonApplicationId ? { skeletonApplicationId } : {}),
              },
              { merge: true }
            );
          });
          await commitWriteBatchThrottled(firestore, batch);
        }

        const sentAtIso = new Date().toISOString();
        try {
          await addDoc(collection(firestore, ILS_MIF_NORTHERN_DECLINE_BATCHES_COLLECTION), {
            sentAtIso,
            sentAtServer: serverTimestamp(),
            subject: sharedSubject,
            emailSubject: sharedSubject,
            emailBodyText: sharedBody,
            customText: '',
            memberCount: toSend.length,
            members: toSend.map((row) => ({
              memberFirstName: row.memberFirstName,
              memberLastName: row.memberLastName,
              memberMrn: row.memberMrn,
              memberCounty: row.memberCounty,
              memberMediCalNum: row.memberMediCalNum || '',
              dedupeKey: buildIlsMifDedupeKey(row),
            })),
            actedByEmail: user.email || '',
            actedByUid: user.uid || '',
            to: [...ILS_DECISION_TO],
            cc: [...ILS_DECISION_CC],
            runId: activeRunId || '',
            apiLogId: String(body?.log?.id || ''),
            resend: declineComposerIsResend,
          });
        } catch (batchLogError) {
          console.warn('Northern decline batch log write failed (deploy firestore rules if needed):', batchLogError);
        }
      }

      await loadRunsAndDeclined();
      const wasResend = declineComposerIsResend;
      if (!wasResend) {
        setFilter('northern');
        setNorthernOnly(true);
      }
      setDeclineComposerOpen(false);
      setDeclineComposerRows([]);
      setDeclineComposerSubject('');
      setDeclineComposerBody('');
      setDeclineComposerIsResend(false);
      setDeclineComposerShowEditor(false);
      setDeclineComposerCaspioBlocked([]);
      setDeclinePreviewApproved(false);
      setDeclineConfirmTyped('');
      if (wasResend) {
        setSelectedDeclinedMemberIds({});
      }
      await writeIlsMifAudit(
        wasResend ? 'northern_decline_resend' : 'northern_decline_bulk',
        wasResend
          ? `Resent northern decline email covering ${toSend.length} member(s)`
          : `Sent 1 northern decline email covering ${toSend.length} member(s)`,
        { sent: 1, failed: 0, count: toSend.length, bulk: true, resend: wasResend }
      );
      toast({
        title: wasResend ? 'Northern decline email resent' : 'Northern decline email sent',
        description: wasResend
          ? `Re-emailed ${toSend.length} member(s) to ${ILS_DECISION_TO[0]} (CC ${ILS_DECISION_CC[0]}).`
          : `Logged and emailed ${toSend.length} member(s) to ${ILS_DECISION_TO[0]} (CC ${ILS_DECISION_CC[0]}). They stay on Northern / monthly MIF lists as Denied service with the denial date.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Unable to send northern decline email',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setIsSendingDeclines(false);
    }
  };

  const openDeclinedEmailViewer = (row: DeclinedMemberRecord) => {
    const memberName = `${row.memberFirstName} ${row.memberLastName}`.trim();
    const rebuiltBody =
      row.emailBodyText ||
      buildIlsDecisionTextBody({
        choice: 'decline',
        memberName,
        memberMrn: row.memberMrn,
        memberCounty: row.memberCounty,
        customText: row.customText,
        declineReason: 'out_of_county',
      });
    const rebuiltSubject = row.emailSubject || buildIlsDecisionSubject(memberName, row.memberMrn);
    setViewedDeclineEmail({
      ...row,
      emailSubject: rebuiltSubject,
      emailBodyText: rebuiltBody,
    });
  };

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

  const downloadMasterAsCsMif = async (mode: 'all' | 'new' | 'filtered' = 'all') => {
    const exportRows =
      mode === 'filtered'
        ? visibleRows
        : mode === 'new'
          ? rows.filter((row) =>
              isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))
            )
          : rows;
    if (!exportRows.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to download',
        description:
          mode === 'new'
            ? 'No not-in-Caspio members to export.'
            : 'Upload or load a master list first.',
      });
      return;
    }
    setIsDownloading(true);
    try {
      let sheetsForDownload = companionSheets;
      if (!sheetsForDownload.length && firestore) {
        try {
          const companionSnap = await getDocs(collection(firestore, ILS_MIF_COMPANION_SHEETS_COLLECTION));
          const loadedCompanions: IlsMifCompanionSheet[] = [];
          companionSnap.forEach((docSnap) => {
            const parsed = parseIlsMifCompanionSheetsFromFirestore([docSnap.data()]);
            if (parsed[0]) loadedCompanions.push(parsed[0]);
          });
          if (loadedCompanions.length) {
            sheetsForDownload = loadedCompanions;
            setCompanionSheets(loadedCompanions);
          }
        } catch {
          // Keep download working even if companion-sheet fetch fails.
        }
      }
      const stamp = masterListCreatedAtIso
        ? masterListCreatedAtIso.slice(0, 10).replace(/-/g, '')
        : new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const suffix =
        mode === 'new' ? 'NotInCaspio' : mode === 'filtered' ? 'Filtered' : 'Master';
      const fileName = await downloadIlsMifMasterAsCsMifWorkbook(
        exportRows,
        `ILS_CS_MIF_${suffix}_${stamp}.xlsx`,
        sheetsForDownload
      );
      const companionLabel = companionSheetNamesLabel(sheetsForDownload);
      await writeIlsMifAudit('export_download', `Downloaded ${suffix} CS_MIF (${exportRows.length})`, {
        mode,
        count: exportRows.length,
        fileName,
        companionSheetNames: companionLabel,
        companionSheetCount: sheetsForDownload.length,
      });
      toast({
        title: 'CS_MIF downloaded',
        description:
          `Saved ${exportRows.length} member(s) as ${fileName} using the original ILS MIF column layout` +
          (companionLabel ? ` · included sheet(s): ${companionLabel}` : '') +
          '.',
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Download failed',
        description: String(error?.message || 'Could not build the CS_MIF workbook.'),
      });
    } finally {
      setIsDownloading(false);
    }
  };

  const downloadServiceDeliveryPdfForMembers = async (targetRows: IlsMifMasterRow[]) => {
    const eligible = targetRows
      .map((row) => forDisplay(row))
      .filter(isServiceDeliveryEligibleRow);
    if (!eligible.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to download',
        description: 'Select one or more complete master-list members (not batch duplicates or incomplete rows).',
      });
      return;
    }
    setIsDownloadingServiceDeliveryPdf(true);
    try {
      const extraFileNames = Array.from(
        new Set([
          ...sourceFiles,
          ...(Array.isArray(latestConsolidationRun?.sourceFiles) ? latestConsolidationRun.sourceFiles : []),
        ])
      );
      const downloaded: string[] = [];
      for (let index = 0; index < eligible.length; index += 1) {
        const row = eligible[index];
        const fileName = await downloadMifServiceDeliveryPdfToBrowser({
          identity: masterRowToMifServiceDeliveryIdentity(row),
          extraFileNames: [row.sourceFileName, ...extraFileNames],
        });
        downloaded.push(fileName);
        if (index < eligible.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
      }
      await writeIlsMifAudit(
        'export_download',
        `Downloaded Service Request Form for ${eligible.length} member(s)`,
        {
          mode: 'service_delivery_pdf',
          count: eligible.length,
          fileNames: downloaded.slice(0, 5),
        }
      );
      toast({
        title: 'Service Delivery Form downloaded',
        description:
          eligible.length === 1
            ? `Saved ${downloaded[0]} (from this member’s MIF).`
            : `Saved ${eligible.length} PDF(s). If your browser blocked some downloads, select fewer members at a time.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'PDF download failed',
        description: String(error?.message || 'Could not generate the Service Delivery Form PDF.'),
      });
    } finally {
      setIsDownloadingServiceDeliveryPdf(false);
    }
  };

  const resolveMasterRowForDeclined = (declined: DeclinedMemberRecord): IlsMifMasterRow | undefined => {
    const masterByKey = new Map<string, IlsMifMasterRow>();
    rows.forEach((row) => {
      collectPossibleDeclinedDocIds({
        clientId2: row.clientId2 || row.caspioMatchedClientId2,
        memberMrn: row.memberMrn,
        memberMediCalNum: row.memberMediCalNum,
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberDob: row.memberDob,
      }).forEach((key) => masterByKey.set(key, row));
      const rawKey = memberKey(row);
      if (rawKey) masterByKey.set(rawKey, row);
    });
    return (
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
      )
    );
  };

  const downloadServiceDeliveryPdfForDeclinedMembers = async (targets: DeclinedMemberRecord[]) => {
    if (!targets.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to download',
        description: 'Select one or more declined members first.',
      });
      return;
    }
    setIsDownloadingServiceDeliveryPdf(true);
    try {
      const extraFileNames = Array.from(
        new Set([
          ...sourceFiles,
          ...(Array.isArray(latestConsolidationRun?.sourceFiles) ? latestConsolidationRun.sourceFiles : []),
        ])
      );
      const downloaded: string[] = [];
      for (let index = 0; index < targets.length; index += 1) {
        const declined = targets[index];
        const master = resolveMasterRowForDeclined(declined);
        const identity = master
          ? masterRowToMifServiceDeliveryIdentity(master)
          : {
              memberFirstName: declined.memberFirstName,
              memberLastName: declined.memberLastName,
              memberMrn: declined.memberMrn,
              memberMediCalNum: declined.memberMediCalNum,
              memberDob: declined.memberDob,
              memberCounty: declined.memberCounty,
              sourceFileName: declined.sourceFileName,
              sourceType: 'spreadsheet',
              eligibilityCheckStatus: 'Declined',
              mifMasterExists: Boolean(master),
            };
        const fileName = await downloadMifServiceDeliveryPdfToBrowser({
          identity,
          extraFileNames: [declined.sourceFileName, master?.sourceFileName, ...extraFileNames],
        });
        downloaded.push(fileName);
        if (index < targets.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
      }
      await writeIlsMifAudit(
        'export_download',
        `Downloaded Service Request Form for ${targets.length} declined member(s)`,
        {
          mode: 'service_delivery_pdf_declined',
          count: targets.length,
          fileNames: downloaded.slice(0, 5),
        }
      );
      toast({
        title: 'Service Request Form downloaded',
        description:
          targets.length === 1
            ? `Saved ${downloaded[0]} for file.`
            : `Saved ${targets.length} PDF(s). If your browser blocked some downloads, select fewer at a time.`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'PDF download failed',
        description: String(error?.message || 'Could not generate the Service Request Form PDF.'),
      });
    } finally {
      setIsDownloadingServiceDeliveryPdf(false);
    }
  };

  const downloadServiceDeliveryForSingleCaspioMember = async () => {
    const firstName = String(singleCaspioSdFirstName || '').trim();
    const lastName = String(singleCaspioSdLastName || '').trim();
    if (!firstName && !lastName) {
      toast({
        variant: 'destructive',
        title: 'Enter a name',
        description: 'Enter at least a first or last name to find the Caspio member.',
      });
      return;
    }
    setIsDownloadingSingleCaspioSd(true);
    try {
      const response = await fetch('/api/kaiser-members');
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(String(payload?.error || 'Could not load Caspio members cache.'));
      }
      const members = Array.isArray(payload?.members) ? payload.members : [];
      const firstLower = firstName.toLowerCase();
      const lastLower = lastName.toLowerCase();
      const matches = members.filter((member: any) => {
        const f = String(member?.memberFirstName || '').trim().toLowerCase();
        const l = String(member?.memberLastName || '').trim().toLowerCase();
        if (firstLower && f !== firstLower) return false;
        if (lastLower && l !== lastLower) return false;
        return Boolean(f || l);
      });
      if (!matches.length) {
        toast({
          variant: 'destructive',
          title: 'Member not found in Caspio cache',
          description: `No Kaiser member matched${firstName ? ` first name "${firstName}"` : ''}${lastName ? ` last name "${lastName}"` : ''}. Try Sync from Caspio on Kaiser tracker, or use the MIF master row PDF if they are on the list.`,
        });
        return;
      }
      if (matches.length > 1) {
        toast({
          variant: 'destructive',
          title: 'Multiple Caspio matches',
          description: `${matches.length} members matched. Add more of the name (first and last) to narrow to one person.`,
        });
        return;
      }
      const fileName = await downloadMifServiceDeliveryPdfToBrowser({
        identity: caspioCachedMemberToMifServiceDeliveryIdentity(matches[0]),
        extraFileNames: ['Caspio member record'],
      });
      await writeIlsMifAudit(
        'export_download',
        `Downloaded Service Request Form for Caspio member ${firstName} ${lastName}`.trim(),
        { mode: 'service_delivery_pdf_caspio_single', fileName }
      );
      toast({
        title: 'Service Request Form downloaded',
        description: `Saved ${fileName} for ${[firstName, lastName].filter(Boolean).join(' ')}`,
        className: 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'PDF download failed',
        description: String(error?.message || 'Could not generate the Service Request Form PDF.'),
      });
    } finally {
      setIsDownloadingSingleCaspioSd(false);
    }
  };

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
