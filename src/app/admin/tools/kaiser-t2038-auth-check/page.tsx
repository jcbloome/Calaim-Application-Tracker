'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth } from '@/firebase';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import type {
  T2038AuthDigitCheckRow,
  T2038AuthDigitCheckSummary,
  T2038AuthDigitIssue,
} from '@/lib/kaiser-t2038-auth-digit-check';

type FilterKey = 'issues' | T2038AuthDigitIssue | 'all';

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'issues', label: 'Needs review' },
  { key: 'missing_digits', label: 'Missing digits' },
  { key: 'caspio_blank', label: 'Caspio blank' },
  { key: 'mismatch', label: 'Mismatch' },
  { key: 'no_mif', label: 'No MIF' },
  { key: 'ok', label: 'Match' },
  { key: 'all', label: 'All' },
];

function issueBadgeClass(issue: T2038AuthDigitIssue) {
  if (issue === 'ok') return 'bg-green-100 text-green-900 border-green-200';
  if (issue === 'missing_digits') return 'bg-red-100 text-red-900 border-red-200';
  if (issue === 'caspio_blank') return 'bg-amber-100 text-amber-950 border-amber-200';
  if (issue === 'mismatch') return 'bg-orange-100 text-orange-950 border-orange-200';
  return 'bg-slate-100 text-slate-800 border-slate-200';
}

function csvEscape(value: unknown) {
  const text = String(value ?? '');
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export default function KaiserT2038AuthCheckPage() {
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const auth = useAuth();
  const [rows, setRows] = useState<T2038AuthDigitCheckRow[]>([]);
  const [summary, setSummary] = useState<T2038AuthDigitCheckSummary | null>(null);
  const [fetchedAt, setFetchedAt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<FilterKey>('missing_digits');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState('');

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
      if (filter === 'issues' && row.issue === 'ok') return false;
      if (filter !== 'issues' && filter !== 'all' && row.issue !== filter) return false;
      if (!q) return true;
      return [row.memberName, row.clientId2, row.mrn, row.cin, row.caspioAuthorizationNumber, row.expectedMifAuthorizationNumber]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [filter, query, rows]);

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
            MIF for the member. Flags missing digits so SDS / claim submission uses the full authorization
            number.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void loadRows(true)} disabled={isLoading}>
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

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Member authorization numbers</CardTitle>
          <CardDescription>
            {summary
              ? `${summary.members} Kaiser members · ${summary.mifAppearances} MIF appearances · ${summary.consolidationRuns} consolidation runs · ${summary.uploadedFiles} uploaded MIFs`
              : 'Loads Caspio members plus current master, consolidation runs, and saved MIF upload rows.'}
            {fetchedAt ? ` · Loaded ${new Date(fetchedAt).toLocaleString()}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, Client_ID2, MRN, or auth number"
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
              Checking Caspio auth numbers against current and past MIFs…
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
                    <TableHead>MIFs</TableHead>
                    <TableHead>Status</TableHead>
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
                          <TableCell>{row.mifAppearanceCount}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className={issueBadgeClass(row.issue)}>
                              {row.issue === 'ok' ? <CheckCircle2 className="mr-1 h-3 w-3" /> : null}
                              {row.issueLabel}
                            </Badge>
                          </TableCell>
                        </TableRow>
                        {open ? (
                          <TableRow>
                            <TableCell colSpan={7} className="bg-slate-50">
                              <div className="space-y-2 text-sm">
                                <div>
                                  Caspio auth window {row.caspioAuthorizationStart || '—'} →{' '}
                                  {row.caspioAuthorizationEnd || '—'}
                                  {row.nextAuthNumber ? ` · Next auth # ${row.nextAuthNumber}` : ''}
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
                      <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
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
    </div>
  );
}
