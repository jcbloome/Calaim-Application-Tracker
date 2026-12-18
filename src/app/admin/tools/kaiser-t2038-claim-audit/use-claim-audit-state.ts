// All plain useState state for this page, in one place.
// Handler hooks receive this object (see ClaimAuditState) instead of dozens of individual setters.
import { useState } from 'react';
import { type KaiserT2038ClaimAuditRow, type KaiserT2038ClaimAuditRunMode, type ClaimAuditActivityEntry, type ClaimPushedLogEntry } from '@/lib/kaiser-t2038-claim-audit';
import { type Summary, type CoverageFilter, type AuthFilter, type StatusFilter, EMPTY_NOTES_MODAL, todayIsoDate } from './claim-audit-helpers';
import { type ClaimSubmitTarget } from './ClaimableClaimSubmitModal';

import type { UnsubmittedSdsRow, ValueCardFocus, Cms1500SampleRow } from './claim-audit-helpers';

export function useClaimAuditState() {
const [rows, setRows] = useState<KaiserT2038ClaimAuditRow[]>([]);
const [summary, setSummary] = useState<Summary | null>(null);
const [fetchedAt, setFetchedAt] = useState('');
const [snapshotAt, setSnapshotAt] = useState('');
const [firestoreStoredAt, setFirestoreStoredAt] = useState('');
const [lastCaspioRefreshAt, setLastCaspioRefreshAt] = useState('');
const [runMode, setRunMode] = useState<KaiserT2038ClaimAuditRunMode | ''>('');
const [runId, setRunId] = useState('');
const [hasSavedRun, setHasSavedRun] = useState(false);
const [refreshingMemberId, setRefreshingMemberId] = useState('');
const [claimStats, setClaimStats] = useState<{
    live: number;
    cached: number;
    targeted: number;
    newClaims: number;
    total: number;
    clients: number;
  }>({
    live: 0,
    cached: 0,
    targeted: 0,
    newClaims: 0,
    total: 0,
    clients: 0,
  });
const [memberStats, setMemberStats] = useState<{ cursor: number | null; cache: number } | null>(null);
const [isLoading, setIsLoading] = useState(false);
const [loadingMode, setLoadingMode] = useState<KaiserT2038ClaimAuditRunMode | ''>('');
const [error, setError] = useState('');
const [query, setQuery] = useState('');
const [lastNameFilter, setLastNameFilter] = useState('');
const [mrnFilter, setMrnFilter] = useState('');
const [coverageFilter, setCoverageFilter] = useState<CoverageFilter>('incomplete');
const [authFilter, setAuthFilter] = useState<AuthFilter>('all');
const [statusFilter, setStatusFilter] = useState<StatusFilter>('Authorized');
const [expandedId, setExpandedId] = useState('');
const [summaryGapsOpen, setSummaryGapsOpen] = useState(false);
const [summaryNoClaimsOpen, setSummaryNoClaimsOpen] = useState(false);
const [summaryClaimableOpen, setSummaryClaimableOpen] = useState(false);
const [summaryNoWorkOpen, setSummaryNoWorkOpen] = useState(false);
const [summaryNextClaimOpen, setSummaryNextClaimOpen] = useState(false);
const [summaryUnsubmittedOpen, setSummaryUnsubmittedOpen] = useState(false);
const [summaryDuplicateMonthsOpen, setSummaryDuplicateMonthsOpen] = useState(false);
const [summaryExAuthOpen, setSummaryExAuthOpen] = useState(false);
const [savingKey, setSavingKey] = useState('');
const [memberNotesModal, setMemberNotesModal] = useState(EMPTY_NOTES_MODAL);
const [claimSubmitOpen, setClaimSubmitOpen] = useState(false);
const [claimSubmitTargets, setClaimSubmitTargets] = useState<ClaimSubmitTarget[]>([]);
const [activityOpenId, setActivityOpenId] = useState('');
const [activityByClient, setActivityByClient] = useState<Record<string, ClaimAuditActivityEntry[]>>({});
const [activityLoadingId, setActivityLoadingId] = useState('');
const [pushedLog, setPushedLog] = useState<ClaimPushedLogEntry[]>([]);
const [pushedLogLoading, setPushedLogLoading] = useState(false);
const [pushedLogOpen, setPushedLogOpen] = useState(false);
const [selectedPushedLogIds, setSelectedPushedLogIds] = useState<Set<string>>(new Set());
const [isBuildingEdi, setIsBuildingEdi] = useState(false);
const [unsubmittedSdsRows, setUnsubmittedSdsRows] = useState<UnsubmittedSdsRow[]>([]);
const [unsubmittedSdsOpen, setUnsubmittedSdsOpen] = useState(false);
const [unsubmittedSdsLoading, setUnsubmittedSdsLoading] = useState(false);
const [selectedUnsubmittedPkIds, setSelectedUnsubmittedPkIds] = useState<Set<string>>(new Set());
const [sdsResubmitRows, setSdsResubmitRows] = useState<UnsubmittedSdsRow[]>([]);
const [selectedSdsResubmitPkIds, setSelectedSdsResubmitPkIds] = useState<Set<string>>(new Set());
const [isReopeningSds, setIsReopeningSds] = useState(false);
const [, setSdsSubmitDate] = useState(todayIsoDate);
const [isMarkingSdsSubmitted, setIsMarkingSdsSubmitted] = useState(false);
/** PK ids from the last SDS EDI batch download — Step 3 marks this whole batch in Caspio. */
  const [lastSdsBatchPkIds, setLastSdsBatchPkIds] = useState<string[]>([]);
const [lastSdsBatchFileLogId, setLastSdsBatchFileLogId] = useState('');
const [valueCardFocus, setValueCardFocus] = useState<ValueCardFocus>('');
const [cms1500Samples, setCms1500Samples] = useState<Cms1500SampleRow[]>([]);
const [cms1500SampleId, setCms1500SampleId] = useState('');
const [cms1500SampleLoading, setCms1500SampleLoading] = useState(false);
const [cms1500SampleError, setCms1500SampleError] = useState('');
const [cms1500SampleOpen, setCms1500SampleOpen] = useState(false);
const [ediFileLogRefresh, setEdiFileLogRefresh] = useState(0);

  return {
    rows,
    setRows,
    summary,
    setSummary,
    fetchedAt,
    setFetchedAt,
    snapshotAt,
    setSnapshotAt,
    firestoreStoredAt,
    setFirestoreStoredAt,
    lastCaspioRefreshAt,
    setLastCaspioRefreshAt,
    runMode,
    setRunMode,
    runId,
    setRunId,
    hasSavedRun,
    setHasSavedRun,
    refreshingMemberId,
    setRefreshingMemberId,
    claimStats,
    setClaimStats,
    memberStats,
    setMemberStats,
    isLoading,
    setIsLoading,
    loadingMode,
    setLoadingMode,
    error,
    setError,
    query,
    setQuery,
    lastNameFilter,
    setLastNameFilter,
    mrnFilter,
    setMrnFilter,
    coverageFilter,
    setCoverageFilter,
    authFilter,
    setAuthFilter,
    statusFilter,
    setStatusFilter,
    expandedId,
    setExpandedId,
    summaryGapsOpen,
    setSummaryGapsOpen,
    summaryNoClaimsOpen,
    setSummaryNoClaimsOpen,
    summaryClaimableOpen,
    setSummaryClaimableOpen,
    summaryNoWorkOpen,
    setSummaryNoWorkOpen,
    summaryNextClaimOpen,
    setSummaryNextClaimOpen,
    summaryUnsubmittedOpen,
    setSummaryUnsubmittedOpen,
    summaryDuplicateMonthsOpen,
    setSummaryDuplicateMonthsOpen,
    summaryExAuthOpen,
    setSummaryExAuthOpen,
    savingKey,
    setSavingKey,
    memberNotesModal,
    setMemberNotesModal,
    claimSubmitOpen,
    setClaimSubmitOpen,
    claimSubmitTargets,
    setClaimSubmitTargets,
    activityOpenId,
    setActivityOpenId,
    activityByClient,
    setActivityByClient,
    activityLoadingId,
    setActivityLoadingId,
    pushedLog,
    setPushedLog,
    pushedLogLoading,
    setPushedLogLoading,
    pushedLogOpen,
    setPushedLogOpen,
    selectedPushedLogIds,
    setSelectedPushedLogIds,
    isBuildingEdi,
    setIsBuildingEdi,
    unsubmittedSdsRows,
    setUnsubmittedSdsRows,
    unsubmittedSdsOpen,
    setUnsubmittedSdsOpen,
    unsubmittedSdsLoading,
    setUnsubmittedSdsLoading,
    selectedUnsubmittedPkIds,
    setSelectedUnsubmittedPkIds,
    sdsResubmitRows,
    setSdsResubmitRows,
    selectedSdsResubmitPkIds,
    setSelectedSdsResubmitPkIds,
    isReopeningSds,
    setIsReopeningSds,
    setSdsSubmitDate,
    isMarkingSdsSubmitted,
    setIsMarkingSdsSubmitted,
    lastSdsBatchPkIds,
    setLastSdsBatchPkIds,
    lastSdsBatchFileLogId,
    setLastSdsBatchFileLogId,
    valueCardFocus,
    setValueCardFocus,
    cms1500Samples,
    setCms1500Samples,
    cms1500SampleId,
    setCms1500SampleId,
    cms1500SampleLoading,
    setCms1500SampleLoading,
    cms1500SampleError,
    setCms1500SampleError,
    cms1500SampleOpen,
    setCms1500SampleOpen,
    ediFileLogRefresh,
    setEdiFileLogRefresh,
  };
}

export type ClaimAuditState = ReturnType<typeof useClaimAuditState>;
