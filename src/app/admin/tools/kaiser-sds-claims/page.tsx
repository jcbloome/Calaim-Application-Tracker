'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  RefreshCw,
  Save,
} from 'lucide-react';
import { useAdmin } from '@/hooks/use-admin';
import { useAuth } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  buildKaiserSdsT2038Edi,
  missingKaiserSdsClaimSettings,
  sdsClaimBlockers,
  type KaiserSdsClaimRow,
  type KaiserSdsPlacementFilter,
} from '@/lib/kaiser-sds-t2038-claims';
import {
  DEFAULT_T2038_CLAIM_SETTINGS,
  parseDateOnly,
  type T2038AuthWindow,
  type T2038ClaimSettings,
} from '@/lib/t2038-claims';
import { DEFAULT_EDI_270_SETTINGS, type Edi270Settings } from '@/lib/x12-270';
import { buildKaiserSdsCms1500Sample } from '@/lib/kaiser-sds-cms1500';
import { KaiserSdsCms1500Sample } from '@/components/admin/KaiserSdsCms1500Sample';
import { KaiserSdsEdiFileLogCard } from '@/components/admin/KaiserSdsEdiFileLogCard';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type FilterKey = 'billable' | 'claim_due' | 'ending_soon' | 'expired' | 'missing_dates' | 'all';

const WINDOW_LABEL: Record<T2038AuthWindow, string> = {
  in_window: 'In authorization',
  ending_soon: 'Ending soon',
  not_started: 'Not started',
  expired: 'Ended',
  missing_dates: 'Missing dates',
};

