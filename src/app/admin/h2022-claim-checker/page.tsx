'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ClipboardList,
  Download,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { isKaiserInactiveStatus } from '@/lib/batch-eligibility';
import { isPlaceholderRcfeName } from '@/lib/rcfe-utils';

type KaiserStatusFilter = 'hide_nonactive' | 'all' | 'on_hold' | 'not_on_hold' | 'nonactive_only';
type WorkView = 'auth_dates' | 'rcfe_lookup';

type PlanBucket = 'kaiser' | 'health_net' | 'other';
type SortKey =
  | 'member'
  | 'assignment'
  | 'h2022_status'
  | 'h2022_start'
  | 'h2022_end'
  | 't2038_end'
  | 'h2022_requested'
  | 'kaiser_status'
  | 'rcfe'
  | 'status';

type RcfeLookupSortKey =
  | 'member'
  | 'calaim_status'
  | 'kaiser_status'
  | 'assignment'
  | 'h2022_established'
  | 'h2022_requested'
  | 'rcfe'
  | 'h2022_start'
  | 'h2022_end'
  | 't2038_end';

type MemberH2022Row = {
  clientId2: string;
  memberFirst: string;
  memberLast: string;
  memberName: string;
  /** ISO yyyy-mm-dd from Caspio Birth_Date */
  memberDob?: string | null;
  mcpCin?: string;
  mrn?: string;
  mco?: string;
  plan: PlanBucket;
  calaimStatus?: string;
  kaiserStatus?: string;
  kaiserOnHold?: boolean;
  /** Caspio Kaiser_User_Assignment (staff) */
  kaiserUserAssignment?: string;
  /** Caspio Kaiser_H2022_Status */
  kaiserH2022Status?: string;
  /** Caspio H2022_Status (formerly Kaiser_H2022_Established; text and/or date) */
  kaiserH2022Established?: string;
  kaiserH2022EstablishedDate?: string | null;
  county?: string;
  rcfeName?: string;
  authorizationStartH2022?: string | null;
  authorizationEndH2022?: string | null;
  nextAuthStartH2022?: string | null;
  nextAuthEndH2022?: string | null;
  h2022StartDate?: string | null;
  h2022EndDate?: string | null;
  h2022EndSource?: 'authorization' | 'next_auth' | null;
  authorizationStartT2038?: string | null;
  authorizationEndT2038?: string | null;
  nextAuthStartT2038?: string | null;
  nextAuthEndT2038?: string | null;
  t2038StartDate?: string | null;
  t2038EndDate?: string | null;
  kaiserH2022RequestedDate?: string | null;
  kaiserH2022Requested?: boolean;
  missingH2022Dates?: boolean;
  h2022EndWarning?: boolean;
  h2022DaysUntilEnd?: number | null;
  h2022WarningLabel?: string | null;
};

