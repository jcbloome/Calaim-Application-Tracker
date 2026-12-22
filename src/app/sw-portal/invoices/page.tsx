'use client';

import React, { useMemo, useState } from 'react';
import { DollarSign, Loader2, RefreshCw } from 'lucide-react';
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
import { SwIspInvoiceForm, useSwIspInvoices } from '@/components/sw/SwIspInvoice';
import { formatCents, formatVisitDate } from '@/lib/sw-isp-invoice';

export default function SwInvoicesPage() {
  const { data, loading, error, reload } = useSwIspInvoices();
  const [search, setSearch] = useState('');
  const [openVisitId, setOpenVisitId] = useState('');

  const invoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data?.invoices || [];
    if (!q) return list;
    return list.filter((i) =>
      `${i.memberName} ${i.memberMrn} ${i.facilityName} ${i.visitDate}`.toLowerCase().includes(q)
    );
  }, [data, search]);

  const totals = useMemo(() => {
    const list = data?.invoices || [];
    const sum = (rows: typeof list) => rows.reduce((acc, i) => acc + i.totalCents, 0);
    return {
      billed: sum(list),
      paid: sum(list.filter((i) => i.status === 'paid')),
      outstanding: sum(list.filter((i) => i.status !== 'paid')),
    };
  }, [data]);

  return (
    <div className="container mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">My Invoices</h1>
          <p className="text-sm text-muted-foreground">
            Invoices for your ISP visits. {data ? formatCents(data.rates.visitFeeCents) : '$70.00'} per{' '}
            {data?.rates.visitHours ?? 2}-hour visit, plus {data ? formatCents(data.rates.gasFeeCents) : '$20.00'} gas
            once per day. Invoices become payable after admin approves your ISP, and invoices are paid at the beginning
            of the following month.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void reload()} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Refresh
        </Button>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {loading && !data ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : data ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Total invoiced</CardDescription>
                <CardTitle className="text-2xl">{formatCents(totals.billed)}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Not paid yet</CardDescription>
                <CardTitle className="text-2xl text-amber-700">{formatCents(totals.outstanding)}</CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-1">
                <CardDescription>Paid</CardDescription>
                <CardTitle className="text-2xl text-green-700">{formatCents(totals.paid)}</CardTitle>
              </CardHeader>
            </Card>
          </div>

          {data.pendingVisits.length > 0 ? (
            <Card className="border-amber-300 bg-amber-50/40">
              <CardHeader>
                <CardTitle className="text-lg">Visits not invoiced yet ({data.pendingVisits.length})</CardTitle>
                <CardDescription>You submitted these ISPs but haven&apos;t sent an invoice.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.pendingVisits.map((visit) => (
                  <div key={visit.id} className="rounded-md border bg-card p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm">
                        <span className="font-medium">{visit.memberName}</span>
                        <span className="text-muted-foreground"> · {formatVisitDate(visit.visitDate)}</span>
                      </div>
                      <Button
                        size="sm"
                        variant={openVisitId === visit.id ? 'secondary' : 'default'}
                        onClick={() => setOpenVisitId(openVisitId === visit.id ? '' : visit.id)}
                      >
                        <DollarSign className="mr-1 h-4 w-4" />
                        {openVisitId === visit.id ? 'Close' : 'Create invoice'}
                      </Button>
                    </div>
                    {openVisitId === visit.id ? (
                      <div className="mt-3 border-t pt-3">
                        <SwIspInvoiceForm
                          visit={visit}
                          rates={data.rates}
                          onSubmitted={() => {
                            setOpenVisitId('');
                            void reload();
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-lg">Submitted invoices</CardTitle>
                  <CardDescription>{invoices.length} invoice{invoices.length === 1 ? '' : 's'}</CardDescription>
                </div>
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search member, facility, date…"
                  className="max-w-xs"
                />
              </div>
            </CardHeader>
            <CardContent>
              {invoices.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No invoices yet. Submit an ISP, then invoice the visit from the confirmation screen.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Visit date</TableHead>
                        <TableHead>Member</TableHead>
                        <TableHead>Facility</TableHead>
                        <TableHead className="text-right">Visit</TableHead>
                        <TableHead className="text-right">Gas</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead>Submitted</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invoices.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="whitespace-nowrap">{formatVisitDate(inv.visitDate)}</TableCell>
                          <TableCell>
                            <div className="font-medium">{inv.memberName}</div>
                            {inv.memberMrn ? (
                              <div className="text-xs text-muted-foreground">MRN {inv.memberMrn}</div>
                            ) : null}
                          </TableCell>
                          <TableCell>{inv.facilityName || '—'}</TableCell>
                          <TableCell className="text-right">
                            {formatCents(inv.visitFeeCents)}
                            {inv.extraHours > 0 ? (
                              <div className="text-xs text-muted-foreground">
                                + {formatCents(inv.extraFeeCents)} ({inv.extraHours} extra hr
                                {inv.extraHours === 1 ? '' : 's'}, approved by {inv.extraApprovedBy || 'super admin'})
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right" title={inv.gasNote || undefined}>
                            {formatCents(inv.gasFeeCents)}
                          </TableCell>
                          <TableCell className="text-right font-semibold">{formatCents(inv.totalCents)}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                            {inv.submittedAtIso ? new Date(inv.submittedAtIso).toLocaleDateString('en-US') : '—'}
                          </TableCell>
                          <TableCell>
                            {inv.status === 'paid' ? (
                              <Badge className="border-green-200 bg-green-100 text-green-900" variant="outline">
                                Paid{inv.paidDate ? ` ${formatVisitDate(inv.paidDate)}` : ''}
                              </Badge>
                            ) : (
                              inv.ispApproved ? (
                                <Badge className="border-amber-200 bg-amber-100 text-amber-900" variant="outline">
                                  Approved — paid at start of next month
                                </Badge>
                              ) : (
                                <Badge className="border-slate-300 bg-slate-100 text-slate-800" variant="outline">
                                  Waiting for ISP approval
                                </Badge>
                              )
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
        </>
      ) : null}
    </div>
  );
}
