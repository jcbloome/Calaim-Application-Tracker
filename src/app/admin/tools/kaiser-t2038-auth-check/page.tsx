'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import {
  formatHousingAddress,
  type T2038AddressIssue,
  type T2038AuthDigitCheckRow,
  type T2038AuthDigitCheckSummary,
  type T2038AuthDigitIssue,
  type T2038HousingAddress,
} from '@/lib/kaiser-t2038-auth-digit-check';

type FilterKey =
  | 'issues'
  | T2038AuthDigitIssue
  | 'address_issues'
  | 'address_mismatch'
  | 'address_blank'
  | 'address_ok'
  | 'all';

type UpdateAction = 'update_auth' | 'update_address' | 'update_all_auth' | 'update_all_address' | 'update_all';

type PendingUpdate = {
  action: UpdateAction;
  clientId2?: string;
  title: string;
  description: string;
};

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'issues', label: 'Needs review' },
  { key: 'missing_digits', label: 'Missing digits' },
  { key: 'caspio_blank', label: 'Caspio blank' },
  { key: 'mismatch', label: 'Mismatch' },
  { key: 'no_mif', label: 'No MIF' },
  { key: 'ok', label: 'Match' },
  { key: 'address_issues', label: 'Address needs review' },
  { key: 'address_mismatch', label: 'Address mismatch' },
  { key: 'all', label: 'All' },
];

function issueBadgeClass(issue: T2038AuthDigitIssue) {
  if (issue === 'ok') return 'bg-green-100 text-green-900 border-green-200';
  if (issue === 'missing_digits') return 'bg-red-100 text-red-900 border-red-200';
  if (issue === 'caspio_blank') return 'bg-amber-100 text-amber-950 border-amber-200';
  if (issue === 'mismatch') return 'bg-orange-100 text-orange-950 border-orange-200';
  return 'bg-slate-100 text-slate-800 border-slate-200';
}

function addressBadgeClass(issue: T2038AddressIssue) {
  if (issue === 'ok') return 'bg-green-100 text-green-900 border-green-200';
  if (issue === 'mismatch') return 'bg-orange-100 text-orange-950 border-orange-200';
  if (issue === 'caspio_blank') return 'bg-amber-100 text-amber-950 border-amber-200';
  return 'bg-slate-100 text-slate-800 border-slate-200';
}

function formatHousing(address: T2038HousingAddress) {
  return formatHousingAddress(address) || '—';
}

function rcfeSummary(row: T2038AuthDigitCheckRow) {
  if (!row.hasRcfeName) return 'No RCFE_Name';
  const name = row.rcfeNameIsPlaceholder ? `${row.rcfeName} (placeholder)` : row.rcfeName;
  if (!(row.rcfeHousing.street || row.rcfeHousing.city || row.rcfeHousing.zip)) {
    return `RCFE_Name: ${name} · RCFE address not on file`;
  }
  return row.caspioAddressIsRcfeAddress
    ? `RCFE_Name: ${name} · Caspio address is the RCFE address`
    : `RCFE_Name: ${name} · Caspio address is not the RCFE address`;
}

function csvEscape(value: unknown) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function rowMatchesFilter(row: T2038AuthDigitCheckRow, filter: FilterKey) {
  if (filter === 'all') return true;
  if (filter === 'issues') return row.issue !== 'ok';
  if (filter === 'address_issues') return row.addressIssue === 'mismatch' || row.addressIssue === 'caspio_blank';
  if (filter === 'address_mismatch') return row.addressIssue === 'mismatch';
  if (filter === 'address_blank') return row.addressIssue === 'caspio_blank';
  if (filter === 'address_ok') return row.addressIssue === 'ok';
  return row.issue === filter;
}

