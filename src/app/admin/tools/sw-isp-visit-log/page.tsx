'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Loader2, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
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
import {
  csvEscape,
  formatDateTimeIso,
  formatVisitDate,
  type SwIspVisitRecord,
} from '@/lib/sw-isp-invoice';

type VisitRow = SwIspVisitRecord & { invoiceStatus: 'none' | 'submitted' | 'paid' };

export default function SwIspVisitLogPage() {
  const auth = useAuth();
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const [rows, setRows] = useState<VisitRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [swFilter, setSwFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const load = useCallback(async () => {
    const user = auth?.currentUser;
    if (!user || !isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/sw-isp-visits', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body?.success) throw new Error(body?.error || `Failed to load (HTTP ${res.status})`);
      setRows(Array.isArray(body.visits) ? body.visits : []);
    } catch (e: any) {
      setError(String(e?.message || 'Could not load the visit log'));
    } finally {
      setLoading(false);
    }
  }, [auth, isAdmin]);

  useEffect(() => {
    if (isAdmin && !isAdminLoading) void load();
  }, [isAdmin, isAdminLoading, load]);

  const socialWorkers = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r) => map.set(r.swUid, r.swName || r.swEmail || r.swUid));
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (swFilter && r.swUid !== swFilter) return false;
      if (fromDate && r.visitDate < fromDate) return false;
      if (toDate && r.visitDate > toDate) return false;
      if (!q) return true;
      return `${r.memberName} ${r.memberMrn} ${r.facilityName} ${r.swName} ${r.swEmail}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, search, swFilter, fromDate, toDate]);

  const stats = useMemo(
    () => ({
      visits: filtered.length,
      socialWorkers: new Set(filtered.map((r) => r.swUid)).size,
      members: new Set(filtered.map((r) => r.memberId)).size,
    }),
    [filtered]
  );

  const downloadCsv = () => {
    const header = ['Visit date', 'Member', 'MRN', 'Facility', 'Social worker', 'SW email', 'ISP submitted', 'Invoice'];
    const lines = [header.map(csvEscape).join(',')];
    filtered.forEach((r) =>
      lines.push(
        [
          r.visitDate,
          r.memberName,
          r.memberMrn,
          r.facilityName,
          r.swName,
          r.swEmail,
          r.submittedAtIso,
          r.invoiceStatus,
        ]
          .map(csvEscape)
          .join(',')
      )
    );
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sw-isp-visit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isAdminLoading && !isAdmin) {
    return (
      <div className="container mx-auto max-w-5xl p-6">
        <Card>
          <CardHeader>
            <CardTitle>SW ISP Visit Log</CardTitle>
            <CardDescription>Admin access is required.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-[1200px] space-y-4 p-4 sm:p-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>SW ISP Visit Log</CardTitle>
              <CardDescription className="mt-1.5">
                Every ISP visit submitted by a social worker: who visited which member and on what day.
              </CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={downloadCsv} disabled={filtered.length === 0}>
                <Download className="mr-2 h-4 w-4" />
                CSV
              </Button>
              <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
                {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
                Refresh
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="relative min-w-[220px] max-w-sm flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search member, MRN, facility, social worker…"
                className="pl-9"
              />
            </div>
            <select
              value={swFilter}
              onChange={(e) => setSwFilter(e.target.value)}
              className="h-10 rounded-md border bg-background px-3 text-sm"
              aria-label="Filter by social worker"
            >
              <option value="">All social workers</option>
              {socialWorkers.map(([uid, name]) => (
                <option key={uid} value={uid}>
                  {name}
                </option>
              ))}
            </select>
            <label className="text-xs text-muted-foreground">
              From
              <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="mt-1 w-40" />
            </label>
            <label className="text-xs text-muted-foreground">
              To
              <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="mt-1 w-40" />
            </label>
          </div>

          <div className="flex flex-wrap gap-4 text-sm text-muted-foreground">
            <span>
              <strong className="text-foreground">{stats.visits}</strong> visits
            </span>
            <span>
              <strong className="text-foreground">{stats.members}</strong> members
            </span>
            <span>
              <strong className="text-foreground">{stats.socialWorkers}</strong> social workers
            </span>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {loading && rows.length === 0 ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No visits found. Visits appear here when a social worker submits an ISP.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Visit date</TableHead>
                    <TableHead>Member</TableHead>
                    <TableHead>Facility</TableHead>
                    <TableHead>Social worker</TableHead>
                    <TableHead>ISP submitted</TableHead>
                    <TableHead>Invoice</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap font-medium">{formatVisitDate(r.visitDate)}</TableCell>
                      <TableCell>
                        <div className="font-medium">{r.memberName || '—'}</div>
                        {r.memberMrn ? <div className="text-xs text-muted-foreground">MRN {r.memberMrn}</div> : null}
                      </TableCell>
                      <TableCell>{r.facilityName || '—'}</TableCell>
                      <TableCell>
                        <div>{r.swName || '—'}</div>
                        {r.swEmail ? <div className="text-xs text-muted-foreground">{r.swEmail}</div> : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTimeIso(r.submittedAtIso)}
                      </TableCell>
                      <TableCell>
                        {r.invoiceStatus === 'paid' ? (
                          <Badge variant="outline" className="border-green-200 bg-green-100 text-green-900">
                            Paid
                          </Badge>
                        ) : r.invoiceStatus === 'submitted' ? (
                          <Badge variant="outline" className="border-amber-200 bg-amber-100 text-amber-900">
                            Invoiced
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-muted-foreground">
                            Not invoiced
                          </Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
