'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, DollarSign, Loader2 } from 'lucide-react';
import { useAuth } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import {
  SW_ISP_EXTRA_HOUR_FEE_CENTS,
  SW_ISP_EXTRA_HOUR_OPTIONS,
  SW_ISP_GAS_FEE_CENTS,
  SW_ISP_VISIT_FEE_CENTS,
  SW_ISP_VISIT_HOURS,
  formatCents,
  formatVisitDate,
  type SwIspInvoiceRecord,
  type SwIspVisitRecord,
} from '@/lib/sw-isp-invoice';

export type SwIspPendingVisit = SwIspVisitRecord & { gasEligible: boolean };

export type SwIspInvoiceRates = {
  visitHours: number;
  visitFeeCents: number;
  gasFeeCents: number;
  extraHourFeeCents?: number;
};

export type SwIspInvoicesPayload = {
  rates: SwIspInvoiceRates;
  /** ispApproved: admin has approved the ISP, so the invoice is payable (otherwise on hold). */
  invoices: Array<SwIspInvoiceRecord & { ispApproved?: boolean }>;
  pendingVisits: SwIspPendingVisit[];
};

export const DEFAULT_SW_ISP_RATES: SwIspInvoiceRates = {
  visitHours: SW_ISP_VISIT_HOURS,
  visitFeeCents: SW_ISP_VISIT_FEE_CENTS,
  gasFeeCents: SW_ISP_GAS_FEE_CENTS,
  extraHourFeeCents: SW_ISP_EXTRA_HOUR_FEE_CENTS,
};

export function useSwIspInvoices() {
  const auth = useAuth();
  const [data, setData] = useState<SwIspInvoicesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    const user = auth?.currentUser;
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/sw/isp-invoices', {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body?.success) throw new Error(body?.error || `Failed to load (HTTP ${res.status})`);
      setData({
        rates: body.rates || DEFAULT_SW_ISP_RATES,
        invoices: Array.isArray(body.invoices) ? body.invoices : [],
        pendingVisits: Array.isArray(body.pendingVisits) ? body.pendingVisits : [],
      });
    } catch (e: any) {
      setError(String(e?.message || 'Could not load invoices'));
    } finally {
      setLoading(false);
    }
  }, [auth]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}

