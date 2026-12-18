// All plain useState state for the ILS MIF consolidator page, in one place.
// Handler hooks receive this object (see ConsolidatorState) instead of dozens of individual setters.
import { useState } from 'react';
import { IlsMifMasterRow, type IlsMifCompanionSheet, IlsMifUploadedFileRecord, type IlsMifUploadParsePreview, IlsMifMemberIdentitySummary, type IlsMifMemberDiffSummary } from '@/lib/ils-mif-parse';
import { FilterMode, ConsolidationRunSummary, DeclinedMemberRecord, NorthernDeclineBatchRecord } from './consolidator-types';

export function useConsolidatorState() {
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
  const [singleCaspioSdFirstName, setSingleCaspioSdFirstName] = useState('');
  const [singleCaspioSdLastName, setSingleCaspioSdLastName] = useState('');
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

  return {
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
    setIsParsing,
    isMatching,
    setIsMatching,
    isSaving,
    setIsSaving,
    isLoadingSaved,
    setIsLoadingSaved,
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
    setLastUploadParsePreview,
    spreadsheetDuplicateLines,
    setSpreadsheetDuplicateLines,
    selectedDeclinedMemberIds,
    setSelectedDeclinedMemberIds,
    declinedCaspioStatusById,
    setDeclinedCaspioStatusById,
    isRefreshingDeclinedCaspio,
    setIsRefreshingDeclinedCaspio,
    expandedUploadId,
    setExpandedUploadId,
    uploadMembersById,
    setUploadMembersById,
    loadingUploadMembersId,
    setLoadingUploadMembersId,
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
  };
}

export type ConsolidatorState = ReturnType<typeof useConsolidatorState>;
