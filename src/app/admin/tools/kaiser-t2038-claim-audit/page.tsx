'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  DEFAULT_CLAIMABLE_OVERRIDE_REASON,
  DEFAULT_CLAIMABLE_REASON,
  DEFAULT_JUSTIFY_REASON,
  DEFAULT_NO_WORK_REASON,
  DEFAULT_NOTES_CLAIMABLE_REASON,
  enrichKaiserT2038FutureClaimFields,
  formatMonthLabel,
  isClaimableStaffOverride,
  isClaimAuditActiveCalaimStatus,
  isClaimAuditSubmitCalaimStatus,
  isNoWorkJustification,
  isPushedAwaitingClaimStatusMonth,
  isUnpushedClaimableMonth,
  recomputeKaiserT2038FutureClaimFields,
  summarizeKaiserT2038ClaimAudit,
  T2038_CLAIM_AUDIT_RATE_USD,
  type ClaimAuditActivityEntry,
  type ClaimPushedLogEntry,
  type KaiserT2038ClaimAuditRow,
  type KaiserT2038ClaimAuditRunMode,
  type MonthDisposition,
} from '@/lib/kaiser-t2038-claim-audit';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Loader2,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { KaiserSdsCms1500Sample } from '@/components/admin/KaiserSdsCms1500Sample';
import { KaiserSdsEdiFileLogCard } from '@/components/admin/KaiserSdsEdiFileLogCard';
import type { Cms1500SampleFields } from '@/lib/kaiser-sds-cms1500';
import { MemberNotesModal } from '@/app/admin/kaiser-tracker/components/MemberNotesModal';
import type { KaiserMember } from '@/app/admin/kaiser-tracker/components/shared';
import { KaiserMrnMcoMismatchCard } from './KaiserMrnMcoMismatchCard';
import {
  ClaimableClaimSubmitModal,
  type ClaimPushResult,
  type ClaimSubmitTarget,
} from './ClaimableClaimSubmitModal';
import { dateOfServiceForClaimMonth } from '@/lib/kaiser-t2038-connections-claim-submit';

type CoverageFilter =
  | 'all'
  | 'incomplete'
  | 'gaps_only'
  | 'no_claims_yet'
  | 'claimable'
  | 'unsubmitted'
  | 'no_work'
  | 'next_claim_due'
  | 'complete';
type AuthFilter = 'all' | 'open' | 'ended' | 'missing_dates';
/** `all` | `Authorized` | exact CalAIM_Status label from data (e.g. Member Died). */
type StatusFilter = 'all' | 'Authorized' | string;

const normalizeStatus = (value: unknown) =>
  clean(value)
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

const COMMON_CALAIM_STATUSES = [
  'Authorized',
  'H2022',
  'Authorized On Hold',
  'Authorization Ended',
  'Member Died',
  'Not Interested',
  'Non_Active',
  'Non-Active',
  'Inactive',
] as const;

type Summary = {
  total: number;
  openAuth: number;
  authEnded: number;
  missingDates: number;
  noClaimsYet: number;
  incomplete: number;
  complete: number;
  openMissingMonths: number;
  claimableMonths?: number;
  noWorkMonths?: number;
  h2022UnsubmittedClaims?: number;
  h2022MemberCount?: number;
  claimableAmountUsd?: number;
  noWorkAmountUsd?: number;
  h2022UnsubmittedAmountUsd?: number;
  unsubmittedClaims?: number;
  unsubmittedAmountUsd?: number;
  unsubmittedMemberCount?: number;
  rateUsd?: number;
};

const formatUsd = (amount: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);

const clean = (value: unknown) => String(value || '').trim();

function csvEscape(value: unknown): string {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Trigger a browser file download (append to DOM — detached anchors often do nothing). */
function downloadBlobFile(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [
    headers.map(csvEscape).join(','),
    ...rows.map((row) => row.map(csvEscape).join(',')),
  ];
  const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
  downloadBlobFile(filename, blob);
}

const FILTER_EXPORT_HEADERS = [
  'Member Name',
  'First Name',
  'Last Name',
  'Client_ID2',
  'DOB',
  'MRN',
  'CalAIM_Status',
  'Kaiser_Status',
  'Auth Start',
  'Auth End',
  'Date_of_Service',
  'Month',
  'Claim_Status',
  'Queue / Filter',
  'Notes',
];

const lastClaimDateFor = (row: KaiserT2038ClaimAuditRow) => {
  if (row.lastClaimDate) return row.lastClaimDate;
  let best: { iso: string; display: string } | null = null;
  for (const claim of row.submittedClaims || []) {
    if (claim.submitted === false) continue;
    if (!claim.dateOfServiceIso) continue;
    if (!best || claim.dateOfServiceIso > best.iso) {
      best = { iso: claim.dateOfServiceIso, display: claim.dateOfService };
    }
  }
  return best?.display || '';
};

const STATUS_BLUE = 'bg-blue-50 text-blue-800 border-blue-300';

const statusLine = (calaimStatus: string, kaiserStatus: string) => (
  <>
    CalAIM <span className="font-medium text-blue-700">{calaimStatus || '—'}</span>
    {' · '}
    Kaiser <span className="font-medium text-blue-700">{kaiserStatus || '—'}</span>
  </>
);

const windowBadge = (row: KaiserT2038ClaimAuditRow) => {
  if (row.window === 'missing_dates') return { label: 'Missing auth dates', className: 'bg-slate-100 text-slate-800' };
  if (row.window === 'not_started') return { label: 'Not started', className: 'bg-blue-100 text-blue-900' };
  if (row.window === 'ending_soon') return { label: 'Ending soon', className: 'bg-amber-100 text-amber-950' };
  if (row.window === 'expired') return { label: 'Auth ended', className: 'bg-rose-100 text-rose-900' };
  return { label: 'Open auth', className: 'bg-emerald-100 text-emerald-900' };
};

/** CalAIM_Status / Kaiser_Status badges — blue so they stand out from auth/gap chips. */
const calaimStatusBadge = (calaimStatus: string) => {
  const label = clean(calaimStatus) || '—';
  return { label, className: STATUS_BLUE };
};

const kaiserStatusBadge = (kaiserStatus: string) => {
  const label = clean(kaiserStatus) || '—';
  return { label: `Kaiser ${label}`, className: STATUS_BLUE };
};

const EMPTY_NOTES_MODAL = {
  isOpen: false,
  member: null as KaiserMember | null,
  notes: [] as any[],
  isLoadingNotes: false,
  lastSyncAt: '',
  existingNotesCount: 0,
  newNotesCount: 0,
  didSync: false,
};

function rowToKaiserMember(row: KaiserT2038ClaimAuditRow): KaiserMember {
  return {
    id: row.clientId2 || row.id,
    memberFirstName: row.memberFirstName || '',
    memberLastName: row.memberLastName || '',
    memberMrn: row.mrn || '',
    memberCounty: '',
    memberPhone: '',
    memberEmail: '',
    client_ID2: row.clientId2 || '',
    pathway: '',
    Kaiser_Status: row.kaiserStatus || '',
    CalAIM_Status: row.calaimStatus || '',
    Staff_Assigned: '',
    Next_Step_Due_Date: '',
    Kaiser_Next_Step_Date: '',
    workflow_step: '',
    workflow_notes: '',
    last_updated: '',
    created_at: '',
  } as KaiserMember;
}

export default function KaiserT2038ClaimAuditPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading Claim Audit / SDS…
        </div>
      }
    >
      <KaiserT2038ClaimAuditPageInner />
    </Suspense>
  );
}

