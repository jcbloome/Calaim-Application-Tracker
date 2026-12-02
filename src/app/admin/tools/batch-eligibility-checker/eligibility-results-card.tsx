'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileUp,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import {
  BATCH_ELIGIBILITY_PLAN_LABELS,
  inferBatchEligibilityPlanFrom271,
  isAuthorizationOnHoldCalaimStatus,
  isKaiserEligibilityStatus,
  isKaiserInactiveStatus,
  type BatchEligibilityMember,
  type BatchEligibilityPlan,
} from '@/lib/batch-eligibility';
import {
  buildEligibilityResultRows,
  canConfirmInactiveForOwnerEmail,
  countEligibilityRows,
  downloadEligibilityRowsCsv,
  downloadOwnerEmailOutreachCsv,
  eligibilityFilterFileLabel,
  ELIGIBILITY_FLAG_LABELS,
  ELIGIBILITY_OUTCOME_LABELS,
  isEligibilityFlagged,
  type EligibilityResultRow,
} from '@/lib/batch-eligibility-results';
import { decode271, type EligibilityOutcome, type EligibilityResult } from '@/lib/x12-271';

type Row = EligibilityResultRow;

const OUTCOME_CLASSES: Record<EligibilityOutcome, string> = {
  active: 'bg-green-100 text-green-800 border-green-200',
  inactive: 'bg-red-100 text-red-800 border-red-200',
  rejected: 'bg-amber-100 text-amber-800 border-amber-200',
  unknown: 'bg-slate-100 text-slate-700 border-slate-200',
};

type DecodedFile = { name: string; text: string };