function todayInputValue() {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${mm}-${dd}`;
}

export default function KaiserSdsClaimsPage() {
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const auth = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<KaiserSdsClaimRow[]>([]);
  const [settings, setSettings] = useState<T2038ClaimSettings>(DEFAULT_T2038_CLAIM_SETTINGS);
  const [edi, setEdi] = useState<Edi270Settings>(DEFAULT_EDI_270_SETTINGS);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLogging, setIsLogging] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKey>('billable');
  /** Default placed — already in an RCFE; not_placed = may still need auth/placement. */
  const [placementFilter, setPlacementFilter] = useState<KaiserSdsPlacementFilter>('placed');
  const [serviceDate, setServiceDate] = useState(todayInputValue);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);
  const [previewMemberId, setPreviewMemberId] = useState('');
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [billingOpen, setBillingOpen] = useState(false);
  const [ediFileLogRefresh, setEdiFileLogRefresh] = useState(0);

  const getToken = useCallback(async () => {
    const user = auth?.currentUser;
    if (!user) throw new Error('Please sign in again.');
    return user.getIdToken();
  }, [auth?.currentUser]);

  const loadAll = useCallback(
    async (refresh = false) => {
      if (!isAdmin) return;
      setIsLoading(true);
      setError(null);
      try {
        const token = await getToken();
        const headers = { Authorization: `Bearer ${token}` };
        const [membersRes, settingsRes] = await Promise.all([
          fetch(
            `/api/admin/kaiser-sds-claims/members?serviceDate=${encodeURIComponent(serviceDate)}${
              refresh ? '&refresh=true' : ''
            }`,
            {
              headers,
              cache: 'no-store',
            }
          ),
          fetch('/api/admin/kaiser-sds-claims/settings', { headers, cache: 'no-store' }),
        ]);
        const members = (await membersRes.json().catch(() => ({}))) as any;
        const saved = (await settingsRes.json().catch(() => ({}))) as any;
        if (!membersRes.ok || !members?.success) {
          throw new Error(members?.error || 'Failed to load authorizations');
        }
        setRows(Array.isArray(members.rows) ? members.rows : []);
        if (saved?.success) {
          if (saved.settings) setSettings(saved.settings);
          if (saved.edi) setEdi({ ...DEFAULT_EDI_270_SETTINGS, ...saved.edi });
        }
        setLastRefreshedAt(new Date());
        setHasLoaded(true);
      } catch (err: any) {
        setError(String(err?.message || 'Could not load Kaiser SDS claims.'));
      } finally {
        setIsLoading(false);
      }
    },
    [getToken, isAdmin, serviceDate]
  );

  useEffect(() => {
    if (!isAdmin || hasLoaded || isLoading) return;
    void loadAll(false);
  }, [hasLoaded, isAdmin, isLoading, loadAll]);

  const summary = useMemo(() => {
    const inWindow = rows.filter((row) => row.window === 'in_window' || row.window === 'ending_soon');
    const placed = rows.filter((row) => row.isPlaced);
    return {
      authorized: rows.length,
      inWindow: inWindow.length,
      endingSoon: rows.filter((row) => row.window === 'ending_soon').length,
      expired: rows.filter((row) => row.window === 'expired').length,
      missingDates: rows.filter((row) => row.window === 'missing_dates').length,
      claimDue: rows.filter(
        (row) => (row.window === 'in_window' || row.window === 'ending_soon') && row.claimDue
      ).length,
      placed: placed.length,
      notPlaced: rows.length - placed.length,
      placedInWindow: placed.filter((row) => row.window === 'in_window' || row.window === 'ending_soon')
        .length,
    };
  }, [rows]);

  const visibleRows = useMemo(() => {
    return rows.filter((row) => {
      if (placementFilter === 'placed' && !row.isPlaced) return false;
      if (placementFilter === 'not_placed' && row.isPlaced) return false;
      if (filter === 'claim_due') {
        return (row.window === 'in_window' || row.window === 'ending_soon') && row.claimDue;
      }
      if (filter === 'billable') return row.window === 'in_window' || row.window === 'ending_soon';
      if (filter === 'all') return true;
      return row.window === filter;
    });
  }, [filter, placementFilter, rows]);

  const selectedRows = useMemo(
    () => visibleRows.filter((row) => selected[row.id]),
    [selected, visibleRows]
  );

  const claimableRows = useMemo(() => {
    const dos = parseDateOnly(serviceDate);
    if (!dos) return [];
    return visibleRows.filter((row) => sdsClaimBlockers(row, settings, dos).length === 0);
  }, [serviceDate, settings, visibleRows]);

  const previewRows = useMemo(() => {
    if (selectedRows.length) {
      const selectedClaimable = selectedRows.filter((row) =>
        claimableRows.some((claimable) => claimable.id === row.id)
      );
      return selectedClaimable.length ? selectedClaimable : selectedRows;
    }
    return claimableRows.length ? claimableRows : visibleRows;
  }, [claimableRows, selectedRows, visibleRows]);

  const previewIndex = useMemo(() => {
    if (!previewRows.length) return -1;
    const found = previewRows.findIndex((row) => row.id === previewMemberId);
    return found >= 0 ? found : 0;
  }, [previewMemberId, previewRows]);

  const previewRow = previewIndex >= 0 ? previewRows[previewIndex] : null;
  const previewDos = parseDateOnly(serviceDate);
  const cms1500Sample = useMemo(() => {
    if (!previewRow || !previewDos) return null;
    return buildKaiserSdsCms1500Sample(previewRow, settings, previewDos);
  }, [previewDos, previewRow, settings]);

  const missing = missingKaiserSdsClaimSettings(edi, settings);
  // SDS (Nov 2026): dedicated Sender/Receiver IDs are not required yet for 837 claim files.
  const ediReady = !missing.some(
    (m) => m.includes('Kaiser payer') || m.includes('Provider') || m.includes('NPI') || m.includes('Billing')
  );

  const saveSettings = async () => {
    setIsSaving(true);
    try {
      const token = await getToken();
      const res = await fetch('/api/admin/kaiser-sds-claims/settings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !data?.success) throw new Error(data?.error || 'Save failed');
      setSettings(data.settings);
      if (data.edi) setEdi({ ...DEFAULT_EDI_270_SETTINGS, ...data.edi });
      toast({ title: 'Billing settings saved' });
    } catch (err: any) {
      toast({
        title: 'Could not save settings',
        description: String(err?.message || ''),
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const download837 = async () => {
    const dos = parseDateOnly(serviceDate);
    if (!dos) {
      toast({ title: 'Choose a date of service', variant: 'destructive' });
      return;
    }
    if (missing.length) {
      toast({
        title: 'Complete settings first',
        description: missing.join(', '),
        variant: 'destructive',
      });
      return;
    }
    const source = selectedRows.length
      ? selectedRows
      : visibleRows.filter((row) => row.window === 'in_window' || row.window === 'ending_soon');
    const built = buildKaiserSdsT2038Edi(source, edi, settings, dos);
    if (!built.included || !built.edi) {
      toast({
        title: 'No claims in the file',
        description: built.skipped[0]?.reason || 'Check authorization dates, MRNs, and billing settings.',
        variant: 'destructive',
      });
      return;
    }
    const fileName = `Kaiser-T2038-837P-${serviceDate.replace(/-/g, '')}-${built.included}.edi`;
    const blob = new Blob([built.edi], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast({
      title: '837P downloaded',
      description: `${built.included} claim${built.included === 1 ? '' : 's'}${
        built.skipped.length ? `, ${built.skipped.length} skipped` : ''
      }. Upload this .edi file manually in the Smart Data Solutions claims portal (Sender/Receiver IDs not required yet).`,
    });

    setIsLogging(true);
    try {
      const token = await getToken();
      const logResponse = await fetch('/api/admin/kaiser-sds-claims/runs', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'sds_claims',
          action: 'sds_page',
          memberCount: built.included,
          skippedCount: built.skipped.length,
          serviceDate,
          fileName,
          edi: built.edi,
          clientIds: built.claims.map((c) => c.patientControlNumber),
          claims: built.claims.map((claim) => {
            const control = String(claim.patientControlNumber || '').trim();
            const clientId2 =
              control.match(/^T2038-(.+)-\d{8}$/)?.[1] ||
              control.match(/^(.+)-\d{8}$/)?.[1] ||
              control;
            return {
              clientId2,
              memberName: [claim.lastName, claim.firstName].filter(Boolean).join(', '),
              dateOfService: serviceDate,
              patientControlNumber: control,
            };
          }),
        }),
      });
      const logBody = await logResponse.json().catch(() => ({}));
      if (!logResponse.ok || !logBody?.success) {
        throw new Error(String(logBody?.error || 'Could not save the generated file log.'));
      }
      setEdiFileLogRefresh((value) => value + 1);
    } catch (err: unknown) {
      toast({
        title: 'File downloaded, log not saved',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsLogging(false);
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
        <AlertDescription>Sign in as an admin to build Kaiser SDS claim batches.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kaiser SDS claims (837P)</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Authorized Kaiser members with open T2038 authorizations. Shows Caspio RCFE_Name — filter to
            placed members for claims (already placed = no new auth request). Download an X12 837P EDI
            for SDS 837P batch claims (T2038 / U4 / R69 / POS 13 / payer 81397). Download the `.edi` and
            upload it manually in the SDS claims portal.
          </p>
        </div>
        <Button variant="outline" onClick={() => void loadAll(true)} disabled={isLoading}>
          {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Refresh from Caspio
        </Button>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load members</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Authorized in date</CardDescription>
            <CardTitle>{summary.inWindow}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Placed (RCFE) {summary.placedInWindow} · Not placed {summary.inWindow - summary.placedInWindow}
          </CardContent>
        </Card>
        <Card className={summary.endingSoon ? 'border-amber-400' : undefined}>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Ending soon
            </CardDescription>
            <CardTitle>{summary.endingSoon}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Within {settings.warningDays} days of the authorization end date
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Claim due (no claim this month)</CardDescription>
            <CardTitle>{summary.claimDue}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Based on last T2038 submit in Caspio</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Ended / missing dates</CardDescription>
            <CardTitle>{summary.expired + summary.missingDates}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Ended {summary.expired} · Missing dates {summary.missingDates}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>1. Smart Data Solutions EDI envelope</CardTitle>
          <CardDescription>
            SDS confirmed Sender/Receiver IDs are not required for claim files right now. Files must still be
            valid 837P. Workflow: download the `.edi` here, then upload it manually in the SDS claims portal
            (FTP is not needed).
            {edi.senderId
              ? ` Optional envelope: Sender ${edi.senderId} → receiver ${edi.receiverId} · NPI ${
                  edi.providerNpi || '—'
                } · ${edi.usage === 'P' ? 'production' : 'test'}.`
              : ' Envelope IDs blank — 837 uses billing tax ID/NPI + SDS placeholders until SDS assigns IDs.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {ediReady ? (
            <p className="text-muted-foreground">
              Billing envelope looks ready for 837P download. Provider name, NPI, and Kaiser payer ID
              come from T2038 billing defaults below. Optional SDS Sender/Receiver IDs can still be
              edited on the{' '}
              <Link href="/admin/tools/batch-eligibility-checker" className="underline">
                Batch Eligibility Checker
              </Link>
              .
            </p>
          ) : (
            <Alert>
              <AlertTitle>EDI settings incomplete</AlertTitle>
              <AlertDescription>
                Fill the required billing fields in section 2 (provider / organization name, NPI,
                Kaiser payer ID). Optional Sender/Receiver IDs stay on the{' '}
                <Link href="/admin/tools/batch-eligibility-checker" className="underline">
                  Batch Eligibility Checker
                </Link>
                .
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <button
            type="button"
            className="flex w-full items-start justify-between gap-3 text-left"
            onClick={() => setBillingOpen((open) => !open)}
            aria-expanded={billingOpen}
          >
            <div>
              <CardTitle>2. T2038 billing defaults</CardTitle>
              <CardDescription>
                Collapsed by default. Expand to edit required SDS / CMS-1500 billing fields.
                {missing.length
                  ? ` Still needed: ${missing.join(', ')}.`
                  : ' Ready to build an 837P file.'}
              </CardDescription>
            </div>
            <ChevronDown
              className={cn(
                'mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform',
                billingOpen && 'rotate-180'
              )}
            />
          </button>
        </CardHeader>
        {billingOpen ? (
        <CardContent className="grid gap-3 md:grid-cols-3">
          {(
            [
              ['providerName', 'Provider / organization name'],
              ['billName', 'Billing name (box 33)'],
              ['billNpi', 'Billing NPI (33A)'],
              ['billTaxId', 'Tax ID (9 digits)'],
              ['billPhone', 'Billing phone (box 33)'],
              ['kaiserPayerId', 'Kaiser ILS payer ID'],
              ['charge', 'T2038 charge'],
              ['diag1', 'Diagnosis (R69)'],
              ['mod1', 'Modifier (Mod1)'],
              ['billAddress', 'Billing address'],
              ['billCity', 'City'],
              ['billState', 'State'],
              ['billZip', 'ZIP'],
              ['billTaxonomy', 'Taxonomy (24J / 33B)'],
              ['renderLastName', 'Rendering last name (box 31)'],
              ['renderFirstName', 'Rendering first name (box 31)'],
              ['facilityName', 'Service facility name (box 32)'],
              ['facilityNpi', 'Facility NPI (32A)'],
              ['placeOfService', 'Place of service (13 = ALF)'],
              ['units', 'Units'],
              ['acceptAssign', 'Accept assignment (Y/N)'],
              ['warningDays', 'Warn within (days)'],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="space-y-1">
              <Label htmlFor={`sds-${key}`}>{label}</Label>
              <Input
                id={`sds-${key}`}
                value={String(settings[key] ?? '')}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    [key]: key === 'warningDays' ? Number(event.target.value) : event.target.value,
                  }))
                }
              />
            </div>
          ))}
          <div className="md:col-span-3 flex flex-wrap items-center gap-3">
            <Button onClick={() => void saveSettings()} disabled={isSaving}>
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              Save billing defaults
            </Button>
            {missing.length ? (
              <p className="text-sm text-amber-700">Still needed: {missing.join(', ')}.</p>
            ) : (
              <p className="text-sm text-muted-foreground">Ready to build an 837P file.</p>
            )}
          </div>
        </CardContent>
        ) : null}
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <CardTitle>3. Sample CMS-1500 claim</CardTitle>
            <CardDescription>
              First claimable member is shown by default. Step through claimable members to review the
              filled CMS-1500 that matches the SDS 837P file for this date of service.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="sds-sample-dos">Date of service</Label>
              <Input
                id="sds-sample-dos"
                type="date"
                value={serviceDate}
                onChange={(event) => setServiceDate(event.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={previewIndex <= 0}
              onClick={() => {
                const prev = previewRows[previewIndex - 1];
                if (prev) setPreviewMemberId(prev.id);
              }}
            >
              <ChevronLeft className="mr-1 h-4 w-4" />
              Previous
            </Button>
            <div className="min-w-[16rem] space-y-1">
              <Label htmlFor="sds-sample-member">Claimable member</Label>
              <Select
                value={previewRow?.id}
                onValueChange={(value) => setPreviewMemberId(value)}
                disabled={!previewRows.length}
              >
                <SelectTrigger id="sds-sample-member">
                  <SelectValue placeholder="Select a member" />
                </SelectTrigger>
                <SelectContent>
                  {previewRows.map((row) => (
                    <SelectItem key={row.id} value={row.id}>
                      {row.memberName || 'Unnamed'} · {row.clientId2 || 'no Client_ID2'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={previewIndex < 0 || previewIndex >= previewRows.length - 1}
              onClick={() => {
                const next = previewRows[previewIndex + 1];
                if (next) setPreviewMemberId(next.id);
              }}
            >
              Next
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {previewRows.length ? (
            <p className="text-xs text-muted-foreground">
              Showing {previewIndex + 1} of {previewRows.length} claimable{' '}
              {previewRows.length === 1 ? 'member' : 'members'} for date of service {serviceDate}.
            </p>
          ) : null}
          {cms1500Sample ? (
            <KaiserSdsCms1500Sample sample={cms1500Sample} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {isLoading
                ? 'Loading members…'
                : 'Load members and choose a date of service to preview a filled CMS-1500.'}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <button
            type="button"
            className="flex flex-1 items-start justify-between gap-3 text-left"
            onClick={() => setDownloadOpen((open) => !open)}
            aria-expanded={downloadOpen}
          >
            <div>
              <CardTitle>4. Download 837P for {serviceDate}</CardTitle>
              <CardDescription>
                Collapsed by default. Expand to filter members, select claims, and download the `.edi`
                for the SDS claims portal.
                {lastRefreshedAt ? ` Loaded ${format(lastRefreshedAt, 'M/d/yyyy h:mm a')}.` : ''}
              </CardDescription>
            </div>
            <ChevronDown
              className={cn('mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform', downloadOpen && 'rotate-180')}
            />
          </button>
          {downloadOpen ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="sds-dos">Date of service</Label>
              <Input
                id="sds-dos"
                type="date"
                value={serviceDate}
                onChange={(event) => setServiceDate(event.target.value)}
              />
            </div>
            <Button onClick={() => void download837()} disabled={!rows.length || isLogging || missing.length > 0}>
              {isLogging ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              Download 837P EDI
              {selectedRows.length ? ` (${selectedRows.length})` : ''}
            </Button>
          </div>
          ) : null}
        </CardHeader>
        {downloadOpen ? (
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['placed', `Placed / has RCFE (${summary.placed})`],
                ['not_placed', `Not placed (${summary.notPlaced})`],
                ['all', 'All placements'],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={placementFilter === key ? 'secondary' : 'ghost'}
                onClick={() => setPlacementFilter(key)}
                title={
                  key === 'placed'
                    ? 'Already placed — use for T2038 claims; no new auth request needed'
                    : key === 'not_placed'
                      ? 'No real RCFE_Name — may still need placement / auth'
                      : undefined
                }
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['billable', `In date (${summary.inWindow})`],
                ['claim_due', `Claim due · no claim this month (${summary.claimDue})`],
                ['ending_soon', `Ending soon (${summary.endingSoon})`],
                ['expired', `Ended (${summary.expired})`],
                ['missing_dates', `Missing dates (${summary.missingDates})`],
                ['all', `All authorized (${summary.authorized})`],
              ] as const
            ).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={filter === key ? 'default' : 'outline'}
                onClick={() => setFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div className="overflow-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select visible members"
                      checked={visibleRows.length > 0 && visibleRows.every((row) => selected[row.id])}
                      onChange={(event) => {
                        const on = event.target.checked;
                        setSelected((current) => {
                          const next = { ...current };
                          visibleRows.forEach((row) => {
                            next[row.id] = on;
                          });
                          return next;
                        });
                      }}
                    />
                  </TableHead>
                  <TableHead>Member</TableHead>
                  <TableHead>RCFE</TableHead>
                  <TableHead>Region</TableHead>
                  <TableHead>Auth</TableHead>
                  <TableHead>Window</TableHead>
                  <TableHead>Diagnosis</TableHead>
                  <TableHead>Last claim</TableHead>
                  <TableHead>MRN</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="text-muted-foreground">
                      {isLoading ? 'Loading authorizations…' : 'No members in this view.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  visibleRows.map((row) => (
                    <TableRow key={row.id} className={cn(row.window === 'ending_soon' && 'bg-amber-50')}>
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.memberName}`}
                          checked={Boolean(selected[row.id])}
                          onChange={(event) =>
                            setSelected((current) => ({ ...current, [row.id]: event.target.checked }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <button
                          type="button"
                          className="text-left"
                          onClick={() => setPreviewMemberId(row.id)}
                        >
                          <div className="font-medium underline-offset-2 hover:underline">
                            {row.memberName || 'Unnamed'}
                          </div>
                          <div className="text-xs text-muted-foreground">{row.clientId2}</div>
                        </button>
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.isPlaced ? (
                          <span>{row.rcfeName}</span>
                        ) : (
                          <Badge variant="outline" className="font-normal text-amber-900">
                            Not placed
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{row.region || '—'}</TableCell>
                      <TableCell>
                        <div>{row.authorizationNumber || 'No auth number'}</div>
                        <div className="text-xs text-muted-foreground">
                          {row.authorizationStart || '—'} – {row.authorizationEnd || '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            row.window === 'ending_soon' || row.window === 'expired'
                              ? 'destructive'
                              : 'secondary'
                          }
                        >
                          {WINDOW_LABEL[row.window]}
                          {row.daysUntilEnd != null &&
                          (row.window === 'in_window' || row.window === 'ending_soon')
                            ? ` · ${row.daysUntilEnd}d`
                            : ''}
                        </Badge>
                        {row.batchBlockers.length ? (
                          <div className="mt-1 text-xs text-amber-800">{row.batchBlockers[0]}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {settings.diag1 || 'R69'}
                      </TableCell>
                      <TableCell>
                        <div>{row.lastClaimDate || 'No claim on file'}</div>
                        {row.claimDue ? (
                          <div className="text-xs font-medium text-amber-800">
                            {row.daysSinceLastClaim == null
                              ? 'Due — no T2038 claim yet'
                              : 'Due — no claim in selected service month'}
                          </div>
                        ) : (
                          <div className="text-xs text-muted-foreground">
                            {row.daysSinceLastClaim == null
                              ? 'Claim already on file for selected month'
                              : `${row.daysSinceLastClaim}d since last claim · month covered`}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{row.memberId || '—'}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
        ) : null}
      </Card>

      <KaiserSdsEdiFileLogCard getToken={getToken} refreshToken={ediFileLogRefresh} />
    </div>
  );
}