function KaiserT2038ClaimAuditPageInner() {
  const auth = useAuth();
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const { toast } = useToast();
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const sdsFocusOpenedRef = useRef(false);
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
  const [summaryH2022UnsentOpen, setSummaryH2022UnsentOpen] = useState(false);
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
  type UnsubmittedSdsRow = {
    id: string;
    caspioClaimPkId: string;
    clientId2: string;
    memberName: string;
    monthKey: string;
    monthLabel: string;
    caspioDateOfService: string;
    claimStatus?: string;
    claimSubmitToMcp?: string;
    submittedAt?: string;
  };
  const [unsubmittedSdsRows, setUnsubmittedSdsRows] = useState<UnsubmittedSdsRow[]>([]);
  const [unsubmittedSdsOpen, setUnsubmittedSdsOpen] = useState(false);
  const [unsubmittedSdsLoading, setUnsubmittedSdsLoading] = useState(false);
  const [selectedUnsubmittedPkIds, setSelectedUnsubmittedPkIds] = useState<Set<string>>(new Set());
  const [sdsResubmitRows, setSdsResubmitRows] = useState<UnsubmittedSdsRow[]>([]);
  const [selectedSdsResubmitPkIds, setSelectedSdsResubmitPkIds] = useState<Set<string>>(new Set());
  const [isReopeningSds, setIsReopeningSds] = useState(false);
  const [sdsSubmitDate, setSdsSubmitDate] = useState(() => {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  });
  const [isMarkingSdsSubmitted, setIsMarkingSdsSubmitted] = useState(false);
  /** PK ids from the last SDS EDI batch download — one confirm covers the whole batch. */
  const [lastSdsBatchPkIds, setLastSdsBatchPkIds] = useState<string[]>([]);
  const [sdsBatchUploadConfirmed, setSdsBatchUploadConfirmed] = useState(false);
  type Cms1500SampleRow = {
    id: string;
    caspioClaimPkId: string;
    clientId2: string;
    memberName: string;
    monthKey: string;
    monthLabel: string;
    dateOfService: string;
    sample: Cms1500SampleFields;
  };
  const [cms1500Samples, setCms1500Samples] = useState<Cms1500SampleRow[]>([]);
  const [cms1500SampleId, setCms1500SampleId] = useState('');
  const [cms1500SampleLoading, setCms1500SampleLoading] = useState(false);
  const [cms1500SampleError, setCms1500SampleError] = useState('');
  const [cms1500SampleOpen, setCms1500SampleOpen] = useState(false);
  const [ediFileLogRefresh, setEdiFileLogRefresh] = useState(0);
  const getAdminToken = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in again.');
    return user.getIdToken();
  }, [auth]);

  const loadMemberActivity = useCallback(
    async (clientId2: string, opts?: { force?: boolean }) => {
      const key = clean(clientId2);
      if (!key) return;
      if (!opts?.force && activityByClient[key]) return;
      const user = auth.currentUser;
      if (!user) return;
      setActivityLoadingId(key);
      try {
        const idToken = await user.getIdToken();
        const response = await fetch(
          `/api/admin/kaiser-t2038-claim-audit/activity?clientId2=${encodeURIComponent(key)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        );
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        const entries = Array.isArray(body.entries) ? (body.entries as ClaimAuditActivityEntry[]) : [];
        setActivityByClient((prev) => ({ ...prev, [key]: entries }));
      } catch (err: unknown) {
        toast({
          title: 'Activity log failed',
          description: String((err as { message?: string })?.message || err),
          variant: 'destructive',
        });
      } finally {
        setActivityLoadingId('');
      }
    },
    [activityByClient, auth.currentUser, toast]
  );

  const toggleMemberActivity = useCallback(
    (clientId2: string) => {
      const key = clean(clientId2);
      if (!key) return;
      if (activityOpenId === key) {
        setActivityOpenId('');
        return;
      }
      setActivityOpenId(key);
      void loadMemberActivity(key);
    },
    [activityOpenId, loadMemberActivity]
  );

  const applyAuditResponse = useCallback((body: Record<string, unknown>) => {
    const rawRows = Array.isArray(body.rows) ? (body.rows as KaiserT2038ClaimAuditRow[]) : [];
    setRows(rawRows.map((row) => enrichKaiserT2038FutureClaimFields(row)));
    setSummary((body.summary as Summary) || null);
    setFetchedAt(String(body.fetchedAt || ''));
    const stored = String(body.firestoreStoredAt || body.snapshotAt || body.fetchedAt || '');
    setSnapshotAt(String(body.snapshotAt || stored));
    setFirestoreStoredAt(stored);
    setLastCaspioRefreshAt(String(body.lastCaspioRefreshAt || ''));
    setRunMode((String(body.mode || '') as KaiserT2038ClaimAuditRunMode) || '');
    setRunId(String(body.runId || ''));
    setHasSavedRun(Boolean(body.hasSavedRun));
    setClaimStats({
      live: Number(body.claimRowsLive || 0) || 0,
      cached: Number(body.claimRowsCached || 0) || 0,
      targeted: Number(body.claimRowsTargeted || 0) || 0,
      newClaims: Number(body.claimRowsNew || 0) || 0,
      total: Number(body.claimRowsFetched || 0) || 0,
      clients: Number(body.claimClientsIndexed || 0) || 0,
    });
    setMemberStats(
      body.membersFromCache !== undefined
        ? {
            cursor: body.membersFromCursor === null ? null : Number(body.membersFromCursor) || 0,
            cache: Number(body.membersFromCache) || 0,
          }
        : null
    );
  }, []);

  const load = useCallback(
    async (
      mode: KaiserT2038ClaimAuditRunMode,
      opts?: { silent?: boolean; forceCaspio?: boolean }
    ) => {
      const user = auth.currentUser;
      if (!user) {
        setError('Sign in required.');
        return false;
      }
      setIsLoading(true);
      setLoadingMode(mode);
      setError('');
      try {
        const idToken = await user.getIdToken();
        const params = new URLSearchParams({ mode });
        // Refresh from Caspio must re-scrape live rows — otherwise inventory blanks stay stale.
        if (opts?.forceCaspio || mode === 'full') params.set('forceCaspio', 'true');
        const response = await fetch(`/api/admin/kaiser-t2038-claim-audit?${params.toString()}`, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        applyAuditResponse(body);
        if (!opts?.silent) {
          if (mode === 'incremental') {
            toast({
              title: 'Refreshed from Caspio',
              description: `${Number(body.claimRowsNew || 0) || 0} new · ${
                Number(body.claimRowsTargeted || 0) || 0
              } targeted for no-claims members · gaps recalculated`,
            });
          } else if (mode === 'full') {
            toast({
              title: 'Live Caspio refresh saved',
              description: `${Number(body.claimRowsLive || body.claimRowsFetched || 0) || 0} live claim rows · blank Claim_Status recalculated`,
            });
          }
        }
        return Boolean(body.hasSavedRun);
      } catch (err: unknown) {
        setError(String((err as { message?: string })?.message || 'Could not load claim audit.'));
        return false;
      } finally {
        setIsLoading(false);
        setLoadingMode('');
      }
    },
    [auth, applyAuditResponse, toast]
  );

  const refreshMemberClaims = useCallback(
    async (row: KaiserT2038ClaimAuditRow) => {
      const user = auth.currentUser;
      if (!user) {
        setError('Sign in required.');
        return;
      }
      const params = new URLSearchParams({ mode: 'refresh_member' });
      if (row.clientId2) params.set('clientId2', row.clientId2);
      if (row.mrn) params.set('mrn', row.mrn);
      if (row.memberFirstName) params.set('first', row.memberFirstName);
      if (row.memberLastName) params.set('last', row.memberLastName);
      setRefreshingMemberId(row.id);
      setError('');
      try {
        const idToken = await user.getIdToken();
        const response = await fetch(`/api/admin/kaiser-t2038-claim-audit?${params.toString()}`, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        applyAuditResponse(body);
        const refreshed = body.refreshedRow as KaiserT2038ClaimAuditRow | null;
        toast({
          title: 'Member claims refreshed',
          description: refreshed?.noClaimsYet
            ? `${row.memberName || row.clientId2}: still no submitted claims in Caspio`
            : `${row.memberName || row.clientId2}: ${Number(body.claimRowsLive || 0) || 0} claim row(s) pulled`,
        });
      } catch (err: unknown) {
        toast({
          title: 'Refresh failed',
          description: String((err as { message?: string })?.message || 'Could not refresh member claims.'),
          variant: 'destructive',
        });
      } finally {
        setRefreshingMemberId('');
      }
    },
    [auth, applyAuditResponse, toast]
  );

  // Instant paint from Firestore; Caspio only when staff refresh globally or per-member.
  useEffect(() => {
    if (!isAdminLoading && isAdmin) void load('saved', { silent: true });
  }, [isAdmin, isAdminLoading, load]);

  const loadCms1500Samples = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setCms1500SampleLoading(true);
    setCms1500SampleError('');
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'cms1500_samples' }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const samples = (Array.isArray(body.samples) ? body.samples : []) as Cms1500SampleRow[];
      setCms1500Samples(samples);
      setCms1500SampleId((current) =>
        samples.some((row) => row.id === current) ? current : samples[0]?.id || ''
      );
    } catch (err: unknown) {
      setCms1500Samples([]);
      setCms1500SampleError(String((err as { message?: string })?.message || err));
    } finally {
      setCms1500SampleLoading(false);
    }
  }, [auth.currentUser]);

  useEffect(() => {
    if (!isAdminLoading && isAdmin && hasSavedRun) void loadCms1500Samples();
  }, [hasSavedRun, isAdmin, isAdminLoading, loadCms1500Samples]);

  const openMemberNotes = useCallback(
    async (row: KaiserT2038ClaimAuditRow) => {
      const clientId2 = String(row.clientId2 || '').trim();
      if (!clientId2) {
        toast({
          title: 'No Client_ID2',
          description: 'This row has no Client_ID2, so member notes cannot be opened.',
          variant: 'destructive',
        });
        return;
      }
      setMemberNotesModal({
        ...EMPTY_NOTES_MODAL,
        isOpen: true,
        member: rowToKaiserMember(row),
        isLoadingNotes: true,
      });
      try {
        const response = await fetch(
          `/api/member-notes?clientId2=${encodeURIComponent(clientId2)}&skipSync=true`,
          { cache: 'no-store' }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.success) {
          throw new Error(String(data?.error || `Failed to load notes (HTTP ${response.status})`));
        }
        setMemberNotesModal((prev) => ({
          ...prev,
          notes: Array.isArray(data.notes) ? data.notes : [],
          isLoadingNotes: false,
          lastSyncAt: String(data?.syncLastAt || ''),
          existingNotesCount: Number(data?.existingNotesCount || data?.notes?.length || 0),
          newNotesCount: Number(data?.newNotesCount || 0),
          didSync: false,
        }));
      } catch (err: unknown) {
        toast({
          title: 'Could not load notes',
          description: String((err as { message?: string })?.message || 'Failed to load member notes'),
          variant: 'destructive',
        });
        setMemberNotesModal((prev) => ({
          ...prev,
          notes: [],
          isLoadingNotes: false,
        }));
      }
    },
    [toast]
  );

  const syncMemberNotes = useCallback(async () => {
    const member = memberNotesModal.member;
    if (!member) return;
    const clientId2 = String(member.client_ID2 || '').trim();
    if (!clientId2) return;
    setMemberNotesModal((prev) => ({ ...prev, isLoadingNotes: true }));
    try {
      const response = await fetch(
        `/api/member-notes?clientId2=${encodeURIComponent(clientId2)}&forceSync=false&skipSync=false&repairIfEmpty=true`,
        { cache: 'no-store' }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.success) {
        throw new Error(String(data?.error || 'Failed to sync notes'));
      }
      setMemberNotesModal((prev) => ({
        ...prev,
        notes: Array.isArray(data.notes) ? data.notes : [],
        isLoadingNotes: false,
        lastSyncAt: String(data?.syncLastAt || ''),
        existingNotesCount: Number(data?.existingNotesCount || 0),
        newNotesCount: Number(data?.newNotesCount || 0),
        didSync: true,
      }));
      toast({
        title: 'Notes sync complete',
        description: `${data?.existingNotesCount || 0} existing + ${data?.newNotesCount || 0} new notes for ${
          member.memberFirstName
        } ${member.memberLastName}`,
      });
    } catch (err: unknown) {
      setMemberNotesModal((prev) => ({ ...prev, isLoadingNotes: false }));
      toast({
        title: 'Sync failed',
        description: String((err as { message?: string })?.message || 'Could not refresh member notes.'),
        variant: 'destructive',
      });
    }
  }, [memberNotesModal.member, toast]);

  const formatStamp = (iso: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
  };

  const statusOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const label = clean(row.calaimStatus) || '(blank)';
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    // Ensure common CalAIM_Status values appear even if count is 0 in this run.
    for (const status of COMMON_CALAIM_STATUSES) {
      if (![...counts.keys()].some((key) => normalizeStatus(key) === normalizeStatus(status))) {
        counts.set(status, 0);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0], undefined, { sensitivity: 'base' });
    });
  }, [rows]);

  const matchesAuthFilter = useCallback(
    (row: KaiserT2038ClaimAuditRow) => {
      if (authFilter === 'open' && !(row.window === 'in_window' || row.window === 'ending_soon')) return false;
      if (authFilter === 'ended' && !row.authEnded) return false;
      if (authFilter === 'missing_dates' && row.window !== 'missing_dates') return false;
      return true;
    },
    [authFilter]
  );

  const matchesCalaimStatus = useCallback(
    (row: KaiserT2038ClaimAuditRow, includeAuthorizationEnded: boolean) => {
      if (statusFilter === 'all') return true;
      const wantStatus = normalizeStatus(statusFilter);
      // Default "Authorized" lane also includes H2022 (active members needing T2038 claim coverage).
      // Inputted / claimable submit queues also keep Authorization Ended for back-claims in the past auth window.
      if (wantStatus === 'authorized') {
        return includeAuthorizationEnded
          ? isClaimAuditSubmitCalaimStatus(row.calaimStatus)
          : isClaimAuditActiveCalaimStatus(row.calaimStatus);
      }
      if (wantStatus === 'non active' || wantStatus === 'nonactive' || wantStatus === 'inactive') {
        const got = normalizeStatus(row.calaimStatus);
        return got === 'non active' || got === 'nonactive' || got === 'inactive';
      }
      return normalizeStatus(row.calaimStatus) === wantStatus;
    },
    [statusFilter]
  );

  const matchesStatusAndAuth = useCallback(
    (row: KaiserT2038ClaimAuditRow) => matchesAuthFilter(row) && matchesCalaimStatus(row, false),
    [matchesAuthFilter, matchesCalaimStatus]
  );

  const matchesSubmitQueueStatusAndAuth = useCallback(
    (row: KaiserT2038ClaimAuditRow) => matchesAuthFilter(row) && matchesCalaimStatus(row, true),
    [matchesAuthFilter, matchesCalaimStatus]
  );

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const lastNeedle = lastNameFilter.trim().toLowerCase();
    // Compare MRNs on digits/letters only; strip leading zeros so 000001732688 matches 1732688.
    const normalizeMrn = (value: unknown) =>
      String(value || '')
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, '')
        .replace(/^0+(?=\d)/, '');
    const mrnNeedle = normalizeMrn(mrnFilter);
    return rows.filter((row) => {
      const submitQueue = coverageFilter === 'unsubmitted' || coverageFilter === 'claimable';
      if (submitQueue ? !matchesSubmitQueueStatusAndAuth(row) : !matchesStatusAndAuth(row)) return false;
      const claimableCount = Number(row.claimableMonthCount || 0);
      const noWorkCount = Number(row.noWorkMonthCount || 0);
      // Keep members with claimable months visible after gaps are "satisfied".
      if (
        coverageFilter === 'incomplete' &&
        row.openMissingMonthCount <= 0 &&
        !row.noClaimsYet &&
        claimableCount <= 0
      ) {
        return false;
      }
      if (
        coverageFilter === 'gaps_only' &&
        (row.noClaimsYet || (row.openMissingMonthCount <= 0 && claimableCount <= 0))
      ) {
        return false;
      }
      if (coverageFilter === 'no_claims_yet' && !row.noClaimsYet) return false;
      if (coverageFilter === 'claimable' && claimableCount <= 0) return false;
      if (coverageFilter === 'unsubmitted' && Number(row.unsubmittedClaimCount || 0) <= 0) return false;
      if (coverageFilter === 'no_work' && noWorkCount <= 0) return false;
      if (coverageFilter === 'next_claim_due' && !row.futureClaimDue) return false;
      if (coverageFilter === 'complete' && (!row.claimsComplete || claimableCount > 0)) return false;
      if (lastNeedle) {
        const last = String(row.memberLastName || row.memberName.split(',')[0] || '').toLowerCase();
        if (!last.startsWith(lastNeedle) && !last.includes(lastNeedle)) return false;
      }
      if (mrnNeedle && !normalizeMrn(row.mrn).includes(mrnNeedle)) return false;
      if (!needle) return true;
      const haystack = [
        row.memberName,
        row.memberFirstName,
        row.memberLastName,
        row.mrn,
        row.clientId2,
        row.authorizationNumber,
        row.calaimStatus,
        row.kaiserStatus,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [rows, query, lastNameFilter, mrnFilter, coverageFilter, matchesStatusAndAuth, matchesSubmitQueueStatusAndAuth]);

  /** Top-of-page work summary for current CalAIM_Status + Authorization filters. */
  const cardSummary = useMemo(
    () => (rows.length ? (summarizeKaiserT2038ClaimAudit(rows.filter(matchesStatusAndAuth)) as Summary) : summary),
    [rows, matchesStatusAndAuth, summary]
  );

  /** Dollar portions: H2022 not-sent always from H2022 rows; claimable / no-work follow auth + status filters. */
  const valueSummary = useMemo(() => {
    const rate = T2038_CLAIM_AUDIT_RATE_USD;
    const h2022Rows = rows.filter((row) => normalizeStatus(row.calaimStatus) === 'h2022');
    const h2022UnsubmittedClaims = h2022Rows.reduce(
      (sum, row) => sum + Number(row.unsubmittedClaimCount || 0),
      0
    );
    const scoped = rows.filter(matchesStatusAndAuth);
    const submitScoped = rows.filter(matchesSubmitQueueStatusAndAuth);
    const claimableMonths = submitScoped.reduce((sum, row) => sum + Number(row.claimableMonthCount || 0), 0);
    const noWorkMonths = scoped.reduce((sum, row) => sum + Number(row.noWorkMonthCount || 0), 0);
    const unsubmittedMembers = submitScoped.filter((row) => Number(row.unsubmittedClaimCount || 0) > 0);
    const unsubmittedClaims = unsubmittedMembers.reduce(
      (sum, row) => sum + Number(row.unsubmittedClaimCount || 0),
      0
    );
    return {
      rate,
      h2022MemberCount: h2022Rows.length,
      h2022UnsubmittedClaims,
      h2022UnsubmittedAmountUsd: h2022UnsubmittedClaims * rate,
      claimableMonths,
      claimableAmountUsd: claimableMonths * rate,
      noWorkMonths,
      noWorkAmountUsd: noWorkMonths * rate,
      unsubmittedClaims,
      unsubmittedAmountUsd: unsubmittedClaims * rate,
      unsubmittedMemberCount: unsubmittedMembers.length,
    };
  }, [rows, matchesStatusAndAuth, matchesSubmitQueueStatusAndAuth]);

  const focusMemberInList = useCallback(
    (opts: {
      id: string;
      clientId2?: string;
      name?: string;
      coverage?: CoverageFilter;
      status?: StatusFilter;
      auth?: AuthFilter;
    }) => {
      if (opts.status) setStatusFilter(opts.status);
      if (opts.auth) setAuthFilter(opts.auth);
      setCoverageFilter(opts.coverage || 'incomplete');
      setQuery(opts.clientId2 || opts.name || '');
      setExpandedId(opts.id);
      requestAnimationFrame(() => {
        document.getElementById('kaiser-t2038-members')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    []
  );

  /** Click a summary / value / queue card → set coverage filter + scroll to filtered members. */
  const selectAuditCard = useCallback(
    (opts: {
      coverage: CoverageFilter;
      status?: StatusFilter;
      auth?: AuthFilter;
      openQueue?:
        | 'gaps'
        | 'claimable'
        | 'noWork'
        | 'nextClaim'
        | 'unsubmitted'
        | 'h2022'
        | 'noClaims'
        | 'exAuth';
      scrollTo?: 'queues' | 'members';
    }) => {
      if (opts.status !== undefined) setStatusFilter(opts.status);
      if (opts.auth !== undefined) setAuthFilter(opts.auth);
      setCoverageFilter(opts.coverage);
      setQuery('');
      setExpandedId('');
      if (opts.openQueue === 'gaps') setSummaryGapsOpen(true);
      if (opts.openQueue === 'claimable') setSummaryClaimableOpen(true);
      if (opts.openQueue === 'noWork') setSummaryNoWorkOpen(true);
      if (opts.openQueue === 'nextClaim') setSummaryNextClaimOpen(true);
      if (opts.openQueue === 'unsubmitted') setSummaryUnsubmittedOpen(true);
      if (opts.openQueue === 'h2022') setSummaryH2022UnsentOpen(true);
      if (opts.openQueue === 'noClaims') setSummaryNoClaimsOpen(true);
      if (opts.openQueue === 'exAuth') setSummaryExAuthOpen(true);
      const targetId =
        opts.scrollTo === 'members' ? 'kaiser-t2038-members' : 'kaiser-t2038-gap-queues';
      requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    []
  );

  const queueSummary = useMemo(() => {
    const scoped = rows.filter(matchesStatusAndAuth);
    const submitScoped = rows.filter(matchesSubmitQueueStatusAndAuth);
    const toMonthList = (
      row: KaiserT2038ClaimAuditRow,
      predicate: (month: KaiserT2038ClaimAuditRow['months'][number]) => boolean
    ) =>
      (row.months || [])
        .filter(predicate)
        .map((month) => ({
          key: month.monthKey,
          label: month.label || month.monthKey,
          noteCount: Number(month.noteCount || 0),
          noteEvidence: month.noteEvidence || 'unknown',
          reason: month.justificationReason || '',
        }));
    const toGapMember = (row: KaiserT2038ClaimAuditRow) => {
      const months = toMonthList(row, (month) => month.status === 'missing');
      return {
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        authorizationStart: row.authorizationStart,
        authorizationEnd: row.authorizationEnd,
        firstClaimDate: row.firstClaimDate,
        lastClaimDate: lastClaimDateFor(row),
        openGaps: row.openMissingMonthCount,
        months,
      };
    };
    const toNoteQueueMember = (
      row: KaiserT2038ClaimAuditRow,
      months: ReturnType<typeof toMonthList>,
      kind: 'claimable' | 'no_work'
    ) => ({
      id: row.id,
      name: row.memberName || row.clientId2 || 'Member',
      clientId2: row.clientId2,
      calaimStatus: row.calaimStatus,
      kaiserStatus: row.kaiserStatus,
      authorizationStart: row.authorizationStart,
      authorizationEnd: row.authorizationEnd,
      firstClaimDate: row.firstClaimDate,
      kind,
      monthCount: months.length,
      months,
      why:
        kind === 'claimable'
          ? 'Notes on file that month → claimable'
          : 'No notes that month → not claimable (no work)',
    });
    const noClaimsMembers = scoped
      .filter((row) => row.noClaimsYet)
      .map((row) => ({
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        authorizationStart: row.authorizationStart,
        authorizationEnd: row.authorizationEnd,
        unsubmittedClaimCount: row.unsubmittedClaimCount || 0,
      }));
    const gapMembers = scoped.filter((row) => !row.noClaimsYet && row.openMissingMonthCount > 0).map(toGapMember);
    const monthPushReadyNow = (row: KaiserT2038ClaimAuditRow, monthKey: string) => {
      const occupied = new Set(
        (row.submittedClaims || [])
          .map((claim) => String(claim.monthKey || '').trim())
          .filter(Boolean)
      );
      const dos = dateOfServiceForClaimMonth(
        monthKey,
        row.authorizationStart,
        row.authorizationEnd,
        row.lastClaimDate || null,
        occupied
      );
      return Boolean(dos.date) && dos.blockers.length === 0;
    };
    // Notes-on-file, not yet pushed, and timing-ready — for Caspio push only.
    const readyToPushMembers = submitScoped
      .map((row) =>
        toNoteQueueMember(
          row,
          toMonthList(
            row,
            (month) => isUnpushedClaimableMonth(month) && monthPushReadyNow(row, month.monthKey)
          ),
          'claimable'
        )
      )
      .filter((member) => member.monthCount > 0)
      .sort((a, b) => b.monthCount - a.monthCount || a.name.localeCompare(b.name));
    // Claimable-for-preview: pushed to Caspio with blank Claim_Status (leaves when status set).
    const claimableMembers = submitScoped
      .map((row) => {
        const months = toMonthList(row, (month) => isPushedAwaitingClaimStatusMonth(month));
        return {
          ...toNoteQueueMember(row, months, 'claimable'),
          why: 'Pushed to Caspio · Claim_Status blank → preview / SDS until status set',
        };
      })
      .filter((member) => member.monthCount > 0)
      .sort((a, b) => b.monthCount - a.monthCount || a.name.localeCompare(b.name));
    const noWorkMembers = scoped
      .filter((row) => Number(row.noWorkMonthCount || 0) > 0)
      .map((row) =>
        toNoteQueueMember(
          row,
          toMonthList(
            row,
            (month) => month.status === 'justified' && isNoWorkJustification(month.justificationReason)
          ),
          'no_work'
        )
      )
      .sort((a, b) => b.monthCount - a.monthCount || a.name.localeCompare(b.name));
    const toUnsubmittedMember = (row: KaiserT2038ClaimAuditRow) => ({
      id: row.id,
      name: row.memberName || row.clientId2 || 'Member',
      clientId2: row.clientId2,
      calaimStatus: row.calaimStatus,
      kaiserStatus: row.kaiserStatus,
      authorizationStart: row.authorizationStart,
      authorizationEnd: row.authorizationEnd,
      unsubmittedClaimCount: Number(row.unsubmittedClaimCount || 0),
      unsubmittedClaimDates: row.unsubmittedClaimDates || [],
    });
    // Inputted in Caspio (any status) with blank Claim_Status — may never have been submitted.
    const unsubmittedMembers = submitScoped
      .filter((row) => Number(row.unsubmittedClaimCount || 0) > 0)
      .map(toUnsubmittedMember)
      .sort((a, b) => b.unsubmittedClaimCount - a.unsubmittedClaimCount || a.name.localeCompare(b.name));
    const duplicateMonthMembers = scoped
      .filter((row) => (row.duplicateClaimMonths || []).length > 0)
      .map((row) => ({
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        duplicates: row.duplicateClaimMonths || [],
        duplicateMonthCount: (row.duplicateClaimMonths || []).length,
        duplicateClaimCount: (row.duplicateClaimMonths || []).reduce(
          (sum, month) => sum + Number(month.count || 0),
          0
        ),
      }))
      .sort(
        (a, b) =>
          b.duplicateClaimCount - a.duplicateClaimCount || a.name.localeCompare(b.name)
      );
    const h2022UnsentMembers = rows
      .filter(
        (row) =>
          normalizeStatus(row.calaimStatus) === 'h2022' && Number(row.unsubmittedClaimCount || 0) > 0
      )
      .map(toUnsubmittedMember)
      .sort((a, b) => b.unsubmittedClaimCount - a.unsubmittedClaimCount || a.name.localeCompare(b.name));
    // Ongoing claims after past claimables are done — next open calendar month.
    const nextClaimDueMembers = scoped
      .filter((row) => Boolean(row.futureClaimDue))
      .map((row) => ({
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        authorizationStart: row.authorizationStart,
        authorizationEnd: row.authorizationEnd,
        lastClaimDate: lastClaimDateFor(row),
        daysSinceLastClaim: row.daysSinceLastClaim ?? null,
        nextClaimEligibleDate: row.nextClaimEligibleDate || '',
        nextClaimMonthKey: row.nextClaimMonthKey || '',
      }))
      .sort(
        (a, b) =>
          Number(b.daysSinceLastClaim || 0) - Number(a.daysSinceLastClaim || 0) ||
          a.name.localeCompare(b.name)
      );
    // T2038 auth dates ended, but still billed history + remaining open gaps / unpushed
    // claimable months in the 3-month window (includes H2022 — still claimable for past auth).
    // Ignores status/auth filters so this queue stays visible.
    const exAuthGapMembers = rows
      .filter((row) => {
        if (!row.authEnded || row.noClaimsYet || !row.firstClaimDate) return false;
        if (row.openMissingMonthCount > 0) return true;
        return (row.months || []).some((month) => isUnpushedClaimableMonth(month));
      })
      .map((row) => {
        const months = toMonthList(
          row,
          (month) => month.status === 'missing' || isUnpushedClaimableMonth(month)
        );
        return {
          ...toGapMember(row),
          openGaps: months.length,
          months,
        };
      });
    const hiddenNoClaimsByStatus = new Map<string, number>();
    for (const row of rows) {
      if (!row.noClaimsYet || matchesStatusAndAuth(row)) continue;
      const label = clean(row.calaimStatus) || '(blank)';
      hiddenNoClaimsByStatus.set(label, (hiddenNoClaimsByStatus.get(label) || 0) + 1);
    }
    const monthRollup = new Map<string, { key: string; label: string; count: number }>();
    for (const member of gapMembers) {
      for (const month of member.months) {
        const existing = monthRollup.get(month.key);
        if (existing) existing.count += 1;
        else monthRollup.set(month.key, { key: month.key, label: month.label, count: 1 });
      }
    }
    const gapMonthsByMonth = Array.from(monthRollup.values()).sort((a, b) => a.key.localeCompare(b.key));
    return {
      scopedCount: scoped.length,
      noClaimsMembers,
      gapMembers,
      claimableMembers,
      readyToPushMembers,
      noWorkMembers,
      unsubmittedMembers,
      duplicateMonthMembers,
      h2022UnsentMembers,
      nextClaimDueMembers,
      claimableMonthTotal: claimableMembers.reduce((sum, member) => sum + member.monthCount, 0),
      readyToPushMonthTotal: readyToPushMembers.reduce((sum, member) => sum + member.monthCount, 0),
      noWorkMonthTotal: noWorkMembers.reduce((sum, member) => sum + member.monthCount, 0),
      unsubmittedClaimTotal: unsubmittedMembers.reduce(
        (sum, member) => sum + member.unsubmittedClaimCount,
        0
      ),
      exAuthGapMembers,
      exAuthOpenGapMonths: exAuthGapMembers.reduce((sum, member) => sum + member.openGaps, 0),
      hiddenNoClaims: Array.from(hiddenNoClaimsByStatus.entries()).sort((a, b) => b[1] - a[1]),
      gapMonthsByMonth,
      totalOpenGapMonths: gapMembers.reduce((sum, member) => sum + member.openGaps, 0),
    };
  }, [rows, matchesStatusAndAuth, matchesSubmitQueueStatusAndAuth]);

  /** True when DOS is today-or-earlier and the calendar month has no existing Caspio claim. */
  const isMonthPushReadyNow = useCallback((row: KaiserT2038ClaimAuditRow | undefined, monthKey: string) => {
    if (!row || !monthKey) return false;
    const occupied = new Set(
      (row.submittedClaims || [])
        .map((claim) => String(claim.monthKey || '').trim())
        .filter(Boolean)
    );
    const dos = dateOfServiceForClaimMonth(
      monthKey,
      row.authorizationStart,
      row.authorizationEnd,
      row.lastClaimDate || null,
      occupied
    );
    return Boolean(dos.date) && dos.blockers.length === 0;
  }, []);

  const openClaimableSubmit = useCallback(
    (
      members?: typeof queueSummary.claimableMembers,
      opts?: {
        onlyUnpushed?: boolean;
        /** Open pushed blank-Claim_Status months for preview / SDS (default for claimable list Preview). */
        previewPushed?: boolean;
        single?: { clientId2: string; monthKey: string; memberName?: string };
      }
    ) => {
      const previewPushed = Boolean(opts?.previewPushed);
      if (opts?.single) {
        const row = rows.find((item) => item.clientId2 === opts.single!.clientId2);
        const cell = row?.months?.find((month) => month.monthKey === opts.single!.monthKey);
        const alreadyPushed = Boolean(cell?.caspioPushedAt) || Boolean(cell?.unsubmittedDates?.length);
        if (previewPushed || alreadyPushed) {
          if (cell && cell.status === 'claimed') {
            toast({
              title: 'Claim_Status already set',
              description: `${opts.single.memberName || opts.single.clientId2} · ${opts.single.monthKey} left claimable preview (Claim_Status is no longer blank).`,
            });
            return;
          }
          setClaimSubmitTargets([
            {
              ...opts.single,
              alreadyPushed: true,
              caspioDateOfService: cell?.caspioDateOfService || cell?.unsubmittedDates?.[0] || '',
            },
          ]);
          setClaimSubmitOpen(true);
          return;
        }
        // Fresh Caspio push path — skip not-yet-ready future / <30d months.
        if (!isMonthPushReadyNow(row, opts.single.monthKey)) {
          const dos = row
            ? dateOfServiceForClaimMonth(
                opts.single.monthKey,
                row.authorizationStart,
                row.authorizationEnd,
                row.lastClaimDate || null
              )
            : null;
          toast({
            title: 'Not ready to push yet',
            description:
              dos?.blockers?.join(' · ') ||
              `${opts.single.memberName || opts.single.clientId2} · ${opts.single.monthKey} is waiting on the one-claim-per-month / DOS date rule.`,
          });
          return;
        }
        setClaimSubmitTargets([
          {
            ...opts.single,
            alreadyPushed: false,
            caspioDateOfService: cell?.caspioDateOfService || '',
          },
        ]);
        setClaimSubmitOpen(true);
        return;
      }

      // Preview all pushed blank-Claim_Status months for the selected members.
      if (previewPushed) {
        const source = members || queueSummary.claimableMembers;
        const targets: ClaimSubmitTarget[] = [];
        for (const member of source) {
          const row = rows.find((item) => item.id === member.id || item.clientId2 === member.clientId2);
          for (const month of member.months || []) {
            if (!member.clientId2 || !month.key) continue;
            const cell = row?.months?.find((m) => m.monthKey === month.key);
            if (!cell || !isPushedAwaitingClaimStatusMonth(cell)) continue;
            targets.push({
              clientId2: member.clientId2,
              monthKey: month.key,
              memberName: member.name,
              alreadyPushed: true,
              caspioDateOfService: cell.caspioDateOfService || cell.unsubmittedDates?.[0] || '',
            });
          }
        }
        if (!targets.length) {
          toast({
            title: 'Nothing to preview',
            description: 'No Caspio-pushed claims with blank Claim_Status for this selection.',
            variant: 'destructive',
          });
          return;
        }
        setClaimSubmitTargets(targets);
        setClaimSubmitOpen(true);
        return;
      }

      const source = members || queueSummary.readyToPushMembers;
      const targets: ClaimSubmitTarget[] = [];
      let skippedNotReady = 0;
      const onlyUnpushed = opts?.onlyUnpushed !== false;
      for (const member of source) {
        const row = rows.find((item) => item.id === member.id || item.clientId2 === member.clientId2);
        for (const month of member.months || []) {
          if (!member.clientId2 || !month.key) continue;
          const cell = row?.months?.find((m) => m.monthKey === month.key);
          if (onlyUnpushed && cell?.caspioPushedAt) continue;
          if (!cell?.caspioPushedAt && !isMonthPushReadyNow(row, month.key)) {
            skippedNotReady += 1;
            continue;
          }
          targets.push({
            clientId2: member.clientId2,
            monthKey: month.key,
            memberName: member.name,
            alreadyPushed: Boolean(cell?.caspioPushedAt),
            caspioDateOfService: cell?.caspioDateOfService || '',
          });
        }
      }
      if (!targets.length) {
        toast({
          title: skippedNotReady > 0 ? 'No claims ready to push yet' : onlyUnpushed ? 'Nothing left to push' : 'No claimable months',
          description:
            skippedNotReady > 0
              ? `${skippedNotReady} claimable month${skippedNotReady === 1 ? '' : 's'} still waiting (month already claimed, or DOS after today).`
              : onlyUnpushed
                ? 'All claimable months for this selection are already pushed to Caspio.'
                : 'Mark or auto-detect claimable months (notes on file) first.',
          variant: 'destructive',
        });
        return;
      }
      if (skippedNotReady > 0) {
        toast({
          title: 'Skipped not-ready months',
          description: `${skippedNotReady} month${skippedNotReady === 1 ? '' : 's'} excluded (future DOS or month already has a claim). Opening ${targets.length} ready claim${targets.length === 1 ? '' : 's'}.`,
        });
      }
      setClaimSubmitTargets(targets);
      setClaimSubmitOpen(true);
    },
    [isMonthPushReadyNow, queueSummary.claimableMembers, queueSummary.readyToPushMembers, rows, toast]
  );

  const markMonthsPushed = useCallback(
    (results: ClaimPushResult[]) => {
      if (!results.length) return;
      const clientIds = [...new Set(results.map((result) => clean(result.clientId2)).filter(Boolean))];
      for (const clientId2 of clientIds) {
        void loadMemberActivity(clientId2, { force: true });
      }
      setPushedLog((prev) => {
        const additions: ClaimPushedLogEntry[] = results.map((hit, index) => ({
          id: `local-${hit.clientId2}-${hit.monthKey}-${hit.caspioPushedAt}-${index}`,
          clientId2: hit.clientId2,
          monthKey: hit.monthKey,
          memberName: '',
          monthLabel: formatMonthLabel(hit.monthKey),
          caspioPushedAt: hit.caspioPushedAt,
          caspioClaimPkId: hit.caspioClaimPkId || '',
          caspioDateOfService: hit.caspioDateOfService || '',
          table: 'CalAIM_Claim_Submit_T2038',
          actorName: '',
          actorEmail: '',
          actorUid: '',
          wasRepushOverride: Boolean(hit.alreadyPushed),
          repushOverrideReason: '',
        }));
        const seen = new Set(additions.map((entry) => `${entry.clientId2}__${entry.monthKey}__${entry.caspioPushedAt}`));
        const kept = prev.filter(
          (entry) => !seen.has(`${entry.clientId2}__${entry.monthKey}__${entry.caspioPushedAt}`)
        );
        return [...additions, ...kept];
      });
      setRows((prev) =>
        prev.map((row) => {
          const hits = results.filter((result) => result.clientId2 === row.clientId2);
          if (!hits.length) return row;
          let months = row.months.map((month) => {
            const hit = hits.find((result) => result.monthKey === month.monthKey);
            if (!hit) return month;
            return {
              ...month,
              status: 'claimable' as const,
              caspioPushedAt: hit.caspioPushedAt,
              caspioClaimPkId: hit.caspioClaimPkId || month.caspioClaimPkId || '',
              caspioDateOfService: hit.caspioDateOfService || month.caspioDateOfService || '',
            };
          });
          // Next-claim months may not be in the gap grid — keep a cell so re-push stays locked.
          for (const hit of hits) {
            if (months.some((month) => month.monthKey === hit.monthKey)) continue;
            months = [
              ...months,
              {
                monthKey: hit.monthKey,
                label: formatMonthLabel(hit.monthKey),
                status: 'claimable' as const,
                claimDates: [],
                unsubmittedDates: [],
                justificationReason: '',
                justifiedBy: '',
                justifiedAt: '',
                noteEvidence: 'unknown' as const,
                noteCount: 0,
                caspioPushedAt: hit.caspioPushedAt,
                caspioClaimPkId: hit.caspioClaimPkId || '',
                caspioDateOfService: hit.caspioDateOfService || '',
              },
            ];
          }
          return recomputeKaiserT2038FutureClaimFields({ ...row, months });
        })
      );
    },
    [loadMemberActivity]
  );

  const pushedClaimTargets = useMemo(() => {
    const targets: ClaimSubmitTarget[] = [];
    for (const row of rows) {
      for (const month of row.months || []) {
        if (month.status !== 'claimable' || !month.caspioPushedAt) continue;
        if (!row.clientId2) continue;
        targets.push({
          clientId2: row.clientId2,
          monthKey: month.monthKey,
          memberName: row.memberName,
        });
      }
    }
    return targets;
  }, [rows]);

  const loadPushedLog = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setPushedLogLoading(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'list_pushed' }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const entries = (Array.isArray(body.entries) ? body.entries : []) as ClaimPushedLogEntry[];
      setPushedLog(entries);
      setSelectedPushedLogIds(new Set());
      setPushedLogOpen(true);
    } catch (err: unknown) {
      toast({
        title: 'Could not load pushed claims log',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setPushedLogLoading(false);
    }
  }, [auth.currentUser, toast]);

  const downloadSelectedPushedClaimsEdi = useCallback(async () => {
    const selected = pushedLog.filter((entry) => selectedPushedLogIds.has(entry.id));
    const targets =
      selected.length > 0
        ? selected.map((entry) => ({
            clientId2: entry.clientId2,
            monthKey: entry.monthKey,
            memberName: entry.memberName,
          }))
        : pushedClaimTargets;
    if (!targets.length) {
      toast({
        title: 'No pushed claims selected',
        description: 'Load the pushed claims log and check rows, or push claimable months first.',
        variant: 'destructive',
      });
      return;
    }
    const user = auth.currentUser;
    if (!user) return;
    setIsBuildingEdi(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'edi_pushed',
          fileName: `kaiser-t2038-sds-pushed-${new Date().toISOString().slice(0, 10)}.edi`,
          targets: targets.map((target) => ({
            clientId2: target.clientId2,
            monthKey: target.monthKey,
          })),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const edi = String(body.edi || '');
      if (!edi) {
        throw new Error('EDI builder returned an empty file.');
      }
      const blob = new Blob([edi], { type: 'text/plain;charset=utf-8' });
      downloadBlobFile(
        `kaiser-t2038-sds-pushed-${new Date().toISOString().slice(0, 10)}.edi`,
        blob
      );
      setEdiFileLogRefresh((value) => value + 1);
      toast({
        title: 'SDS EDI ready',
        description: `${body.included || targets.length} claim(s) for SDS 837P test upload — select logged rows to control the batch.`,
      });
    } catch (err: unknown) {
      toast({
        title: 'EDI download failed',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsBuildingEdi(false);
    }
  }, [auth.currentUser, pushedClaimTargets, pushedLog, selectedPushedLogIds, toast]);

  const togglePushedLogSelection = useCallback((id: string, checked: boolean) => {
    setSelectedPushedLogIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const birthdateForRow = useCallback((row: KaiserT2038ClaimAuditRow) => {
    if (clean(row.birthdate)) return clean(row.birthdate);
    for (const claim of row.submittedClaims || []) {
      const raw = claim.raw || {};
      const fromClaim = clean(
        raw.Client_Birthdate || raw.Birth_Date || raw.Senior_DOB || raw.DOB || ''
      );
      if (fromClaim) return fromClaim;
    }
    return '';
  }, []);

  const exportRowsForMembers = useCallback(
    (
      members: KaiserT2038ClaimAuditRow[],
      opts: { mode: 'unsubmitted' | 'member' | 'months'; label: string; filenameSlug: string }
    ) => {
      const out: Array<Array<unknown>> = [];
      for (const row of members) {
        const base = [
          row.memberName || '',
          row.memberFirstName || '',
          row.memberLastName || '',
          row.clientId2 || '',
          birthdateForRow(row),
          row.mrn || '',
          row.calaimStatus || '',
          row.kaiserStatus || '',
          row.authorizationStart || '',
          row.authorizationEnd || '',
        ];
        if (opts.mode === 'unsubmitted') {
          const dates = row.unsubmittedClaimDates || [];
          if (!dates.length) {
            out.push([
              ...base,
              '',
              '',
              '(blank)',
              opts.label,
              `${row.unsubmittedClaimCount || 0} blank Claim_Status row(s)`,
            ]);
            continue;
          }
          for (const dos of dates) {
            const monthKey = (() => {
              const match = String(dos || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
              if (!match) return '';
              return `${match[3]}-${match[1].padStart(2, '0')}`;
            })();
            out.push([
              ...base,
              dos,
              monthKey ? formatMonthLabel(monthKey) : '',
              '(blank)',
              opts.label,
              'Inputted in Caspio · Claim_Status blank',
            ]);
          }
          continue;
        }
        if (opts.mode === 'months') {
          const months = (row.months || []).filter((month) => {
            if (opts.label.includes('claimable for preview')) return isPushedAwaitingClaimStatusMonth(month);
            if (opts.label.includes('ready to push')) return isUnpushedClaimableMonth(month);
            if (opts.label.includes('gap')) return month.status === 'missing';
            if (opts.label.includes('no work')) {
              return month.status === 'justified' && isNoWorkJustification(month.justificationReason);
            }
            return true;
          });
          if (!months.length) {
            out.push([...base, '', '', '', opts.label, '']);
            continue;
          }
          for (const month of months) {
            out.push([
              ...base,
              month.caspioDateOfService || month.unsubmittedDates?.[0] || '',
              month.label || month.monthKey,
              month.status === 'claimed' ? 'submitted' : month.caspioPushedAt ? '(blank)' : '',
              opts.label,
              month.justificationReason || '',
            ]);
          }
          continue;
        }
        out.push([
          ...base,
          (row.unsubmittedClaimDates || []).join('; '),
          '',
          Number(row.unsubmittedClaimCount || 0) > 0 ? '(blank)' : '',
          opts.label,
          row.noClaimsYet
            ? 'No claims yet'
            : `${row.openMissingMonthCount || 0} open gaps · ${row.claimableMonthCount || 0} claimable`,
        ]);
      }
      if (!out.length) {
        toast({
          title: 'Nothing to download',
          description: 'No members in this filter set.',
          variant: 'destructive',
        });
        return;
      }
      downloadCsv(
        `kaiser-t2038-${opts.filenameSlug}-${new Date().toISOString().slice(0, 10)}.csv`,
        FILTER_EXPORT_HEADERS,
        out
      );
      toast({
        title: 'CSV ready',
        description: `${out.length} row${out.length === 1 ? '' : 's'} · ${opts.label}`,
      });
    },
    [birthdateForRow, toast]
  );

  const downloadCurrentFilterCsv = useCallback(() => {
    if (coverageFilter === 'unsubmitted') {
      exportRowsForMembers(filteredRows, {
        mode: 'unsubmitted',
        label: 'Inputted · no Claim_Status',
        filenameSlug: 'unsubmitted-blank-claim-status',
      });
      return;
    }
    if (coverageFilter === 'claimable') {
      exportRowsForMembers(filteredRows, {
        mode: 'months',
        label: 'claimable (notes / preview)',
        filenameSlug: 'claimable',
      });
      return;
    }
    if (coverageFilter === 'gaps_only' || coverageFilter === 'incomplete') {
      exportRowsForMembers(filteredRows, {
        mode: 'months',
        label: coverageFilter === 'gaps_only' ? 'gap months' : 'incomplete gaps/claimable',
        filenameSlug: coverageFilter,
      });
      return;
    }
    if (coverageFilter === 'no_work') {
      exportRowsForMembers(filteredRows, {
        mode: 'months',
        label: 'not claimable no work',
        filenameSlug: 'no-work',
      });
      return;
    }
    exportRowsForMembers(filteredRows, {
      mode: 'member',
      label: `coverage ${coverageFilter}`,
      filenameSlug: `filter-${coverageFilter}`,
    });
  }, [coverageFilter, exportRowsForMembers, filteredRows]);

  const downloadUnsubmittedQueueCsv = useCallback(() => {
    const ids = new Set(queueSummary.unsubmittedMembers.map((m) => m.clientId2 || m.id));
    const members = rows.filter(
      (row) => ids.has(row.clientId2) || ids.has(row.id)
    );
    exportRowsForMembers(members, {
      mode: 'unsubmitted',
      label: 'Inputted · no Claim_Status',
      filenameSlug: 'unsubmitted-blank-claim-status',
    });
  }, [exportRowsForMembers, queueSummary.unsubmittedMembers, rows]);

  const loadUnsubmittedSdsBatch = useCallback(
    async (opts?: {
      preferClientId2?: string;
      preferClientId2s?: string[];
      preferMemberId?: string;
      selectAll?: boolean;
    }) => {
      const user = auth.currentUser;
      if (!user) return;
      setUnsubmittedSdsLoading(true);
      try {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ action: 'list_unsubmitted' }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        const entries = (Array.isArray(body.entries) ? body.entries : []) as UnsubmittedSdsRow[];
        setUnsubmittedSdsRows(entries);
        let resubmitEntries: UnsubmittedSdsRow[] = [];
        try {
          const resubmitResponse = await fetch('/api/admin/kaiser-t2038-claim-submit', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${idToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ action: 'list_sds_resubmit' }),
          });
          const resubmitBody = await resubmitResponse.json().catch(() => ({}));
          if (resubmitResponse.ok && resubmitBody?.success) {
            resubmitEntries = (
              Array.isArray(resubmitBody.entries) ? resubmitBody.entries : []
            ) as UnsubmittedSdsRow[];
          }
        } catch {
          resubmitEntries = [];
        }
        setSdsResubmitRows(resubmitEntries);
        const preferId = clean(opts?.preferClientId2 || '');
        const preferIds = new Set(
          (opts?.preferClientId2s || []).map((id) => clean(id)).filter(Boolean)
        );
        if (preferId) preferIds.add(preferId);
        const preferMemberId = clean(opts?.preferMemberId || '');
        const matchesPrefer = (row: UnsubmittedSdsRow) =>
          preferIds.has(clean(row.clientId2)) ||
          (preferMemberId && clean(row.id) === preferMemberId);
        if (preferIds.size || preferMemberId) {
          const matched = entries.filter(matchesPrefer);
          setSelectedUnsubmittedPkIds(new Set(matched.map((row) => row.caspioClaimPkId)));
          const resubmitMatched = resubmitEntries.filter(matchesPrefer);
          // Individual resubmit: pre-check only this member's recent SDS claims.
          setSelectedSdsResubmitPkIds(new Set(resubmitMatched.map((row) => row.caspioClaimPkId)));
          if (!matched.length && !resubmitMatched.length) {
            toast({
              title: 'No SDS rows for this selection',
              description:
                'No blank Claim_Status claims in inventory under current DOS rules (last 3 months, ≤ today, ≥30 days after last claimed DOS, one claim per calendar month). Members with no Caspio rows need Preview & push first.',
            });
          } else if (!matched.length && resubmitMatched.length) {
            toast({
              title: 'Claims already marked Claim Submitted',
              description: `${resubmitMatched.length} recent SDS claim(s) for this member — download individually and upload to SDS again.`,
            });
          }
        } else if (opts?.selectAll !== false) {
          // Default: pre-check all blank rows so SDS EDI download works without an extra Select-all click.
          setSelectedUnsubmittedPkIds(new Set(entries.map((row) => row.caspioClaimPkId)));
          // Resubmit stays unchecked so staff pick Shannon / Perez claims one at a time.
          setSelectedSdsResubmitPkIds(new Set());
        } else {
          setSelectedUnsubmittedPkIds(new Set());
          setSelectedSdsResubmitPkIds(new Set());
        }
        setUnsubmittedSdsOpen(true);
        setSummaryUnsubmittedOpen(true);
        // Deep-link from old SDS Claims URL (?focus=sds) lands on the SDS batch panel.
        if (typeof document !== 'undefined') {
          window.requestAnimationFrame(() => {
            document
              .getElementById('claim-audit-sds-batch')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
      } catch (err: unknown) {
        toast({
          title: 'Could not load blank Claim_Status claims',
          description: String((err as { message?: string })?.message || err),
          variant: 'destructive',
        });
      } finally {
        setUnsubmittedSdsLoading(false);
      }
    },
    [auth.currentUser, toast]
  );

  // Old /admin/tools/kaiser-sds-claims redirects here with ?focus=sds.
  useEffect(() => {
    if (!isAdmin || isAdminLoading) return;
    if (searchParams.get('focus') !== 'sds') return;
    if (sdsFocusOpenedRef.current) return;
    sdsFocusOpenedRef.current = true;
    void loadUnsubmittedSdsBatch();
  }, [isAdmin, isAdminLoading, loadUnsubmittedSdsBatch, searchParams]);

  /** Open SDS checkbox selection for one queue member (blank Claim_Status already in Caspio). */
  const openSdsSelectionForMember = useCallback(
    (member: { id: string; clientId2?: string; name?: string }) => {
      // Use 'all' so pushed-awaiting members still expand even when claimableMonthCount is 0
      // (old 'claimable' coverage hid everyone except members who also had unpushed months).
      focusMemberInList({
        id: member.id,
        clientId2: member.clientId2,
        name: member.name,
        coverage: 'all',
      });
      void loadUnsubmittedSdsBatch({
        preferClientId2: member.clientId2,
        preferMemberId: member.id,
      });
    },
    [focusMemberInList, loadUnsubmittedSdsBatch]
  );

  const downloadUnsubmittedSdsEdi = useCallback(async () => {
    const pkIds = [...selectedUnsubmittedPkIds];
    if (!pkIds.length) {
      toast({
        title: 'Select claims for SDS',
        description: 'Check blank Claim_Status rows already in Caspio — do not re-push to Caspio.',
        variant: 'destructive',
      });
      return;
    }
    const user = auth.currentUser;
    if (!user) return;
    setIsBuildingEdi(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'edi_unsubmitted',
          claimPkIds: pkIds,
          fileName: `kaiser-t2038-sds-unsubmitted-${new Date().toISOString().slice(0, 10)}.edi`,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const edi = String(body.edi || '');
      if (!edi) {
        const skipped = Array.isArray(body.skipped) ? body.skipped : [];
        const reasons = skipped
          .slice(0, 4)
          .map((row: { memberName?: string; reason?: string }) =>
            [row.memberName, row.reason].filter(Boolean).join(': ')
          )
          .filter(Boolean);
        throw new Error(
          reasons.length
            ? `EDI empty — ${reasons.join(' · ')}${skipped.length > 4 ? '…' : ''}`
            : String(body.error || body.message || 'EDI builder returned an empty file.')
        );
      }
      if (Number(body.included || 0) <= 0 && !edi.trim()) {
        throw new Error('EDI builder returned an empty file.');
      }
      const blob = new Blob([edi], { type: 'text/plain;charset=utf-8' });
      downloadBlobFile(
        `kaiser-t2038-sds-unsubmitted-${new Date().toISOString().slice(0, 10)}.edi`,
        blob
      );
      setEdiFileLogRefresh((value) => value + 1);
      setLastSdsBatchPkIds(pkIds);
      setSdsBatchUploadConfirmed(false);
      setSelectedUnsubmittedPkIds(new Set(pkIds));
      toast({
        title: 'SDS EDI ready',
        description: `${body.included || pkIds.length} claim(s) downloaded — upload in SDS, then check “batch uploaded” once and Update Caspio (Claim_Acceptance Pending + Claim_Submit_Date_To_MCP).`,
      });
    } catch (err: unknown) {
      toast({
        title: 'SDS EDI failed',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsBuildingEdi(false);
    }
  }, [auth.currentUser, selectedUnsubmittedPkIds, toast]);

  const downloadSdsResubmitEdi = useCallback(
    async (pkIdsArg?: string[]) => {
      const pkIds = (pkIdsArg && pkIdsArg.length ? pkIdsArg : [...selectedSdsResubmitPkIds]).filter(
        Boolean
      );
      if (!pkIds.length) {
        toast({
          title: 'Select claims to resubmit',
          description: 'Check one claim (or a few) from the SDS resubmit list, then download 837P.',
          variant: 'destructive',
        });
        return;
      }
      const user = auth.currentUser;
      if (!user) return;
      setIsBuildingEdi(true);
      try {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: 'edi_resubmit',
            claimPkIds: pkIds,
            fileName: `kaiser-t2038-sds-resubmit-${pkIds.length === 1 ? pkIds[0] : 'batch'}-${new Date()
              .toISOString()
              .slice(0, 10)}.edi`,
          }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        const edi = String(body.edi || '');
        if (!edi) {
          throw new Error(String(body.error || body.message || 'EDI builder returned an empty file.'));
        }
        const blob = new Blob([edi], { type: 'text/plain;charset=utf-8' });
        downloadBlobFile(
          `kaiser-t2038-sds-resubmit-${pkIds.length === 1 ? pkIds[0] : 'batch'}-${new Date()
            .toISOString()
            .slice(0, 10)}.edi`,
          blob
        );
        setEdiFileLogRefresh((value) => value + 1);
        toast({
          title: 'SDS resubmit EDI ready',
          description: `${body.included || pkIds.length} claim(s) — upload in SDS. Caspio status stays as-is unless you reopen blank Claim_Status first.`,
        });
      } catch (err: unknown) {
        toast({
          title: 'SDS resubmit EDI failed',
          description: String((err as { message?: string })?.message || err),
          variant: 'destructive',
        });
      } finally {
        setIsBuildingEdi(false);
      }
    },
    [auth.currentUser, selectedSdsResubmitPkIds, toast]
  );

  const reopenSelectedSdsClaims = useCallback(async () => {
    const pkIds = [...selectedSdsResubmitPkIds];
    if (!pkIds.length) {
      toast({
        title: 'Nothing selected',
        description: 'Select the SDS claims that did not submit correctly.',
        variant: 'destructive',
      });
      return;
    }
    const ok = window.confirm(
      `Reopen ${pkIds.length} Caspio claim row${pkIds.length === 1 ? '' : 's'} to blank Claim_Status?\n\nUse this when SDS rejected the first upload. After a successful SDS transmit, Update Caspio again.`
    );
    if (!ok) return;
    const user = auth.currentUser;
    if (!user) return;
    setIsReopeningSds(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'reopen_sds_unsubmitted', claimPkIds: pkIds }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || body?.message || `HTTP ${response.status}`));
      }
      toast({
        title: 'Claim_Status reopened',
        description: `${body.updatedCount || pkIds.length} claim(s) are blank again — download SDS EDI, upload, then Update Caspio.`,
      });
      await loadUnsubmittedSdsBatch({ selectAll: false });
      void load('incremental', { silent: true, forceCaspio: true });
    } catch (err: unknown) {
      toast({
        title: 'Could not reopen Claim_Status',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsReopeningSds(false);
    }
  }, [auth.currentUser, load, loadUnsubmittedSdsBatch, selectedSdsResubmitPkIds, toast]);

  const markSelectedSdsSubmitted = useCallback(async () => {
    // Prefer the last downloaded batch when present — one confirm covers every claim in that file.
    const usingLastBatch = lastSdsBatchPkIds.length > 0;
    if (usingLastBatch && !sdsBatchUploadConfirmed) {
      toast({
        title: 'Confirm SDS upload first',
        description:
          'Check “I uploaded this SDS batch to the portal” once for all claims in the file, then Update Caspio.',
        variant: 'destructive',
      });
      return;
    }
    const pkIds = usingLastBatch ? [...lastSdsBatchPkIds] : [...selectedUnsubmittedPkIds];
    if (!pkIds.length) {
      toast({
        title: 'Nothing selected',
        description: 'Download an SDS EDI batch (or select claims) first.',
        variant: 'destructive',
      });
      return;
    }
    const submitDate = sdsSubmitDate || new Date().toISOString().slice(0, 10);
    const ok = window.confirm(
      `Update ${pkIds.length} Caspio claim row${pkIds.length === 1 ? '' : 's'} after SDS upload?\n\nClaim_Status → Claim Submitted\nClaim_Acceptance → Pending\nClaim_Submit_Date_To_MCP → ${submitDate}`
    );
    if (!ok) return;
    const user = auth.currentUser;
    if (!user) return;
    setIsMarkingSdsSubmitted(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'mark_sds_submitted',
          claimPkIds: pkIds,
          claimSubmitToMcp: submitDate,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || body?.message || `HTTP ${response.status}`));
      }
      toast({
        title: 'Caspio updated',
        description: `${body.updatedCount || pkIds.length} claim(s) · Claim_Status = Claim Submitted · Claim_Acceptance = Pending · Claim_Submit_Date_To_MCP ${body.claimSubmitToMcp || submitDate}.`,
      });
      setSelectedUnsubmittedPkIds(new Set());
      setLastSdsBatchPkIds([]);
      setSdsBatchUploadConfirmed(false);
      await loadUnsubmittedSdsBatch();
      void load('incremental', { silent: true, forceCaspio: true });
    } catch (err: unknown) {
      toast({
        title: 'Could not mark SDS submitted',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsMarkingSdsSubmitted(false);
    }
  }, [
    auth.currentUser,
    lastSdsBatchPkIds,
    load,
    loadUnsubmittedSdsBatch,
    sdsBatchUploadConfirmed,
    sdsSubmitDate,
    selectedUnsubmittedPkIds,
    toast,
  ]);

  const saveMonthDisposition = async (
    row: KaiserT2038ClaimAuditRow,
    monthKey: string,
    opts: { disposition?: MonthDisposition; clear?: boolean }
  ) => {
    const user = auth.currentUser;
    if (!user) return;
    const draftKey = `${row.clientId2}__${monthKey}`;
    const clear = Boolean(opts.clear);
    const disposition: MonthDisposition = opts.disposition || 'justified';
    const cell = row.months?.find((month) => month.monthKey === monthKey);
    const noNotes = cell?.noteEvidence === 'no_notes';
    const reason =
      disposition === 'claimable'
        ? noNotes
          ? DEFAULT_CLAIMABLE_OVERRIDE_REASON
          : DEFAULT_CLAIMABLE_REASON
        : DEFAULT_JUSTIFY_REASON;
    setSavingKey(draftKey);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-audit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clientId2: row.clientId2,
          monthKey,
          disposition: clear ? undefined : disposition,
          reason: clear ? '' : reason,
          clear,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      toast({
        title: clear
          ? 'Cleared'
          : disposition === 'claimable'
            ? noNotes
              ? 'Marked claimable (staff override)'
              : 'Marked claimable'
            : 'Marked no-claim',
        description: `${row.memberName} · ${monthKey}${
          disposition === 'claimable' && noNotes ? ' · no notes that month' : ''
        }`,
      });
      void loadMemberActivity(row.clientId2, { force: true });
      setRows((prev) => {
        const next = prev.map((item) => {
          if (item.clientId2 !== row.clientId2) return item;
          const months = item.months.map((month) => {
            if (month.monthKey !== monthKey) return month;
            if (clear) {
              if (month.claimDates.length > 0) {
                return {
                  ...month,
                  status: 'claimed' as const,
                  justificationReason: '',
                  justifiedBy: '',
                  justifiedAt: '',
                };
              }
              // Fall back to note evidence when staff clears a manual disposition.
              if (month.noteEvidence === 'has_notes') {
                return {
                  ...month,
                  status: 'claimable' as const,
                  justificationReason: DEFAULT_NOTES_CLAIMABLE_REASON,
                  justifiedBy: '',
                  justifiedAt: '',
                };
              }
              if (month.noteEvidence === 'no_notes') {
                return {
                  ...month,
                  status: 'justified' as const,
                  justificationReason: DEFAULT_NO_WORK_REASON,
                  justifiedBy: '',
                  justifiedAt: '',
                };
              }
              return {
                ...month,
                status: 'missing' as const,
                justificationReason: '',
                justifiedBy: '',
                justifiedAt: '',
              };
            }
            return {
              ...month,
              status: disposition === 'claimable' ? ('claimable' as const) : ('justified' as const),
              justificationReason: reason,
              justifiedBy: String(body?.justification?.justifiedBy || user.displayName || user.email || 'Admin'),
              justifiedAt: String(body?.justification?.updatedAt || new Date().toISOString()),
            };
          });
          const openMissingFromGrid = months.filter((m) => m.status === 'missing').length;
          const justifiedMonthCount = months.filter((m) => m.status === 'justified').length;
          const claimedMonthCount = months.filter((m) => m.status === 'claimed').length;
          const claimableMonthCount = months.filter((m) => isUnpushedClaimableMonth(m)).length;
          const noWorkMonthCount = months.filter(
            (m) => m.status === 'justified' && isNoWorkJustification(m.justificationReason)
          ).length;
          const resolvedCount = months.filter(
            (m) => m.status === 'justified' || m.status === 'claimable'
          ).length;
          return {
            ...item,
            months,
            claimedMonthCount,
            justifiedMonthCount,
            claimableMonthCount,
            noWorkMonthCount,
            missingMonthCount: item.noClaimsYet ? 1 : openMissingFromGrid + resolvedCount,
            openMissingMonthCount: item.noClaimsYet ? 1 : openMissingFromGrid,
            claimsComplete: !item.noClaimsYet && months.length > 0 && openMissingFromGrid === 0,
          };
        });
        setSummary(summarizeKaiserT2038ClaimAudit(next) as Summary);
        return next;
      });
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Could not save',
        description: String((err as { message?: string })?.message || 'Save failed'),
      });
    } finally {
      setSavingKey('');
    }
  };

  if (isAdminLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking access
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <Alert>
        <AlertTitle>Admin only</AlertTitle>
        <AlertDescription>Sign in as an admin to audit Kaiser T2038 claim months.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kaiser T2038 Claim Audit / SDS</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Claim month audit plus SDS 837P batch download, CMS-1500 sample, and EDI file log (merged from the old
            Kaiser SDS Claims page). Kaiser members (<span className="font-medium">Authorized</span> or{' '}
            <span className="font-medium">H2022</span>, plus ended auths) vs{' '}
            <span className="font-medium">Kaiser-only</span>{' '}
            <code className="text-xs">CalAIM_Claim_Submit_T2038</code> rows (<code className="text-xs">MCP</code>).{' '}
            <span className="font-medium">Unsubmitted</span> = blank <code className="text-xs">Claim_Status</code>{' '}
            (entered in Caspio, not sent to clearinghouse). After SDS portal upload, one batch checkbox updates Caspio{' '}
            <code className="text-xs">Claim_Acceptance</code> to Pending and{' '}
            <code className="text-xs">Claim_Submit_Date_To_MCP</code>.{' '}
            <span className="font-medium">No claims yet</span> = no clearinghouse-submitted rows on the member (prior
            auths count). Gap months start at the first claim on/after the current auth start through auth end / today;
            gaps from <span className="font-medium">2025</span> or <span className="font-medium">older than 3 months</span>{' '}
            are ignored.
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
            <p>
              <span className="font-medium text-foreground/80">Last Firestore stored:</span>{' '}
              {formatStamp(firestoreStoredAt || snapshotAt || fetchedAt)}
              {runMode === 'saved' ? ' · loaded from snapshot' : null}
              {runMode && runMode !== 'saved' ? ` · last run ${runMode}` : null}
              {runId ? ` · ${runId.slice(0, 8)}…` : ''}
            </p>
            <p>
              <span className="font-medium text-foreground/80">Last Caspio refresh:</span>{' '}
              {formatStamp(lastCaspioRefreshAt)}
              {claimStats.total
                ? ` · ${claimStats.total} claims · ${claimStats.clients} Client_ID2 keys`
                : ''}
              {claimStats.newClaims ? ` · +${claimStats.newClaims} new` : ''}
              {claimStats.targeted ? ` · targeted ${claimStats.targeted}` : ''}
              {memberStats ? ` · members cursor ${memberStats.cursor ?? 'n/a'} / cache ${memberStats.cache}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void load('saved')} disabled={isLoading || isAdminLoading || !isAdmin}>
            {isLoading && loadingMode === 'saved' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Database className="mr-2 h-4 w-4" />
            )}
            Load saved
          </Button>
          <Button
            onClick={() => void load('incremental')}
            disabled={isLoading || isAdminLoading || !isAdmin}
          >
            {isLoading && loadingMode === 'incremental' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Refresh from Caspio
          </Button>
          <Button variant="secondary" onClick={() => void load('full')} disabled={isLoading || isAdminLoading || !isAdmin}>
            {isLoading && loadingMode === 'full' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Full rebuild
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load audit</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {!hasSavedRun && !isLoading && !error ? (
        <Alert>
          <AlertTitle>No saved audit yet</AlertTitle>
          <AlertDescription>
            Run <span className="font-medium">Full rebuild</span> or{' '}
            <span className="font-medium">Refresh from Caspio</span> once to store the audit in Firestore. After that,
            the page loads the saved snapshot on open; use global refresh or per-member{' '}
            <span className="font-medium">Refresh claims</span> as you submit claims in Caspio.
          </AlertDescription>
        </Alert>
      ) : null}

      <KaiserMrnMcoMismatchCard enabled={!isAdminLoading && isAdmin} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-muted/40 ${
            coverageFilter === 'all' ? 'ring-2 ring-slate-400' : ''
          }`}
          onClick={() => selectAuditCard({ coverage: 'all', scrollTo: 'members' })}
        >
          <div className="p-4 pb-2">
            <div className="text-sm text-muted-foreground">Kaiser members in scope</div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.total ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            Open auth {cardSummary?.openAuth ?? 0} · Ended {cardSummary?.authEnded ?? 0}
            {summary && cardSummary && cardSummary.total !== summary.total
              ? ` · ${summary.total} total before CalAIM_Status / auth filters`
              : ''}
            <span className="mt-1 block text-[11px]">Click to show all members</span>
          </div>
        </button>
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-amber-50/60 ${
            cardSummary?.incomplete ? 'border-amber-400' : ''
          } ${coverageFilter === 'incomplete' ? 'ring-2 ring-amber-400' : ''}`}
          onClick={() =>
            selectAuditCard({ coverage: 'incomplete', openQueue: 'gaps', scrollTo: 'members' })
          }
        >
          <div className="p-4 pb-2">
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Incomplete claims
            </div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.incomplete ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            {cardSummary?.openMissingMonths ?? 0} gap month
            {cardSummary?.openMissingMonths === 1 ? '' : 's'} after first claim ·{' '}
            {cardSummary?.noClaimsYet ?? 0} with no claims yet
            <span className="mt-1 block text-[11px]">Click to filter member list</span>
          </div>
        </button>
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-sky-50/60 ${
            cardSummary?.noClaimsYet ? 'border-sky-300' : ''
          } ${coverageFilter === 'no_claims_yet' ? 'ring-2 ring-sky-400' : ''}`}
          onClick={() =>
            selectAuditCard({
              coverage: 'no_claims_yet',
              openQueue: 'noClaims',
              scrollTo: 'queues',
            })
          }
        >
          <div className="p-4 pb-2">
            <div className="text-sm text-muted-foreground">No claims yet</div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.noClaimsYet ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            Auth on file, zero clearinghouse-submitted rows — blank Claim_Status Caspio rows can still SDS
            <span className="mt-1 block text-[11px]">Click to filter · use SDS prepare in queue</span>
          </div>
        </button>
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-muted/40 ${
            coverageFilter === 'complete' ? 'ring-2 ring-emerald-400' : ''
          }`}
          onClick={() => selectAuditCard({ coverage: 'complete', scrollTo: 'members' })}
        >
          <div className="p-4 pb-2">
            <div className="text-sm text-muted-foreground">Claims complete</div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.complete ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            Every month claimed or no-work · claimable months stay in the member table
            <span className="mt-1 block text-[11px]">Click to filter member list</span>
          </div>
        </button>
      </div>

      {hasSavedRun ? (
        <Card className="border-violet-200/80">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Value at ${T2038_CLAIM_AUDIT_RATE_USD}/claim</CardTitle>
            <CardDescription>
              Blank Claim_Status = inputted in Caspio, not submitted · H2022 not-sent is all H2022 · others follow
              CalAIM_Status + auth filters
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                className={`rounded border border-amber-200 bg-amber-50/40 px-3 py-2 text-left transition hover:bg-amber-100/60 ${
                  coverageFilter === 'unsubmitted' ? 'ring-2 ring-amber-400' : ''
                }`}
                onClick={() =>
                  selectAuditCard({
                    coverage: 'unsubmitted',
                    status: 'Authorized',
                    openQueue: 'unsubmitted',
                    scrollTo: 'members',
                  })
                }
              >
                <div className="text-xs font-medium text-amber-950">
                  Inputted · no Claim_Status
                </div>
                <div className="text-2xl font-semibold tabular-nums">
                  {valueSummary.unsubmittedClaims ?? 0}{' '}
                  <span className="text-base font-medium text-amber-800/80">rows</span>
                </div>
                <div className="text-sm font-medium text-amber-900">
                  {formatUsd(valueSummary.unsubmittedAmountUsd)} · {valueSummary.unsubmittedMemberCount ?? 0}{' '}
                  member{(valueSummary.unsubmittedMemberCount ?? 0) === 1 ? '' : 's'}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Includes Authorization Ended so past-window back-claims can still go to SDS.
                  Blank Claim_Status rows · unique members
                </p>
              </button>
              <button
                type="button"
                className="rounded border border-violet-200 bg-violet-50/40 px-3 py-2 text-left transition hover:bg-violet-100/60"
                onClick={() =>
                  selectAuditCard({
                    coverage: 'unsubmitted',
                    status: 'H2022',
                    openQueue: 'h2022',
                    scrollTo: 'members',
                  })
                }
              >
                <div className="text-xs font-medium text-violet-950">H2022 not sent</div>
                <div className="text-2xl font-semibold tabular-nums">
                  {valueSummary.h2022UnsubmittedClaims}
                </div>
                <div className="text-sm font-medium text-violet-900">
                  {formatUsd(valueSummary.h2022UnsubmittedAmountUsd)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Blank Claim_Status on {valueSummary.h2022MemberCount} H2022 member
                  {valueSummary.h2022MemberCount === 1 ? '' : 's'} · click for member list
                </p>
              </button>
              <button
                type="button"
                className="rounded border border-sky-200 bg-sky-50/40 px-3 py-2 text-left transition hover:bg-sky-100/60"
                onClick={() =>
                  selectAuditCard({
                    coverage: 'no_work',
                    status: 'Authorized',
                    openQueue: 'noWork',
                    scrollTo: 'members',
                  })
                }
              >
                <div className="text-xs font-medium text-sky-950">Not claimable · no work</div>
                <div className="text-2xl font-semibold tabular-nums">{valueSummary.noWorkMonths}</div>
                <div className="text-sm font-medium text-sky-900">
                  {formatUsd(valueSummary.noWorkAmountUsd)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  No notes that month · click for members &amp; why
                </p>
              </button>
              <button
                type="button"
                className="rounded border border-emerald-200 bg-emerald-50/40 px-3 py-2 text-left transition hover:bg-emerald-100/60"
                onClick={() =>
                  selectAuditCard({
                    coverage: 'claimable',
                    status: 'Authorized',
                    openQueue: 'claimable',
                    scrollTo: 'members',
                  })
                }
              >
                <div className="text-xs font-medium text-emerald-950">Claimable · notes on file</div>
                <div className="text-2xl font-semibold tabular-nums">{valueSummary.claimableMonths}</div>
                <div className="text-sm font-medium text-emerald-900">
                  {formatUsd(valueSummary.claimableAmountUsd)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Notes that month · includes Authorization Ended for past auth-window back-claims
                </p>
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={queueSummary.readyToPushMembers.length === 0}
                onClick={() => openClaimableSubmit(queueSummary.readyToPushMembers)}
              >
                Preview &amp; push ready to Caspio ({queueSummary.readyToPushMonthTotal})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pushedLogLoading}
                onClick={() => void loadPushedLog()}
              >
                {pushedLogLoading ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Tool-pushed log / SDS
                {pushedClaimTargets.length ? ` (${pushedClaimTargets.length} in view)` : ''}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100"
                disabled={unsubmittedSdsLoading}
                onClick={() => void loadUnsubmittedSdsBatch()}
              >
                {unsubmittedSdsLoading ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Already inputted → SDS batch
                {(valueSummary.unsubmittedClaims ?? 0) > 0
                  ? ` (${valueSummary.unsubmittedClaims})`
                  : ''}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-rose-300 bg-rose-50 text-rose-950 hover:bg-rose-100"
                disabled={unsubmittedSdsLoading}
                onClick={() => void loadUnsubmittedSdsBatch({ selectAll: false })}
              >
                SDS resubmit
              </Button>
              <span className="self-center text-[11px] text-muted-foreground">
                Already in Caspio = SDS only · one batch check → Claim_Acceptance Pending + submit date
              </span>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div id="claim-audit-sds" className="scroll-mt-20 space-y-6">
      <KaiserSdsEdiFileLogCard getToken={getAdminToken} refreshToken={ediFileLogRefresh} />

      {hasSavedRun ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <button
              type="button"
              className="flex flex-1 items-start justify-between gap-3 text-left"
              onClick={() => setCms1500SampleOpen((open) => !open)}
              aria-expanded={cms1500SampleOpen}
            >
              <div>
                <CardTitle>Sample CMS-1500 claim</CardTitle>
                <CardDescription>
                  Collapsed by default. Expand to preview blank Claim_Status claims and confirm the
                  filled CMS-1500 matches the SDS 837P file before upload.
                </CardDescription>
              </div>
              {cms1500SampleOpen ? (
                <ChevronDown className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
              )}
            </button>
            {cms1500SampleOpen ? (
              <div className="flex flex-wrap items-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cms1500SampleLoading}
                  onClick={() => void loadCms1500Samples()}
                >
                  {cms1500SampleLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  Refresh sample
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cms1500Samples.findIndex((row) => row.id === cms1500SampleId) <= 0}
                  onClick={() => {
                    const index = cms1500Samples.findIndex((row) => row.id === cms1500SampleId);
                    const prev = cms1500Samples[index - 1];
                    if (prev) setCms1500SampleId(prev.id);
                  }}
                >
                  <ChevronLeft className="mr-1 h-4 w-4" />
                  Previous
                </Button>
                <label className="min-w-[16rem] space-y-1 text-sm">
                  <span className="text-xs text-muted-foreground">Claim to preview</span>
                  <select
                    className="block h-9 w-full rounded-md border bg-white px-2 text-sm"
                    value={cms1500SampleId}
                    disabled={!cms1500Samples.length}
                    onChange={(event) => setCms1500SampleId(event.target.value)}
                  >
                    {cms1500Samples.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.memberName || row.clientId2} · DOS {row.dateOfService || '—'} · PK{' '}
                        {row.caspioClaimPkId}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    cms1500Samples.findIndex((row) => row.id === cms1500SampleId) < 0 ||
                    cms1500Samples.findIndex((row) => row.id === cms1500SampleId) >=
                      cms1500Samples.length - 1
                  }
                  onClick={() => {
                    const index = cms1500Samples.findIndex((row) => row.id === cms1500SampleId);
                    const next = cms1500Samples[index + 1];
                    if (next) setCms1500SampleId(next.id);
                  }}
                >
                  Next
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            ) : null}
          </CardHeader>
          {cms1500SampleOpen ? (
            <CardContent className="space-y-3">
              {cms1500SampleLoading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading sample claim…
                </p>
              ) : cms1500SampleError ? (
                <p className="text-sm text-rose-700">{cms1500SampleError}</p>
              ) : cms1500Samples.length ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    Showing{' '}
                    {Math.max(1, cms1500Samples.findIndex((row) => row.id === cms1500SampleId) + 1)} of{' '}
                    {cms1500Samples.length} inputted claim{cms1500Samples.length === 1 ? '' : 's'}.
                  </p>
                  {cms1500Samples.find((row) => row.id === cms1500SampleId)?.sample ? (
                    <KaiserSdsCms1500Sample
                      sample={cms1500Samples.find((row) => row.id === cms1500SampleId)!.sample}
                    />
                  ) : null}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No blank Claim_Status claims ready for SDS right now. Push a claimable month or open
                  Already inputted → SDS batch, then refresh this sample.
                </p>
              )}
            </CardContent>
          ) : null}
        </Card>
      ) : null}
      </div>

      {pushedLogOpen ? (
        <Card className="border-emerald-200/80">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Tool-pushed claims log → SDS batch</CardTitle>
            <CardDescription>
              Claims this tool inserted into Caspio. Select rows for an 837P. Already-inputted blank
              Claim_Status rows use <span className="font-medium">Already inputted → SDS batch</span>{' '}
              instead — do not re-insert.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!pushedLog.length}
                onClick={() => setSelectedPushedLogIds(new Set(pushedLog.map((entry) => entry.id)))}
              >
                Select all ({pushedLog.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={selectedPushedLogIds.size === 0}
                onClick={() => setSelectedPushedLogIds(new Set())}
              >
                Clear selection
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isBuildingEdi || (selectedPushedLogIds.size === 0 && pushedClaimTargets.length === 0)}
                onClick={() => void downloadSelectedPushedClaimsEdi()}
              >
                {isBuildingEdi ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                SDS EDI for selected ({selectedPushedLogIds.size || 'all in view'})
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => void loadPushedLog()}>
                Refresh log
              </Button>
            </div>
            <div className="max-h-72 overflow-auto rounded border bg-white">
              {pushedLogLoading ? (
                <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading pushed claims…
                </div>
              ) : pushedLog.length === 0 ? (
                <p className="px-3 py-6 text-sm text-muted-foreground">
                  No pushed claims logged yet. Push a claimable month to Caspio first.
                </p>
              ) : (
                <ul className="divide-y text-xs">
                  {pushedLog.map((entry) => {
                    const selected = selectedPushedLogIds.has(entry.id);
                    return (
                      <li key={entry.id} className="flex items-start gap-2 px-3 py-2">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={(value) =>
                            togglePushedLogSelection(entry.id, value === true)
                          }
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-900">
                            {entry.memberName || entry.clientId2} · {entry.monthLabel || entry.monthKey}
                            {entry.wasRepushOverride ? (
                              <Badge variant="outline" className="ml-1.5 border-amber-300 bg-amber-50 text-amber-950">
                                override
                              </Badge>
                            ) : null}
                            {entry.shortGapAuthEndException ? (
                              <Badge variant="outline" className="ml-1.5 border-sky-300 bg-sky-50 text-sky-950">
                                auth-end short gap
                              </Badge>
                            ) : null}
                          </div>
                          <div className="text-muted-foreground">
                            {[
                              entry.clientId2,
                              entry.caspioDateOfService ? `DOS ${entry.caspioDateOfService}` : '',
                              entry.caspioClaimPkId ? `PK ${entry.caspioClaimPkId}` : '',
                              entry.caspioPushedAt
                                ? new Date(entry.caspioPushedAt).toLocaleString()
                                : '',
                              entry.actorName || entry.actorEmail || '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                          {entry.repushOverrideReason ? (
                            <div className="text-amber-900">Override: {entry.repushOverrideReason}</div>
                          ) : null}
                          {entry.shortGapAuthEndReason ? (
                            <div className="text-sky-900">{entry.shortGapAuthEndReason}</div>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {hasSavedRun ? (
        <Card id="kaiser-t2038-gap-queues" className="border-amber-200/80">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Gap months &amp; no claims yet</CardTitle>
            <CardDescription>
              For current filters
              {statusFilter !== 'all' ? ` · CalAIM_Status ${statusFilter}` : ''}
              {authFilter !== 'all' ? ` · auth ${authFilter}` : ''} · {queueSummary.scopedCount} members ·{' '}
              {queueSummary.totalOpenGapMonths} open gap month
              {queueSummary.totalOpenGapMonths === 1 ? '' : 's'} · {queueSummary.noClaimsMembers.length} no
              claims yet · {queueSummary.claimableMembers.length} awaiting Claim_Status ·{' '}
              {queueSummary.readyToPushMembers.length} ready to push ·{' '}
              {queueSummary.noWorkMembers.length} not claimable
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {queueSummary.gapMonthsByMonth.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pb-1">
                {queueSummary.gapMonthsByMonth.map((month) => (
                  <Badge
                    key={month.key}
                    variant="outline"
                    className="bg-amber-50 text-amber-950 border-amber-300 font-normal"
                  >
                    {month.label}
                    <span className="ml-1 text-amber-800/80">· {month.count}</span>
                  </Badge>
                ))}
              </div>
            ) : null}

            <div className="rounded border">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-amber-50/70"
                onClick={() => setSummaryGapsOpen((open) => !open)}
              >
                {summaryGapsOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="font-medium text-amber-950">Gap members</span>
                <Badge variant="outline" className="bg-amber-50 text-amber-950 border-amber-300">
                  {queueSummary.gapMembers.length}
                </Badge>
                <span className="truncate text-xs text-muted-foreground">
                  {queueSummary.totalOpenGapMonths} open gap month
                  {queueSummary.totalOpenGapMonths === 1 ? '' : 's'}
                </span>
              </button>
              {summaryGapsOpen ? (
                <div className="max-h-56 space-y-0.5 overflow-y-auto border-t bg-white px-2 py-1.5 text-xs">
                  {queueSummary.gapMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">No gap members in this filter set.</p>
                  ) : (
                    queueSummary.gapMembers.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-amber-50"
                        onClick={() =>
                          focusMemberInList({
                            id: member.id,
                            clientId2: member.clientId2,
                            name: member.name,
                            coverage: 'gaps_only',
                          })
                        }
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 text-muted-foreground sm:inline">
                          Auth {member.authorizationStart || '—'} → {member.authorizationEnd || '—'}
                        </span>
                        <span className="hidden shrink-0 text-muted-foreground md:inline">
                          First {member.firstClaimDate || '—'}
                        </span>
                        <span className="hidden shrink-0 text-muted-foreground lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-muted-foreground">
                          {member.months.map((month) => month.label).join(', ') || `${member.openGaps} gaps`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-emerald-200">
              <div className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:opacity-90"
                  onClick={() => setSummaryClaimableOpen((open) => !open)}
                >
                  {summaryClaimableOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-emerald-950">
                    Claimable for preview · pushed, blank Claim_Status
                  </span>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-950 border-emerald-300">
                    {queueSummary.claimableMembers.length}
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    {queueSummary.claimableMonthTotal} month
                    {queueSummary.claimableMonthTotal === 1 ? '' : 's'} · leaves when Claim_Status is set
                  </span>
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 shrink-0"
                  disabled={queueSummary.claimableMembers.length === 0}
                  onClick={() => openClaimableSubmit(queueSummary.claimableMembers, { previewPushed: true })}
                >
                  Preview pushed…
                </Button>
              </div>
              {summaryClaimableOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-emerald-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.claimableMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No Caspio-pushed claims with blank Claim_Status in this filter. They leave this list when
                      Claim_Status is set in Caspio.
                    </p>
                  ) : (
                    queueSummary.claimableMembers.map((member) => (
                      <div
                        key={`claimable-${member.id}`}
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 hover:bg-emerald-100/70"
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left"
                          onClick={() => openSdsSelectionForMember(member)}
                          title="Open SDS checkmark selection for this member’s blank Claim_Status rows"
                        >
                          <span className="min-w-0 truncate font-medium">{member.name}</span>
                          <span className="hidden shrink-0 lg:inline">
                            {statusLine(member.calaimStatus, member.kaiserStatus)}
                          </span>
                          <span className="text-emerald-900">{member.why}</span>
                          <span className="ml-auto min-w-0 truncate text-emerald-950">
                            {member.months.map((month) => month.label).join(', ')}
                          </span>
                        </button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 shrink-0 px-2 text-[11px]"
                          onClick={() => openClaimableSubmit([member], { previewPushed: true })}
                        >
                          Preview
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-sky-200">
              <div className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:opacity-90"
                  onClick={() => setSummaryNextClaimOpen((open) => !open)}
                >
                  {summaryNextClaimOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-sky-950">Next claim due · next open month</span>
                  <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                    {queueSummary.nextClaimDueMembers.length}
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    Past claimables done · show last Date_of_Service · push next month
                  </span>
                </button>
              </div>
              {summaryNextClaimOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-sky-50/40 px-2 py-1.5 text-xs">
                  {queueSummary.nextClaimDueMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No members ready for a future claim yet (need past gaps/claimables cleared and an open
                      next calendar month).
                    </p>
                  ) : (
                    queueSummary.nextClaimDueMembers.map((member) => (
                      <div
                        key={`nextdue-${member.id}`}
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 hover:bg-sky-100/70"
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left"
                          onClick={() =>
                            focusMemberInList({
                              id: member.id,
                              clientId2: member.clientId2,
                              name: member.name,
                              coverage: 'next_claim_due',
                            })
                          }
                        >
                          <span className="min-w-0 truncate font-medium">{member.name}</span>
                          <span className="shrink-0 text-sky-950">
                            Last DOS {member.lastClaimDate || '—'}
                            {member.daysSinceLastClaim != null
                              ? ` · ${member.daysSinceLastClaim}d ago`
                              : ''}
                          </span>
                          <span className="ml-auto min-w-0 truncate text-muted-foreground">
                            Eligible {member.nextClaimEligibleDate || '—'} · next{' '}
                            {member.nextClaimMonthKey || '—'}
                          </span>
                        </button>
                        {member.nextClaimMonthKey ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 shrink-0 px-2 text-[11px]"
                            onClick={() =>
                              openClaimableSubmit(undefined, {
                                single: {
                                  clientId2: member.clientId2,
                                  monthKey: member.nextClaimMonthKey,
                                  memberName: member.name,
                                },
                              })
                            }
                          >
                            Preview
                          </Button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-slate-300">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => setSummaryNoWorkOpen((open) => !open)}
              >
                {summaryNoWorkOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="font-medium text-slate-900">Not claimable · no work</span>
                <Badge variant="outline" className="bg-slate-100 text-slate-900 border-slate-300">
                  {queueSummary.noWorkMembers.length}
                </Badge>
                <span className="truncate text-xs text-muted-foreground">
                  {queueSummary.noWorkMonthTotal} month
                  {queueSummary.noWorkMonthTotal === 1 ? '' : 's'} · no notes that month · click to view
                </span>
              </button>
              {summaryNoWorkOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-slate-50/50 px-2 py-1.5 text-xs">
                  {queueSummary.noWorkMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No not-claimable (no notes) months in this filter set.
                    </p>
                  ) : (
                    queueSummary.noWorkMembers.map((member) => (
                      <button
                        key={`nowork-${member.id}`}
                        type="button"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left hover:bg-slate-100"
                        onClick={() =>
                          focusMemberInList({
                            id: member.id,
                            clientId2: member.clientId2,
                            name: member.name,
                            coverage: 'no_work',
                          })
                        }
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="text-slate-700">{member.why}</span>
                        <span className="ml-auto min-w-0 truncate text-slate-900">
                          {member.months.map((month) => month.label).join(', ')}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-rose-200">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:bg-rose-50/70"
                  onClick={() => setSummaryDuplicateMonthsOpen((open) => !open)}
                >
                  {summaryDuplicateMonthsOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-rose-950">Duplicate month claims</span>
                  <Badge variant="outline" className="bg-rose-50 text-rose-950 border-rose-300">
                    {queueSummary.duplicateMonthMembers.length} members
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    2+ Caspio rows in the same calendar month · blocked from SDS / new push for that month
                  </span>
                </button>
              </div>
              {summaryDuplicateMonthsOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-rose-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.duplicateMonthMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No members currently have more than one claim in the same calendar month.
                    </p>
                  ) : (
                    queueSummary.duplicateMonthMembers.map((member) => (
                      <div
                        key={`dup-month-${member.id}`}
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left"
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-rose-950">
                          {member.duplicates
                            .map(
                              (dup) =>
                                `${dup.monthKey} ×${dup.count}${
                                  dup.statuses.length ? ` (${dup.statuses.join(', ')})` : ''
                                }`
                            )
                            .join(' · ')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div id="claim-audit-sds-batch" className="scroll-mt-20 rounded border border-amber-200">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:bg-amber-50/70"
                  onClick={() => setSummaryUnsubmittedOpen((open) => !open)}
                >
                  {summaryUnsubmittedOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-amber-950">Inputted in Caspio · no Claim_Status</span>
                  <Badge variant="outline" className="bg-amber-50 text-amber-950 border-amber-300">
                    {queueSummary.unsubmittedMembers.length} members
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    {queueSummary.unsubmittedClaimTotal} Caspio row
                    {queueSummary.unsubmittedClaimTotal === 1 ? '' : 's'} · blank Claim_Status · last 3
                    mo · DOS ≤ today · ≥30d (or auth-end short gap) · one per month · SDS only
                  </span>
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0"
                  disabled={queueSummary.unsubmittedMembers.length === 0}
                  onClick={() => downloadUnsubmittedQueueCsv()}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 shrink-0"
                  disabled={unsubmittedSdsLoading}
                  onClick={() => void loadUnsubmittedSdsBatch()}
                >
                  {unsubmittedSdsLoading ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  SDS batch
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0"
                  disabled={unsubmittedSdsLoading}
                  onClick={() => void loadUnsubmittedSdsBatch({ selectAll: false })}
                >
                  SDS resubmit
                </Button>
              </div>
              {summaryUnsubmittedOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-amber-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.unsubmittedMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No blank Claim_Status rows claimable now (last 3 months, DOS ≤ today, ≥30 days
                      after last claimed DOS, one per month).
                    </p>
                  ) : (
                    queueSummary.unsubmittedMembers.map((member) => (
                      <button
                        key={`unsubmitted-${member.id}`}
                        type="button"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left hover:bg-amber-100/70"
                        onClick={() => openSdsSelectionForMember(member)}
                        title="Open SDS checkmark selection for this member"
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-amber-950">
                          {member.unsubmittedClaimCount} blank status
                          {member.unsubmittedClaimDates.length
                            ? ` · DOS ${member.unsubmittedClaimDates.slice(0, 4).join(', ')}${
                                member.unsubmittedClaimDates.length > 4 ? '…' : ''
                              }`
                            : ''}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}

              {unsubmittedSdsOpen ? (
                <div className="space-y-3 border-t border-amber-200 bg-white px-3 py-3">
                  <p className="text-xs text-amber-950">
                    These rows are already in Caspio with blank Claim_Status. Build SDS 837P only — do
                    not insert again. After portal upload, check the one batch confirm, then Update
                    Caspio: Claim_Status = Claim Submitted, Claim_Acceptance = Pending, and
                    Claim_Submit_Date_To_MCP = the date below.
                  </p>
                  <div className="flex flex-wrap items-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!unsubmittedSdsRows.length}
                      onClick={() =>
                        setSelectedUnsubmittedPkIds(
                          new Set(unsubmittedSdsRows.map((row) => row.caspioClaimPkId))
                        )
                      }
                    >
                      Select all ({unsubmittedSdsRows.length})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={selectedUnsubmittedPkIds.size === 0}
                      onClick={() => setSelectedUnsubmittedPkIds(new Set())}
                    >
                      Clear
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBuildingEdi || selectedUnsubmittedPkIds.size === 0}
                      onClick={() => void downloadUnsubmittedSdsEdi()}
                    >
                      {isBuildingEdi ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      SDS EDI ({selectedUnsubmittedPkIds.size})
                    </Button>
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="text-muted-foreground">Claim_Submit_Date_To_MCP</span>
                      <Input
                        type="date"
                        className="h-8 w-[11rem] bg-white"
                        value={sdsSubmitDate}
                        onChange={(event) => setSdsSubmitDate(event.target.value)}
                      />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void loadUnsubmittedSdsBatch()}
                    >
                      Refresh
                    </Button>
                  </div>
                  {lastSdsBatchPkIds.length > 0 ? (
                    <div className="rounded border border-amber-300 bg-amber-50/80 px-3 py-2 space-y-2">
                      <label className="flex items-start gap-2 text-sm text-amber-950">
                        <Checkbox
                          checked={sdsBatchUploadConfirmed}
                          onCheckedChange={(value) => setSdsBatchUploadConfirmed(value === true)}
                          className="mt-0.5"
                        />
                        <span>
                          I uploaded this SDS batch to the portal ({lastSdsBatchPkIds.length} claim
                          {lastSdsBatchPkIds.length === 1 ? '' : 's'} in the last EDI download). One
                          check covers the whole batch.
                        </span>
                      </label>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={
                          isMarkingSdsSubmitted ||
                          !sdsBatchUploadConfirmed ||
                          lastSdsBatchPkIds.length === 0
                        }
                        onClick={() => void markSelectedSdsSubmitted()}
                      >
                        {isMarkingSdsSubmitted ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        Update Caspio for batch · Pending + submit date (
                        {lastSdsBatchPkIds.length})
                      </Button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isMarkingSdsSubmitted || selectedUnsubmittedPkIds.size === 0}
                        onClick={() => void markSelectedSdsSubmitted()}
                      >
                        {isMarkingSdsSubmitted ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        Update Caspio · Pending + submit date ({selectedUnsubmittedPkIds.size})
                      </Button>
                    </div>
                  )}
                  <div className="max-h-72 overflow-auto rounded border">
                    {unsubmittedSdsLoading ? (
                      <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading blank Claim_Status
                        claims…
                      </div>
                    ) : unsubmittedSdsRows.length === 0 ? (
                      <p className="px-3 py-6 text-sm text-muted-foreground">
                        No blank Claim_Status claims in inventory.
                      </p>
                    ) : (
                      <ul className="divide-y text-xs">
                        {unsubmittedSdsRows.map((row) => {
                          const selected = selectedUnsubmittedPkIds.has(row.caspioClaimPkId);
                          return (
                            <li
                              key={row.caspioClaimPkId}
                              className="flex items-start gap-2 px-3 py-2"
                            >
                              <Checkbox
                                checked={selected}
                                onCheckedChange={(value) => {
                                  setSelectedUnsubmittedPkIds((prev) => {
                                    const next = new Set(prev);
                                    if (value === true) next.add(row.caspioClaimPkId);
                                    else next.delete(row.caspioClaimPkId);
                                    return next;
                                  });
                                }}
                                className="mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-slate-900">
                                  {row.memberName || row.clientId2} ·{' '}
                                  {row.monthLabel || row.monthKey || '—'}
                                </div>
                                <div className="text-muted-foreground">
                                  {[
                                    row.clientId2,
                                    row.caspioDateOfService
                                      ? `DOS ${row.caspioDateOfService}`
                                      : '',
                                    `PK ${row.caspioClaimPkId}`,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 shrink-0"
                                disabled={isBuildingEdi}
                                onClick={() => {
                                  setSelectedUnsubmittedPkIds(new Set([row.caspioClaimPkId]));
                                  void (async () => {
                                    const user = auth.currentUser;
                                    if (!user) return;
                                    setIsBuildingEdi(true);
                                    try {
                                      const idToken = await user.getIdToken();
                                      const response = await fetch(
                                        '/api/admin/kaiser-t2038-claim-submit',
                                        {
                                          method: 'POST',
                                          headers: {
                                            Authorization: `Bearer ${idToken}`,
                                            'Content-Type': 'application/json',
                                          },
                                          body: JSON.stringify({
                                            action: 'edi_unsubmitted',
                                            claimPkIds: [row.caspioClaimPkId],
                                            fileName: `kaiser-t2038-sds-${row.caspioClaimPkId}-${new Date()
                                              .toISOString()
                                              .slice(0, 10)}.edi`,
                                          }),
                                        }
                                      );
                                      const body = await response.json().catch(() => ({}));
                                      if (!response.ok || !body?.success) {
                                        throw new Error(String(body?.error || `HTTP ${response.status}`));
                                      }
                                      const edi = String(body.edi || '');
                                      if (!edi) {
                                        throw new Error(
                                          String(body.error || 'EDI builder returned an empty file.')
                                        );
                                      }
                                      downloadBlobFile(
                                        `kaiser-t2038-sds-${row.caspioClaimPkId}-${new Date()
                                          .toISOString()
                                          .slice(0, 10)}.edi`,
                                        new Blob([edi], { type: 'text/plain;charset=utf-8' })
                                      );
                                      setEdiFileLogRefresh((value) => value + 1);
                                    } catch (err: unknown) {
                                      toast({
                                        title: 'SDS EDI failed',
                                        description: String(
                                          (err as { message?: string })?.message || err
                                        ),
                                        variant: 'destructive',
                                      });
                                    } finally {
                                      setIsBuildingEdi(false);
                                    }
                                  })();
                                }}
                              >
                                SDS EDI
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-2 rounded border border-rose-200 bg-rose-50/40 px-3 py-3">
                    <p className="text-xs text-rose-950">
                      SDS resubmit — claims this tool already marked Claim Submitted (last 30 days).
                      If SDS rejected Shannon / Perez, check one claim at a time, download 837P, and
                      upload again. Reopen Claim_Status only when the first SDS upload did not stick.
                    </p>
                    <div className="flex flex-wrap items-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!sdsResubmitRows.length}
                        onClick={() =>
                          setSelectedSdsResubmitPkIds(
                            new Set(sdsResubmitRows.map((row) => row.caspioClaimPkId))
                          )
                        }
                      >
                        Select all ({sdsResubmitRows.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={selectedSdsResubmitPkIds.size === 0}
                        onClick={() => setSelectedSdsResubmitPkIds(new Set())}
                      >
                        Clear
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBuildingEdi || selectedSdsResubmitPkIds.size === 0}
                        onClick={() => void downloadSdsResubmitEdi()}
                      >
                        {isBuildingEdi ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        SDS EDI ({selectedSdsResubmitPkIds.size})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isReopeningSds || selectedSdsResubmitPkIds.size === 0}
                        onClick={() => void reopenSelectedSdsClaims()}
                      >
                        {isReopeningSds ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        Reopen blank Claim_Status ({selectedSdsResubmitPkIds.size})
                      </Button>
                    </div>
                    <div className="max-h-72 overflow-auto rounded border bg-white">
                      {unsubmittedSdsLoading ? (
                        <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" /> Loading SDS resubmit claims…
                        </div>
                      ) : sdsResubmitRows.length === 0 ? (
                        <p className="px-3 py-6 text-sm text-muted-foreground">
                          No recent SDS-marked claims to resubmit.
                        </p>
                      ) : (
                        <ul className="divide-y text-xs">
                          {sdsResubmitRows.map((row) => {
                            const selected = selectedSdsResubmitPkIds.has(row.caspioClaimPkId);
                            return (
                              <li
                                key={`resubmit-${row.caspioClaimPkId}`}
                                className="flex items-start gap-2 px-3 py-2"
                              >
                                <Checkbox
                                  checked={selected}
                                  onCheckedChange={(value) => {
                                    setSelectedSdsResubmitPkIds((prev) => {
                                      const next = new Set(prev);
                                      if (value === true) next.add(row.caspioClaimPkId);
                                      else next.delete(row.caspioClaimPkId);
                                      return next;
                                    });
                                  }}
                                  className="mt-0.5"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium text-slate-900">
                                    {row.memberName || row.clientId2} ·{' '}
                                    {row.monthLabel || row.monthKey || '—'}
                                  </div>
                                  <div className="text-muted-foreground">
                                    {[
                                      row.clientId2,
                                      row.caspioDateOfService
                                        ? `DOS ${row.caspioDateOfService}`
                                        : '',
                                      `PK ${row.caspioClaimPkId}`,
                                      row.claimStatus || 'Claim Submitted',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 shrink-0"
                                  disabled={isBuildingEdi}
                                  onClick={() => {
                                    setSelectedSdsResubmitPkIds(new Set([row.caspioClaimPkId]));
                                    void downloadSdsResubmitEdi([row.caspioClaimPkId]);
                                  }}
                                >
                                  SDS EDI
                                </Button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rounded border border-violet-200">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-violet-50/70"
                onClick={() => setSummaryH2022UnsentOpen((open) => !open)}
              >
                {summaryH2022UnsentOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="font-medium text-violet-950">H2022 not sent</span>
                <Badge variant="outline" className="bg-violet-50 text-violet-950 border-violet-300">
                  {queueSummary.h2022UnsentMembers.length}
                </Badge>
                <span className="truncate text-xs text-muted-foreground">
                  Blank Claim_Status on H2022 · all filters ignored for this list
                </span>
              </button>
              {summaryH2022UnsentOpen ? (
                <div className="max-h-56 space-y-0.5 overflow-y-auto border-t bg-violet-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.h2022UnsentMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No H2022 members with blank Claim_Status rows.
                    </p>
                  ) : (
                    queueSummary.h2022UnsentMembers.map((member) => (
                      <button
                        key={`h2022-unsent-${member.id}`}
                        type="button"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left hover:bg-violet-100/70"
                        onClick={() =>
                          focusMemberInList({
                            id: member.id,
                            clientId2: member.clientId2,
                            name: member.name,
                            coverage: 'all',
                            status: 'H2022',
                          })
                        }
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-violet-950">
                          {member.unsubmittedClaimCount} not sent
                          {member.unsubmittedClaimDates.length
                            ? ` · DOS ${member.unsubmittedClaimDates.slice(0, 4).join(', ')}${
                                member.unsubmittedClaimDates.length > 4 ? '…' : ''
                              }`
                            : ''}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div
              className={`rounded border border-sky-200 ${
                coverageFilter === 'no_claims_yet' ? 'ring-2 ring-sky-300' : ''
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:bg-sky-50/70"
                  onClick={() => {
                    const next = !summaryNoClaimsOpen;
                    setSummaryNoClaimsOpen(next);
                    if (next) {
                      selectAuditCard({
                        coverage: 'no_claims_yet',
                        openQueue: 'noClaims',
                        scrollTo: 'members',
                      });
                    }
                  }}
                >
                  {summaryNoClaimsOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-sky-950">No claims yet</span>
                  <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                    {queueSummary.noClaimsMembers.length}
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    Authorized / H2022 with no clearinghouse claims on file
                  </span>
                </button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 shrink-0"
                  disabled={
                    unsubmittedSdsLoading ||
                    !queueSummary.noClaimsMembers.some((m) => Number(m.unsubmittedClaimCount || 0) > 0)
                  }
                  title="Prepare SDS 837P for no-claims-yet members who already have blank Claim_Status in Caspio"
                  onClick={() => {
                    selectAuditCard({
                      coverage: 'no_claims_yet',
                      openQueue: 'noClaims',
                      scrollTo: 'queues',
                    });
                    const clientIds = queueSummary.noClaimsMembers
                      .filter((m) => Number(m.unsubmittedClaimCount || 0) > 0)
                      .map((m) => m.clientId2)
                      .filter(Boolean) as string[];
                    void loadUnsubmittedSdsBatch({ preferClientId2s: clientIds });
                  }}
                >
                  {unsubmittedSdsLoading ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  SDS prepare
                </Button>
              </div>
              {summaryNoClaimsOpen ? (
                <div className="max-h-56 space-y-0.5 overflow-y-auto border-t bg-sky-50/40 px-2 py-1.5 text-xs">
                  {queueSummary.noClaimsMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No Authorized / H2022 members missing clearinghouse claims in this filter set.
                    </p>
                  ) : (
                    queueSummary.noClaimsMembers.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-sky-100/80"
                        onClick={() => {
                          if (Number(member.unsubmittedClaimCount || 0) > 0) {
                            openSdsSelectionForMember(member);
                          } else {
                            focusMemberInList({
                              id: member.id,
                              clientId2: member.clientId2,
                              name: member.name,
                              coverage: 'no_claims_yet',
                            });
                          }
                        }}
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 text-muted-foreground sm:inline">
                          Auth {member.authorizationStart || '—'} → {member.authorizationEnd || '—'}
                        </span>
                        <span className="hidden shrink-0 text-muted-foreground md:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto shrink-0 text-muted-foreground">
                          Client_ID2 {member.clientId2 || 'none yet'} ·{' '}
                          {member.unsubmittedClaimCount
                            ? `${member.unsubmittedClaimCount} in Caspio, not sent to clearinghouse`
                            : 'No claims on file'}
                        </span>
                      </button>
                    ))
                  )}
                  {queueSummary.hiddenNoClaims.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-sky-200 px-1 pt-2 pb-1 text-muted-foreground">
                      <span>
                        Hidden by filters:{' '}
                        {queueSummary.hiddenNoClaims.map(([label, count]) => `${label} ${count}`).join(' · ')}
                      </span>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs"
                        onClick={() => {
                          setStatusFilter('all');
                          setAuthFilter('all');
                          setCoverageFilter('no_claims_yet');
                        }}
                      >
                        Show all statuses
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-rose-200">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-rose-50/70"
                onClick={() => setSummaryExAuthOpen((open) => !open)}
              >
                {summaryExAuthOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="font-medium text-rose-950">Auth ended — still claimable</span>
                <Badge variant="outline" className="bg-rose-50 text-rose-950 border-rose-300">
                  {queueSummary.exAuthGapMembers.length}
                </Badge>
                <span className="truncate text-xs text-muted-foreground">
                  T2038 dates ended (incl. H2022) · billed before ·{' '}
                  {queueSummary.exAuthOpenGapMonths} open/claimable month
                  {queueSummary.exAuthOpenGapMonths === 1 ? '' : 's'} (last 3 mo, all filters ignored)
                </span>
              </button>
              {summaryExAuthOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-rose-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.exAuthGapMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No auth-ended members (including H2022) with recent open gaps or unpushed claimable
                      months. Blank Claim_Status rows still show under H2022 not sent / Inputted.
                    </p>
                  ) : (
                    queueSummary.exAuthGapMembers.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left hover:bg-rose-100/70"
                        onClick={() =>
                          focusMemberInList({
                            id: member.id,
                            clientId2: member.clientId2,
                            name: member.name,
                            coverage: 'gaps_only',
                            status: 'all',
                            auth: 'all',
                          })
                        }
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <Badge variant="outline" className={`${STATUS_BLUE} font-normal`}>
                          {member.calaimStatus || 'No CalAIM_Status'}
                        </Badge>
                        <Badge variant="outline" className={`${STATUS_BLUE} font-normal`}>
                          Kaiser {member.kaiserStatus || '—'}
                        </Badge>
                        <span className="text-muted-foreground">
                          Auth {member.authorizationStart || '—'} → {member.authorizationEnd || '—'}
                        </span>
                        <span className="text-muted-foreground">
                          First {member.firstClaimDate || '—'} · Last {member.lastClaimDate || '—'}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-rose-900">
                          Still open: {member.months.map((month) => month.label).join(', ') || `${member.openGaps}`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            Default shows open gaps after the first claim, plus new auths with no claims submitted yet.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Last name</span>
            <Input
              value={lastNameFilter}
              onChange={(event) => setLastNameFilter(event.target.value)}
              placeholder="e.g. Davis"
              className="w-40"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">MRN</span>
            <Input
              value={mrnFilter}
              onChange={(event) => setMrnFilter(event.target.value)}
              placeholder="Kaiser MRN"
              className="w-44"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Search</span>
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name, Client_ID2, auth #"
              className="w-56"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Claim coverage</span>
            <select
              className="block h-10 rounded-md border bg-white px-3 text-sm"
              value={coverageFilter}
              onChange={(event) => setCoverageFilter(event.target.value as CoverageFilter)}
            >
              <option value="incomplete">Gaps + claimable + no claims yet</option>
              <option value="gaps_only">Gaps only</option>
              <option value="claimable">Claimable (notes that month)</option>
              <option value="unsubmitted">Inputted in Caspio · no Claim_Status</option>
              <option value="no_work">Not claimable (no notes / no work)</option>
              <option value="no_claims_yet">No claims only</option>
              <option value="next_claim_due">Next claim due (next open month)</option>
              <option value="complete">Complete / justified</option>
              <option value="all">All members</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Authorization</span>
            <select
              className="block h-10 rounded-md border bg-white px-3 text-sm"
              value={authFilter}
              onChange={(event) => setAuthFilter(event.target.value as AuthFilter)}
            >
              <option value="all">Open + ended</option>
              <option value="open">Open auth only</option>
              <option value="ended">Auth ended only</option>
              <option value="missing_dates">Missing auth dates</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">CalAIM_Status</span>
            <select
              className="block h-10 min-w-[12rem] rounded-md border bg-white px-3 text-sm"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            >
              <option value="all">All statuses</option>
              <option value="Authorized">Authorized + H2022 (+ Ended on submit queues)</option>
              {statusOptions
                .filter(([label]) => {
                  const n = normalizeStatus(label);
                  return n !== 'authorized' && n !== 'h2022';
                })
                .map(([label, count]) => (
                  <option key={label} value={label}>
                    {label}
                    {count ? ` (${count})` : ''}
                  </option>
                ))}
            </select>
          </label>
          <div className="text-sm text-muted-foreground pb-2">
            Showing {filteredRows.length} of {rows.length}
            {statusFilter !== 'all' ? ` · ${statusFilter}` : ''}
            {(coverageFilter === 'unsubmitted' || coverageFilter === 'claimable') &&
            normalizeStatus(statusFilter) === 'authorized'
              ? ' · Authorization Ended kept for submit'
              : ''}
          </div>
        </CardContent>
      </Card>

      <Card id="kaiser-t2038-members">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1.5">
            <CardTitle>Members</CardTitle>
            <CardDescription>
              Expand a row for the month grid (claimed / not claimed + DOS) and No claim / Claimable checkoffs.
              Download exports the current filter (member, DOB, MRN, dates of service, etc.).
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={filteredRows.length === 0}
            onClick={() => downloadCurrentFilterCsv()}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Download CSV ({filteredRows.length})
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {isLoading && rows.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading Kaiser members and T2038 claims…
            </div>
          ) : null}
          {!isLoading && filteredRows.length === 0 ? (
            <div className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">
              No members match these filters.
            </div>
          ) : null}
          {filteredRows.map((row) => {
            const badge = windowBadge(row);
            const calaimBadge = calaimStatusBadge(row.calaimStatus);
            const kaiserBadge = kaiserStatusBadge(row.kaiserStatus);
            const expanded = expandedId === row.id;
            const gapMonths = (row.months || []).filter((month) => month.status === 'missing');
            const gapMonthLabels = gapMonths.map((month) => month.label || month.monthKey);
            const claimableMonths = (row.months || []).filter((month) => isUnpushedClaimableMonth(month));
            const claimableMonthLabels = claimableMonths.map((month) => month.label || month.monthKey);
            const noWorkMonths = (row.months || []).filter(
              (month) => month.status === 'justified' && isNoWorkJustification(month.justificationReason)
            );
            const isCompactQueueRow =
              row.noClaimsYet || gapMonthLabels.length > 0 || claimableMonthLabels.length > 0;
            return (
              <div key={row.id} className="rounded border">
                <div
                  className={`flex w-full items-stretch gap-1 px-1 ${
                    isCompactQueueRow && !expanded ? 'py-1' : 'py-1.5'
                  }`}
                >
                  <button
                    type="button"
                    className={`flex min-w-0 flex-1 items-center gap-3 rounded px-2 text-left hover:bg-muted/40 ${
                      isCompactQueueRow && !expanded ? 'py-1.5' : 'items-start py-2'
                    }`}
                    onClick={() => setExpandedId(expanded ? '' : row.id)}
                  >
                    <span className="shrink-0 text-muted-foreground">
                      {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </span>
                    <div className={`min-w-0 flex-1 ${isCompactQueueRow && !expanded ? '' : 'space-y-1'}`}>
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="truncate font-medium">{row.memberName || row.clientId2}</span>
                        <Badge variant="outline" className={badge.className}>
                          {badge.label}
                        </Badge>
                        <Badge variant="outline" className={calaimBadge.className} title="CalAIM_Status">
                          {calaimBadge.label}
                        </Badge>
                        {row.kaiserStatus ? (
                          <Badge variant="outline" className={kaiserBadge.className} title="Kaiser_Status">
                            {kaiserBadge.label}
                          </Badge>
                        ) : null}
                        {row.noClaimsYet ? (
                          <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                            No claims yet
                          </Badge>
                        ) : row.openMissingMonthCount > 0 ? (
                          <Badge variant="outline" className="bg-amber-50 text-amber-950 border-amber-300">
                            {row.openMissingMonthCount} gap month{row.openMissingMonthCount === 1 ? '' : 's'}
                          </Badge>
                        ) : null}
                        {claimableMonthLabels.length > 0 ? (
                          <Badge variant="outline" className="bg-violet-50 text-violet-950 border-violet-300">
                            {claimableMonthLabels.length} claimable
                          </Badge>
                        ) : null}
                        {row.futureClaimDue ? (
                          <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                            Next claim due
                          </Badge>
                        ) : null}
                        {!row.noClaimsYet &&
                        row.openMissingMonthCount <= 0 &&
                        claimableMonthLabels.length === 0 &&
                        row.claimsComplete &&
                        !row.futureClaimDue ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-900 border-emerald-300">
                            Claims complete
                          </Badge>
                        ) : null}
                        {isCompactQueueRow && !expanded ? (
                          <>
                            <span className="hidden text-xs text-muted-foreground md:inline">
                              {row.clientId2 || '—'}
                            </span>
                            <span className="min-w-0 truncate text-xs text-muted-foreground">
                              Auth {row.authorizationStart || '—'} → {row.authorizationEnd || '—'}
                            </span>
                            <span className="min-w-0 truncate text-xs text-muted-foreground">
                              {row.noClaimsYet
                                ? 'First claim —'
                                : `First claim ${row.firstClaimDate || '—'}`}
                            </span>
                            {row.noClaimsYet ? (
                              <span className="truncate text-xs text-sky-900/80">
                                {row.unsubmittedClaimCount
                                  ? `No clearinghouse claims · ${row.unsubmittedClaimCount} Caspio-only (blank Claim_Status)`
                                  : 'No claims on file'}
                              </span>
                            ) : gapMonthLabels.length > 0 || claimableMonthLabels.length > 0 ? (
                              <span className="min-w-0 truncate text-xs">
                                {gapMonthLabels.length > 0 ? (
                                  <span className="text-amber-900">Gaps {gapMonthLabels.join(' · ')}</span>
                                ) : null}
                                {gapMonthLabels.length > 0 && claimableMonthLabels.length > 0 ? ' · ' : ''}
                                {claimableMonthLabels.length > 0 ? (
                                  <span className="text-violet-900">
                                    Claimable {claimableMonthLabels.join(' · ')}
                                  </span>
                                ) : null}
                              </span>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                      {(!isCompactQueueRow || expanded) && (
                        <>
                          <div className="text-xs text-muted-foreground">
                            Client_ID2 {row.clientId2 || '—'}
                            {row.mrn ? ` · MRN ${row.mrn}` : ''} · Auth {row.authorizationStart || '—'} →{' '}
                            {row.authorizationEnd || '—'}
                            {row.authorizationNumber ? ` · #${row.authorizationNumber}` : ''} · CalAIM_Status{' '}
                            <span className="font-medium text-blue-700">{row.calaimStatus || '—'}</span>
                            {row.kaiserStatus ? (
                              <>
                                {' · Kaiser_Status '}
                                <span className="font-medium text-blue-700">{row.kaiserStatus}</span>
                              </>
                            ) : null}
                          </div>
                        <div className="text-xs">
                          {row.noClaimsYet
                            ? row.unsubmittedClaimCount
                              ? `No clearinghouse claims on file — ${row.unsubmittedClaimCount} Caspio-only row(s) with blank Claim_Status (not sent to clearinghouse; DOS ${
                                  (row.unsubmittedClaimDates || []).join(', ') || '—'
                                })`
                              : 'No CalAIM_Claim_Submit_T2038 rows on file (Authorized / H2022)'
                            : `First ${row.firstClaimDate || '—'} · Last DOS ${
                                lastClaimDateFor(row) || '—'
                              }${
                                row.daysSinceLastClaim != null ? ` (${row.daysSinceLastClaim}d ago)` : ''
                              }${
                                row.nextClaimEligibleDate
                                  ? ` · Next eligible ${row.nextClaimEligibleDate}`
                                  : ''
                              } · Gap window ${row.gapStartMonthKey || '—'} → auth end/today · Claimed ${
                                row.claimedMonthCount
                              } · Justified ${row.justifiedMonthCount} · Open gaps ${row.openMissingMonthCount}`}
                        </div>
                        {row.futureClaimDue && row.nextClaimMonthKey ? (
                          <div className="pt-0.5 text-[11px] font-medium text-sky-950">
                            Future claim ready · {row.nextClaimMonthKey} (last DOS{' '}
                            {lastClaimDateFor(row) || '—'}, next open month)
                          </div>
                        ) : null}
                        {!row.noClaimsYet &&
                        (gapMonthLabels.length > 0 || claimableMonthLabels.length > 0) ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {gapMonthLabels.length > 0 ? (
                              <>
                                <span className="text-[11px] font-medium text-amber-900">Gaps:</span>
                                {gapMonthLabels.map((label) => (
                                  <Badge
                                    key={`${row.id}-gap-${label}`}
                                    variant="outline"
                                    className="bg-amber-50 text-amber-950 border-amber-300 text-[11px] font-normal"
                                  >
                                    {label}
                                  </Badge>
                                ))}
                              </>
                            ) : null}
                            {claimableMonthLabels.length > 0 ? (
                              <>
                                <span className="text-[11px] font-medium text-violet-900">Claimable:</span>
                                {claimableMonthLabels.map((label) => (
                                  <Badge
                                    key={`${row.id}-claimable-${label}`}
                                    variant="outline"
                                    className="bg-violet-50 text-violet-950 border-violet-300 text-[11px] font-normal"
                                  >
                                    {label}
                                  </Badge>
                                ))}
                              </>
                            ) : null}
                          </div>
                        ) : null}
                        </>
                      )}
                    </div>
                  </button>
                  <div className="flex shrink-0 flex-col justify-center gap-1 py-1 pr-2">
                    {row.futureClaimDue && row.nextClaimMonthKey ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={(e) => {
                          e.stopPropagation();
                          openClaimableSubmit(undefined, {
                            single: {
                              clientId2: row.clientId2,
                              monthKey: row.nextClaimMonthKey!,
                              memberName: row.memberName,
                            },
                          });
                        }}
                      >
                        Preview / Push
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={!String(row.clientId2 || '').trim()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void openMemberNotes(row);
                      }}
                      title="View member notes (same as Kaiser Tracker)"
                    >
                      <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                      Notes
                    </Button>
                  </div>
                </div>

                {expanded ? (
                  <div className="space-y-4 border-t bg-slate-50/60 px-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-medium">
                        {row.noClaimsYet
                          ? 'No claim months yet'
                          : 'Months — check No claim or Claimable'}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!String(row.clientId2 || '').trim()}
                          onClick={() => void openMemberNotes(row)}
                          title="View member notes (same as Kaiser Tracker)"
                        >
                          <MessageSquare className="mr-2 h-3.5 w-3.5" />
                          Notes
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoading || refreshingMemberId === row.id}
                          onClick={() => void refreshMemberClaims(row)}
                        >
                          {refreshingMemberId === row.id ? (
                            <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="mr-2 h-3.5 w-3.5" />
                          )}
                          Refresh claims
                        </Button>
                        {(row.months || []).some((month) => month.caspioPushedAt) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pushedLogLoading}
                            onClick={() => void loadPushedLog()}
                            title="Open pushed claims log to select SDS EDI batch"
                          >
                            <Download className="mr-2 h-3.5 w-3.5" />
                            SDS log
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <div>
                      {row.noClaimsYet ? (
                        <div className="rounded border border-sky-200 bg-sky-50/80 p-3 text-xs text-muted-foreground">
                          No clearinghouse-submitted claims on file for this Client_ID2 / MRN
                          {row.unsubmittedClaimCount
                            ? ` — ${row.unsubmittedClaimCount} row(s) exist in Caspio with blank Claim_Status (not sent to clearinghouse yet)`
                            : ''}
                          . Use <span className="font-medium">Refresh claims</span> to live-check Caspio (covers older
                          Payment Received rows below the incremental PK cursor).
                        </div>
                      ) : null}
                      {!row.noClaimsYet && row.months.length === 0 ? (
                        <div className="text-xs text-muted-foreground">
                          No gap months to show — add T2038 authorization dates or confirm claim DOS fields.
                        </div>
                      ) : null}
                      {!row.noClaimsYet && row.months.length > 0 ? (
                        <div className="overflow-x-auto rounded border bg-white">
                          <div className="min-w-[40rem]">
                            <div className="flex h-8 items-center gap-3 border-b bg-muted/40 px-3 text-[11px] font-medium text-muted-foreground">
                              <span className="w-24 shrink-0">Month</span>
                              <span className="w-20 shrink-0">Status</span>
                              <span className="ml-auto flex shrink-0 items-center gap-3">
                                <span className="w-[4.25rem] text-center">No claim</span>
                                <span className="w-[4.75rem] text-center">Claimable</span>
                                <span className="w-[7.25rem] text-right">Preview / Push</span>
                              </span>
                            </div>
                            {row.months.map((month) => {
                              const draftKey = `${row.clientId2}__${month.monthKey}`;
                              const isSaving = savingKey === draftKey;
                              const isClaimed = month.status === 'claimed';
                              const isNoWork =
                                month.status === 'justified' && isNoWorkJustification(month.justificationReason);
                              const isJustified = month.status === 'justified';
                              const isStaffNoClaim = isJustified && !isNoWork;
                              const isClaimable = month.status === 'claimable';
                              const isPushed = Boolean(month.caspioPushedAt);
                              const noNotes = month.noteEvidence === 'no_notes';
                              const pushReady =
                                isClaimable &&
                                !isPushed &&
                                !isClaimed &&
                                Boolean(row.clientId2) &&
                                isMonthPushReadyNow(row, month.monthKey);
                              const canPush = pushReady;
                              const statusLabel = isClaimed
                                ? 'claimed'
                                : isPushed
                                  ? 'pushed'
                                  : isNoWork
                                    ? 'not claimable'
                                    : isJustified
                                      ? 'no claim'
                                      : isClaimable
                                        ? 'claimable'
                                        : 'not claimed';
                              return (
                                <div
                                  key={month.monthKey}
                                  className={`flex min-h-9 flex-col gap-0.5 border-t px-3 py-1.5 text-sm ${
                                    isPushed
                                      ? 'bg-emerald-50/50'
                                      : month.status === 'missing'
                                        ? 'bg-amber-50/40'
                                        : isClaimable
                                          ? 'bg-violet-50/50'
                                          : isNoWork
                                            ? 'bg-slate-50/70'
                                            : isJustified
                                              ? 'bg-sky-50/40'
                                              : ''
                                  }`}
                                >
                                  <div className="flex items-center gap-3">
                                  <span className="w-24 shrink-0 truncate font-medium">{month.label}</span>
                                  <Badge
                                    variant="outline"
                                    className={`w-20 shrink-0 justify-center text-[10px] ${
                                      isClaimed || isPushed
                                        ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                        : isClaimable
                                          ? 'bg-violet-50 text-violet-900 border-violet-300'
                                          : isNoWork
                                            ? 'bg-slate-100 text-slate-800'
                                            : isJustified
                                              ? 'bg-sky-50 text-sky-900'
                                              : 'bg-amber-50 text-amber-950 border-amber-300'
                                    }`}
                                  >
                                    {statusLabel}
                                  </Badge>
                                  <span className="ml-auto flex shrink-0 items-center gap-3">
                                    <label
                                      className="flex w-[4.25rem] cursor-pointer items-center justify-center gap-1 text-[11px]"
                                      title="Staff: no claim this month"
                                    >
                                      <Checkbox
                                        checked={isStaffNoClaim && !isPushed}
                                        disabled={isSaving || isClaimed || isPushed}
                                        onCheckedChange={(checked) => {
                                          if (checked === true) {
                                            void saveMonthDisposition(row, month.monthKey, {
                                              disposition: 'justified',
                                            });
                                          } else if (isJustified) {
                                            void saveMonthDisposition(row, month.monthKey, { clear: true });
                                          }
                                        }}
                                      />
                                    </label>
                                    <label
                                      className="flex w-[4.75rem] cursor-pointer items-center justify-center gap-1 text-[11px]"
                                      title={
                                        noNotes && !isClaimable
                                          ? 'No member notes that month — check to mark claimable as staff override'
                                          : undefined
                                      }
                                    >
                                      <Checkbox
                                        checked={isClaimable}
                                        disabled={isSaving || isClaimed || isPushed}
                                        onCheckedChange={(checked) => {
                                          if (checked === true) {
                                            if (noNotes) {
                                              const ok = window.confirm(
                                                `${month.label || month.monthKey} has no member notes, so it is not claimable by default.\n\nOverride and mark claimable anyway?`
                                              );
                                              if (!ok) return;
                                            }
                                            void saveMonthDisposition(row, month.monthKey, {
                                              disposition: 'claimable',
                                            });
                                          } else if (isClaimable) {
                                            void saveMonthDisposition(row, month.monthKey, { clear: true });
                                          }
                                        }}
                                      />
                                    </label>
                                    <span className="flex w-[7.25rem] items-center justify-end gap-1">
                                      {isPushed ? (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          className="h-7 px-2 text-[11px]"
                                          title="View pushed claim (override required to re-push)"
                                          onClick={() =>
                                            openClaimableSubmit(undefined, {
                                              single: {
                                                clientId2: row.clientId2,
                                                monthKey: month.monthKey,
                                                memberName: row.memberName,
                                              },
                                            })
                                          }
                                        >
                                          Pushed
                                        </Button>
                                      ) : isClaimable && !isClaimed && !pushReady ? (
                                        <span
                                          className="max-w-[7.25rem] text-right text-[10px] leading-tight text-amber-800"
                                          title={
                                            dateOfServiceForClaimMonth(
                                              month.monthKey,
                                              row.authorizationStart,
                                              row.authorizationEnd,
                                              row.lastClaimDate || null,
                                              new Set(
                                                (row.submittedClaims || [])
                                                  .map((claim) => String(claim.monthKey || '').trim())
                                                  .filter(Boolean)
                                              )
                                            ).blockers.join(' · ') ||
                                            'Waiting on one-claim-per-month / DOS date'
                                          }
                                        >
                                          Not yet
                                        </span>
                                      ) : canPush ? (
                                        <>
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 px-2 text-[11px]"
                                            title="Preview Caspio claim fields"
                                            onClick={() =>
                                              openClaimableSubmit(undefined, {
                                                single: {
                                                  clientId2: row.clientId2,
                                                  monthKey: month.monthKey,
                                                  memberName: row.memberName,
                                                },
                                              })
                                            }
                                          >
                                            Preview
                                          </Button>
                                          <Button
                                            type="button"
                                            size="sm"
                                            className="h-7 px-2 text-[11px]"
                                            title="Push this month to Caspio"
                                            onClick={() =>
                                              openClaimableSubmit(undefined, {
                                                single: {
                                                  clientId2: row.clientId2,
                                                  monthKey: month.monthKey,
                                                  memberName: row.memberName,
                                                },
                                              })
                                            }
                                          >
                                            Push
                                          </Button>
                                        </>
                                      ) : (
                                        <span className="text-[11px] text-muted-foreground">—</span>
                                      )}
                                    </span>
                                  </span>
                                  </div>
                                  {isNoWork || (noNotes && !isClaimed && !isPushed && !isClaimable) ? (
                                    <div className="pl-0 text-[10px] leading-snug text-slate-600 sm:pl-[7.5rem]">
                                      <span className="font-medium text-slate-800">Why not claimable:</span>{' '}
                                      no member notes were entered in {month.label || month.monthKey}, so
                                      there is no work evidence to bill that month. Stays not claimable
                                      unless staff confirms an override.
                                    </div>
                                  ) : null}
                                  {isClaimable &&
                                  noNotes &&
                                  !isPushed &&
                                  isClaimableStaffOverride(month.justificationReason) ? (
                                    <div className="pl-0 text-[10px] leading-snug text-amber-900 sm:pl-[7.5rem]">
                                      <span className="font-medium">Staff override:</span> claimable despite
                                      no member notes in {month.label || month.monthKey}.
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                      <div className="mt-2 border-t pt-2">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-[12px] font-medium text-sky-800 hover:underline"
                          onClick={() => toggleMemberActivity(row.clientId2)}
                        >
                          {activityOpenId === clean(row.clientId2) ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          Activity log
                          {activityByClient[clean(row.clientId2)]
                            ? ` (${activityByClient[clean(row.clientId2)].length})`
                            : ''}
                        </button>
                        {activityOpenId === clean(row.clientId2) ? (
                          <div className="mt-1.5 max-h-48 overflow-auto rounded border bg-white px-2 py-1.5 text-[11px]">
                            {activityLoadingId === clean(row.clientId2) ? (
                              <div className="flex items-center gap-1.5 text-muted-foreground py-1">
                                <Loader2 className="h-3 w-3 animate-spin" /> Loading activity…
                              </div>
                            ) : (activityByClient[clean(row.clientId2)] || []).length === 0 ? (
                              <div className="py-1 text-muted-foreground">
                                No logged activity yet for this member (pushes and disposition changes appear here).
                              </div>
                            ) : (
                              <ul className="divide-y">
                                {(activityByClient[clean(row.clientId2)] || []).map((entry) => (
                                  <li key={entry.id} className="py-1.5">
                                    <div className="font-medium text-slate-900">{entry.summary || entry.action}</div>
                                    <div className="text-muted-foreground">
                                      {[
                                        entry.createdAt
                                          ? new Date(entry.createdAt).toLocaleString()
                                          : '',
                                        entry.actorName || entry.actorEmail || '',
                                        entry.monthKey || '',
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ) : null}
                      </div>
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        New claimable months: Preview / Push inserts into Caspio (blank Claim_Status). Already
                        inputted blank-status rows: use{' '}
                        <span className="font-medium">Already inputted → SDS batch</span> (837P only — no re-insert),
                        then Update Caspio · Claim Submitted + Claim_Submit_Date_To_MCP (today). Push stays locked after insert unless staff
                        override. Rate ${T2038_CLAIM_AUDIT_RATE_USD}/claim.
                        {noWorkMonths.length > 0
                          ? ` · ${noWorkMonths.length} month${
                              noWorkMonths.length === 1 ? '' : 's'
                            } not claimable because no member notes that month.`
                          : ''}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <MemberNotesModal
        isOpen={memberNotesModal.isOpen}
        onClose={() => setMemberNotesModal(EMPTY_NOTES_MODAL)}
        member={memberNotesModal.member}
        notes={memberNotesModal.notes}
        isLoadingNotes={memberNotesModal.isLoadingNotes}
        lastSyncAt={memberNotesModal.lastSyncAt}
        existingNotesCount={memberNotesModal.existingNotesCount}
        newNotesCount={memberNotesModal.newNotesCount}
        didSync={memberNotesModal.didSync}
        onSyncNotes={() => void syncMemberNotes()}
      />

      <ClaimableClaimSubmitModal
        open={claimSubmitOpen}
        onOpenChange={setClaimSubmitOpen}
        targets={claimSubmitTargets}
        onPushed={(results) => {
          markMonthsPushed(results);
          setEdiFileLogRefresh((value) => value + 1);
        }}
        getIdToken={async () => {
          const user = auth.currentUser;
          if (!user) throw new Error('Not signed in');
          return user.getIdToken();
        }}
      />
    </div>
  );
}