export default function KaiserT2038AuthCheckPage() {
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const auth = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<T2038AuthDigitCheckRow[]>([]);
  const [summary, setSummary] = useState<T2038AuthDigitCheckSummary | null>(null);
  const [fetchedAt, setFetchedAt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterKey>('missing_digits');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [pendingUpdate, setPendingUpdate] = useState<PendingUpdate | null>(null);

  const loadRows = useCallback(
    async (refresh = false) => {
      const user = auth.currentUser;
      if (!user) {
        setError('Sign in required.');
        return;
      }
      setIsLoading(true);
      setError('');
      try {
        const idToken = await user.getIdToken();
        const response = await fetch(
          `/api/admin/kaiser-t2038-auth-digit-check${refresh ? '?refresh=true' : ''}`,
          {
            headers: { Authorization: `Bearer ${idToken}` },
            cache: 'no-store',
          }
        );
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(body?.error || 'Could not load T2038 authorization check.');
        }
        setRows(Array.isArray(body.rows) ? body.rows : []);
        setSummary(body.summary || null);
        setFetchedAt(String(body.fetchedAt || ''));
      } catch (err: unknown) {
        setError(String((err as { message?: string })?.message || 'Could not load T2038 authorization check.'));
      } finally {
        setIsLoading(false);
      }
    },
    [auth]
  );

  useEffect(() => {
    if (!isAdmin) return;
    void loadRows(false);
  }, [isAdmin, loadRows]);

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (!rowMatchesFilter(row, filter)) return false;
      if (!q) return true;
      return [
        row.memberName,
        row.clientId2,
        row.mrn,
        row.cin,
        row.caspioAuthorizationNumber,
        row.expectedMifAuthorizationNumber,
        row.caspioHousing.street,
        row.caspioHousing.city,
        row.mifHousing.street,
        row.mifHousing.city,
        row.rcfeName,
        row.rcfeHousing.street,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [filter, query, rows]);

  const applyCaspioUpdate = async (pending: PendingUpdate) => {
    const user = auth.currentUser;
    if (!user) {
      setError('Sign in required.');
      return;
    }
    setIsUpdating(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-auth-digit-check', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: pending.action,
          clientId2: pending.clientId2 || undefined,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok && !body?.updated) {
        throw new Error(body?.error || 'Could not update Caspio from the MIF.');
      }
      const updated = Number(body?.updated || 0);
      const failed = Number(body?.failed || 0);
      toast({
        title: failed ? 'Caspio update finished with errors' : 'Caspio updated from MIF',
        description: failed
          ? `${updated} updated, ${failed} failed. ${body?.error || ''}`.trim()
          : `${updated} Caspio record${updated === 1 ? '' : 's'} updated.`,
        variant: failed ? 'destructive' : 'default',
      });
      await loadRows(true);
    } catch (err: unknown) {
      setError(String((err as { message?: string })?.message || 'Could not update Caspio from the MIF.'));
    } finally {
      setIsUpdating(false);
      setPendingUpdate(null);
    }
  };

  const downloadCsv = () => {
    const header = [
      'Member',
      'Client_ID2',
      'MRN',
      'CalAIM Status',
      'Issue',
      'Caspio Auth Number',
      'Caspio Digits',
      'MIF Auth Number',
      'MIF Digits',
      'MIF Date',
      'MIF File',
      'MIF Count',
      'Auth Start',
      'Auth End',
      'Address Issue',
      'Caspio Street',
      'Caspio City',
      'Caspio State',
      'Caspio Zip',
      'MIF Street',
      'MIF City',
      'MIF State',
      'MIF Zip',
      'MIF Address File',
      'RCFE_Name',
      'RCFE Address',
      'Caspio address is RCFE address',
    ];
    const lines = [
      header.join(','),
      ...visibleRows.map((row) =>
        [
          row.memberName,
          row.clientId2,
          row.mrn,
          row.calaimStatus,
          row.issueLabel,
          row.caspioAuthorizationNumber,
          row.caspioDigitCount,
          row.expectedMifAuthorizationNumber,
          row.expectedMifDigitCount,
          row.expectedMifDateLabel,
          row.expectedMifFileName,
          row.mifAppearanceCount,
          row.caspioAuthorizationStart,
          row.caspioAuthorizationEnd,
          row.addressIssueLabel,
          row.caspioHousing.street,
          row.caspioHousing.city,
          row.caspioHousing.state,
          row.caspioHousing.zip,
          row.mifHousing.street,
          row.mifHousing.city,
          row.mifHousing.state,
          row.mifHousing.zip,
          row.mifHousingFileName,
          row.rcfeName,
          formatHousingAddress(row.rcfeHousing),
          row.caspioAddressIsRcfeAddress ? 'Yes' : 'No',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `Kaiser-T2038-auth-digit-check-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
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
        <AlertDescription>Sign in as an admin to check T2038 authorization numbers for claims.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kaiser T2038 Auth Number Check</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Confirms the Caspio T2038 authorization number used for claims against every current and past
            MIF for the member. Also compares the latest MIF residential address to Caspio Normal Housing
            street, city, state, and ZIP. Staff can write the MIF values back to Caspio when they differ.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void loadRows(true)} disabled={isLoading || isUpdating}>
            {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Refresh from Caspio
          </Button>
          <Button type="button" variant="outline" onClick={downloadCsv} disabled={!visibleRows.length}>
            <Download className="mr-2 h-4 w-4" />
            Download CSV
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Could not load auth check</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { key: 'issues' as const, label: 'Needs review', value: summary?.issues ?? '—' },
          { key: 'missing_digits' as const, label: 'Missing digits', value: summary?.missingDigits ?? '—' },
          { key: 'caspio_blank' as const, label: 'Caspio blank', value: summary?.caspioBlank ?? '—' },
          { key: 'mismatch' as const, label: 'Mismatch', value: summary?.mismatch ?? '—' },
          { key: 'ok' as const, label: 'Match', value: summary?.ok ?? '—' },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setFilter(card.key)}
            className={cn(
              'rounded-lg border bg-white p-4 text-left shadow-sm',
              filter === card.key ? 'ring-2 ring-slate-900' : 'hover:border-slate-400'
            )}
          >
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{card.label}</div>
            <div className="mt-1 text-2xl font-semibold">{card.value}</div>
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { key: 'address_issues' as const, label: 'Address needs review', value: summary?.addressIssues ?? '—' },
          { key: 'address_mismatch' as const, label: 'Address mismatch', value: summary?.addressMismatch ?? '—' },
          { key: 'address_blank' as const, label: 'Caspio address blank', value: summary?.addressBlank ?? '—' },
          { key: 'address_ok' as const, label: 'Address match', value: summary?.addressOk ?? '—' },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setFilter(card.key)}
            className={cn(
              'rounded-lg border bg-white p-4 text-left shadow-sm',
              filter === card.key ? 'ring-2 ring-slate-900' : 'hover:border-slate-400'
            )}
          >
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{card.label}</div>
            <div className="mt-1 text-2xl font-semibold">{card.value}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={!summary?.updatableAuth || isLoading || isUpdating}
          onClick={() =>
            setPendingUpdate({
              action: 'update_all_auth',
              title: 'Update all Caspio auth numbers from MIF?',
              description: `This writes the latest full MIF T2038 authorization number to ${summary?.updatableAuth || 0} Caspio member record${
                summary?.updatableAuth === 1 ? '' : 's'
              }.`,
            })
          }
        >
          Update all Caspio auth # from MIF
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!summary?.updatableAddress || isLoading || isUpdating}
          onClick={() =>
            setPendingUpdate({
              action: 'update_all_address',
              title: 'Update all Caspio Normal Housing addresses from MIF?',
              description: `This writes MIF residential street, city, state, and ZIP to Caspio Normal_Housing fields for ${
                summary?.updatableAddress || 0
              } member record${summary?.updatableAddress === 1 ? '' : 's'}.`,
            })
          }
        >
          Update all Caspio addresses from MIF
        </Button>
        <Button
          type="button"
          disabled={(!summary?.updatableAuth && !summary?.updatableAddress) || isLoading || isUpdating}
          onClick={() =>
            setPendingUpdate({
              action: 'update_all',
              title: 'Update all Caspio auth numbers and addresses from MIF?',
              description: `This updates ${summary?.updatableAuth || 0} auth number${
                summary?.updatableAuth === 1 ? '' : 's'
              } and ${summary?.updatableAddress || 0} Normal Housing address${
                summary?.updatableAddress === 1 ? '' : 'es'
              } in Caspio to match the MIF.`,
            })
          }
        >
          Update all Caspio records from MIF
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Member authorization numbers</CardTitle>
          <CardDescription>
            {summary
              ? `${summary.members} Kaiser members · ${summary.mifAppearances} MIF appearances · ${summary.consolidationRuns} consolidation runs · ${summary.uploadedFiles} uploaded MIFs · ${summary.updatableAuth} auth updates · ${summary.updatableAddress} address updates`
              : 'Loads Caspio members plus current master, consolidation runs, and saved MIF upload rows.'}
            {fetchedAt ? ` · Loaded ${new Date(fetchedAt).toLocaleString()}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, Client_ID2, MRN, auth number, or address"
              className="max-w-sm"
            />
            {FILTERS.map((item) => (
              <Button
                key={item.key}
                type="button"
                size="sm"
                variant={filter === item.key ? 'default' : 'outline'}
                onClick={() => setFilter(item.key)}
              >
                {item.label}
              </Button>
            ))}
          </div>

          {isLoading && !rows.length ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking Caspio auth numbers and Normal Housing against current and past MIFs…
            </div>
          ) : (
            <div className="overflow-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Caspio auth #</TableHead>
                    <TableHead>Digits</TableHead>
                    <TableHead>MIF auth #</TableHead>
                    <TableHead>Digits</TableHead>
                    <TableHead>Address</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Update Caspio</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.map((row) => {
                    const open = expandedId === row.clientId2;
                    return (
                      <Fragment key={row.clientId2}>
                        <TableRow
                          className="cursor-pointer"
                          onClick={() => setExpandedId(open ? '' : row.clientId2)}
                        >
                          <TableCell>
                            <div className="font-medium">{row.memberName || '—'}</div>
                            <div className="text-xs text-muted-foreground">
                              {row.clientId2}
                              {row.mrn ? ` · MRN ${row.mrn}` : ''}
                              {row.calaimStatus ? ` · ${row.calaimStatus}` : ''}
                            </div>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {row.caspioAuthorizationNumber || '—'}
                          </TableCell>
                          <TableCell className={row.issue === 'missing_digits' ? 'font-semibold text-red-700' : ''}>
                            {row.caspioDigitCount || '—'}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {row.expectedMifAuthorizationNumber || '—'}
                          </TableCell>
                          <TableCell>{row.expectedMifDigitCount || '—'}</TableCell>
                          <TableCell className="min-w-[240px] max-w-[320px]">
                            <Badge variant="outline" className={addressBadgeClass(row.addressIssue)}>
                              {row.addressIssue === 'ok' ? <CheckCircle2 className="mr-1 h-3 w-3" /> : null}
                              {row.addressIssue === 'ok'
                                ? 'Match'
                                : row.addressIssue === 'mismatch'
                                  ? 'Mismatch'
                                  : row.addressIssue === 'caspio_blank'
                                    ? 'Caspio blank'
                                    : 'No MIF'}
                            </Badge>
                            {row.addressIssue === 'mismatch' || row.addressIssue === 'caspio_blank' ? (
                              <div className="mt-1 space-y-0.5 text-xs leading-snug">
                                <div>
                                  <span className="font-medium">Caspio:</span> {formatHousing(row.caspioHousing)}
                                </div>
                                <div>
                                  <span className="font-medium">MIF:</span> {formatHousing(row.mifHousing)}
                                </div>
                                <div className="text-muted-foreground">{rcfeSummary(row)}</div>
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className={issueBadgeClass(row.issue)}>
                              {row.issue === 'ok' ? <CheckCircle2 className="mr-1 h-3 w-3" /> : null}
                              {row.issueLabel}
                            </Badge>
                          </TableCell>
                          <TableCell onClick={(event) => event.stopPropagation()}>
                            <div className="flex flex-col gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={!row.canUpdateAuthFromMif || isUpdating}
                                onClick={() =>
                                  setPendingUpdate({
                                    action: 'update_auth',
                                    clientId2: row.clientId2,
                                    title: `Update Caspio auth # for ${row.memberName}?`,
                                    description: `Caspio ${row.caspioAuthorizationNumber || '(blank)'} will be replaced with MIF ${row.expectedMifAuthorizationNumber}.`,
                                  })
                                }
                              >
                                Update auth #
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={!row.canUpdateAddressFromMif || isUpdating}
                                onClick={() =>
                                  setPendingUpdate({
                                    action: 'update_address',
                                    clientId2: row.clientId2,
                                    title: `Update Caspio address for ${row.memberName}?`,
                                    description: `Caspio Normal Housing will be set to ${formatHousing(row.mifHousing)} from the MIF.`,
                                  })
                                }
                              >
                                Update address
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                        {open ? (
                          <TableRow>
                            <TableCell colSpan={8} className="bg-slate-50">
                              <div className="space-y-3 text-sm">
                                <div>
                                  Caspio auth window {row.caspioAuthorizationStart || '—'} →{' '}
                                  {row.caspioAuthorizationEnd || '—'}
                                  {row.nextAuthNumber ? ` · Next auth # ${row.nextAuthNumber}` : ''}
                                </div>
                                <div className="grid gap-2 md:grid-cols-3">
                                  <div className="rounded border bg-white p-3">
                                    <div className="text-xs uppercase tracking-wide text-muted-foreground">
                                      Caspio Normal Housing
                                    </div>
                                    <div className="mt-1">{formatHousing(row.caspioHousing)}</div>
                                    <div className="mt-1 text-xs text-muted-foreground">
                                      Street {row.caspioHousing.street || '—'} · City {row.caspioHousing.city || '—'} ·
                                      State {row.caspioHousing.state || '—'} · ZIP {row.caspioHousing.zip || '—'}
                                    </div>
                                  </div>
                                  <div className="rounded border bg-white p-3">
                                    <div className="text-xs uppercase tracking-wide text-muted-foreground">
                                      MIF residential address
                                    </div>
                                    <div className="mt-1">{formatHousing(row.mifHousing)}</div>
                                    <div className="mt-1 text-xs text-muted-foreground">
                                      {row.mifHousingFileName
                                        ? `${row.mifHousingDateLabel || 'MIF'} · ${row.mifHousingFileName}`
                                        : 'No MIF residential address on file'}
                                    </div>
                                    {row.addressDiffs.length ? (
                                      <div className="mt-2 text-xs text-orange-800">
                                        {row.addressDiffs.map((diff) => (
                                          <div key={diff.field}>
                                            {diff.label}: Caspio {diff.caspioValue || '(blank)'} → MIF {diff.mifValue}
                                          </div>
                                        ))}
                                      </div>
                                    ) : null}
                                  </div>
                                  <div className="rounded border bg-white p-3">
                                    <div className="text-xs uppercase tracking-wide text-muted-foreground">
                                      Caspio RCFE
                                    </div>
                                    <div className="mt-1">{row.hasRcfeName ? row.rcfeName : 'No RCFE_Name'}</div>
                                    {row.rcfeNameIsPlaceholder ? (
                                      <div className="mt-1 text-xs text-amber-800">Placeholder RCFE name</div>
                                    ) : null}
                                    <div className="mt-1 text-xs text-muted-foreground">
                                      {formatHousing(row.rcfeHousing)}
                                    </div>
                                    <div className="mt-2 text-xs">
                                      {row.caspioAddressIsRcfeAddress
                                        ? 'Caspio Normal Housing matches the RCFE address.'
                                        : 'Caspio Normal Housing does not match the RCFE address.'}
                                    </div>
                                    {row.mifAddressIsRcfeAddress ? (
                                      <div className="mt-1 text-xs text-muted-foreground">
                                        MIF residential address matches the RCFE address.
                                      </div>
                                    ) : null}
                                  </div>
                                </div>
                                {row.appearances.length ? (
                                  <div className="overflow-auto rounded border bg-white">
                                    <table className="min-w-full text-xs">
                                      <thead className="bg-slate-100 text-left">
                                        <tr>
                                          <th className="px-2 py-1">MIF date</th>
                                          <th className="px-2 py-1">File</th>
                                          <th className="px-2 py-1">Auth #</th>
                                          <th className="px-2 py-1">Digits</th>
                                          <th className="px-2 py-1">Auth start</th>
                                          <th className="px-2 py-1">Auth end</th>
                                          <th className="px-2 py-1">Vs Caspio</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {row.appearances.map((mif, index) => (
                                          <tr key={`${mif.sourceFileName}-${mif.authorizationDigits}-${index}`} className="border-t">
                                            <td className="px-2 py-1">{mif.mifDateLabel || '—'}</td>
                                            <td className="px-2 py-1">{mif.sourceFileName || mif.source}</td>
                                            <td className="px-2 py-1 font-mono">{mif.authorizationNumber || '—'}</td>
                                            <td className={cn('px-2 py-1', mif.shortMifNumber ? 'font-semibold text-red-700' : '')}>
                                              {mif.digitCount || '—'}
                                            </td>
                                            <td className="px-2 py-1">{mif.authorizationStart || '—'}</td>
                                            <td className="px-2 py-1">{mif.authorizationEnd || '—'}</td>
                                            <td className="px-2 py-1">
                                              {mif.matchesCaspio
                                                ? 'Match'
                                                : mif.missingDigitsVsCaspio
                                                  ? 'Caspio missing digits'
                                                  : 'Different auth / period'}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <div className="text-muted-foreground">No current or past MIF rows found for this member.</div>
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        ) : null}
                      </Fragment>
                    );
                  })}
                  {!visibleRows.length ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                        No members in this filter.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={Boolean(pendingUpdate)} onOpenChange={(open) => !open && !isUpdating && setPendingUpdate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pendingUpdate?.title || 'Update Caspio?'}</AlertDialogTitle>
            <AlertDialogDescription>{pendingUpdate?.description || ''}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUpdating}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isUpdating || !pendingUpdate}
              onClick={(event) => {
                event.preventDefault();
                if (pendingUpdate) void applyCaspioUpdate(pendingUpdate);
              }}
            >
              {isUpdating ? 'Updating Caspio…' : 'Update Caspio'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