/** Click-to-copy ID line for 271 decode (Kaiser MRN or Health Net Medi-Cal). */
function CopyableMemberIdLine({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  return (
    <div
      className="mt-0.5 flex items-center gap-1 text-xs"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <code className="select-all rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
        {value}
      </code>
      <button
        type="button"
        className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
        title={`Copy ${label}`}
        aria-label={`Copy ${label}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          } catch {
            // ignore
          }
        }}
      >
        {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
      </button>
    </div>
  );
}

/** RCFE_Name + CalAIM_RCFE_Owner_* from CalAIM_tbl_Members (same as RCFE Bulk Email). */
export function RcfeOwnerContactCell({
  member,
  emptyLabel = '—',
}: {
  member?: Pick<
    BatchEligibilityMember,
    'rcfeOwnerFirst' | 'rcfeOwnerLast' | 'rcfeOwnerEmail' | 'rcfeAdminEmail'
  > | null;
  emptyLabel?: string;
}) {
  if (!member) return <span className="text-muted-foreground">{emptyLabel}</span>;
  const ownerName = [member.rcfeOwnerFirst, member.rcfeOwnerLast].filter(Boolean).join(' ').trim();
  const ownerEmail = String(member.rcfeOwnerEmail || '').trim().toLowerCase();
  const extras = String(member.rcfeAdminEmail || '')
    .split(/[;,/]+/)
    .map((part) => part.trim().toLowerCase())
    .filter((email) => email.includes('@') && email !== ownerEmail);
  const primary = ownerEmail || extras[0] || '';
  const rest = ownerEmail ? extras : extras.slice(1);
  if (!ownerName && !primary) {
    return <span className="text-muted-foreground">{emptyLabel}</span>;
  }
  return (
    <div className="space-y-0.5">
      {ownerName ? <div className="font-medium text-foreground">{ownerName}</div> : null}
      {primary ? (
        <a
          className="block text-primary hover:underline"
          href={`mailto:${primary}`}
          onClick={(e) => e.stopPropagation()}
        >
          {primary}
        </a>
      ) : null}
      {rest.map((email) => (
        <a
          key={email}
          className="block text-muted-foreground hover:underline"
          href={`mailto:${email}`}
          onClick={(e) => e.stopPropagation()}
        >
          {email}
        </a>
      ))}
    </div>
  );
}

const KAISER_STATUS_BLANK = '(blank)';

/** Display Caspio Kaiser_Status (dedicated column on Kaiser 271 decode). */
export function KaiserStatusCell({
  status,
}: {
  status?: string | null;
}) {
  const value = String(status || '').trim();
  if (!value) return <span className="text-muted-foreground">—</span>;
  if (isKaiserInactiveStatus(value)) {
    return (
      <Badge variant="destructive" className="whitespace-normal font-semibold">
        {value}
      </Badge>
    );
  }
  return <span className="text-xs">{value}</span>;
}

/** Highlighted badge styles for Caspio CalAIM_Status. */
export function calaimStatusBadgeClass(status: unknown): string {
  const raw = String(status || '').trim();
  if (!raw) return 'border-slate-200 bg-slate-50 text-slate-700';
  if (isAuthorizationOnHoldCalaimStatus(raw)) {
    return 'border-amber-300 bg-amber-50 text-amber-950 font-semibold';
  }
  if (isKaiserEligibilityStatus(raw) || /^authorized$/i.test(raw)) {
    return 'border-emerald-300 bg-emerald-100 text-emerald-950 font-semibold';
  }
  if (/non[\s_-]?active|inactive|disenroll|declined|not interested|member died/i.test(raw)) {
    return 'border-red-300 bg-red-100 text-red-950 font-semibold';
  }
  if (/pending|hold|review/i.test(raw)) {
    return 'border-sky-300 bg-sky-50 text-sky-950 font-semibold';
  }
  return 'border-slate-300 bg-slate-100 text-slate-900 font-medium';
}

/** CalAIM Status (+ optional Kaiser_Status line when no dedicated column). */
export function CaspioMemberStatusCell({
  member,
  showClientId = true,
  plan = 'healthnet',
  showKaiserStatusLine,
}: {
  member?: Pick<BatchEligibilityMember, 'calaimStatus' | 'kaiserStatus' | 'clientId2'> | null;
  showClientId?: boolean;
  /** Health Net 271 vs Kaiser eligibility — Kaiser_Status line only for Kaiser. */
  plan?: BatchEligibilityPlan;
  /** When false, Kaiser_Status is shown in its own column instead. */
  showKaiserStatusLine?: boolean;
}) {
  if (!member) return <span className="text-muted-foreground">—</span>;
  const calaimStatus = String(member.calaimStatus || '').trim();
  const kaiserStatus = String(member.kaiserStatus || '').trim();
  const includeKaiserLine =
    (showKaiserStatusLine ?? plan === 'kaiser') && Boolean(kaiserStatus);
  const inactive = isKaiserInactiveStatus(kaiserStatus);
  return (
    <>
      <div>
        {calaimStatus ? (
          <Badge variant="outline" className={`whitespace-normal ${calaimStatusBadgeClass(calaimStatus)}`}>
            {calaimStatus}
          </Badge>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </div>
      {includeKaiserLine ? (
        <div className={inactive ? 'mt-0.5' : 'mt-0.5 text-muted-foreground'}>
          {inactive ? (
            <Badge variant="destructive" className="font-semibold">
              Kaiser: Inactive
            </Badge>
          ) : (
            <>Kaiser: {kaiserStatus}</>
          )}
        </div>
      ) : null}
      {showClientId && member.clientId2 ? (
        <div className="mt-0.5 text-[11px] text-muted-foreground">Client ID {member.clientId2}</div>
      ) : null}
    </>
  );
}

export function EligibilityResultsCard({
  members,
  plan = 'healthnet',
  getIdToken,
  preloaded,
  title = '3. Decode Claim.MD 271 results',
  onRecheck,
  onSavedToLog,
  onNeedMembers,
  allowUploadWhenPreloaded = false,
  runCreatedAtIso,
}: {
  members: BatchEligibilityMember[];
  plan?: BatchEligibilityPlan;
  /** When provided, uploaded 271 files are saved to the Batch Eligibility Log. */
  getIdToken?: () => Promise<string>;
  /** Saved 271 files to show instead of an upload button (log page). */
  preloaded?: DecodedFile[];
  title?: string;
  /** Called with the Client_ID2s of selected members to build a re-check batch. */
  onRecheck?: (clientIds: string[]) => void;
  /** After a new 271 upload is saved to Firestore. */
  onSavedToLog?: () => void;
  /** Fired when 271 results exist but Caspio members are not loaded yet (so RCFE/status can match). */
  onNeedMembers?: () => void;
  /** Keep the upload control visible even when showing a reopened run. */
  allowUploadWhenPreloaded?: boolean;
  /** Log run decode time — used in CSV filenames (falls back to today). */
  runCreatedAtIso?: string;
}) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [results, setResults] = useState<EligibilityResult[]>([]);
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [outcomeFilter, setOutcomeFilter] = useState<EligibilityOutcome | 'all' | 'flagged'>('all');
  /** Kaiser_Status column filter (`''` = all; `KAISER_STATUS_BLANK` = empty). */
  const [kaiserStatusFilter, setKaiserStatusFilter] = useState('');
  /** CalAIM Status column sort: none → asc → desc → none. */
  const [calaimStatusSort, setCalaimStatusSort] = useState<'none' | 'asc' | 'desc'>('none');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Staff-confirmed inactive / not found / unclear rows for RCFE owner email list. */
  const [confirmedInactive, setConfirmedInactive] = useState<Set<string>>(new Set());

  const decodeFiles = useCallback(
    (files: DecodedFile[]) => {
      const decoded: EligibilityResult[] = [];
      const names: string[] = [];
      for (const file of files) {
        try {
          const found = decode271(file.text);
          decoded.push(...found);
          names.push(`${file.name} (${found.length})`);
        } catch (error: any) {
          toast({ variant: 'destructive', title: `Could not decode ${file.name}`, description: error?.message });
        }
      }
      setResults(decoded);
      setFileNames(names);
      setOutcomeFilter('all');
      setKaiserStatusFilter('');
      setCalaimStatusSort('none');
      setExpanded(new Set());
      setSelected(new Set());
      setConfirmedInactive(new Set());
      return decoded;
    },
    [toast]
  );

  useEffect(() => {
    if (preloaded?.length) decodeFiles(preloaded);
  }, [preloaded, decodeFiles]);

  const needMembersRequested = useRef(false);
  useEffect(() => {
    if (members.length) {
      needMembersRequested.current = false;
      return;
    }
    if (!results.length || !onNeedMembers || needMembersRequested.current) return;
    needMembersRequested.current = true;
    onNeedMembers();
  }, [results.length, members.length, onNeedMembers]);

  const saveToLog = async (files: File[], decoded: EligibilityResult[]) => {
    if (!getIdToken) return;
    setIsSaving(true);
    try {
      const counts = countEligibilityRows(buildEligibilityResultRows(decoded, members, { plan }));
      const loggedPlan = inferBatchEligibilityPlanFrom271(decoded, plan);
      const payerIds = [...new Set(decoded.map((r) => String(r.payerId || '').replace(/\D/g, '')).filter(Boolean))];
      const form = new FormData();
      form.append('kind', 'decode');
      form.append('plan', loggedPlan);
      form.append(
        'summary',
        JSON.stringify({
          responses: decoded.length,
          ...counts,
          membersLoaded: members.length > 0,
          uiPlan: plan,
          detectedPlan: loggedPlan,
          mcp: loggedPlan,
          payerIds,
        })
      );
      files.forEach((file) => form.append('files', file));
      const res = await fetch('/api/admin/batch-eligibility/runs', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await getIdToken()}` },
        body: form,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || `HTTP ${res.status}`);
      toast({ title: 'Saved to the Batch Eligibility Log' });
      onSavedToLog?.();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Decoded, but could not save to the log', description: error?.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleFiles = async (files: File[]) => {
    const texts = await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })));
    if (fileInputRef.current) fileInputRef.current.value = '';
    const decoded = decodeFiles(texts);
    if (!decoded.length) return;
    toast({ title: `Decoded ${decoded.length.toLocaleString()} eligibility responses` });
    await saveToLog(files, decoded);
  };

  const rows = useMemo(
    () => buildEligibilityResultRows(results, members, { plan }),
    [results, members, plan]
  );
  const counts = useMemo(() => countEligibilityRows(rows), [rows]);

  /** Filter the table to a bucket and select only those visible rows (for re-check / download). */
  const filterAndSelect = (
    filter: typeof outcomeFilter,
    predicate: (row: Row) => boolean
  ) => {
    setOutcomeFilter(filter);
    setSelected(new Set(rows.filter(predicate).map((row) => row.key)));
  };

  const { selectedMembers, selectedUnmatched } = useMemo(() => {
    const byClientId = new Map<string, BatchEligibilityMember>();
    let unmatched = 0;
    for (const row of rows) {
      if (!selected.has(row.key)) continue;
      if (row.member) byClientId.set(row.member.clientId2, row.member);
      else unmatched++;
    }
    return { selectedMembers: [...byClientId.values()], selectedUnmatched: unmatched };
  }, [rows, selected]);

  const matchesOutcomeAndSearch = useCallback(
    (row: Row) => {
      if (outcomeFilter === 'flagged' && !isEligibilityFlagged(row)) return false;
      if (outcomeFilter !== 'all' && outcomeFilter !== 'flagged' && row.result.outcome !== outcomeFilter) {
        return false;
      }
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return `${row.result.lastName} ${row.result.firstName} ${row.result.memberId} ${row.member?.clientId2 || ''} ${row.member?.kaiserStatus || ''}`
        .toLowerCase()
        .includes(q);
    },
    [outcomeFilter, search]
  );

  const matchesKaiserStatus = useCallback(
    (row: Row) => {
      if (plan !== 'kaiser' || !kaiserStatusFilter) return true;
      const value = String(row.member?.kaiserStatus || '').trim();
      if (kaiserStatusFilter === KAISER_STATUS_BLANK) return !value;
      return value === kaiserStatusFilter;
    },
    [plan, kaiserStatusFilter]
  );

  const kaiserStatusOptions = useMemo(() => {
    if (plan !== 'kaiser') return [] as Array<{ value: string; count: number }>;
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (!matchesOutcomeAndSearch(row)) continue;
      const raw = String(row.member?.kaiserStatus || '').trim();
      const key = raw || KAISER_STATUS_BLANK;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => a.value.localeCompare(b.value));
  }, [plan, rows, matchesOutcomeAndSearch]);

  const visibleRows = useMemo(() => {
    const filtered = rows.filter((row) => matchesOutcomeAndSearch(row) && matchesKaiserStatus(row));
    if (calaimStatusSort === 'none') return filtered;
    const dir = calaimStatusSort === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const left = String(a.member?.calaimStatus || '').trim() || '\uffff';
      const right = String(b.member?.calaimStatus || '').trim() || '\uffff';
      const cmp = left.localeCompare(right, undefined, { sensitivity: 'base' });
      if (cmp !== 0) return cmp * dir;
      return `${a.result.lastName} ${a.result.firstName}`.localeCompare(
        `${b.result.lastName} ${b.result.firstName}`
      );
    });
  }, [rows, matchesOutcomeAndSearch, matchesKaiserStatus, calaimStatusSort]);

  const cycleCalaimStatusSort = () => {
    setCalaimStatusSort((prev) => (prev === 'none' ? 'asc' : prev === 'asc' ? 'desc' : 'none'));
  };

  const reviewQueueRows = useMemo(() => {
    return rows.filter(
      (row) =>
        isEligibilityFlagged(row) || row.result.outcome === 'unknown' || row.result.outcome === 'rejected'
    );
  }, [rows]);

  const confirmableRows = useMemo(
    () => rows.filter((row) => canConfirmInactiveForOwnerEmail(row)),
    [rows]
  );
  const visibleConfirmableRows = useMemo(
    () => visibleRows.filter((row) => canConfirmInactiveForOwnerEmail(row)),
    [visibleRows]
  );
  const confirmedRows = useMemo(
    () => rows.filter((row) => confirmedInactive.has(row.key) && canConfirmInactiveForOwnerEmail(row)),
    [rows, confirmedInactive]
  );

  const downloadResults = () => {
    const baseLabel = eligibilityFilterFileLabel(outcomeFilter, { search });
    const kaiserPart =
      plan === 'kaiser' && kaiserStatusFilter
        ? ` Kaiser_Status ${kaiserStatusFilter === KAISER_STATUS_BLANK ? 'blank' : kaiserStatusFilter}`
        : '';
    downloadEligibilityRowsCsv(visibleRows, plan, `${baseLabel}${kaiserPart}`, {
      createdAtIso: runCreatedAtIso,
    });
  };

  const downloadReviewQueue = () => {
    downloadEligibilityRowsCsv(reviewQueueRows, plan, 'Needs review Unclear Rejected', {
      includeReviewBucket: true,
      createdAtIso: runCreatedAtIso,
    });
  };

  const downloadConfirmedOwnerList = () => {
    downloadOwnerEmailOutreachCsv(confirmedRows, plan, { createdAtIso: runCreatedAtIso });
    toast({
      title: `Downloaded ${confirmedRows.length.toLocaleString()} confirmed for owner email`,
      description: 'CSV includes RCFE name and owner contact fields for outreach.',
    });
  };

  const filterButton = (value: typeof outcomeFilter, text: string, count: number) => (
    <Button
      key={value}
      size="sm"
      variant={outcomeFilter === value ? 'default' : 'outline'}
      onClick={() => setOutcomeFilter(value)}
    >
      {text} <Badge variant="secondary" className="ml-2">{count.toLocaleString()}</Badge>
    </Button>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {preloaded
            ? 'Decoded from the saved 271 file(s) and matched to current Caspio status.'
            : `Upload the 271 eligibility response file(s) downloaded from Claim.MD${
                plan === 'kaiser' ? ' (or Smart Data Solutions, if using the optional 270)' : ''
              }. They are decoded and matched to ${BATCH_ELIGIBILITY_PLAN_LABELS[plan]} members by trace number, member ID (or last name + birth date), and the files are saved to the Batch Eligibility Log.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className={`flex flex-wrap items-center gap-2 ${preloaded && !allowUploadWhenPreloaded ? 'hidden' : ''}`}>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              if (files.length) void handleFiles(files);
            }}
          />
          <Button size="sm" onClick={() => fileInputRef.current?.click()} disabled={isSaving}>
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileUp className="mr-2 h-4 w-4" />}
            {isSaving ? 'Saving to log…' : 'Upload 271 file(s)'}
          </Button>
          {fileNames.length ? (
            <>
              <span className="text-sm text-muted-foreground">{fileNames.join(', ')}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setResults([]);
                  setFileNames([]);
                  setConfirmedInactive(new Set());
                  setSelected(new Set());
                  setKaiserStatusFilter('');
                  setCalaimStatusSort('none');
                }}
              >
                <X className="mr-1 h-4 w-4" /> Clear
              </Button>
            </>
          ) : null}
        </div>

        {rows.length ? (
          <>
            {!members.length ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
                {BATCH_ELIGIBILITY_PLAN_LABELS[plan]} members haven&apos;t loaded yet, so results can&apos;t be compared
                with Caspio status.
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {filterButton('all', 'All', rows.length)}
              {filterButton('flagged', 'Needs review', counts.flagged)}
              {filterButton('active', 'Active', counts.active)}
              {filterButton('inactive', 'Inactive', counts.inactive)}
              {filterButton('rejected', 'Rejected / not found', counts.rejected)}
              {counts.unknown ? filterButton('unknown', 'Unclear', counts.unknown) : null}
            </div>
            {plan === 'kaiser' && (counts.authHoldReauth > 0 || counts.activeAgain > 0) ? (
              <div className="flex flex-wrap gap-2 text-xs">
                {counts.authHoldReauth > 0 ? (
                  <Badge
                    variant="outline"
                    className="whitespace-normal border-sky-300 bg-sky-50 text-sky-950"
                  >
                    {counts.authHoldReauth.toLocaleString()} Authorization on Hold → active (reauthorization
                    visits) — in Needs review
                  </Badge>
                ) : null}
                {counts.activeAgain > 0 ? (
                  <Badge
                    variant="outline"
                    className="whitespace-normal border-emerald-300 bg-emerald-50 text-emerald-900"
                  >
                    {counts.activeAgain.toLocaleString()} inactive → active again (H2022 visits) — in Needs
                    review
                  </Badge>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="h-9 w-64"
                placeholder="Search name, Medi-Cal ID, Client ID"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!visibleRows.length}
                onClick={downloadResults}
                title="Downloads only the members currently shown by the filter above"
              >
                <Download className="mr-2 h-4 w-4" />
                Download filtered list ({visibleRows.length.toLocaleString()})
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!reviewQueueRows.length}
                onClick={downloadReviewQueue}
                title="One CSV of Needs review + Unclear + Rejected / not found, with status for each row"
              >
                <Download className="mr-2 h-4 w-4" />
                Download Needs review + Unclear + Rejected (
                {reviewQueueRows.length.toLocaleString()})
              </Button>
              <Button
                size="sm"
                variant="default"
                disabled={!confirmedRows.length}
                onClick={downloadConfirmedOwnerList}
                title="CSV of rows you checked Confirm inactive — for emailing RCFE owners"
              >
                <Download className="mr-2 h-4 w-4" />
                Download confirmed for owner email ({confirmedRows.length.toLocaleString()})
              </Button>
            </div>
            {confirmableRows.length ? (
              <div className="rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-sm text-amber-950">
                Use the <span className="font-medium">Confirm inactive</span> column on Inactive, Rejected /
                not found, and Unclear rows. Then download the confirmed list to email RCFE owners (
                {confirmedRows.length.toLocaleString()} of {confirmableRows.length.toLocaleString()}{' '}
                confirmable checked
                {visibleConfirmableRows.length && visibleConfirmableRows.length !== confirmableRows.length
                  ? ` · ${visibleConfirmableRows.filter((r) => confirmedInactive.has(r.key)).length}/${visibleConfirmableRows.length} on this filter`
                  : ''}
                ).
              </div>
            ) : null}
            {onRecheck ? (
              <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                <div className="text-sm font-medium">Re-check members after fixing them in Caspio</div>
                <div className="text-xs text-muted-foreground">
                  Each button filters the table to that bucket and selects those members for a re-check batch.
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground">Show &amp; select:</span>
                  <Button
                    size="sm"
                    variant={outcomeFilter === 'flagged' ? 'default' : 'outline'}
                    onClick={() => filterAndSelect('flagged', (r) => isEligibilityFlagged(r))}
                  >
                    Needs review ({counts.flagged})
                  </Button>
                  <Button
                    size="sm"
                    variant={outcomeFilter === 'unknown' ? 'default' : 'outline'}
                    onClick={() => filterAndSelect('unknown', (r) => r.result.outcome === 'unknown')}
                  >
                    Unclear ({counts.unknown})
                  </Button>
                  <Button
                    size="sm"
                    variant={outcomeFilter === 'rejected' ? 'default' : 'outline'}
                    onClick={() => filterAndSelect('rejected', (r) => r.result.outcome === 'rejected')}
                  >
                    Rejected / not found ({counts.rejected})
                  </Button>
                  {selected.size || outcomeFilter !== 'all' ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSelected(new Set());
                        setOutcomeFilter('all');
                      }}
                    >
                      Clear selection
                    </Button>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    disabled={!selectedMembers.length}
                    onClick={() => onRecheck(selectedMembers.map((m) => m.clientId2))}
                  >
                    <RotateCcw className="mr-2 h-4 w-4" />
                    Make re-check batch from {selectedMembers.length.toLocaleString()} selected
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!visibleRows.length}
                    onClick={downloadResults}
                    title="CSV of only the members currently shown in the table"
                  >
                    <Download className="mr-2 h-4 w-4" />
                    Download filtered list ({visibleRows.length.toLocaleString()})
                  </Button>
                  {selectedUnmatched ? (
                    <span className="text-xs text-amber-700">
                      {selectedUnmatched} selected response{selectedUnmatched === 1 ? ' is' : 's are'} not matched to a
                      {BATCH_ELIGIBILITY_PLAN_LABELS[plan]} member and can&apos;t be included.
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
            {outcomeFilter !== 'all' || (plan === 'kaiser' && kaiserStatusFilter) ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
                <span>
                  Showing{' '}
                  <span className="font-medium">{visibleRows.length.toLocaleString()}</span> of{' '}
                  {rows.length.toLocaleString()}
                  {outcomeFilter !== 'all' ? (
                    <>
                      {' '}
                      —{' '}
                      {outcomeFilter === 'flagged'
                        ? 'Needs review'
                        : outcomeFilter === 'unknown'
                          ? 'Unclear'
                          : ELIGIBILITY_OUTCOME_LABELS[outcomeFilter]}
                    </>
                  ) : null}
                  {plan === 'kaiser' && kaiserStatusFilter ? (
                    <>
                      {' '}
                      · Kaiser_Status ={' '}
                      <span className="font-medium">
                        {kaiserStatusFilter === KAISER_STATUS_BLANK ? '(blank)' : kaiserStatusFilter}
                      </span>
                    </>
                  ) : null}
                </span>
                <Button size="sm" onClick={downloadResults} disabled={!visibleRows.length}>
                  <Download className="mr-2 h-4 w-4" />
                  Download this filtered list
                </Button>
              </div>
            ) : null}
            <div className="overflow-x-auto">
              <Table className={`table-fixed ${plan === 'kaiser' ? 'min-w-[1420px]' : 'min-w-[1280px]'}`}>
                <TableHeader>
                  <TableRow>
                    {onRecheck ? (
                      <TableHead className="w-8">
                        <Checkbox
                          checked={visibleRows.length > 0 && visibleRows.every((r) => selected.has(r.key))}
                          onCheckedChange={(value) =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              visibleRows.forEach((r) => (value ? next.add(r.key) : next.delete(r.key)));
                              return next;
                            })
                          }
                        />
                      </TableHead>
                    ) : null}
                    <TableHead className="w-[7rem]">
                      <div className="flex flex-col gap-1">
                        <span className="leading-tight">Confirm inactive</span>
                        {visibleConfirmableRows.length ? (
                          <Checkbox
                            checked={
                              visibleConfirmableRows.length > 0 &&
                              visibleConfirmableRows.every((r) => confirmedInactive.has(r.key))
                            }
                            onCheckedChange={(value) =>
                              setConfirmedInactive((prev) => {
                                const next = new Set(prev);
                                visibleConfirmableRows.forEach((r) =>
                                  value ? next.add(r.key) : next.delete(r.key)
                                );
                                return next;
                              })
                            }
                            aria-label="Confirm all visible inactive / not found / unclear"
                          />
                        ) : null}
                      </div>
                    </TableHead>
                    <TableHead className="w-6" />
                    <TableHead className="w-[14%]">Member</TableHead>
                    <TableHead className="w-[9%]">Result</TableHead>
                    <TableHead className="w-[16%]">Coverage</TableHead>
                    <TableHead className="min-w-[9rem] w-[14%]">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-left font-medium hover:text-foreground"
                        onClick={(e) => {
                          e.stopPropagation();
                          cycleCalaimStatusSort();
                        }}
                        title="Sort by CalAIM Status"
                      >
                        CalAIM Status
                        {calaimStatusSort === 'asc' ? (
                          <ArrowUp className="h-3.5 w-3.5 shrink-0" />
                        ) : calaimStatusSort === 'desc' ? (
                          <ArrowDown className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        )}
                      </button>
                    </TableHead>
                    {plan === 'kaiser' ? (
                      <TableHead className="min-w-[10rem] w-[12%]" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-col gap-1">
                          <span className="leading-tight">Kaiser_Status</span>
                          <select
                            className="h-8 w-full max-w-[11rem] rounded-md border border-input bg-background px-1.5 text-[11px] text-foreground"
                            value={kaiserStatusFilter}
                            onChange={(e) => setKaiserStatusFilter(e.target.value)}
                            aria-label="Filter by Kaiser_Status"
                            title="Filter list by Caspio Kaiser_Status"
                          >
                            <option value="">All Kaiser_Status</option>
                            {kaiserStatusOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.value} ({opt.count})
                              </option>
                            ))}
                          </select>
                        </div>
                      </TableHead>
                    ) : null}
                    <TableHead className="min-w-[12rem] w-[14%]">RCFE name</TableHead>
                    <TableHead className="min-w-[16rem] w-[18%]">RCFE owner</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.map((row) => {
                    const isOpen = expanded.has(row.key);
                    return (
                      <Fragment key={row.key}>
                        <TableRow
                          className={`cursor-pointer ${
                            row.flag === 'lost' ||
                            row.flag === 'gained' ||
                            row.flag === 'active_again' ||
                            row.flag === 'auth_hold_reauth'
                              ? 'bg-amber-50/60'
                              : ''
                          }`}
                          onClick={() =>
                            setExpanded((prev) => {
                              const next = new Set(prev);
                              if (next.has(row.key)) next.delete(row.key);
                              else next.add(row.key);
                              return next;
                            })
                          }
                        >
                          {onRecheck ? (
                            <TableCell className="align-top" onClick={(e) => e.stopPropagation()}>
                              <Checkbox
                                checked={selected.has(row.key)}
                                onCheckedChange={(value) =>
                                  setSelected((prev) => {
                                    const next = new Set(prev);
                                    if (value) next.add(row.key);
                                    else next.delete(row.key);
                                    return next;
                                  })
                                }
                              />
                            </TableCell>
                          ) : null}
                          <TableCell className="align-top" onClick={(e) => e.stopPropagation()}>
                            {canConfirmInactiveForOwnerEmail(row) ? (
                              <Checkbox
                                checked={confirmedInactive.has(row.key)}
                                onCheckedChange={(value) =>
                                  setConfirmedInactive((prev) => {
                                    const next = new Set(prev);
                                    if (value) next.add(row.key);
                                    else next.delete(row.key);
                                    return next;
                                  })
                                }
                                aria-label={`Confirm inactive for ${row.result.lastName}, ${row.result.firstName}`}
                              />
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="align-top">
                            {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </TableCell>
                          <TableCell className="align-top">
                            <div className="font-medium">
                              {row.result.lastName}, {row.result.firstName}
                              {row.member?.healthPlan || row.member?.region || row.result.payerName ? (
                                <span className="ml-2 text-xs font-normal text-muted-foreground">
                                  {[row.member?.healthPlan, row.member?.region].filter(Boolean).join(' · ') ||
                                    row.result.payerName}
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {row.result.birthDate ? `DOB ${row.result.birthDate}` : 'no DOB'}
                            </div>
                            {(() => {
                              const caspioMrn = String(row.member?.mrn || '').trim();
                              const caspioCin = String(row.member?.medicalId || '').trim();
                              const from271 = String(row.result.memberId || '').trim();
                              if (plan === 'kaiser') {
                                const mrn = caspioMrn || from271;
                                return (
                                  <>
                                    <CopyableMemberIdLine label="MRN" value={mrn} />
                                    {caspioCin && caspioCin !== mrn ? (
                                      <CopyableMemberIdLine label="Medi-Cal" value={caspioCin} />
                                    ) : null}
                                  </>
                                );
                              }
                              const mediCal = from271 || caspioCin;
                              return (
                                <>
                                  <CopyableMemberIdLine label="Medi-Cal" value={mediCal} />
                                  {caspioMrn && caspioMrn !== mediCal ? (
                                    <CopyableMemberIdLine label="MRN" value={caspioMrn} />
                                  ) : null}
                                </>
                              );
                            })()}
                          </TableCell>
                          <TableCell className="align-top">
                            <Badge variant="outline" className={OUTCOME_CLASSES[row.result.outcome]}>
                              {ELIGIBILITY_OUTCOME_LABELS[row.result.outcome]}
                            </Badge>
                          </TableCell>
                          <TableCell className="max-w-[18rem] align-top text-xs">
                            {row.coverage || '—'}
                          </TableCell>
                          <TableCell className="align-top text-xs">
                            <CaspioMemberStatusCell
                              member={row.member}
                              plan={plan}
                              showKaiserStatusLine={plan !== 'kaiser'}
                            />
                            {(() => {
                              // Don't show "Not matched to Caspio cache" on Unclear/Rejected —
                              // those 271s often aren't CalAIM members (esp. Health Net).
                              const unclearOrRejected =
                                row.result.outcome === 'unknown' || row.result.outcome === 'rejected';
                              const showFlag =
                                row.flag !== 'none' &&
                                !(row.flag === 'unmatched' && (plan === 'healthnet' || unclearOrRejected));
                              if (!showFlag || row.flag === 'none') return null;
                              const flagLabel = ELIGIBILITY_FLAG_LABELS[row.flag];
                              return (
                                <>
                                  <Badge
                                    variant={
                                      row.flag === 'unmatched'
                                        ? 'outline'
                                        : row.flag === 'active_again' || row.flag === 'auth_hold_reauth'
                                          ? 'default'
                                          : 'destructive'
                                    }
                                    className={
                                      row.flag === 'active_again'
                                        ? 'mt-1 whitespace-normal border-emerald-300 bg-emerald-100 text-emerald-900 hover:bg-emerald-100'
                                        : row.flag === 'auth_hold_reauth'
                                          ? 'mt-1 whitespace-normal border-sky-300 bg-sky-100 text-sky-950 hover:bg-sky-100'
                                          : 'mt-1 whitespace-normal'
                                    }
                                  >
                                    {flagLabel}
                                  </Badge>
                                  {plan === 'kaiser' && row.flag === 'unmatched' ? (
                                    <div className="mt-1 text-[11px] text-muted-foreground">
                                      271 ID {row.result.memberId || '—'}
                                      {row.result.birthDate ? ` · DOB ${row.result.birthDate}` : ''}
                                      . Refresh the page (loads full Caspio cache) or Pull latest from Caspio.
                                    </div>
                                  ) : null}
                                </>
                              );
                            })()}
                          </TableCell>
                          {plan === 'kaiser' ? (
                            <TableCell className="align-top text-xs whitespace-normal">
                              <KaiserStatusCell status={row.member?.kaiserStatus} />
                            </TableCell>
                          ) : null}
                          <TableCell className="min-w-[12rem] align-top text-xs whitespace-normal break-words">
                            {row.member?.rcfeName || <span className="text-muted-foreground">—</span>}
                          </TableCell>
                          <TableCell className="min-w-[16rem] align-top text-xs whitespace-normal break-all">
                            <RcfeOwnerContactCell member={row.member} />
                          </TableCell>
                        </TableRow>
                        {isOpen ? (
                          <TableRow>
                            <TableCell colSpan={onRecheck ? 3 : 2} />
                            <TableCell
                              colSpan={plan === 'kaiser' ? 7 : 6}
                              className="space-y-2 bg-muted/30 text-xs"
                            >
                              {row.result.rejections.length ? (
                                <div>
                                  <span className="font-medium">Rejection:</span>{' '}
                                  {row.result.rejections.map((r) => `${r.label} (code ${r.code})`).join('; ')}
                                </div>
                              ) : null}
                              {row.result.references.length ? (
                                <div>
                                  <span className="font-medium">References:</span> {row.result.references.join('; ')}
                                </div>
                              ) : null}
                              {row.result.benefits.length ? (
                                <div className="space-y-1">
                                  <div className="font-medium">Benefit lines</div>
                                  {row.result.benefits.map((b, i) => (
                                    <div key={i} className="rounded border bg-background p-2">
                                      <div>
                                        {b.label}
                                        {b.insuranceType ? ` · ${b.insuranceType}` : ''}
                                        {b.planDescription ? ` · ${b.planDescription}` : ''}
                                        {b.coverageLevel ? ` · ${b.coverageLevel}` : ''}
                                      </div>
                                      {b.serviceTypes.length ? (
                                        <div className="text-muted-foreground">{b.serviceTypes.join(', ')}</div>
                                      ) : null}
                                      {[...b.dates, ...b.entities, ...b.messages].map((line, j) => (
                                        <div key={j} className="text-muted-foreground">
                                          {line}
                                        </div>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                              <details>
                                <summary className="cursor-pointer text-muted-foreground">Raw 271 segments</summary>
                                <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px]">
                                  {row.result.segments.join('\n')}
                                </pre>
                              </details>
                            </TableCell>
                          </TableRow>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
