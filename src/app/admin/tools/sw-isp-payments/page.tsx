'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw, Search, Trash2, Undo2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
  formatCents,
  formatDateTimeIso,
  formatMonthKey,
  formatVisitDate,
  monthKeyFromIsoDate,
  nextMonthPayDateLabel,
  todayIsoDate,
  type SwIspInvoiceLogEntry,
  type SwIspInvoiceRecord,
} from '@/lib/sw-isp-invoice';

type StatusFilter = 'all' | 'unpaid' | 'paid';
type PageView = 'invoices' | 'monthly' | 'log';

const downloadTextFile = (filename: string, lines: string[]) => {
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const EVENT_LABELS: Record<SwIspInvoiceLogEntry['event'], string> = {
  submitted: 'Invoice submitted',
  paid: 'Marked paid',
  unpaid: 'Marked unpaid',
  deleted: 'Invoice deleted',
};

/** Invoice row + whether admin has approved the social worker's ISP (required before it can be paid). */
type PaymentRow = SwIspInvoiceRecord & { ispApproved?: boolean; ispWorkflowStatus?: string };

const isOnHold = (r: PaymentRow) => r.status !== 'paid' && r.ispApproved !== true;

export default function SwIspPaymentsPage() {
  const auth = useAuth();
  const { toast } = useToast();
  const { isSuperAdmin, isLoading: isAdminLoading } = useAdmin();
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [swFilter, setSwFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('unpaid');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [paidDate, setPaidDate] = useState(todayIsoDate());
  const [paymentReference, setPaymentReference] = useState('');
  const [view, setView] = useState<PageView>('invoices');
  const [logEntries, setLogEntries] = useState<SwIspInvoiceLogEntry[]>([]);
  const [logError, setLogError] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [logEvent, setLogEvent] = useState<'all' | SwIspInvoiceLogEntry['event']>('all');
  /** Invoice ids waiting for delete confirmation (null = dialog closed). */
  const [deleteIds, setDeleteIds] = useState<string[] | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const getToken = useCallback(async () => {
    const user = auth?.currentUser;
    if (!user) throw new Error('Please sign in again.');
    return user.getIdToken();
  }, [auth]);

  const load = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setError('');
    try {
      const idToken = await getToken();
      const res = await fetch('/api/admin/sw-isp-payments', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body?.success) throw new Error(body?.error || `Failed to load (HTTP ${res.status})`);
      setRows(Array.isArray(body.invoices) ? body.invoices : []);
      setSelected(new Set());
    } catch (e: any) {
      setError(String(e?.message || 'Could not load invoices'));
    } finally {
      setLoading(false);
    }
    // The permanent record log (used for the monthly summary's deleted counts and the log tab).
    try {
      const idToken = await getToken();
      const res = await fetch('/api/admin/sw-isp-payments/log', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body?.success) throw new Error(body?.error || `Failed to load log (HTTP ${res.status})`);
      setLogEntries(Array.isArray(body.entries) ? body.entries : []);
      setLogError('');
    } catch (e: any) {
      setLogError(String(e?.message || 'Could not load the invoice log'));
    }
  }, [getToken, isSuperAdmin]);

  useEffect(() => {
    if (isSuperAdmin && !isAdminLoading) void load();
  }, [isSuperAdmin, isAdminLoading, load]);

  const socialWorkers = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r) => map.set(r.swUid, r.swName || r.swEmail || r.swUid));
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'unpaid' && r.status === 'paid') return false;
      if (statusFilter === 'paid' && r.status !== 'paid') return false;
      if (swFilter && r.swUid !== swFilter) return false;
      if (fromDate && r.visitDate < fromDate) return false;
      if (toDate && r.visitDate > toDate) return false;
      if (!q) return true;
      return `${r.memberName} ${r.memberMrn} ${r.facilityName} ${r.swName} ${r.swEmail} ${r.paymentReference}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, search, swFilter, statusFilter, fromDate, toDate]);

  const totals = useMemo(() => {
    const sum = (list: PaymentRow[]) => list.reduce((acc, r) => acc + r.totalCents, 0);
    const unpaid = filtered.filter((r) => r.status !== 'paid' && !isOnHold(r));
    const onHold = filtered.filter(isOnHold);
    const paid = filtered.filter((r) => r.status === 'paid');
    return {
      unpaid: sum(unpaid),
      unpaidCount: unpaid.length,
      onHold: sum(onHold),
      onHoldCount: onHold.length,
      paid: sum(paid),
      paidCount: paid.length,
    };
  }, [filtered]);

  // On-hold invoices (ISP not yet approved by admin) can't be selected or paid.
  const selectableRows = useMemo(() => filtered.filter((r) => !isOnHold(r)), [filtered]);
  const selectedRows = useMemo(() => filtered.filter((r) => selected.has(r.id) && !isOnHold(r)), [filtered, selected]);
  const selectedUnpaid = selectedRows.filter((r) => r.status !== 'paid');
  const selectedPaid = selectedRows.filter((r) => r.status === 'paid');
  const allVisibleSelected = selectableRows.length > 0 && selectableRows.every((r) => selected.has(r.id));

  const toggleRow = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  /** Monthly totals by visit month (respects the social worker filter; ignores status/date/search filters). */
  const monthly = useMemo(() => {
    type Bucket = {
      key: string;
      count: number;
      billed: number;
      visitFees: number;
      extraFees: number;
      extraInvoices: number;
      gas: number;
      paidCount: number;
      paid: number;
      readyCount: number;
      ready: number;
      holdCount: number;
      hold: number;
      submittedEver: number;
      deletedCount: number;
      deletedAmount: number;
    };
    const buckets = new Map<string, Bucket>();
    const get = (key: string): Bucket => {
      let b = buckets.get(key);
      if (!b) {
        b = {
          key,
          count: 0,
          billed: 0,
          visitFees: 0,
          extraFees: 0,
          extraInvoices: 0,
          gas: 0,
          paidCount: 0,
          paid: 0,
          readyCount: 0,
          ready: 0,
          holdCount: 0,
          hold: 0,
          submittedEver: 0,
          deletedCount: 0,
          deletedAmount: 0,
        };
        buckets.set(key, b);
      }
      return b;
    };
    rows.forEach((r) => {
      if (swFilter && r.swUid !== swFilter) return;
      const b = get(monthKeyFromIsoDate(r.visitDate) || 'unknown');
      b.count += 1;
      b.billed += r.totalCents;
      b.visitFees += r.visitFeeCents;
      b.extraFees += r.extraFeeCents || 0;
      if ((r.extraHours || 0) > 0) b.extraInvoices += 1;
      b.gas += r.gasFeeCents;
      if (r.status === 'paid') {
        b.paidCount += 1;
        b.paid += r.totalCents;
      } else if (isOnHold(r)) {
        b.holdCount += 1;
        b.hold += r.totalCents;
      } else {
        b.readyCount += 1;
        b.ready += r.totalCents;
      }
    });
    logEntries.forEach((e) => {
      if (swFilter && e.swUid !== swFilter) return;
      if (e.event !== 'submitted' && e.event !== 'deleted') return;
      const b = get(monthKeyFromIsoDate(e.visitDate) || 'unknown');
      if (e.event === 'submitted') b.submittedEver += 1;
      else {
        b.deletedCount += 1;
        b.deletedAmount += e.totalCents;
      }
    });
    const list = Array.from(buckets.values()).sort((a, b) => b.key.localeCompare(a.key));
    const sum = (pick: (b: Bucket) => number) => list.reduce((acc, b) => acc + pick(b), 0);
    return {
      list,
      totals: {
        count: sum((b) => b.count),
        billed: sum((b) => b.billed),
        paid: sum((b) => b.paid),
        ready: sum((b) => b.ready),
        hold: sum((b) => b.hold),
        submittedEver: sum((b) => b.submittedEver),
        deletedCount: sum((b) => b.deletedCount),
      },
    };
  }, [rows, logEntries, swFilter]);

  const filteredLog = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logEntries.filter((e) => {
      if (logEvent !== 'all' && e.event !== logEvent) return false;
      if (swFilter && e.swUid !== swFilter) return false;
      if (!q) return true;
      return `${e.memberName} ${e.memberMrn} ${e.facilityName} ${e.swName} ${e.swEmail} ${e.byName} ${e.byEmail} ${e.detail}`
        .toLowerCase()
        .includes(q);
    });
  }, [logEntries, logSearch, logEvent, swFilter]);

  const downloadMonthlyCsv = () => {
    const header = [
      'Visit month',
      'Pay date (start of next month)',
      'Invoices (active)',
      'Total billed',
      'Visit fees',
      'Extra hours fees',
      'Invoices with extra hours',
      'Gas',
      'Paid (count)',
      'Paid ($)',
      'Ready to pay (count)',
      'Ready to pay ($)',
      'On hold (count)',
      'On hold ($)',
      'Total ever submitted',
      'Deleted (count)',
      'Deleted ($)',
    ];
    const lines = [header.map(csvEscape).join(',')];
    monthly.list.forEach((b) =>
      lines.push(
        [
          formatMonthKey(b.key),
          nextMonthPayDateLabel(b.key),
          b.count,
          (b.billed / 100).toFixed(2),
          (b.visitFees / 100).toFixed(2),
          (b.extraFees / 100).toFixed(2),
          b.extraInvoices,
          (b.gas / 100).toFixed(2),
          b.paidCount,
          (b.paid / 100).toFixed(2),
          b.readyCount,
          (b.ready / 100).toFixed(2),
          b.holdCount,
          (b.hold / 100).toFixed(2),
          b.submittedEver,
          b.deletedCount,
          (b.deletedAmount / 100).toFixed(2),
        ]
          .map(csvEscape)
          .join(',')
      )
    );
    downloadTextFile(`sw-isp-monthly-totals-${todayIsoDate()}.csv`, lines);
  };

  const downloadLogCsv = () => {
    const header = [
      'Logged at',
      'Event',
      'By',
      'Detail',
      'Visit date',
      'Member',
      'MRN',
      'Facility',
      'Social worker',
      'SW email',
      'Visit fee',
      'Extra hours',
      'Extra hours fee',
      'Gas',
      'Total',
      'Invoice id',
    ];
    const lines = [header.map(csvEscape).join(',')];
    filteredLog.forEach((e) =>
      lines.push(
        [
          e.atIso,
          EVENT_LABELS[e.event],
          e.byName || e.byEmail,
          e.detail,
          e.visitDate,
          e.memberName,
          e.memberMrn,
          e.facilityName,
          e.swName,
          e.swEmail,
          (e.visitFeeCents / 100).toFixed(2),
          e.extraHours || 0,
          (e.extraFeeCents / 100).toFixed(2),
          (e.gasFeeCents / 100).toFixed(2),
          (e.totalCents / 100).toFixed(2),
          e.invoiceId,
        ]
          .map(csvEscape)
          .join(',')
      )
    );
    downloadTextFile(`sw-isp-invoice-log-${todayIsoDate()}.csv`, lines);
  };

  const apply = async (ids: string[], action: 'mark_paid' | 'mark_unpaid' | 'delete', reason = '') => {
    if (ids.length === 0) return;
    if (action === 'mark_paid' && !paidDate) {
      toast({ title: 'Payment date required', description: 'Choose the date the social worker was paid.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const idToken = await getToken();
      const res = await fetch('/api/admin/sw-isp-payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ invoiceIds: ids, action, paidDate, paymentReference, reason }),
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body?.success) throw new Error(body?.error || `Update failed (HTTP ${res.status})`);
      toast({
        title: action === 'mark_paid' ? 'Marked as paid' : action === 'delete' ? 'Invoice deleted' : 'Marked as unpaid',
        description: `${body.updated} invoice${body.updated === 1 ? '' : 's'} updated.`,
      });
      await load();
    } catch (e: any) {
      toast({ title: 'Update failed', description: String(e?.message || e), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const downloadCsv = () => {
    const header = [
      'Visit date',
      'Member',
      'MRN',
      'Facility',
      'Social worker',
      'SW email',
      'Visit fee',
      'Extra hours (super admin approved)',
      'Extra hours fee',
      'Extra hours approved by',
      'Gas',
      'Total',
      'Invoice submitted',
      'ISP approved by admin',
      'Status',
      'Paid date',
      'Paid by',
      'Payment reference',
    ];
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
          (r.visitFeeCents / 100).toFixed(2),
          r.extraHours || 0,
          ((r.extraFeeCents || 0) / 100).toFixed(2),
          r.extraApprovedBy || '',
          (r.gasFeeCents / 100).toFixed(2),
          (r.totalCents / 100).toFixed(2),
          r.submittedAtIso,
          r.status === 'paid' || r.ispApproved ? 'Yes' : 'No (on hold)',
          r.status,
          r.paidDate,
          r.paidByName || r.paidByEmail,
          r.paymentReference,
        ]
          .map(csvEscape)
          .join(',')
      )
    );
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sw-isp-payments-${todayIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isAdminLoading && !isSuperAdmin) {
    return (
      <div className="container mx-auto max-w-5xl p-6">
        <Card>
          <CardHeader>
            <CardTitle>SW ISP Payments</CardTitle>
            <CardDescription>Super admin access is required.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-[1300px] space-y-4 p-4 sm:p-6">
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>SW ISP Payments</CardTitle>
                <Badge variant="outline">Super admin</Badge>
              </div>
              <CardDescription className="mt-1.5">
                Members visited, visit dates, and invoice amounts. Social workers can invoice as soon as they submit the
                ISP, but an invoice is only payable after admin approves the ISP (invoices for ISPs that are returned for
                revisions stay on hold). Invoices for visits in a month are paid at the beginning of the next month.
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
          <div className="flex flex-wrap gap-2 border-b pb-3">
            {(
              [
                ['invoices', 'Invoices'],
                ['monthly', 'Monthly totals'],
                ['log', `Invoice log (${logEntries.length})`],
              ] as Array<[PageView, string]>
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={view === key ? 'default' : 'outline'}
                onClick={() => setView(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          {view === 'monthly' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <p className="max-w-2xl text-sm text-muted-foreground">
                  Totals by <strong>visit month</strong>. Invoices for visits in a month are paid at the beginning of the
                  next month. &quot;Total ever submitted&quot; and &quot;Deleted&quot; come from the permanent log, so
                  deleted invoices are still counted for record keeping.
                </p>
                <div className="flex flex-wrap items-center gap-2">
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
                  <Button variant="outline" size="sm" onClick={downloadMonthlyCsv} disabled={monthly.list.length === 0}>
                    <Download className="mr-2 h-4 w-4" />
                    Monthly CSV
                  </Button>
                </div>
              </div>
              {monthly.list.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">No invoices yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table className="min-w-[1200px]">
                    <TableHeader>
                      <TableRow className="[&>th]:whitespace-nowrap">
                        <TableHead>Visit month</TableHead>
                        <TableHead>Pay date</TableHead>
                        <TableHead className="text-right">Invoices</TableHead>
                        <TableHead className="text-right">Total billed</TableHead>
                        <TableHead className="text-right">Extra hours</TableHead>
                        <TableHead className="text-right">Gas</TableHead>
                        <TableHead className="text-right">Paid</TableHead>
                        <TableHead className="text-right">Ready to pay</TableHead>
                        <TableHead className="text-right">On hold</TableHead>
                        <TableHead className="text-right">Total ever submitted</TableHead>
                        <TableHead className="text-right">Deleted</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {monthly.list.map((b) => (
                        <TableRow key={b.key} className="[&>td]:whitespace-nowrap">
                          <TableCell className="font-medium">{formatMonthKey(b.key)}</TableCell>
                          <TableCell>{nextMonthPayDateLabel(b.key)}</TableCell>
                          <TableCell className="text-right">{b.count}</TableCell>
                          <TableCell className="text-right font-semibold">{formatCents(b.billed)}</TableCell>
                          <TableCell className="text-right">
                            {b.extraInvoices > 0
                              ? `${formatCents(b.extraFees)} (${b.extraInvoices} invoice${b.extraInvoices === 1 ? '' : 's'})`
                              : '—'}
                          </TableCell>
                          <TableCell className="text-right">{formatCents(b.gas)}</TableCell>
                          <TableCell className="text-right text-green-800">
                            {b.paidCount} · {formatCents(b.paid)}
                          </TableCell>
                          <TableCell className="text-right text-amber-800">
                            {b.readyCount} · {formatCents(b.ready)}
                          </TableCell>
                          <TableCell className="text-right text-red-800">
                            {b.holdCount} · {formatCents(b.hold)}
                          </TableCell>
                          <TableCell className="text-right">{b.submittedEver}</TableCell>
                          <TableCell className="text-right">
                            {b.deletedCount > 0 ? `${b.deletedCount} · ${formatCents(b.deletedAmount)}` : '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/40 font-semibold [&>td]:whitespace-nowrap">
                        <TableCell>All months</TableCell>
                        <TableCell />
                        <TableCell className="text-right">{monthly.totals.count}</TableCell>
                        <TableCell className="text-right">{formatCents(monthly.totals.billed)}</TableCell>
                        <TableCell />
                        <TableCell />
                        <TableCell className="text-right">{formatCents(monthly.totals.paid)}</TableCell>
                        <TableCell className="text-right">{formatCents(monthly.totals.ready)}</TableCell>
                        <TableCell className="text-right">{formatCents(monthly.totals.hold)}</TableCell>
                        <TableCell className="text-right">{monthly.totals.submittedEver}</TableCell>
                        <TableCell className="text-right">{monthly.totals.deletedCount}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          ) : null}

          {view === 'log' ? (
            <div className="space-y-3">
              <p className="max-w-3xl text-sm text-muted-foreground">
                Permanent record of every invoice that was submitted, marked paid or unpaid, or deleted — who did it and
                when, with a snapshot of the amounts. Log entries can&apos;t be edited or deleted.
              </p>
              <div className="flex flex-wrap items-end gap-3">
                <div className="relative min-w-[220px] max-w-sm flex-1">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Search member, social worker, who, notes…"
                    className="pl-9"
                  />
                </div>
                <select
                  value={logEvent}
                  onChange={(e) => setLogEvent(e.target.value as typeof logEvent)}
                  className="h-10 rounded-md border bg-background px-3 text-sm"
                  aria-label="Filter by event"
                >
                  <option value="all">All events</option>
                  <option value="submitted">Submitted</option>
                  <option value="paid">Marked paid</option>
                  <option value="unpaid">Marked unpaid</option>
                  <option value="deleted">Deleted</option>
                </select>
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
                <Button variant="outline" size="sm" onClick={downloadLogCsv} disabled={filteredLog.length === 0}>
                  <Download className="mr-2 h-4 w-4" />
                  Log CSV
                </Button>
              </div>
              {logError ? <p className="text-sm text-destructive">{logError}</p> : null}
              {filteredLog.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">No log entries match.</p>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table className="min-w-[1250px]">
                    <TableHeader>
                      <TableRow className="[&>th]:whitespace-nowrap">
                        <TableHead className="min-w-[160px]">Logged</TableHead>
                        <TableHead className="min-w-[140px]">Event</TableHead>
                        <TableHead className="min-w-[170px]">By</TableHead>
                        <TableHead className="min-w-[110px]">Visit date</TableHead>
                        <TableHead className="min-w-[210px]">Member</TableHead>
                        <TableHead className="min-w-[180px]">Social worker</TableHead>
                        <TableHead className="min-w-[110px] text-right">Total</TableHead>
                        <TableHead className="min-w-[220px]">Details</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredLog.map((e) => (
                        <TableRow key={e.id}>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {formatDateTimeIso(e.atIso)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={
                                e.event === 'deleted'
                                  ? 'border-red-200 bg-red-50 text-red-900'
                                  : e.event === 'paid'
                                    ? 'border-green-200 bg-green-100 text-green-900'
                                    : e.event === 'unpaid'
                                      ? 'border-amber-200 bg-amber-100 text-amber-900'
                                      : 'border-blue-200 bg-blue-50 text-blue-900'
                              }
                            >
                              {EVENT_LABELS[e.event]}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div>{e.byName || e.byEmail || '—'}</div>
                            {e.byName && e.byEmail ? (
                              <div className="text-xs text-muted-foreground">{e.byEmail}</div>
                            ) : null}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">{formatVisitDate(e.visitDate)}</TableCell>
                          <TableCell>
                            <div className="font-medium">{e.memberName || '—'}</div>
                            <div className="text-xs text-muted-foreground">
                              {[e.memberMrn ? `MRN ${e.memberMrn}` : '', e.facilityName].filter(Boolean).join(' · ')}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div>{e.swName || '—'}</div>
                            {e.swEmail ? <div className="text-xs text-muted-foreground">{e.swEmail}</div> : null}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right font-semibold">
                            {formatCents(e.totalCents)}
                            {e.extraHours > 0 ? (
                              <div className="text-xs font-normal text-amber-700">incl. {e.extraHours} extra hr</div>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{e.detail || '—'}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          ) : null}

          {view === 'invoices' ? (
          <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border bg-amber-50/50 p-3">
              <div className="text-xs text-muted-foreground">Ready to pay ({totals.unpaidCount})</div>
              <div className="text-2xl font-bold text-amber-800">{formatCents(totals.unpaid)}</div>
              <div className="text-[11px] text-muted-foreground">ISP approved by admin — pay at the start of next month</div>
            </div>
            <div className="rounded-md border bg-red-50/50 p-3">
              <div className="text-xs text-muted-foreground">On hold ({totals.onHoldCount})</div>
              <div className="text-2xl font-bold text-red-800">{formatCents(totals.onHold)}</div>
              <div className="text-[11px] text-muted-foreground">ISP not approved yet or returned for revisions</div>
            </div>
            <div className="rounded-md border bg-green-50/50 p-3">
              <div className="text-xs text-muted-foreground">Paid ({totals.paidCount})</div>
              <div className="text-2xl font-bold text-green-800">{formatCents(totals.paid)}</div>
            </div>
          </div>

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
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="h-10 rounded-md border bg-background px-3 text-sm"
              aria-label="Filter by payment status"
            >
              <option value="unpaid">Unpaid only</option>
              <option value="paid">Paid only</option>
              <option value="all">All invoices</option>
            </select>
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
              Visit from
              <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="mt-1 w-40" />
            </label>
            <label className="text-xs text-muted-foreground">
              Visit to
              <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="mt-1 w-40" />
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-3 rounded-md border bg-muted/30 p-3">
            <label className="text-xs text-muted-foreground">
              Date paid
              <Input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} className="mt-1 w-40" />
            </label>
            <label className="min-w-[200px] flex-1 text-xs text-muted-foreground">
              Payment reference (optional)
              <Input
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="Check #, ACH batch, etc."
                className="mt-1"
              />
            </label>
            <Button
              onClick={() => void apply(selectedUnpaid.map((r) => r.id), 'mark_paid')}
              disabled={saving || selectedUnpaid.length === 0}
            >
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Mark {selectedUnpaid.length} paid ({formatCents(selectedUnpaid.reduce((a, r) => a + r.totalCents, 0))})
            </Button>
            <Button
              variant="outline"
              onClick={() => void apply(selectedPaid.map((r) => r.id), 'mark_unpaid')}
              disabled={saving || selectedPaid.length === 0}
            >
              <Undo2 className="mr-2 h-4 w-4" />
              Mark {selectedPaid.length} unpaid
            </Button>
            <Button
              variant="outline"
              className="border-destructive/40 text-destructive hover:text-destructive"
              onClick={() => {
                setDeleteReason('');
                setDeleteIds(selectedRows.map((r) => r.id));
              }}
              disabled={saving || selectedRows.length === 0}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete {selectedRows.length}
            </Button>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {loading && rows.length === 0 ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No invoices match these filters. Invoices appear when social workers submit them after an ISP.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              {/* Fixed minimum width: on smaller screens the table scrolls sideways instead of squeezing columns. */}
              <Table className="min-w-[1320px]">
                <TableHeader>
                  <TableRow className="[&>th]:whitespace-nowrap">
                    <TableHead className="w-10">
                      <Checkbox
                        checked={allVisibleSelected}
                        onCheckedChange={(v) =>
                          setSelected(v === true ? new Set(selectableRows.map((r) => r.id)) : new Set())
                        }
                        aria-label="Select all visible invoices"
                      />
                    </TableHead>
                    <TableHead className="min-w-[110px]">Visit date</TableHead>
                    <TableHead className="min-w-[210px]">Member</TableHead>
                    <TableHead className="min-w-[200px]">Social worker</TableHead>
                    <TableHead className="min-w-[200px] text-right">Visit</TableHead>
                    <TableHead className="min-w-[80px] text-right">Gas</TableHead>
                    <TableHead className="min-w-[90px] text-right">Total</TableHead>
                    <TableHead className="min-w-[150px]">Invoiced</TableHead>
                    <TableHead className="min-w-[210px]">Payment</TableHead>
                    <TableHead className="min-w-[160px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((r) => (
                    <TableRow key={r.id} data-state={selected.has(r.id) ? 'selected' : undefined}>
                      <TableCell>
                        <Checkbox
                          checked={selected.has(r.id)}
                          disabled={isOnHold(r)}
                          onCheckedChange={(v) => toggleRow(r.id, v === true)}
                          aria-label={`Select invoice for ${r.memberName}`}
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-medium">{formatVisitDate(r.visitDate)}</TableCell>
                      <TableCell className="min-w-[210px]">
                        <div className="font-medium">{r.memberName || '—'}</div>
                        <div className="text-xs text-muted-foreground">
                          {[r.memberMrn ? `MRN ${r.memberMrn}` : '', r.facilityName].filter(Boolean).join(' · ')}
                        </div>
                      </TableCell>
                      <TableCell className="min-w-[200px]">
                        <div>{r.swName || '—'}</div>
                        {r.swEmail ? <div className="text-xs text-muted-foreground">{r.swEmail}</div> : null}
                      </TableCell>
                      <TableCell className="min-w-[200px] text-right">
                        {formatCents(r.visitFeeCents)}
                        {r.extraHours > 0 ? (
                          <div className="text-xs font-medium text-amber-700">
                            + {formatCents(r.extraFeeCents)} ({r.extraHours} extra hr{r.extraHours === 1 ? '' : 's'},
                            approved by {r.extraApprovedBy || 'super admin'} per SW)
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right" title={r.gasNote || undefined}>
                        {formatCents(r.gasFeeCents)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-semibold">{formatCents(r.totalCents)}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTimeIso(r.submittedAtIso)}
                      </TableCell>
                      <TableCell className="min-w-[210px]">
                        {r.status === 'paid' ? (
                          <div className="space-y-0.5">
                            <Badge variant="outline" className="border-green-200 bg-green-100 text-green-900">
                              Paid {r.paidDate ? formatVisitDate(r.paidDate) : ''}
                            </Badge>
                            <div className="text-[11px] text-muted-foreground">
                              {[r.paidByName || r.paidByEmail, r.paymentReference].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                        ) : isOnHold(r) ? (
                          <div className="space-y-0.5">
                            <Badge variant="outline" className="border-red-200 bg-red-50 text-red-900">
                              On hold — ISP not approved
                            </Badge>
                            <div className="text-[11px] text-muted-foreground">
                              Payable after admin approves the social worker&apos;s ISP
                            </div>
                          </div>
                        ) : (
                          <Badge variant="outline" className="border-amber-200 bg-amber-100 text-amber-900">
                            Ready to pay
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        {r.status === 'paid' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={saving}
                            onClick={() => void apply([r.id], 'mark_unpaid')}
                          >
                            Undo
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={saving || isOnHold(r)}
                            title={isOnHold(r) ? 'The ISP must be approved by admin before this invoice can be paid' : undefined}
                            onClick={() => void apply([r.id], 'mark_paid')}
                          >
                            Mark paid
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ml-1 text-destructive hover:text-destructive"
                          disabled={saving}
                          title="Delete this invoice (a copy stays in the permanent log)"
                          aria-label={`Delete invoice for ${r.memberName}`}
                          onClick={() => {
                            setDeleteReason('');
                            setDeleteIds([r.id]);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          </>
          ) : null}
        </CardContent>
      </Card>

      <AlertDialog open={deleteIds !== null} onOpenChange={(open) => (!open ? setDeleteIds(null) : undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {deleteIds?.length ?? 0} invoice{deleteIds?.length === 1 ? '' : 's'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              The invoice is removed from the payments list and the social worker can invoice the visit again. A full
              copy (who, when, amounts) stays in the permanent invoice log for record keeping.
              {rows.some((r) => deleteIds?.includes(r.id) && r.status === 'paid')
                ? ' At least one selected invoice is marked paid.'
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            maxLength={300}
            rows={2}
            placeholder="Reason (optional, saved in the log)"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={saving}
              onClick={async () => {
                const ids = deleteIds || [];
                await apply(ids, 'delete', deleteReason);
                setDeleteIds(null);
              }}
            >
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