/** Form to invoice one ISP visit: fixed visit fee + gas (once per day). */
export function SwIspInvoiceForm({
  visit,
  rates,
  onSubmitted,
}: {
  visit: SwIspPendingVisit;
  rates: SwIspInvoiceRates;
  onSubmitted: (invoice: SwIspInvoiceRecord) => void;
}) {
  const auth = useAuth();
  const { toast } = useToast();
  const [attest, setAttest] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  /** '' = not answered yet, 'no' | 'yes' */
  const [extraTimeAnswer, setExtraTimeAnswer] = useState<'' | 'yes' | 'no'>('');
  const [extraHours, setExtraHours] = useState<0 | 1 | 2>(0);
  const [extraApprovedBy, setExtraApprovedBy] = useState('');

  const extraHourFeeCents = rates.extraHourFeeCents ?? SW_ISP_EXTRA_HOUR_FEE_CENTS;
  const extraApproved = extraTimeAnswer === 'yes';
  const extraCents = extraApproved ? extraHours * extraHourFeeCents : 0;
  const gasCents = visit.gasEligible ? rates.gasFeeCents : 0;
  const totalCents = rates.visitFeeCents + extraCents + gasCents;
  const extraTimeReady = extraTimeAnswer === 'no' || (extraTimeAnswer === 'yes' && extraHours > 0 && extraApprovedBy.trim().length > 0);

  const submit = async () => {
    const user = auth?.currentUser;
    if (!user) {
      toast({ title: 'Sign-in required', description: 'Please sign in again.', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/sw/isp-invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          visitId: visit.id,
          attest,
          notes,
          extraTimeApproved: extraApproved,
          extraHours: extraApproved ? extraHours : 0,
          extraApprovedBy: extraApproved ? extraApprovedBy.trim() : '',
        }),
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body?.success) throw new Error(body?.error || `Invoice failed (HTTP ${res.status})`);
      toast({
        title: 'Invoice submitted',
        description: `${visit.memberName} — ${formatCents(body.invoice?.totalCents ?? totalCents)}`,
      });
      onSubmitted(body.invoice as SwIspInvoiceRecord);
    } catch (e: any) {
      toast({ title: 'Could not submit invoice', description: String(e?.message || e), variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Member</dt>
        <dd className="font-medium">{visit.memberName || '—'}</dd>
        <dt className="text-muted-foreground">Visit date</dt>
        <dd className="font-medium">{formatVisitDate(visit.visitDate)}</dd>
        {visit.facilityName ? (
          <>
            <dt className="text-muted-foreground">Facility</dt>
            <dd className="font-medium">{visit.facilityName}</dd>
          </>
        ) : null}
      </dl>

      <div className="rounded-md border bg-muted/30 p-3 text-sm">
        <div className="flex items-center justify-between">
          <span>ISP visit ({rates.visitHours}-hour)</span>
          <span className="font-medium">{formatCents(rates.visitFeeCents)}</span>
        </div>
        {extraApproved && extraHours > 0 ? (
          <div className="mt-1 flex items-center justify-between">
            <span>
              Extra time approved by super admin ({extraHours} hour{extraHours === 1 ? '' : 's'})
            </span>
            <span className="font-medium">{formatCents(extraCents)}</span>
          </div>
        ) : null}
        <div className="mt-1 flex items-center justify-between">
          <span>Gas (once per day)</span>
          <span className="font-medium">{formatCents(gasCents)}</span>
        </div>
        {!visit.gasEligible ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Gas was already billed for another visit on {formatVisitDate(visit.visitDate)}, so no additional gas
            applies.
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">
            Gas is paid once per day. If you invoice more than one ISP on the same day, only the first invoice
            includes gas.
          </p>
        )}
        <div className="mt-2 flex items-center justify-between border-t pt-2 text-base font-semibold">
          <span>Total</span>
          <span>{formatCents(totalCents)}</span>
        </div>
      </div>

      <div className="space-y-2 rounded-md border p-3">
        <div className="text-sm font-medium">
          Was extra time approved by a super admin for this visit? <span className="text-red-600">*</span>
        </div>
        <RadioGroup
          value={extraTimeAnswer}
          onValueChange={(v) => {
            const next = v === 'yes' ? 'yes' : 'no';
            setExtraTimeAnswer(next);
            if (next === 'no') setExtraHours(0);
          }}
          className="flex gap-6"
        >
          <div className="flex items-center gap-2">
            <RadioGroupItem value="no" id={`invoice-extra-no-${visit.id}`} />
            <Label htmlFor={`invoice-extra-no-${visit.id}`} className="font-normal">
              No
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="yes" id={`invoice-extra-yes-${visit.id}`} />
            <Label htmlFor={`invoice-extra-yes-${visit.id}`} className="font-normal">
              Yes
            </Label>
          </div>
        </RadioGroup>
        {extraApproved ? (
          <div className="space-y-1.5 pt-1">
            <div className="text-sm">
              How many extra hours were approved? ({formatCents(extraHourFeeCents)}/hour){' '}
              <span className="text-red-600">*</span>
            </div>
            <RadioGroup
              value={extraHours ? String(extraHours) : ''}
              onValueChange={(v) => setExtraHours(v === '2' ? 2 : v === '1' ? 1 : 0)}
              className="flex gap-6"
            >
              {SW_ISP_EXTRA_HOUR_OPTIONS.map((h) => (
                <div key={h} className="flex items-center gap-2">
                  <RadioGroupItem value={String(h)} id={`invoice-extra-hours-${h}-${visit.id}`} />
                  <Label htmlFor={`invoice-extra-hours-${h}-${visit.id}`} className="font-normal">
                    {h} extra hour{h === 1 ? '' : 's'} (+{formatCents(h * extraHourFeeCents)})
                  </Label>
                </div>
              ))}
            </RadioGroup>
            <div className="space-y-1">
              <Label htmlFor={`invoice-extra-by-${visit.id}`} className="text-sm font-normal">
                Which super admin approved it? <span className="text-red-600">*</span>
              </Label>
              <Input
                id={`invoice-extra-by-${visit.id}`}
                value={extraApprovedBy}
                onChange={(e) => setExtraApprovedBy(e.target.value)}
                maxLength={120}
                placeholder="Super admin's name"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Only add extra time that a super admin approved. Extra time is reviewed before payment.
            </p>
          </div>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`invoice-notes-${visit.id}`}>Notes (optional)</Label>
        <Textarea
          id={`invoice-notes-${visit.id}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder="Anything the office should know about this invoice"
        />
      </div>

      <div className="flex items-start gap-2">
        <Checkbox
          id={`invoice-attest-${visit.id}`}
          checked={attest}
          onCheckedChange={(v) => setAttest(v === true)}
        />
        <Label htmlFor={`invoice-attest-${visit.id}`} className="text-sm font-normal leading-snug">
          I confirm I completed this {rates.visitHours}-hour ISP visit with the member on{' '}
          {formatVisitDate(visit.visitDate)}.
        </Label>
      </div>

      <Button onClick={() => void submit()} disabled={!attest || !extraTimeReady || submitting}>
        {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <DollarSign className="mr-2 h-4 w-4" />}
        {submitting ? 'Submitting…' : `Submit invoice (${formatCents(totalCents)})`}
      </Button>
    </div>
  );
}

/** Shown on the ISP "submitted" screen so the social worker can invoice the visit right away. */
export function SwIspInvoiceCard({ visitId }: { visitId: string | null }) {
  const { data, loading, error, reload } = useSwIspInvoices();
  const [submitted, setSubmitted] = useState<SwIspInvoiceRecord | null>(null);

  if (!visitId) return null;

  const existing = data?.invoices.find((i) => i.visitId === visitId) || null;
  const invoice = submitted || existing;
  const pending = data?.pendingVisits.find((v) => v.id === visitId) || null;

  return (
    <Card className="mx-auto max-w-xl text-left">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <DollarSign className="h-5 w-5" />
          Submit invoice for this visit
        </CardTitle>
        <CardDescription>
          {formatCents(SW_ISP_VISIT_FEE_CENTS)} per {SW_ISP_VISIT_HOURS}-hour visit, plus{' '}
          {formatCents(SW_ISP_GAS_FEE_CENTS)} gas per day. Extra time is only added when a super admin approved it.
          Invoice now — it becomes payable once admin approves your ISP, and is paid at the beginning of next month.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading && !data ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading invoice details…
          </div>
        ) : error && !data ? (
          <div className="space-y-2 text-sm">
            <p className="text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void reload()}>
              Try again
            </Button>
          </div>
        ) : invoice ? (
          <div className="space-y-3 text-sm">
            <div className="flex items-center gap-2 font-medium text-green-700">
              <CheckCircle2 className="h-4 w-4" />
              Invoice submitted — {formatCents(invoice.totalCents)}
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/sw-portal/invoices">View my invoices</Link>
            </Button>
          </div>
        ) : pending && data ? (
          <div className="space-y-3">
            <SwIspInvoiceForm
              visit={pending}
              rates={data.rates}
              onSubmitted={(inv) => {
                setSubmitted(inv);
                void reload();
              }}
            />
            <p className="text-xs text-muted-foreground">
              Not ready yet? You can invoice later from{' '}
              <Link href="/sw-portal/invoices" className="underline">
                My Invoices
              </Link>
              .
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            This visit isn&apos;t available to invoice yet. Check{' '}
            <Link href="/sw-portal/invoices" className="underline">
              My Invoices
            </Link>{' '}
            in a moment.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