const isKaiserOnHoldRow = (row: MemberH2022Row) => {
  if (typeof row.kaiserOnHold === 'boolean') return row.kaiserOnHold;
  const raw = String(row.kaiserStatus || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
  return raw.includes('on hold');
};

const normalizeKaiserStatusToken = (status: unknown) =>
  String(status || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

/** T2038 Received, doc collection (and casing/punctuation variants). */
const isT2038ReceivedDocCollectionStatus = (status: unknown) => {
  const raw = normalizeKaiserStatusToken(status);
  return raw.includes('t2038') && raw.includes('received') && raw.includes('doc collection');
};

/** Never show on RCFE lookup — inactive, on hold, early outreach, or R&B stages. */
const isRcfeLookupExcludedKaiserStatus = (status: unknown) => {
  if (isKaiserInactiveStatus(status)) return true;
  const raw = normalizeKaiserStatusToken(status);
  if (!raw) return false;
  // On-Hold / On Hold / Authorized on hold
  if (raw.includes('on hold')) return true;
  // T2038 received, Need(s) First Contact
  if (raw.includes('t2038') && raw.includes('received') && raw.includes('first contact')) return true;
  // T2038 received, Unreachable
  if (raw.includes('t2038') && raw.includes('received') && raw.includes('unreachable')) return true;
  // R&B Requested (not R&B Needed / R&B Signed)
  if (raw.includes('requested') && (raw.includes('r and b') || /\brb\b/.test(raw))) {
    return !raw.includes('needed') && !raw.includes('signed');
  }
  return false;
};

/** Default RCFE lookup suppression: Non-active + T2038 Received, doc collection. */
const isRcfeLookupDefaultSuppressedStatus = (status: unknown) =>
  isKaiserInactiveStatus(status) || isT2038ReceivedDocCollectionStatus(status);

const formatDate = (value: string | null | undefined) => {
  if (!value) return 'N/A';
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${mm}/${dd}/${yyyy}`;
};

const dateSortMs = (value: string | null | undefined) => {
  if (!value) return Number.POSITIVE_INFINITY;
  const ms = Date.parse(`${value}T00:00:00`);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
};

const statusSortRank = (row: MemberH2022Row) => {
  if (row.missingH2022Dates) return 3;
  if (row.h2022EndWarning && (row.h2022DaysUntilEnd ?? 0) < 0) return 0;
  if (row.h2022EndWarning) return 1;
  return 2;
};

const hasRealRcfe = (row: MemberH2022Row) => {
  const name = String(row.rcfeName || '').trim();
  return Boolean(name) && !isPlaceholderRcfeName(name);
};

/** CalAIM_Status must be Authorized or H2022 for this lookup. */
const isRcfeLookupEligibleCalaimStatus = (status: unknown) => {
  const raw = String(status || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  return raw === 'authorized' || raw === 'h2022';
};

/** CalAIM statuses that should never appear on Kaiser RCFE with no H2022 dates. */
const isRcfeLookupExcludedCalaimStatus = (status: unknown) => {
  const raw = String(status || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!raw) return false;
  if (raw.includes('not interested')) return true;
  // "Authorized on hold" only — plain "Authorized" stays eligible.
  if (raw.includes('authorized') && raw.includes('on hold')) return true;
  return false;
};

/**
 * Kaiser Authorized/H2022 who still need work:
 * - missing H2022 start/end (with or without RCFE), or
 * - blank/placeholder RCFE even when H2022 dates already exist.
 */
const isRcfeMissingH2022 = (row: MemberH2022Row) => {
  if (row.plan !== 'kaiser') return false;
  if (!isRcfeLookupEligibleCalaimStatus(row.calaimStatus)) return false;
  if (isRcfeLookupExcludedCalaimStatus(row.calaimStatus)) return false;
  if (isRcfeLookupExcludedKaiserStatus(row.kaiserStatus)) return false;
  return Boolean(row.missingH2022Dates) || !hasRealRcfe(row);
};

const assignmentLabel = (row: MemberH2022Row) => {
  const raw = String(row.kaiserUserAssignment || '').trim();
  if (!raw || /^\d+$/.test(raw)) return 'Unassigned';
  return raw;
};

const looksLikeDateValue = (value: unknown) => {
  const raw = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(raw) || /^\d{1,2}[/-]\d{1,2}[/-]\d{4}/.test(raw);
};

const h2022EstablishedLabel = (row: MemberH2022Row) => {
  const raw = String(row.kaiserH2022Established || '').trim();
  if (!raw) return '(blank)';
  // Only format as a date when the Caspio value itself looks like a date
  // (legacy Kaiser_H2022_Established). Keep text statuses like Active / Requested.
  if (looksLikeDateValue(raw)) {
    const date = String(row.kaiserH2022EstablishedDate || '').trim();
    return date ? formatDate(date) : formatDate(raw.slice(0, 10));
  }
  return raw;
};

/** Main-table H2022 Status: Caspio H2022_Status, with Kaiser_H2022_Status only if H2022_Status is blank. */
const h2022StatusLabel = (row: MemberH2022Row) => {
  const established = h2022EstablishedLabel(row);
  if (established !== '(blank)') return established;
  const legacy = String(row.kaiserH2022Status || '').trim();
  return legacy || '(blank)';
};

const matchesMemberSearchQuery = (row: MemberH2022Row, query: string) => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const qDigits = q.replace(/\D/g, '');
  const last = String(row.memberLast || '').toLowerCase();
  const first = String(row.memberFirst || '').toLowerCase();
  const name = String(row.memberName || '').toLowerCase();
  const assignment = assignmentLabel(row).toLowerCase();
  const h2022Status = h2022StatusLabel(row).toLowerCase();
  const kaiserStatus = String(row.kaiserStatus || '').toLowerCase();
  const calaimStatus = String(row.calaimStatus || '').toLowerCase();
  const county = String(row.county || '').toLowerCase();
  const mrn = String(row.mrn || '').toLowerCase();
  const cin = String(row.mcpCin || '').toLowerCase();
  const mrnDigits = mrn.replace(/\D/g, '');
  const cinDigits = cin.replace(/\D/g, '');
  const textHit =
    last.includes(q) ||
    first.includes(q) ||
    name.includes(q) ||
    assignment.includes(q) ||
    h2022Status.includes(q) ||
    kaiserStatus.includes(q) ||
    calaimStatus.includes(q) ||
    county.includes(q) ||
    mrn.includes(q) ||
    cin.includes(q) ||
    String(row.clientId2 || '')
      .toLowerCase()
      .includes(q) ||
    String(row.rcfeName || '')
      .toLowerCase()
      .includes(q);
  const digitsHit =
    Boolean(qDigits) && (mrnDigits.includes(qDigits) || cinDigits.includes(qDigits));
  return textHit || digitsHit;
};

const normalizeStatusToken = (value: unknown) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

/**
 * H2022 is treated as Active/established when:
 * - H2022_Status (or Kaiser_H2022_Status) text is Active (not Inactive), or
 * - H2022_Status holds an established date (legacy Kaiser_H2022_Established).
 */
const isActiveH2022Status = (row: MemberH2022Row) => {
  const candidates = [row.kaiserH2022Established, row.kaiserH2022Status];
  for (const value of candidates) {
    const raw = normalizeStatusToken(value);
    if (!raw) continue;
    if (raw.includes('inactive') || raw.includes('non active')) continue;
    if (raw === 'active' || /(^|\s)active(\s|$)/.test(raw)) return true;
  }
  const establishedRaw = String(row.kaiserH2022Established || '').trim();
  if (row.kaiserH2022EstablishedDate && looksLikeDateValue(establishedRaw)) return true;
  return false;
};

/** Gaps when H2022 is Active/established but start, end, or RCFE_Name is missing. */
const activeH2022IncompleteGaps = (row: MemberH2022Row): string[] => {
  if (!isActiveH2022Status(row)) return [];
  const gaps: string[] = [];
  if (!String(row.authorizationStartH2022 || row.h2022StartDate || '').trim()) {
    gaps.push('Authorization_Start_Date_H2022');
  }
  if (!String(row.authorizationEndH2022 || row.h2022EndDate || '').trim()) {
    gaps.push('Authorization_End_Date_H2022');
  }
  if (!hasRealRcfe(row)) gaps.push('RCFE_Name');
  return gaps;
};

const isActiveH2022Incomplete = (row: MemberH2022Row) =>
  activeH2022IncompleteGaps(row).length > 0;

/** Color classes for RCFE lookup “H2022 Status” (Caspio H2022_Status). */
const h2022EstablishedBadgeClass = (label: string) => {
  const raw = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
  if (!raw || raw === '(blank)') {
    return 'border-slate-200 bg-slate-50 text-slate-500 font-normal';
  }
  // Date-looking values (mm/dd/yyyy from formatDate)
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(label || '').trim())) {
    return 'border-emerald-300 bg-emerald-50 text-emerald-900';
  }
  if (
    raw.includes('not interested') ||
    raw.includes('denied') ||
    raw.includes('cancel') ||
    raw.includes('closed') ||
    raw === 'no'
  ) {
    return 'border-rose-300 bg-rose-50 text-rose-900';
  }
  if (
    raw.includes('on hold') ||
    raw.includes('pending') ||
    raw.includes('requested') ||
    raw.includes('sent') ||
    raw.includes('wait')
  ) {
    return 'border-amber-300 bg-amber-50 text-amber-950';
  }
  if (
    raw.includes('establish') ||
    raw.includes('authorized') ||
    raw.includes('active') ||
    raw.includes('complete') ||
    raw.includes('received') ||
    raw === 'yes' ||
    raw === 'h2022'
  ) {
    return 'border-emerald-300 bg-emerald-50 text-emerald-900';
  }
  if (raw.includes('cover sheet') || raw.includes('rcfe')) {
    return 'border-sky-300 bg-sky-50 text-sky-950';
  }
  return 'border-violet-300 bg-violet-50 text-violet-950';
};

const computeSummary = (list: MemberH2022Row[]) => {
  const missingDates = list.filter((r) => r.missingH2022Dates).length;
  return {
    total: list.length,
    withDates: list.length - missingDates,
    missingDates,
    rcfeMissingH2022: list.filter((r) => isRcfeMissingH2022(r)).length,
    activeH2022Incomplete: list.filter((r) => r.plan === 'kaiser' && isActiveH2022Incomplete(r)).length,
    endingSoonKaiser: list.filter(
      (r) => r.plan === 'kaiser' && r.h2022EndWarning && (r.h2022DaysUntilEnd ?? -1) >= 0
    ).length,
    ended: list.filter((r) => r.h2022EndWarning && (r.h2022DaysUntilEnd ?? 0) < 0).length,
    kaiserH2022Requested: list.filter(
      (r) => r.plan === 'kaiser' && Boolean(r.kaiserH2022RequestedDate || r.kaiserH2022Requested)
    ).length,
    kaiserOnHold: list.filter((r) => r.plan === 'kaiser' && isKaiserOnHoldRow(r)).length,
  };
};

export default function H2022ClaimCheckerPage() {
  const auth = useAuth();
  const { isAdmin, isSuperAdmin, isLoading: adminLoading, user: adminUser, canAccessAllTools } = useAdmin();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [refreshingClientId, setRefreshingClientId] = useState<string | null>(null);
  const [rows, setRows] = useState<MemberH2022Row[]>([]);
  const [summary, setSummary] = useState<{
    total: number;
    withDates: number;
    missingDates: number;
    rcfeMissingH2022?: number;
    activeH2022Incomplete?: number;
    endingSoonKaiser: number;
    ended: number;
    kaiserH2022Requested: number;
    kaiserOnHold: number;
  } | null>(null);
  const [pulledAt, setPulledAt] = useState<string | null>(null);
  const [authStoredAt, setAuthStoredAt] = useState<string | null>(null);
  const [cacheLoading, setCacheLoading] = useState(true);
  /** After pull/cache: choose Authorization Dates search or RCFE no-H2022 lookup. */
  const [activeView, setActiveView] = useState<WorkView | null>(null);
  const [endFilter, setEndFilter] = useState<
    'all' | 'ending_soon' | 'ended' | 'missing' | 'rcfe_missing' | 'active_incomplete'
  >('all');
  /** RCFE lookup: show only H2022_Status Active missing start/end/RCFE. */
  const [rcfeLookupActiveIncompleteOnly, setRcfeLookupActiveIncompleteOnly] = useState(false);
  const [requestedFilter, setRequestedFilter] = useState<'all' | 'requested' | 'not_requested'>('all');
  const [onHoldFilter, setOnHoldFilter] = useState<KaiserStatusFilter>('hide_nonactive');
  /** Column filter for Kaiser_User_Assignment (`all` | exact name | `Unassigned`). */
  const [assignmentFilter, setAssignmentFilter] = useState<string>('all');
  /** Column filter for Caspio H2022_Status (`all` | exact value | `(blank)`). */
  const [h2022StatusFilter, setH2022StatusFilter] = useState<string>('all');
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('h2022_end');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [rcfeLookupLoading, setRcfeLookupLoading] = useState(false);
  const [rcfeLookupRows, setRcfeLookupRows] = useState<MemberH2022Row[]>([]);
  const [rcfeLookupPulledAt, setRcfeLookupPulledAt] = useState<string | null>(null);
  const [rcfeStoredAt, setRcfeStoredAt] = useState<string | null>(null);
  const [rcfeLookupSortBy, setRcfeLookupSortBy] = useState<RcfeLookupSortKey>('member');
  const [rcfeLookupSortDirection, setRcfeLookupSortDirection] = useState<'asc' | 'desc'>('asc');
  /** `default` = hide Non-active + T2038 Received doc collection; `all` = every status; else exact Kaiser_Status. */
  const [rcfeLookupKaiserStatusFilter, setRcfeLookupKaiserStatusFilter] = useState<string>('default');
  /** `all` | `has_rcfe` | `no_rcfe` — blank/placeholder RCFE = not registered yet. */
  const [rcfeLookupRcfeNameFilter, setRcfeLookupRcfeNameFilter] = useState<'all' | 'has_rcfe' | 'no_rcfe'>(
    'all'
  );
  const [rcfeLookupMemberSearchQuery, setRcfeLookupMemberSearchQuery] = useState('');
  const [rcfeLookupAssignmentFilter, setRcfeLookupAssignmentFilter] = useState<string>('all');
  const [rcfeLookupH2022EstablishedFilter, setRcfeLookupH2022EstablishedFilter] =
    useState<string>('all');
  const [rcfeRefreshingClientId, setRcfeRefreshingClientId] = useState<string | null>(null);
  const tableTopScrollRef = useRef<HTMLDivElement | null>(null);
  const tableBodyScrollRef = useRef<HTMLDivElement | null>(null);
  const tableElRef = useRef<HTMLTableElement | null>(null);
  const tableScrollSyncLock = useRef(false);
  const [tableScrollWidth, setTableScrollWidth] = useState(1680);

  const syncTableScroll = useCallback((source: 'top' | 'body') => {
    const top = tableTopScrollRef.current;
    const body = tableBodyScrollRef.current;
    if (!top || !body || tableScrollSyncLock.current) return;
    tableScrollSyncLock.current = true;
    if (source === 'top') body.scrollLeft = top.scrollLeft;
    else top.scrollLeft = body.scrollLeft;
    requestAnimationFrame(() => {
      tableScrollSyncLock.current = false;
    });
  }, []);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortBy(key);
    setSortDirection('asc');
  };

  const toggleRcfeLookupSort = (key: RcfeLookupSortKey) => {
    if (rcfeLookupSortBy === key) {
      setRcfeLookupSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setRcfeLookupSortBy(key);
    setRcfeLookupSortDirection('asc');
  };

  const matchesKaiserStatusFilter = (row: MemberH2022Row, filter: KaiserStatusFilter) => {
    const nonActive = isKaiserInactiveStatus(row.kaiserStatus);
    const onHold = isKaiserOnHoldRow(row);
    if (filter === 'hide_nonactive') return !nonActive;
    if (filter === 'nonactive_only') return nonActive;
    if (filter === 'on_hold') return onHold;
    if (filter === 'not_on_hold') return !onHold;
    return true;
  };

  const matchesRcfeLookupKaiserStatusFilter = (row: MemberH2022Row, filter: string) => {
    const status = String(row.kaiserStatus || '').trim();
    if (filter === 'default') return !isRcfeLookupDefaultSuppressedStatus(status);
    if (filter === 'all') return true;
    if (filter === '__blank__') return !status;
    return normalizeKaiserStatusToken(status) === normalizeKaiserStatusToken(filter);
  };

  const rcfeLookupKaiserStatusOptions = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const row of rcfeLookupRows) {
      const label = String(row.kaiserStatus || '').trim() || '(blank)';
      const key = label === '(blank)' ? '__blank__' : label;
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { label, count: 1 });
    }
    return Array.from(counts.entries())
      .map(([value, meta]) => ({ value, label: meta.label, count: meta.count }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [rcfeLookupRows]);

  const assignmentOptionsFrom = (list: MemberH2022Row[]) => {
    const counts = new Map<string, number>();
    for (const row of list) {
      const label = assignmentLabel(row);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => {
        if (a.value === 'Unassigned') return 1;
        if (b.value === 'Unassigned') return -1;
        return a.value.localeCompare(b.value);
      });
  };

  const assignmentOptions = useMemo(() => assignmentOptionsFrom(rows), [rows]);
  const rcfeLookupAssignmentOptions = useMemo(
    () => assignmentOptionsFrom(rcfeLookupRows),
    [rcfeLookupRows]
  );

  const h2022StatusOptionsFrom = (list: MemberH2022Row[]) => {
    const counts = new Map<string, number>();
    for (const row of list) {
      const label = h2022StatusLabel(row);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => {
        if (a.value === '(blank)') return 1;
        if (b.value === '(blank)') return -1;
        return a.value.localeCompare(b.value);
      });
  };

  const h2022StatusOptions = useMemo(() => h2022StatusOptionsFrom(rows), [rows]);
  const h2022EstablishedOptionsFrom = (list: MemberH2022Row[]) => {
    const counts = new Map<string, number>();
    for (const row of list) {
      const label = h2022EstablishedLabel(row);
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => {
        if (a.value === '(blank)') return 1;
        if (b.value === '(blank)') return -1;
        return a.value.localeCompare(b.value);
      });
  };

  const rcfeLookupH2022EstablishedOptions = useMemo(
    () => h2022EstablishedOptionsFrom(rcfeLookupRows),
    [rcfeLookupRows]
  );

  const rcfeLookupRcfeNameCounts = useMemo(() => {
    let hasRcfe = 0;
    let noRcfe = 0;
    for (const row of rcfeLookupRows) {
      if (!isRcfeMissingH2022(row)) continue;
      if (hasRealRcfe(row)) hasRcfe += 1;
      else noRcfe += 1;
    }
    return { hasRcfe, noRcfe, total: hasRcfe + noRcfe };
  }, [rcfeLookupRows]);

  const displayedRcfeLookupRows = useMemo(() => {
    const filtered = rcfeLookupRows.filter((row) => {
      // Drop non-Authorized/H2022 and excluded statuses even if still in an older Firestore cache.
      if (!isRcfeMissingH2022(row)) return false;
      if (rcfeLookupRcfeNameFilter === 'has_rcfe' && !hasRealRcfe(row)) return false;
      if (rcfeLookupRcfeNameFilter === 'no_rcfe' && hasRealRcfe(row)) return false;
      // Active-incomplete focus: do not let Default Kaiser Status hide the flagged rows.
      if (
        !rcfeLookupActiveIncompleteOnly &&
        !matchesRcfeLookupKaiserStatusFilter(row, rcfeLookupKaiserStatusFilter)
      ) {
        return false;
      }
      if (
        rcfeLookupActiveIncompleteOnly &&
        rcfeLookupKaiserStatusFilter !== 'default' &&
        !matchesRcfeLookupKaiserStatusFilter(row, rcfeLookupKaiserStatusFilter)
      ) {
        return false;
      }
      if (rcfeLookupAssignmentFilter !== 'all' && assignmentLabel(row) !== rcfeLookupAssignmentFilter) {
        return false;
      }
      if (
        rcfeLookupH2022EstablishedFilter !== 'all' &&
        h2022EstablishedLabel(row) !== rcfeLookupH2022EstablishedFilter
      ) {
        return false;
      }
      if (rcfeLookupActiveIncompleteOnly && !isActiveH2022Incomplete(row)) return false;
      if (!matchesMemberSearchQuery(row, rcfeLookupMemberSearchQuery)) return false;
      return true;
    });
    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (rcfeLookupSortBy === 'member') {
        cmp = a.memberLast.localeCompare(b.memberLast) || a.memberFirst.localeCompare(b.memberFirst);
      } else if (rcfeLookupSortBy === 'calaim_status') {
        cmp = String(a.calaimStatus || '').localeCompare(String(b.calaimStatus || ''));
      } else if (rcfeLookupSortBy === 'kaiser_status') {
        cmp = String(a.kaiserStatus || '').localeCompare(String(b.kaiserStatus || ''));
      } else if (rcfeLookupSortBy === 'assignment') {
        cmp = assignmentLabel(a).localeCompare(assignmentLabel(b));
      } else if (rcfeLookupSortBy === 'h2022_established') {
        cmp =
          dateSortMs(a.kaiserH2022EstablishedDate) - dateSortMs(b.kaiserH2022EstablishedDate) ||
          h2022EstablishedLabel(a).localeCompare(h2022EstablishedLabel(b));
      } else if (rcfeLookupSortBy === 'h2022_requested') {
        cmp =
          dateSortMs(a.kaiserH2022RequestedDate) - dateSortMs(b.kaiserH2022RequestedDate) ||
          Number(Boolean(b.kaiserH2022Requested)) - Number(Boolean(a.kaiserH2022Requested));
      } else if (rcfeLookupSortBy === 'rcfe') {
        cmp = String(a.rcfeName || '').localeCompare(String(b.rcfeName || ''));
      } else if (rcfeLookupSortBy === 'h2022_start') {
        cmp = dateSortMs(a.h2022StartDate) - dateSortMs(b.h2022StartDate);
      } else if (rcfeLookupSortBy === 'h2022_end') {
        cmp = dateSortMs(a.h2022EndDate) - dateSortMs(b.h2022EndDate);
      } else {
        cmp = dateSortMs(a.t2038EndDate) - dateSortMs(b.t2038EndDate);
      }
      if (cmp === 0) {
        cmp = a.memberLast.localeCompare(b.memberLast) || a.memberFirst.localeCompare(b.memberFirst);
      }
      return rcfeLookupSortDirection === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [
    rcfeLookupRows,
    rcfeLookupRcfeNameFilter,
    rcfeLookupKaiserStatusFilter,
    rcfeLookupAssignmentFilter,
    rcfeLookupH2022EstablishedFilter,
    rcfeLookupActiveIncompleteOnly,
    rcfeLookupMemberSearchQuery,
    rcfeLookupSortBy,
    rcfeLookupSortDirection,
  ]);

  const rcfeLookupSuppressedCount = useMemo(() => {
    if (rcfeLookupKaiserStatusFilter !== 'default') return 0;
    return rcfeLookupRows.filter((row) => isRcfeLookupDefaultSuppressedStatus(row.kaiserStatus)).length;
  }, [rcfeLookupRows, rcfeLookupKaiserStatusFilter]);

  const rcfeLookupActiveIncompleteCount = useMemo(
    () => rcfeLookupRows.filter((row) => isActiveH2022Incomplete(row)).length,
    [rcfeLookupRows]
  );

  const displayedRows = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (row.plan !== 'kaiser') return false;
      if (endFilter === 'ending_soon') {
        if (!row.h2022EndWarning || (row.h2022DaysUntilEnd ?? -1) < 0) return false;
      }
      if (endFilter === 'ended') {
        if (!row.h2022EndWarning || (row.h2022DaysUntilEnd ?? 0) >= 0) return false;
      }
      if (endFilter === 'missing') {
        if (!row.missingH2022Dates) return false;
      }
      if (endFilter === 'rcfe_missing') {
        if (!isRcfeMissingH2022(row)) return false;
      }
      if (endFilter === 'active_incomplete') {
        if (!isActiveH2022Incomplete(row)) return false;
      }
      const hasRequested = Boolean(row.kaiserH2022RequestedDate || row.kaiserH2022Requested);
      if (requestedFilter === 'requested' && !hasRequested) return false;
      if (requestedFilter === 'not_requested' && hasRequested) return false;
      if (!matchesKaiserStatusFilter(row, onHoldFilter)) return false;
      if (assignmentFilter !== 'all' && assignmentLabel(row) !== assignmentFilter) return false;
      if (h2022StatusFilter !== 'all' && h2022StatusLabel(row) !== h2022StatusFilter) return false;
      if (!matchesMemberSearchQuery(row, memberSearchQuery)) return false;
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'member') {
        cmp = a.memberLast.localeCompare(b.memberLast) || a.memberFirst.localeCompare(b.memberFirst);
      } else if (sortBy === 'assignment') {
        cmp = assignmentLabel(a).localeCompare(assignmentLabel(b));
      } else if (sortBy === 'h2022_status') {
        cmp =
          dateSortMs(a.kaiserH2022EstablishedDate) - dateSortMs(b.kaiserH2022EstablishedDate) ||
          h2022StatusLabel(a).localeCompare(h2022StatusLabel(b));
      } else if (sortBy === 'rcfe') {
        cmp = String(a.rcfeName || '').localeCompare(String(b.rcfeName || ''));
      } else if (sortBy === 'h2022_start') {
        cmp = dateSortMs(a.h2022StartDate) - dateSortMs(b.h2022StartDate);
      } else if (sortBy === 't2038_end') {
        cmp = dateSortMs(a.t2038EndDate) - dateSortMs(b.t2038EndDate);
      } else if (sortBy === 'h2022_requested') {
        cmp = dateSortMs(a.kaiserH2022RequestedDate) - dateSortMs(b.kaiserH2022RequestedDate);
      } else if (sortBy === 'kaiser_status') {
        cmp = String(a.kaiserStatus || '').localeCompare(String(b.kaiserStatus || ''));
      } else if (sortBy === 'status') {
        cmp = statusSortRank(a) - statusSortRank(b);
      } else {
        cmp = dateSortMs(a.h2022EndDate) - dateSortMs(b.h2022EndDate);
      }
      if (cmp === 0) {
        cmp = a.memberLast.localeCompare(b.memberLast) || a.memberFirst.localeCompare(b.memberFirst);
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [
    rows,
    endFilter,
    requestedFilter,
    onHoldFilter,
    assignmentFilter,
    h2022StatusFilter,
    memberSearchQuery,
    sortBy,
    sortDirection,
  ]);

  useLayoutEffect(() => {
    const measure = () => {
      const table = tableElRef.current;
      const width = Math.max(table?.scrollWidth || 0, 1680);
      setTableScrollWidth(width);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
    };
  }, [displayedRows.length]);

  const SortableHead = ({
    label,
    sortKey,
    className,
  }: {
    label: string;
    sortKey: SortKey;
    className?: string;
  }) => {
    const active = sortBy === sortKey;
    const Icon = !active ? ArrowUpDown : sortDirection === 'asc' ? ArrowUp : ArrowDown;
    return (
      <TableHead className={cn('whitespace-nowrap', className)}>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-1 font-medium hover:text-foreground',
            active ? 'text-foreground' : 'text-muted-foreground'
          )}
          onClick={() => toggleSort(sortKey)}
        >
          <span>{label}</span>
          <Icon className="h-3.5 w-3.5 shrink-0" />
        </button>
      </TableHead>
    );
  };

  const RcfeLookupSortableHead = ({
    label,
    sortKey,
    className,
  }: {
    label: string;
    sortKey: RcfeLookupSortKey;
    className?: string;
  }) => {
    const active = rcfeLookupSortBy === sortKey;
    const Icon = !active ? ArrowUpDown : rcfeLookupSortDirection === 'asc' ? ArrowUp : ArrowDown;
    return (
      <TableHead className={cn('whitespace-nowrap', className)}>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-1 font-medium hover:text-foreground',
            active ? 'text-foreground' : 'text-muted-foreground'
          )}
          onClick={() => toggleRcfeLookupSort(sortKey)}
        >
          <span>{label}</span>
          <Icon className="h-3.5 w-3.5 shrink-0" />
        </button>
      </TableHead>
    );
  };

  const summaryCards = useMemo(() => {
    const computed = computeSummary(rows);
    if (summary) {
      return {
        ...computed,
        ...summary,
        rcfeMissingH2022: summary.rcfeMissingH2022 ?? computed.rcfeMissingH2022,
        activeH2022Incomplete:
          summary.activeH2022Incomplete ?? computed.activeH2022Incomplete,
        kaiserH2022Requested:
          summary.kaiserH2022Requested ??
          rows.filter((r) => r.plan === 'kaiser' && Boolean(r.kaiserH2022RequestedDate || r.kaiserH2022Requested))
            .length,
        kaiserOnHold:
          summary.kaiserOnHold ?? rows.filter((r) => r.plan === 'kaiser' && isKaiserOnHoldRow(r)).length,
      };
    }
    return computed;
  }, [rows, summary]);

  const hasWorkspace = Boolean(pulledAt || rcfeLookupPulledAt || rows.length || rcfeLookupRows.length);

  useEffect(() => {
    let cancelled = false;
    const loadCaches = async () => {
      if (adminLoading) return;
      if (!isAdmin && !isSuperAdmin && !canAccessAllTools && !adminUser) {
        setCacheLoading(false);
        return;
      }
      setCacheLoading(true);
      try {
        const current = auth?.currentUser;
        if (!current) {
          setCacheLoading(false);
          return;
        }
        const idToken = await current.getIdToken(true).catch(() => current.getIdToken());
        if (!idToken || cancelled) {
          setCacheLoading(false);
          return;
        }
        const res = await fetch('/api/admin/h2022-status?cache=all', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          authDates?: {
            hasCache?: boolean;
            pulledAt?: string | null;
            storedAt?: string | null;
            summary?: typeof summary;
            rows?: MemberH2022Row[];
          };
          rcfeMissing?: {
            hasCache?: boolean;
            pulledAt?: string | null;
            storedAt?: string | null;
            rows?: MemberH2022Row[];
          };
        };
        if (cancelled || !res.ok || !data?.success) {
          setCacheLoading(false);
          return;
        }

        const authRows = Array.isArray(data.authDates?.rows) ? data.authDates!.rows! : [];
        if (data.authDates?.hasCache && authRows.length >= 0) {
          setRows(authRows);
          setSummary(
            data.authDates.summary
              ? { ...computeSummary(authRows), ...data.authDates.summary }
              : computeSummary(authRows)
          );
          setPulledAt(data.authDates.pulledAt || data.authDates.storedAt || null);
          setAuthStoredAt(data.authDates.storedAt || data.authDates.pulledAt || null);
          if (authRows.length) setActiveView((prev) => prev || 'auth_dates');
        }

        const rcfeRows = (Array.isArray(data.rcfeMissing?.rows) ? data.rcfeMissing!.rows! : []).filter(
          (row) => isRcfeMissingH2022(row)
        );
        if (data.rcfeMissing?.hasCache) {
          setRcfeLookupRows(rcfeRows);
          setRcfeLookupPulledAt(data.rcfeMissing.pulledAt || data.rcfeMissing.storedAt || null);
          setRcfeStoredAt(data.rcfeMissing.storedAt || data.rcfeMissing.pulledAt || null);
          if (!authRows.length && rcfeRows.length) {
            setActiveView((prev) => prev || 'rcfe_lookup');
          }
        }
      } catch (error) {
        console.warn('[h2022-status] Failed to load Firestore cache:', error);
      } finally {
        if (!cancelled) setCacheLoading(false);
      }
    };
    void loadCaches();
    return () => {
      cancelled = true;
    };
  }, [adminLoading, isAdmin, isSuperAdmin, canAccessAllTools, adminUser, auth?.currentUser]);

  if (adminLoading) {
    return (
      <div className="container mx-auto p-6">
        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
          Checking access...
        </div>
      </div>
    );
  }

  if (!isAdmin && !isSuperAdmin && !canAccessAllTools && !adminUser) {
    return (
      <div className="container mx-auto p-6">
        <Card>
          <CardHeader>
            <CardTitle>Access Denied</CardTitle>
            <CardDescription>
              Sign in with an admin or Full Tools staff account to use H2022 Status.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const getIdTokenFresh = async () => {
    const current = auth?.currentUser;
    if (!current) return null;
    try {
      return await current.getIdToken(true);
    } catch {
      return await current.getIdToken();
    }
  };

  const pullH2022Dates = async () => {
    setLoading(true);
    try {
      const idToken = await getIdTokenFresh();
      if (!idToken) {
        throw new Error('Please log in with an admin account before pulling H2022 dates.');
      }

      const res = await fetch('/api/admin/h2022-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'pull_h2022_dates',
          planScope: 'kaiser',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        pulledAt?: string;
        storedAt?: string;
        summary?: {
          total: number;
          withDates: number;
          missingDates: number;
          endingSoonKaiser: number;
          ended: number;
          kaiserH2022Requested?: number;
        };
        rows?: MemberH2022Row[];
        rcfeRows?: MemberH2022Row[];
        rcfeSummary?: { total?: number; rcfeMissingH2022?: number };
      };
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Pull failed (HTTP ${res.status})`);
      }

      const nextRows = Array.isArray(data.rows) ? data.rows : [];
      setRows(nextRows);
      setSummary(data.summary ? { ...computeSummary(nextRows), ...data.summary } : computeSummary(nextRows));
      setPulledAt(data.pulledAt || new Date().toISOString());
      setAuthStoredAt(data.storedAt || data.pulledAt || new Date().toISOString());
      if (Array.isArray(data.rcfeRows)) {
        const nextRcfe = data.rcfeRows.filter((row) => isRcfeMissingH2022(row));
        setRcfeLookupRows(nextRcfe);
        setRcfeLookupPulledAt(data.pulledAt || new Date().toISOString());
        setRcfeStoredAt(data.storedAt || data.pulledAt || new Date().toISOString());
        setRcfeLookupKaiserStatusFilter('default');
        setRcfeLookupRcfeNameFilter('all');
        setRcfeLookupAssignmentFilter('all');
        setRcfeLookupH2022EstablishedFilter('all');
        setRcfeLookupActiveIncompleteOnly(false);
        setRcfeLookupMemberSearchQuery('');
      }
      setEndFilter('all');
      setRequestedFilter('all');
      setOnHoldFilter('hide_nonactive');
      setAssignmentFilter('all');
      setH2022StatusFilter('all');
      setActiveView('auth_dates');

      toast({
        title: 'H2022 Status refreshed',
        description: `Updated ${data.summary?.total || 0} Kaiser member(s) from Caspio, including H2022_Status, Kaiser Status, assignment, requested date, authorization dates, and RCFE. Saved to Firestore cache.`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to pull H2022 dates.';
      toast({
        title: 'Pull failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const refreshRcfeLookupMemberFromCaspio = async (row: MemberH2022Row) => {
    const clientId2 = String(row.clientId2 || '').trim();
    if (!clientId2) {
      toast({
        title: 'Cannot refresh',
        description: 'This row has no Client_ID2.',
        variant: 'destructive',
      });
      return;
    }

    setRcfeRefreshingClientId(clientId2);
    try {
      const idToken = await getIdTokenFresh();
      if (!idToken) {
        throw new Error('Please log in again before refreshing from Caspio.');
      }

      const res = await fetch('/api/admin/h2022-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'pull_member',
          clientId2,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        row?: MemberH2022Row;
        eligibleForList?: boolean;
        keepOnRcfeLookup?: boolean;
      };
      if (!res.ok || !data?.success || !data.row) {
        throw new Error(data?.error || `Member refresh failed (HTTP ${res.status})`);
      }

      const nextRow = data.row;
      const keepOnLookup =
        typeof data.keepOnRcfeLookup === 'boolean' ? data.keepOnRcfeLookup : isRcfeMissingH2022(nextRow);
      const keepOnAuthList = data.eligibleForList !== false;
      const h2022Status = h2022StatusLabel(nextRow);

      setRcfeLookupRows((prev) => {
        if (!keepOnLookup) {
          return prev.filter((r) => String(r.clientId2 || '').trim() !== clientId2);
        }
        let replaced = false;
        const mapped = prev.map((r) => {
          if (String(r.clientId2 || '').trim() !== clientId2) return r;
          replaced = true;
          return nextRow;
        });
        return replaced ? mapped : [...mapped, nextRow];
      });
      setRows((prev) => {
        const nextRows = keepOnAuthList
          ? (() => {
              let replaced = false;
              const mapped = prev.map((r) => {
                if (String(r.clientId2 || '').trim() !== clientId2) return r;
                replaced = true;
                return nextRow;
              });
              return replaced ? mapped : prev.length ? [...mapped, nextRow] : prev;
            })()
          : prev.filter((r) => String(r.clientId2 || '').trim() !== clientId2);
        setSummary(computeSummary(nextRows));
        return nextRows;
      });

      toast({
        title: keepOnLookup ? 'Updated from Caspio' : 'Cleared from this lookup',
        description: keepOnLookup
          ? `${nextRow.memberName || clientId2}: H2022_Status ${
              h2022Status === '(blank)' ? '—' : h2022Status
            } · Kaiser ${nextRow.kaiserStatus || '—'} · CalAIM ${nextRow.calaimStatus || '—'} · H2022 ${formatDate(
              nextRow.h2022StartDate
            )} → ${formatDate(nextRow.h2022EndDate)}.`
          : `${nextRow.memberName || clientId2} no longer matches Authorized/H2022 with missing H2022 dates or no RCFE (H2022_Status ${
              h2022Status === '(blank)' ? '—' : h2022Status
            }, Kaiser ${nextRow.kaiserStatus || '—'}, CalAIM ${nextRow.calaimStatus || '—'}, H2022 ${formatDate(
              nextRow.h2022StartDate
            )} → ${formatDate(nextRow.h2022EndDate)}) and was removed from this list.`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to refresh member from Caspio.';
      toast({
        title: 'Refresh failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setRcfeRefreshingClientId(null);
    }
  };

  const lookupRcfeMissingH2022 = async (opts?: { refresh?: boolean }) => {
    const isRefresh = Boolean(opts?.refresh);
    setRcfeLookupLoading(true);
    try {
      const idToken = await getIdTokenFresh();
      if (!idToken) {
        throw new Error('Please log in with an admin account before looking up RCFE members.');
      }

      const res = await fetch('/api/admin/h2022-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'pull_rcfe_missing_h2022',
          planScope: 'kaiser',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        pulledAt?: string;
        storedAt?: string;
        summary?: { total?: number; rcfeMissingH2022?: number; kaiser?: number; healthNet?: number };
        rows?: MemberH2022Row[];
        authRows?: MemberH2022Row[];
        authSummary?: {
          total: number;
          withDates: number;
          missingDates: number;
          endingSoonKaiser: number;
          ended: number;
          kaiserH2022Requested?: number;
        };
      };
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Lookup failed (HTTP ${res.status})`);
      }

      const nextRows = (Array.isArray(data.rows) ? data.rows : []).filter((row) =>
        isRcfeMissingH2022(row)
      );
      setRcfeLookupRows(nextRows);
      setRcfeLookupPulledAt(data.pulledAt || new Date().toISOString());
      setRcfeStoredAt(data.storedAt || data.pulledAt || new Date().toISOString());
      if (Array.isArray(data.authRows)) {
        const nextAuth = data.authRows;
        setRows(nextAuth);
        setSummary(
          data.authSummary ? { ...computeSummary(nextAuth), ...data.authSummary } : computeSummary(nextAuth)
        );
        setPulledAt(data.pulledAt || new Date().toISOString());
        setAuthStoredAt(data.storedAt || data.pulledAt || new Date().toISOString());
        setEndFilter('all');
        setRequestedFilter('all');
        setOnHoldFilter('hide_nonactive');
        setAssignmentFilter('all');
        setH2022StatusFilter('all');
      }
      setActiveView('rcfe_lookup');
      // Always reset column filters on pull/refresh so a prior Assignment (e.g. Case Closed)
      // or H2022 Status pick cannot zero the list after exclusions change.
      setRcfeLookupKaiserStatusFilter('default');
      setRcfeLookupRcfeNameFilter('all');
      setRcfeLookupAssignmentFilter('all');
      setRcfeLookupH2022EstablishedFilter('all');
      setRcfeLookupActiveIncompleteOnly(false);
      setRcfeLookupMemberSearchQuery('');

      const suppressedCount = nextRows.filter((row) =>
        isRcfeLookupDefaultSuppressedStatus(row.kaiserStatus)
      ).length;
      const noRcfeCount = nextRows.filter((row) => !hasRealRcfe(row)).length;
      const hasRcfeCount = nextRows.length - noRcfeCount;
      toast({
        title: isRefresh ? 'Caspio list refreshed' : 'Kaiser RCFE · no H2022 / no RCFE',
        description: `Updated ${data.summary?.total ?? nextRows.length} lookup member(s) from Caspio, including H2022_Status and the other page fields (${hasRcfeCount} with RCFE_Name · ${noRcfeCount} with no RCFE yet)${
          suppressedCount
            ? ` · ${suppressedCount} Non-active / T2038 Received doc collection hidden by default`
            : ''
        }. Authorization Dates list refreshed too. Saved to Firestore cache.`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to look up RCFE members.';
      toast({
        title: isRefresh ? 'Refresh failed' : 'Lookup failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setRcfeLookupLoading(false);
    }
  };

  const downloadRcfeLookupExcel = () => {
    const rowsToExport = displayedRcfeLookupRows;
    if (!rowsToExport.length) {
      toast({ title: 'Nothing to download', description: 'No rows match the current Kaiser Status filter.' });
      return;
    }
    const columns = [
      'Last name',
      'First name',
      'DOB',
      'MRN',
      'Kaiser_User_Assignment',
      'H2022 Start',
      'H2022 End',
      'H2022 Status',
      'H2022 already requested',
      'H2022 requested date',
      'RCFE name',
      'CalAIM Status',
      'Kaiser Status',
      'Client_ID2',
    ];
    const data = rowsToExport.map((row) => {
      const requested = Boolean(row.kaiserH2022RequestedDate || row.kaiserH2022Requested);
      const established = h2022EstablishedLabel(row);
      return [
        row.memberLast || '',
        row.memberFirst || '',
        row.memberDob ? formatDate(row.memberDob) : '',
        String(row.mrn || row.mcpCin || '').trim(),
        assignmentLabel(row),
        row.h2022StartDate ? formatDate(row.h2022StartDate) : '',
        row.h2022EndDate ? formatDate(row.h2022EndDate) : '',
        established === '(blank)' ? '' : established,
        requested ? 'Yes' : 'No',
        row.kaiserH2022RequestedDate ? formatDate(row.kaiserH2022RequestedDate) : '',
        row.rcfeName || '',
        row.calaimStatus || '',
        row.kaiserStatus || '',
        row.clientId2 || '',
      ];
    });
    const matrix = [columns, ...data];
    const sheet = XLSX.utils.aoa_to_sheet(matrix);
    const widths: number[] = [];
    for (const row of matrix) {
      row.forEach((cell, i) => {
        const len = String(cell ?? '').length;
        widths[i] = Math.max(widths[i] || 12, len);
      });
    }
    sheet['!cols'] = widths.map((wch) => ({
      wch: Math.max(14, Math.min(48, wch + 2)),
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Kaiser RCFE no H2022');
    const out = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const blob = new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Kaiser RCFE no H2022 dates - ${format(new Date(), 'yyyy-MM-dd')}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
    toast({
      title: `Downloaded ${rowsToExport.length.toLocaleString()} members`,
      description: 'Excel includes name, DOB, MRN, and H2022 already requested.',
    });
  };

  const refreshMemberFromCaspio = async (row: MemberH2022Row) => {
    const clientId2 = String(row.clientId2 || '').trim();
    if (!clientId2) {
      toast({
        title: 'Cannot update',
        description: 'This row has no Client_ID2.',
        variant: 'destructive',
      });
      return;
    }

    setRefreshingClientId(clientId2);
    try {
      const idToken = await getIdTokenFresh();
      if (!idToken) {
        throw new Error('Please log in again before updating from Caspio.');
      }

      const res = await fetch('/api/admin/h2022-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: 'pull_member',
          clientId2,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        pulledAt?: string;
        eligibleForList?: boolean;
        keepOnRcfeLookup?: boolean;
        row?: MemberH2022Row;
      };
      if (!res.ok || !data?.success || !data.row) {
        throw new Error(data?.error || `Member update failed (HTTP ${res.status})`);
      }

      const nextRow = data.row;
      const removed = data.eligibleForList === false;
      const keepOnLookup =
        typeof data.keepOnRcfeLookup === 'boolean' ? data.keepOnRcfeLookup : isRcfeMissingH2022(nextRow);
      const h2022Status = h2022StatusLabel(nextRow);

      setRows((prev) => {
        const nextRows = removed
          ? prev.filter((r) => String(r.clientId2 || '').trim() !== clientId2)
          : (() => {
              let replaced = false;
              const mapped = prev.map((r) => {
                if (String(r.clientId2 || '').trim() !== clientId2) return r;
                replaced = true;
                return nextRow;
              });
              return replaced ? mapped : [...mapped, nextRow];
            })();
        setSummary(computeSummary(nextRows));
        return nextRows;
      });
      setRcfeLookupRows((prev) => {
        if (!prev.length && !rcfeLookupPulledAt) return prev;
        if (!keepOnLookup) {
          return prev.filter((r) => String(r.clientId2 || '').trim() !== clientId2);
        }
        let replaced = false;
        const mapped = prev.map((r) => {
          if (String(r.clientId2 || '').trim() !== clientId2) return r;
          replaced = true;
          return nextRow;
        });
        return replaced ? mapped : [...mapped, nextRow];
      });
      setPulledAt(data.pulledAt || new Date().toISOString());
      toast({
        title: 'Updated from Caspio',
        description: removed
          ? `${nextRow.memberName || clientId2} no longer needs H2022 on this list (H2022_Status ${
              h2022Status === '(blank)' ? '—' : h2022Status
            }, status ${nextRow.calaimStatus || '—'}${
              nextRow.h2022EndDate ? `, H2022 ended ${formatDate(nextRow.h2022EndDate)}` : ''
            }${
              nextRow.t2038EndDate ? `, T2038 through ${formatDate(nextRow.t2038EndDate)}` : ''
            }) and was removed.`
          : `${nextRow.memberName || clientId2}: H2022_Status ${
              h2022Status === '(blank)' ? '—' : h2022Status
            } · Kaiser ${nextRow.kaiserStatus || '—'} · assignment ${assignmentLabel(nextRow)} · H2022 ${formatDate(
              nextRow.h2022StartDate
            )} → ${formatDate(nextRow.h2022EndDate)}.`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to update member from Caspio.';
      toast({
        title: 'Member update failed',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setRefreshingClientId(null);
    }
  };

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">H2022 Status</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Kaiser-only. Refresh every field on this page from Caspio, including H2022_Status, Kaiser Status,
          Kaiser_User_Assignment, requested date, authorization dates, and RCFE.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Refresh H2022 Status</CardTitle>
          <CardDescription>
            Results are stored in Firestore. Open this page to load the last saved list. On-demand refresh
            updates every field on both lists, including H2022_Status.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <Button type="button" disabled={loading || cacheLoading} onClick={() => void pullH2022Dates()}>
              {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
              {authStoredAt || pulledAt
                ? 'Refresh H2022 Status from Caspio'
                : 'Pull H2022 Status from Caspio (full Kaiser list)'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={rcfeLookupLoading || cacheLoading}
              onClick={() => void lookupRcfeMissingH2022({ refresh: true })}
              title="Pull both H2022 Status lists from Caspio, including H2022_Status, and save to Firestore"
            >
              {rcfeLookupLoading ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <Search className="h-4 w-4 mr-2" />
              )}
              {rcfeStoredAt || rcfeLookupPulledAt
                ? 'Refresh RCFE no-H2022 from Caspio'
                : 'Pull RCFE · no H2022 from Caspio'}
            </Button>
            {cacheLoading ? (
              <div className="inline-flex items-center text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                Loading Firestore cache…
              </div>
            ) : null}
          </div>
          <div className="rounded-md border bg-muted/20 p-3 text-xs text-muted-foreground space-y-1">
            <div>
              After loading the list, use the <span className="font-medium text-foreground">Update</span> button
              on any row to refresh that member’s fields from Caspio, including H2022_Status (no full re-pull).
              Full refresh overwrites both Firestore caches.
            </div>
            <div>
              Includes members with CalAIM_Status <span className="font-mono">Authorized</span> or{' '}
              <span className="font-mono">H2022</span> who still need H2022 attention (missing dates,
              current/ending-soon, ended with a renewal request, or ended with no active T2038). Members whose
              H2022 already ended with an active T2038 and no request drop off on full pull or the per-row refresh
              icon. Ending-soon window is 1 month.
            </div>
          </div>
          {pulledAt || authStoredAt ? (
            <div className="text-xs text-muted-foreground space-y-0.5">
              <div>
                Last Caspio pull: {new Date(pulledAt || authStoredAt || '').toLocaleString()} ·{' '}
                {summaryCards.total} Kaiser member(s)
              </div>
              {authStoredAt ? (
                <div>Firestore cache stored: {new Date(authStoredAt).toLocaleString()}</div>
              ) : null}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">
              No saved H2022 list yet. Pull from Caspio to create the Firestore cache.
            </div>
          )}
        </CardContent>
      </Card>

      {hasWorkspace ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card
            role="button"
            tabIndex={0}
            className={cn(
              'cursor-pointer transition-colors',
              activeView === 'auth_dates' ? 'ring-2 ring-primary bg-sky-50/40' : 'hover:bg-muted/40'
            )}
            onClick={() => setActiveView('auth_dates')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveView('auth_dates');
              }
            }}
          >
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <ClipboardList className="h-5 w-5 text-sky-700" />
                H2022 / T2038 Authorization Dates
              </CardTitle>
              <CardDescription>
                Search and filter the pulled Kaiser list. Refresh every field for one member from Caspio, including H2022_Status.
              </CardDescription>
            </CardHeader>
          </Card>
          <Card
            role="button"
            tabIndex={0}
            className={cn(
              'cursor-pointer transition-colors',
              activeView === 'rcfe_lookup' ? 'ring-2 ring-primary bg-teal-50/40' : 'hover:bg-muted/40'
            )}
            onClick={() => setActiveView('rcfe_lookup')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveView('rcfe_lookup');
              }
            }}
          >
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Search className="h-5 w-5 text-teal-700" />
                Lookup Kaiser RCFE · no H2022 dates / no RCFE
              </CardTitle>
              <CardDescription>
                Authorized/H2022 Kaiser members missing H2022 dates and/or with no RCFE_Name yet. Search by
                member.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      ) : (
        <div className="rounded-md border bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
          Pull H2022 dates or refresh the Kaiser RCFE lookup to open Authorization Dates search or RCFE lookup.
          Saved Firestore caches load automatically on this page.
        </div>
      )}

      {hasWorkspace && activeView === 'rcfe_lookup' ? (
      <Card>
        <CardHeader>
          <CardTitle>Lookup: Kaiser RCFE · no H2022 dates / no RCFE</CardTitle>
          <CardDescription>
            Kaiser-only. Finds <span className="font-medium text-foreground">Authorized</span> or{' '}
            <span className="font-medium text-foreground">H2022</span> members who are missing H2022
            authorization start/end <span className="font-medium text-foreground">or</span> have no real{' '}
            <span className="font-mono">RCFE_Name</span> yet (facility not registered) — even when H2022 dates
            already exist. Always excludes Kaiser Status{' '}
            <span className="font-medium text-foreground">Inactive</span> /{' '}
            <span className="font-medium text-foreground">Non-active</span>,{' '}
            <span className="font-medium text-foreground">On-Hold</span>,{' '}
            <span className="font-medium text-foreground">T2038 received, Need First Contact</span>,{' '}
            <span className="font-medium text-foreground">T2038 received, Unreachable</span>, and{' '}
            <span className="font-medium text-foreground">R&amp;B Requested</span>. List is cached in Firestore;
            use <span className="font-medium text-foreground">Refresh Caspio list</span> for a full pull, or the
            sticky <span className="font-medium text-foreground">Caspio</span> refresh icon on each row to update
            one member. Default Kaiser Status filter also hides{' '}
            <span className="font-medium text-foreground">T2038 Received, doc collection</span>.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <Button
              type="button"
              disabled={rcfeLookupLoading}
              onClick={() => void lookupRcfeMissingH2022({ refresh: true })}
              title="Pull both H2022 Status lists from Caspio, including H2022_Status, and overwrite Firestore cache"
            >
              {rcfeLookupLoading ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              {rcfeStoredAt || rcfeLookupPulledAt
                ? 'Refresh Caspio list (save cache)'
                : 'Look up Kaiser RCFE · no H2022 / no RCFE'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={rcfeLookupLoading || !displayedRcfeLookupRows.length}
              onClick={downloadRcfeLookupExcel}
              title="Excel: name, DOB, MRN, H2022 already requested (wide columns)"
            >
              <Download className="h-4 w-4 mr-2" />
              Download list ({displayedRcfeLookupRows.length.toLocaleString()})
            </Button>
            {rcfeLookupRows.length > 0 ? (
              <>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Search member</div>
                  <Input
                    value={rcfeLookupMemberSearchQuery}
                    onChange={(e) => setRcfeLookupMemberSearchQuery(e.target.value)}
                    placeholder="Name, MRN, Client ID…"
                    className="h-9 w-[240px] border-2 border-teal-600 bg-white shadow-sm focus-visible:border-teal-700 focus-visible:ring-teal-500/40"
                  />
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">RCFE name</div>
                  <select
                    value={rcfeLookupRcfeNameFilter}
                    onChange={(e) =>
                      setRcfeLookupRcfeNameFilter(e.target.value as 'all' | 'has_rcfe' | 'no_rcfe')
                    }
                    className="h-9 min-w-[260px] rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="all">
                      All ({rcfeLookupRcfeNameCounts.total.toLocaleString()})
                    </option>
                    <option value="has_rcfe">
                      Has RCFE_Name ({rcfeLookupRcfeNameCounts.hasRcfe.toLocaleString()})
                    </option>
                    <option value="no_rcfe">
                      No RCFE_Name yet ({rcfeLookupRcfeNameCounts.noRcfe.toLocaleString()})
                    </option>
                  </select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Kaiser Status</div>
                  <select
                    value={rcfeLookupKaiserStatusFilter}
                    onChange={(e) => setRcfeLookupKaiserStatusFilter(e.target.value)}
                    className="h-9 min-w-[280px] rounded-md border bg-background px-3 text-sm"
                  >
                    <option value="default">
                      Default (hide Non-active + T2038 Received, doc collection)
                    </option>
                    <option value="all">All Kaiser statuses</option>
                    {rcfeLookupKaiserStatusOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} ({opt.count})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Active incomplete</div>
                  <select
                    value={rcfeLookupActiveIncompleteOnly ? 'flagged' : 'all'}
                    onChange={(e) => {
                      const flagged = e.target.value === 'flagged';
                      setRcfeLookupActiveIncompleteOnly(flagged);
                      // Default Kaiser Status was hiding Non-active rows that can still be Active incomplete.
                      if (flagged && rcfeLookupKaiserStatusFilter === 'default') {
                        setRcfeLookupKaiserStatusFilter('all');
                      }
                    }}
                    className="h-9 min-w-[300px] rounded-md border bg-background px-3 text-sm"
                    title="H2022_Status Active (or established date) missing Authorization start/end or RCFE_Name"
                  >
                    <option value="all">All rows</option>
                    <option value="flagged">
                      Active · missing dates/RCFE ({rcfeLookupActiveIncompleteCount.toLocaleString()})
                    </option>
                  </select>
                </div>
              </>
            ) : null}
          </div>
          {rcfeLookupPulledAt || rcfeStoredAt ? (
            <div className="text-xs text-muted-foreground space-y-0.5">
              <div>
                Last Caspio lookup: {new Date(rcfeLookupPulledAt || rcfeStoredAt || '').toLocaleString()} ·{' '}
                {rcfeLookupRows.length} Authorized/H2022 Kaiser member(s) ·{' '}
                {rcfeLookupRcfeNameCounts.hasRcfe} with RCFE · {rcfeLookupRcfeNameCounts.noRcfe} no RCFE yet
                {rcfeLookupSuppressedCount > 0
                  ? ` · ${rcfeLookupSuppressedCount} Non-active / T2038 Received doc collection hidden`
                  : ''}
              </div>
              {rcfeStoredAt ? (
                <div>Firestore cache stored: {new Date(rcfeStoredAt).toLocaleString()}</div>
              ) : null}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">
              No saved RCFE lookup yet. Refresh from Caspio to create the Firestore cache. Does not replace the
              main H2022 Status pull above.
            </div>
          )}

          {displayedRcfeLookupRows.length > 0 ? (
            <div className="space-y-2 min-w-0">
              <div className="text-xs text-muted-foreground">
                {displayedRcfeLookupRows.length} shown · use the Caspio icon on each row to refresh that member ·
                scroll horizontally if needed · click column headers to sort
                {rcfeLookupSortBy
                  ? ` · ${rcfeLookupSortBy.replace(/_/g, ' ')} ${rcfeLookupSortDirection}`
                  : ''}
              </div>
              <div className="rounded-md border overflow-x-auto overscroll-x-contain max-w-full pb-1">
                <table className="w-max min-w-full caption-bottom text-sm">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="sticky left-0 z-20 w-14 bg-background border-r px-1 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]">
                        <span className="sr-only">Refresh from Caspio</span>
                        <span className="block text-[10px] font-medium text-muted-foreground leading-tight">
                          Caspio
                        </span>
                      </TableHead>
                      <RcfeLookupSortableHead label="Member / RCFE" sortKey="member" />
                      <TableHead className="whitespace-nowrap align-bottom min-w-[150px]">
                        <button
                          type="button"
                          className={cn(
                            'inline-flex items-center gap-1 font-medium hover:text-foreground',
                            rcfeLookupSortBy === 'assignment'
                              ? 'text-foreground'
                              : 'text-muted-foreground'
                          )}
                          onClick={() => toggleRcfeLookupSort('assignment')}
                        >
                          <span>Kaiser_User_Assignment</span>
                          {rcfeLookupSortBy === 'assignment' ? (
                            rcfeLookupSortDirection === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                        </button>
                        <select
                          value={rcfeLookupAssignmentFilter}
                          onChange={(e) => setRcfeLookupAssignmentFilter(e.target.value)}
                          className="mt-1 block h-8 w-full max-w-[180px] rounded-md border bg-background px-2 text-xs"
                          aria-label="Filter RCFE lookup by Kaiser_User_Assignment"
                        >
                          <option value="all">All assignments</option>
                          {rcfeLookupAssignmentOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value} ({opt.count})
                            </option>
                          ))}
                        </select>
                      </TableHead>
                      <RcfeLookupSortableHead label="H2022 Start" sortKey="h2022_start" />
                      <RcfeLookupSortableHead label="H2022 End" sortKey="h2022_end" />
                      <RcfeLookupSortableHead label="CalAIM Status" sortKey="calaim_status" />
                      <TableHead className="whitespace-nowrap align-bottom min-w-[160px]">
                        <button
                          type="button"
                          className={cn(
                            'inline-flex items-center gap-1 font-medium hover:text-foreground',
                            rcfeLookupSortBy === 'kaiser_status' || rcfeLookupSortBy === 'h2022_requested'
                              ? 'text-foreground'
                              : 'text-muted-foreground'
                          )}
                          onClick={() => toggleRcfeLookupSort('kaiser_status')}
                        >
                          <span>Kaiser Status</span>
                          {rcfeLookupSortBy === 'kaiser_status' ? (
                            rcfeLookupSortDirection === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                        </button>
                      </TableHead>
                      <TableHead className="whitespace-nowrap align-bottom min-w-[150px]">
                        <button
                          type="button"
                          className={cn(
                            'inline-flex items-center gap-1 font-medium hover:text-foreground',
                            rcfeLookupSortBy === 'h2022_established'
                              ? 'text-foreground'
                              : 'text-muted-foreground'
                          )}
                          onClick={() => toggleRcfeLookupSort('h2022_established')}
                        >
                          <span>H2022 Status</span>
                          {rcfeLookupSortBy === 'h2022_established' ? (
                            rcfeLookupSortDirection === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                        </button>
                        <select
                          value={rcfeLookupH2022EstablishedFilter}
                          onChange={(e) => setRcfeLookupH2022EstablishedFilter(e.target.value)}
                          className="mt-1 block h-8 w-full max-w-[180px] rounded-md border bg-background px-2 text-xs"
                          aria-label="Filter RCFE lookup by H2022 Status"
                          title="Caspio H2022_Status"
                        >
                          <option value="all">All H2022 statuses</option>
                          {rcfeLookupH2022EstablishedOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value} ({opt.count})
                            </option>
                          ))}
                        </select>
                      </TableHead>
                      <RcfeLookupSortableHead label="T2038 End" sortKey="t2038_end" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayedRcfeLookupRows.map((row) => {
                      const rowKey =
                        String(row.clientId2 || '').trim() || `${row.memberName}-rcfe`;
                      const onHold = isKaiserOnHoldRow(row);
                      const clientId2 = String(row.clientId2 || '').trim();
                      const isRefreshing = rcfeRefreshingClientId === clientId2;
                      const assigned = assignmentLabel(row);
                      const h2022Established = h2022EstablishedLabel(row);
                      const activeIncompleteGaps = activeH2022IncompleteGaps(row);
                      const activeIncomplete = activeIncompleteGaps.length > 0;
                      const rowTint = activeIncomplete
                        ? 'bg-orange-50'
                        : onHold
                          ? 'bg-violet-50'
                          : 'bg-background';
                      return (
                        <TableRow
                          key={`rcfe-missing-${rowKey}`}
                          className={cn(
                            activeIncomplete && 'bg-orange-50/70',
                            onHold && !activeIncomplete && 'bg-violet-50/50'
                          )}
                        >
                          <TableCell
                            className={cn(
                              'sticky left-0 z-10 align-top border-r px-1 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]',
                              rowTint
                            )}
                          >
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-8 w-8 text-teal-800 border-teal-300 hover:bg-teal-50 hover:text-teal-950"
                              disabled={
                                !clientId2 ||
                                Boolean(rcfeRefreshingClientId) ||
                                rcfeLookupLoading
                              }
                              title="Refresh every field for this member from Caspio, including H2022_Status"
                              aria-label={`Refresh ${row.memberName || clientId2} from Caspio`}
                              onClick={() => void refreshRcfeLookupMemberFromCaspio(row)}
                            >
                              {isRefreshing ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4" />
                              )}
                            </Button>
                          </TableCell>
                          <TableCell className="align-top">
                            <div className="text-sm font-medium whitespace-nowrap">{row.memberName}</div>
                            <div className="text-xs text-muted-foreground whitespace-nowrap">
                              DOB {row.memberDob ? formatDate(row.memberDob) : 'N/A'} · MRN{' '}
                              {row.mrn || row.mcpCin || 'N/A'}
                            </div>
                            <div className="text-xs text-muted-foreground whitespace-nowrap">
                              ID2: {row.clientId2 || 'N/A'}
                            </div>
                            <div
                              className="mt-0.5 text-xs text-sky-700 max-w-[260px] truncate"
                              title={row.rcfeName || ''}
                            >
                              <span className="font-medium text-sky-800">{row.rcfeName || 'RCFE N/A'}</span>
                              {row.county ? (
                                <span className="text-muted-foreground">{` · ${row.county}`}</span>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="align-top whitespace-nowrap">
                            <span
                              className={cn(
                                'text-sm',
                                assigned === 'Unassigned' && 'text-muted-foreground'
                              )}
                            >
                              {assigned}
                            </span>
                          </TableCell>
                          <TableCell className="align-top font-mono tabular-nums whitespace-nowrap">
                            {formatDate(row.h2022StartDate)}
                          </TableCell>
                          <TableCell className="align-top font-mono tabular-nums whitespace-nowrap">
                            {formatDate(row.h2022EndDate)}
                          </TableCell>
                          <TableCell className="align-top whitespace-nowrap">
                            {row.calaimStatus || '—'}
                          </TableCell>
                          <TableCell className="align-top whitespace-nowrap">
                            {onHold ? (
                              <Badge className="bg-violet-700">{row.kaiserStatus || 'On Hold'}</Badge>
                            ) : (
                              <span className="text-sm">{row.kaiserStatus || '—'}</span>
                            )}
                            {row.kaiserH2022RequestedDate || row.kaiserH2022Requested ? (
                              <div className="mt-1 text-xs text-sky-800">
                                <span className="font-medium">H2022 requested</span>
                                <div className="font-mono tabular-nums">
                                  {row.kaiserH2022RequestedDate
                                    ? formatDate(row.kaiserH2022RequestedDate)
                                    : 'Yes'}
                                </div>
                              </div>
                            ) : (
                              <div className="mt-1 text-xs text-muted-foreground">H2022 not requested</div>
                            )}
                          </TableCell>
                          <TableCell className="align-top whitespace-nowrap">
                            {h2022Established === '(blank)' ? (
                              <span className="text-sm text-muted-foreground">—</span>
                            ) : (
                              <Badge
                                variant="outline"
                                className={cn(
                                  'max-w-[220px] truncate font-semibold',
                                  /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(h2022Established) &&
                                    'font-mono tabular-nums',
                                  activeIncomplete
                                    ? 'border-orange-400 bg-orange-100 text-orange-950'
                                    : h2022EstablishedBadgeClass(h2022Established)
                                )}
                                title={
                                  activeIncomplete
                                    ? `Active incomplete: missing ${activeIncompleteGaps.join(', ')}`
                                    : h2022Established
                                }
                              >
                                {h2022Established}
                              </Badge>
                            )}
                            {activeIncomplete ? (
                              <div className="mt-1 text-[11px] font-medium text-orange-800">
                                Flagged · missing {activeIncompleteGaps.join(' · ')}
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell className="align-top font-mono tabular-nums whitespace-nowrap pr-4">
                            {formatDate(row.t2038EndDate)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </table>
              </div>
            </div>
          ) : rcfeLookupRows.length > 0 ? (
            <div className="space-y-3 rounded-md border py-4 text-center text-sm text-muted-foreground px-3">
              <div>
                No members match the current filters
                {rcfeLookupMemberSearchQuery.trim()
                  ? ` (search “${rcfeLookupMemberSearchQuery.trim()}”)`
                  : ''}
                {rcfeLookupRcfeNameFilter === 'has_rcfe'
                  ? ' (Has RCFE_Name)'
                  : rcfeLookupRcfeNameFilter === 'no_rcfe'
                    ? ' (No RCFE_Name yet)'
                    : ''}
                {rcfeLookupAssignmentFilter !== 'all'
                  ? ` (Kaiser_User_Assignment = ${rcfeLookupAssignmentFilter})`
                  : ''}
                {rcfeLookupH2022EstablishedFilter !== 'all'
                  ? ` (H2022 Status = ${rcfeLookupH2022EstablishedFilter})`
                  : ''}
                {rcfeLookupActiveIncompleteOnly
                  ? ' (Active · missing dates/RCFE only)'
                  : ''}
                {rcfeLookupKaiserStatusFilter === 'default'
                  ? ' with Default Kaiser Status hiding Non-active / T2038 Received doc collection'
                  : rcfeLookupKaiserStatusFilter !== 'all'
                    ? ` (Kaiser Status = ${rcfeLookupKaiserStatusFilter})`
                    : ''}
                . {rcfeLookupRows.length.toLocaleString()} member(s) are loaded.
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setRcfeLookupMemberSearchQuery('');
                  setRcfeLookupRcfeNameFilter('all');
                  setRcfeLookupKaiserStatusFilter('default');
                  setRcfeLookupAssignmentFilter('all');
                  setRcfeLookupH2022EstablishedFilter('all');
                  setRcfeLookupActiveIncompleteOnly(false);
                }}
              >
                Clear column filters
              </Button>
            </div>
          ) : rcfeLookupPulledAt ? (
            <div className="text-sm text-muted-foreground py-4 text-center border rounded-md">
              No Kaiser Authorized/H2022 members found missing H2022 dates or RCFE_Name.
            </div>
          ) : null}
        </CardContent>
      </Card>
      ) : null}

      {hasWorkspace && activeView === 'auth_dates' ? (
      <>
      {rows.length > 0 || summary ? (
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-9 gap-4">
          <Card
            className={`cursor-pointer transition-colors ${
              endFilter === 'all' &&
              requestedFilter === 'all' &&
              onHoldFilter === 'hide_nonactive' &&
              assignmentFilter === 'all' &&
              h2022StatusFilter === 'all'
                ? 'ring-2 ring-primary'
                : 'hover:bg-muted/40'
            }`}
            onClick={() => {
              setEndFilter('all');
              setRequestedFilter('all');
              setOnHoldFilter('hide_nonactive');
              setAssignmentFilter('all');
              setH2022StatusFilter('all');
            }}
          >
            <CardHeader className="pb-2">
              <CardDescription>Total members</CardDescription>
              <CardTitle className="text-2xl">{summaryCards.total}</CardTitle>
            </CardHeader>
          </Card>
          <Card
            className={`cursor-pointer transition-colors ${endFilter === 'missing' ? 'ring-2 ring-slate-500' : 'hover:bg-muted/40'}`}
            onClick={() => setEndFilter('missing')}
          >
            <CardHeader className="pb-2">
              <CardDescription>Missing dates</CardDescription>
              <CardTitle className="text-2xl">{summaryCards.missingDates}</CardTitle>
            </CardHeader>
          </Card>
          <Card
            className={`cursor-pointer transition-colors ${
              endFilter === 'active_incomplete' ? 'ring-2 ring-orange-500' : 'hover:bg-muted/40'
            }`}
            onClick={() => {
              setEndFilter('active_incomplete');
              setRequestedFilter('all');
              setOnHoldFilter('all');
            }}
            title="H2022_Status Active with missing Authorization start/end or RCFE_Name"
          >
            <CardHeader className="pb-2">
              <CardDescription>Active incomplete</CardDescription>
              <CardTitle className="text-2xl text-orange-700">
                {summaryCards.activeH2022Incomplete ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card
            className={`cursor-pointer transition-colors ${
              endFilter === 'rcfe_missing' ? 'ring-2 ring-teal-600' : 'hover:bg-muted/40'
            }`}
            onClick={() => {
              setEndFilter('rcfe_missing');
              setRequestedFilter('all');
              setOnHoldFilter('all');
            }}
          >
            <CardHeader className="pb-2">
              <CardDescription>RCFE · no H2022</CardDescription>
              <CardTitle className="text-2xl text-teal-700">
                {summaryCards.rcfeMissingH2022 ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card
            className={`cursor-pointer transition-colors ${
              endFilter === 'ending_soon' ? 'ring-2 ring-amber-500' : 'hover:bg-muted/40'
            }`}
            onClick={() => {
              setEndFilter('ending_soon');
            }}
          >
            <CardHeader className="pb-2">
              <CardDescription>Ending soon</CardDescription>
              <CardTitle className="text-2xl text-amber-700">{summaryCards.endingSoonKaiser}</CardTitle>
            </CardHeader>
          </Card>
          <Card
            className={`cursor-pointer transition-colors ${endFilter === 'ended' ? 'ring-2 ring-red-500' : 'hover:bg-muted/40'}`}
            onClick={() => setEndFilter('ended')}
          >
            <CardHeader className="pb-2">
              <CardDescription>Already ended</CardDescription>
              <CardTitle className="text-2xl text-red-700">{summaryCards.ended}</CardTitle>
            </CardHeader>
          </Card>
          <Card
            className={`cursor-pointer transition-colors ${
              requestedFilter === 'requested' ? 'ring-2 ring-sky-500' : 'hover:bg-muted/40'
            }`}
            onClick={() => {
              setRequestedFilter('requested');
              setEndFilter('all');
              setOnHoldFilter('all');
            }}
          >
            <CardHeader className="pb-2">
              <CardDescription>Already requested</CardDescription>
              <CardTitle className="text-2xl text-sky-700">{summaryCards.kaiserH2022Requested}</CardTitle>
            </CardHeader>
          </Card>
          <Card
            className={`cursor-pointer transition-colors ${
              onHoldFilter === 'on_hold' ? 'ring-2 ring-violet-500' : 'hover:bg-muted/40'
            }`}
            onClick={() => {
              setOnHoldFilter('on_hold');
              setEndFilter('all');
              setRequestedFilter('all');
            }}
          >
            <CardHeader className="pb-2">
              <CardDescription>On Hold</CardDescription>
              <CardTitle className="text-2xl text-violet-700">{summaryCards.kaiserOnHold}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>With dates</CardDescription>
              <CardTitle className="text-2xl text-emerald-700">{summaryCards.withDates}</CardTitle>
            </CardHeader>
          </Card>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>H2022 / T2038 Authorization Dates</CardTitle>
          <CardDescription>
            Kaiser-only. H2022 End turns amber within 1 month and red when already passed. The blue{' '}
            <strong>H2022 Requested</strong> column shows renewal requests — use the{' '}
            <strong>H2022 already requested</strong> filter (or the Already requested card) to show only those.
            Filter by <strong>Kaiser_User_Assignment</strong> or <strong>H2022_Status</strong> in the
            column headers. Kaiser Status highlights On Hold. H2022 Requested sits after Kaiser Status — use the
            refresh icon beside it to update every field on that row from Caspio, including H2022_Status.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">H2022 end status</div>
              <select
                value={endFilter}
                onChange={(e) =>
                  setEndFilter(
                    e.target.value as
                      | 'all'
                      | 'ending_soon'
                      | 'ended'
                      | 'missing'
                      | 'rcfe_missing'
                      | 'active_incomplete'
                  )
                }
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="all">All</option>
                <option value="ending_soon">Ending soon</option>
                <option value="ended">Already ended</option>
                <option value="missing">Missing dates</option>
                <option value="active_incomplete">
                  Active incomplete (missing dates/RCFE)
                </option>
                <option value="rcfe_missing">Kaiser Authorized/H2022 · no H2022 dates / no RCFE</option>
              </select>
            </div>
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">H2022 already requested</div>
              <select
                value={requestedFilter}
                onChange={(e) => setRequestedFilter(e.target.value as 'all' | 'requested' | 'not_requested')}
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="all">All</option>
                <option value="requested">Already requested (blue column)</option>
                <option value="not_requested">Not yet requested</option>
              </select>
            </div>
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">Kaiser Status</div>
              <select
                value={onHoldFilter}
                onChange={(e) => setOnHoldFilter(e.target.value as KaiserStatusFilter)}
                className="h-9 rounded-md border bg-background px-3 text-sm"
              >
                <option value="hide_nonactive">Hide Non-active (default)</option>
                <option value="all">All statuses</option>
                <option value="on_hold">On Hold</option>
                <option value="not_on_hold">Not On Hold</option>
                <option value="nonactive_only">Non-active only</option>
              </select>
            </div>
            <div className="space-y-1">
              <div className="text-xs text-muted-foreground">Search member</div>
              <Input
                value={memberSearchQuery}
                onChange={(e) => setMemberSearchQuery(e.target.value)}
                placeholder="Name, MRN, Client ID…"
                className="h-9 w-[240px] border-2 border-sky-500 bg-white shadow-sm focus-visible:border-sky-600 focus-visible:ring-sky-500/40"
              />
            </div>
            <div className="text-xs text-muted-foreground pb-1">
              {displayedRows.length} shown · click column headers to sort
              {sortBy ? ` · ${sortBy.replace(/_/g, ' ')} ${sortDirection}` : ''}
            </div>
          </div>

          {displayedRows.length === 0 ? (
            <div className="text-sm text-muted-foreground py-8 text-center">
              {rows.length === 0
                ? 'No members loaded yet. Pull H2022 Status from Caspio to begin.'
                : 'No matching members for the selected filter.'}
            </div>
          ) : (
            <div className="rounded-md border min-w-0 max-w-full">
              <div
                ref={tableTopScrollRef}
                className="overflow-x-auto overflow-y-hidden border-b bg-slate-50/80 overscroll-x-contain"
                onScroll={() => syncTableScroll('top')}
                aria-label="Table horizontal scroll (top)"
              >
                <div className="h-3" style={{ width: tableScrollWidth }} />
              </div>
              <div
                ref={tableBodyScrollRef}
                className="overflow-x-auto overscroll-x-contain pb-1"
                onScroll={() => syncTableScroll('body')}
              >
                {/* Use a real <table> — ui/Table wraps in overflow-auto which breaks outer scroll sync. */}
                <table
                  ref={tableElRef}
                  className="w-max min-w-[1680px] caption-bottom text-sm"
                >
                  <TableHeader>
                    <TableRow>
                      <SortableHead label="Member" sortKey="member" />
                      <TableHead className="whitespace-nowrap align-bottom min-w-[160px]">
                        <button
                          type="button"
                          className={cn(
                            'inline-flex items-center gap-1 font-medium hover:text-foreground',
                            sortBy === 'assignment' ? 'text-foreground' : 'text-muted-foreground'
                          )}
                          onClick={() => toggleSort('assignment')}
                        >
                          <span>Kaiser_User_Assignment</span>
                          {sortBy === 'assignment' ? (
                            sortDirection === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                        </button>
                        <select
                          value={assignmentFilter}
                          onChange={(e) => setAssignmentFilter(e.target.value)}
                          className="mt-1 block h-8 w-full max-w-[200px] rounded-md border bg-background px-2 text-xs"
                          aria-label="Filter by Kaiser_User_Assignment"
                        >
                          <option value="all">All assignments</option>
                          {assignmentOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value} ({opt.count})
                            </option>
                          ))}
                        </select>
                      </TableHead>
                      <SortableHead label="Kaiser Status" sortKey="kaiser_status" />
                      <SortableHead label="H2022 Requested" sortKey="h2022_requested" />
                      <TableHead className="w-10 px-1" title="Refresh member from Caspio">
                        <span className="sr-only">Update</span>
                      </TableHead>
                      <TableHead className="whitespace-nowrap align-bottom min-w-[150px]">
                        <button
                          type="button"
                          className={cn(
                            'inline-flex items-center gap-1 font-medium hover:text-foreground',
                            sortBy === 'h2022_status' ? 'text-foreground' : 'text-muted-foreground'
                          )}
                          onClick={() => toggleSort('h2022_status')}
                        >
                          <span>H2022_Status</span>
                          {sortBy === 'h2022_status' ? (
                            sortDirection === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
                          )}
                        </button>
                        <select
                          value={h2022StatusFilter}
                          onChange={(e) => setH2022StatusFilter(e.target.value)}
                          className="mt-1 block h-8 w-full max-w-[200px] rounded-md border bg-background px-2 text-xs"
                          aria-label="Filter by H2022_Status"
                          title="Caspio H2022_Status"
                        >
                          <option value="all">All H2022 statuses</option>
                          {h2022StatusOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.value} ({opt.count})
                            </option>
                          ))}
                        </select>
                      </TableHead>
                      <SortableHead label="H2022 Start" sortKey="h2022_start" />
                      <SortableHead label="H2022 End" sortKey="h2022_end" />
                      <SortableHead label="T2038 End" sortKey="t2038_end" />
                      <SortableHead label="RCFE / County" sortKey="rcfe" />
                      <SortableHead label="Status" sortKey="status" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayedRows.map((row) => {
                      const rowKey = String(row.clientId2 || '').trim() || `${row.plan}-${row.memberName}`;
                      const isRefreshing = refreshingClientId === String(row.clientId2 || '').trim();
                      const endPassed = Boolean(row.h2022EndWarning && (row.h2022DaysUntilEnd ?? 0) < 0);
                      const endSoon = Boolean(row.h2022EndWarning && (row.h2022DaysUntilEnd ?? -1) >= 0);
                      const onHold = isKaiserOnHoldRow(row);
                      const assigned = assignmentLabel(row);
                      const h2022Status = h2022StatusLabel(row);
                      const activeIncompleteGaps = activeH2022IncompleteGaps(row);
                      const activeIncomplete = activeIncompleteGaps.length > 0;
                      return (
                      <TableRow
                        key={`${rowKey}-${row.plan}-${row.memberName}`}
                        className={cn(
                          endPassed && 'bg-red-50/70',
                          endSoon && !endPassed && 'bg-amber-50/60',
                          activeIncomplete && !endPassed && !endSoon && 'bg-orange-50/70',
                          onHold && !endPassed && !endSoon && !activeIncomplete && 'bg-violet-50/50'
                        )}
                      >
                        <TableCell className="align-top">
                          <div className="text-sm font-medium whitespace-nowrap">{row.memberName}</div>
                          <div className="text-xs text-muted-foreground whitespace-nowrap">
                            ID2: {row.clientId2 || 'N/A'}
                          </div>
                          <div className="text-xs text-muted-foreground whitespace-nowrap">
                            MCP/MRN: {row.mcpCin || row.mrn || 'N/A'}
                          </div>
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          <span
                            className={cn(
                              'text-sm',
                              assigned === 'Unassigned' && 'text-muted-foreground'
                            )}
                          >
                            {assigned}
                          </span>
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          {onHold ? (
                            <Badge className="bg-violet-700">{row.kaiserStatus || 'On Hold'}</Badge>
                          ) : (
                            <span className="text-sm">{row.kaiserStatus || '—'}</span>
                          )}
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          {row.kaiserH2022RequestedDate || row.kaiserH2022Requested ? (
                            <>
                              <div className="text-sm font-mono tabular-nums text-sky-800">
                                {row.kaiserH2022RequestedDate
                                  ? formatDate(row.kaiserH2022RequestedDate)
                                  : 'Requested'}
                              </div>
                              <div className="text-[11px] text-sky-700">already requested</div>
                            </>
                          ) : (
                            <span className="text-xs text-muted-foreground">Not requested</span>
                          )}
                        </TableCell>
                        <TableCell className="align-top px-1 pr-4">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-slate-600 hover:text-sky-700"
                            disabled={loading || isRefreshing || !row.clientId2}
                            title="Refresh every field for this member from Caspio, including H2022_Status"
                            aria-label="Update from Caspio"
                            onClick={() => void refreshMemberFromCaspio(row)}
                          >
                            {isRefreshing ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <RefreshCw className="h-4 w-4" />
                            )}
                          </Button>
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          {h2022Status === '(blank)' ? (
                            <span className="text-sm text-muted-foreground">—</span>
                          ) : (
                            <Badge
                              variant="outline"
                              className={cn(
                                'max-w-[220px] truncate font-semibold',
                                /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(h2022Status) && 'font-mono tabular-nums',
                                activeIncomplete
                                  ? 'border-orange-400 bg-orange-100 text-orange-950'
                                  : h2022EstablishedBadgeClass(h2022Status)
                              )}
                              title={
                                activeIncomplete
                                  ? `Caspio H2022_Status · missing ${activeIncompleteGaps.join(', ')}`
                                  : `Caspio H2022_Status: ${h2022Status}`
                              }
                            >
                              {h2022Status}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="align-top text-sm whitespace-nowrap font-mono tabular-nums">
                          {formatDate(row.h2022StartDate)}
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          <div
                            className={cn(
                              'text-sm font-mono tabular-nums font-semibold',
                              endPassed && 'text-red-700',
                              endSoon && !endPassed && 'text-amber-700',
                              !endPassed && !endSoon && 'text-foreground'
                            )}
                          >
                            {formatDate(row.h2022EndDate)}
                          </div>
                          {endPassed ? (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-red-700">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              {row.h2022WarningLabel || 'Ended'}
                            </div>
                          ) : null}
                          {endSoon && !endPassed ? (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                              {row.h2022WarningLabel || 'Ending within 1 month'}
                            </div>
                          ) : null}
                          {row.h2022EndSource === 'next_auth' ? (
                            <div className="text-[11px] text-muted-foreground">next auth</div>
                          ) : null}
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          <div className="text-sm font-mono tabular-nums">{formatDate(row.t2038EndDate)}</div>
                          {row.t2038StartDate ? (
                            <div className="text-[11px] text-muted-foreground">
                              start {formatDate(row.t2038StartDate)}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="text-sm max-w-[180px] truncate" title={row.rcfeName || ''}>
                            {row.rcfeName || 'N/A'}
                          </div>
                          <div className="text-xs text-muted-foreground whitespace-nowrap">
                            {row.county || '—'}
                          </div>
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap">
                          {activeIncomplete ? (
                            <div className="space-y-1">
                              <Badge className="bg-orange-600" title={activeIncompleteGaps.join(', ')}>
                                Active incomplete
                              </Badge>
                              <div className="text-[11px] text-orange-800 max-w-[200px]">
                                Missing {activeIncompleteGaps.join(' · ')}
                              </div>
                            </div>
                          ) : row.missingH2022Dates ? (
                            <Badge variant="outline">Missing dates</Badge>
                          ) : endPassed ? (
                            <Badge className="bg-red-700">{row.h2022WarningLabel || 'Ended'}</Badge>
                          ) : endSoon ? (
                            <Badge className="bg-amber-600">
                              {row.h2022WarningLabel || 'Ending soon'}
                            </Badge>
                          ) : (
                            <Badge className="bg-emerald-600">OK</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      </>
      ) : null}
    </div>
  );
}
