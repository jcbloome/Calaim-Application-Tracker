'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, Download, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { KaiserSdsEdiFileLogEntry } from '@/lib/kaiser-sds-edi-file-log';

const SOURCE_LABEL: Record<string, string> = {
  claim_audit: 'Claim Audit',
  sds_claims: 'SDS Claims',
};

const ACTION_LABEL: Record<string, string> = {
  edi_unsubmitted: 'Already inputted batch',
  edi_resubmit: 'SDS resubmit',
  edi_pushed: 'Tool-pushed batch',
  edi: 'Preview EDI',
  sds_page: 'SDS claims page',
};

/** Actions that created an SDS upload batch which still needs Caspio Step 3. */
const STEP3_ACTIONS = new Set(['edi_unsubmitted', 'edi_pushed', 'sds_page', 'edi']);

function formatWhen(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '—';
  return date.toLocaleString();
}

function downloadTextFile(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'kaiser-t2038-sds.edi';
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function pkIdsForRun(run: KaiserSdsEdiFileLogEntry) {
  return [
    ...new Set(
      (run.claims || [])
        .map((claim) => String(claim.caspioClaimPkId || '').trim())
        .filter(Boolean)
    ),
  ];
}

export function KaiserSdsEdiFileLogCard({
  getToken,
  refreshToken = 0,
  markingSdsSubmitted = false,
  onMarkSdsSubmitted,
}: {
  getToken: () => Promise<string>;
  refreshToken?: number;
  markingSdsSubmitted?: boolean;
  /** Step 3 for a past generated batch that skipped Mark Caspio. */
  onMarkSdsSubmitted?: (
    pkIds: string[],
    opts?: { fileLogId?: string; override?: boolean }
  ) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [runs, setRuns] = useState<KaiserSdsEdiFileLogEntry[]>([]);
  const [expandedId, setExpandedId] = useState('');
  const [downloadingId, setDownloadingId] = useState('');
  const [markingRunId, setMarkingRunId] = useState('');
  /** Run ids where staff chose Override after Step 3 was already done. */
  const [overrideRunIds, setOverrideRunIds] = useState<Set<string>>(() => new Set());

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getToken();
      const response = await fetch('/api/admin/kaiser-sds-claims/runs?limit=40', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      setRuns(Array.isArray(body.runs) ? body.runs : []);
    } catch (err: unknown) {
      setRuns([]);
      setError(String((err as { message?: string })?.message || err));
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns, refreshToken]);

  const downloadRun = async (run: KaiserSdsEdiFileLogEntry) => {
    setDownloadingId(run.id);
    setError('');
    try {
      const token = await getToken();
      const response = await fetch(`/api/admin/kaiser-sds-claims/runs?id=${encodeURIComponent(run.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success || !body?.run?.edi) {
        throw new Error(String(body?.error || 'Could not re-download that generated file.'));
      }
      downloadTextFile(String(body.run.fileName || run.fileName || 'kaiser-t2038-sds.edi'), String(body.run.edi));
    } catch (err: unknown) {
      setError(String((err as { message?: string })?.message || err));
    } finally {
      setDownloadingId('');
    }
  };

  const markRunStep3 = async (run: KaiserSdsEdiFileLogEntry, override = false) => {
    if (!onMarkSdsSubmitted) return;
    const pkIds = pkIdsForRun(run);
    if (!pkIds.length) {
      setError(
        `No Caspio PK_IDs stored for ${run.fileName || 'this file'} — cannot run Step 3 from this older log row.`
      );
      return;
    }
    setMarkingRunId(run.id);
    setError('');
    try {
      await onMarkSdsSubmitted(pkIds, { fileLogId: run.id, override });
      setOverrideRunIds((prev) => {
        if (!prev.has(run.id)) return prev;
        const next = new Set(prev);
        next.delete(run.id);
        return next;
      });
      await loadRuns();
    } finally {
      setMarkingRunId('');
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <button
          type="button"
          className="flex flex-1 items-start justify-between gap-3 text-left"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
        >
          <div>
            <CardTitle>Generated SDS 837P files</CardTitle>
            <CardDescription>
              Collapsed by default. Re-download a past `.edi`, or use Step 3 if you uploaded to SDS
              but skipped Mark Caspio. Step 3 greys out after it runs — use Override to re-mark.
            </CardDescription>
          </div>
          <ChevronDown
            className={cn('mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          />
        </button>
        <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => void loadRuns()}>
          {loading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
          Refresh log
        </Button>
      </CardHeader>
      {open ? (
        <CardContent className="space-y-3">
          {error ? <p className="text-sm text-rose-700">{error}</p> : null}
          {loading && !runs.length ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading generated files…
            </p>
          ) : null}
          {!loading && !runs.length ? (
            <p className="text-sm text-muted-foreground">
              No generated 837P files logged yet. Download a batch from Claim Audit to start the log.
            </p>
          ) : null}
          {runs.length ? (
            <div className="overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">When</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2">File</th>
                    <th className="px-3 py-2">Claims</th>
                    <th className="px-3 py-2">ISA control</th>
                    <th className="px-3 py-2">Staff</th>
                    <th className="px-3 py-2"> </th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run, index) => (
                    <FragmentRow
                      key={run.id}
                      runNumber={index + 1}
                      run={run}
                      expanded={expandedId === run.id}
                      downloading={downloadingId === run.id}
                      marking={markingRunId === run.id}
                      canMarkStep3={Boolean(onMarkSdsSubmitted) && STEP3_ACTIONS.has(run.action)}
                      markBusy={markingSdsSubmitted || Boolean(markingRunId)}
                      step3Done={
                        Boolean(run.step3Complete || run.step3CompletedAt) &&
                        !overrideRunIds.has(run.id)
                      }
                      onToggle={() => setExpandedId((current) => (current === run.id ? '' : run.id))}
                      onDownload={() => void downloadRun(run)}
                      onMarkStep3={() => void markRunStep3(run, overrideRunIds.has(run.id))}
                      onOverride={() =>
                        setOverrideRunIds((prev) => {
                          const next = new Set(prev);
                          next.add(run.id);
                          return next;
                        })
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}

function FragmentRow({
  runNumber,
  run,
  expanded,
  downloading,
  marking,
  canMarkStep3,
  markBusy,
  step3Done,
  onToggle,
  onDownload,
  onMarkStep3,
  onOverride,
}: {
  runNumber: number;
  run: KaiserSdsEdiFileLogEntry;
  expanded: boolean;
  downloading: boolean;
  marking: boolean;
  canMarkStep3: boolean;
  markBusy: boolean;
  step3Done: boolean;
  onToggle: () => void;
  onDownload: () => void;
  onMarkStep3: () => void;
  onOverride: () => void;
}) {
  const pkCount = pkIdsForRun(run).length;
  const showStep3 = canMarkStep3 && run.action !== 'edi_resubmit';
  const alreadyMarked = Number(run.step3AlreadyMarkedCount || 0);
  const step3Note = run.step3CompletedAt
    ? `Step 3 done ${formatWhen(run.step3CompletedAt)}${
        run.step3CompletedByName ? ` · ${run.step3CompletedByName}` : ''
      }`
    : alreadyMarked > 0 && alreadyMarked >= pkCount && pkCount > 0
      ? `Already Claim Submitted in Caspio (${alreadyMarked}/${pkCount})`
      : alreadyMarked > 0
        ? `${alreadyMarked}/${pkCount || run.claimCount} already Claim Submitted in Caspio`
        : '';

  return (
    <>
      <tr className="border-t">
        <td className="px-3 py-2 font-semibold tabular-nums text-slate-700">#{runNumber}</td>
        <td className="px-3 py-2 whitespace-nowrap">{formatWhen(run.createdAtIso)}</td>
        <td className="px-3 py-2">
          {SOURCE_LABEL[run.source] || 'Kaiser SDS'}
          <div className="text-xs text-muted-foreground">{ACTION_LABEL[run.action] || run.action || 'Download'}</div>
          {step3Note ? <div className="text-[11px] text-emerald-800">{step3Note}</div> : null}
        </td>
        <td className="px-3 py-2">
          <button type="button" className="text-left font-mono text-xs underline-offset-2 hover:underline" onClick={onToggle}>
            {run.fileName || 'unnamed.edi'}
          </button>
        </td>
        <td className="px-3 py-2">{run.claimCount}</td>
        <td className="px-3 py-2 font-mono text-xs">{run.isaControl || '—'}</td>
        <td className="px-3 py-2">{run.createdByName || run.createdByEmail || '—'}</td>
        <td className="px-3 py-2">
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!run.hasEdi || downloading}
              onClick={onDownload}
              title={run.hasEdi ? 'Re-download this generated 837P' : 'Older log did not store the file'}
            >
              {downloading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1.5 h-3.5 w-3.5" />}
              Download
            </Button>
            {showStep3 ? (
              step3Done ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled
                    className="opacity-60"
                    title={
                      step3Note ||
                      `Run #${runNumber} · Step 3 already completed for this batch`
                    }
                  >
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                    Step 3 done
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs text-muted-foreground"
                    disabled={markBusy}
                    onClick={onOverride}
                    title={`Unlock Step 3 for run #${runNumber} to re-mark Caspio`}
                  >
                    Override
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  className="bg-emerald-700 hover:bg-emerald-800"
                  disabled={markBusy || pkCount === 0}
                  onClick={onMarkStep3}
                  title={
                    pkCount
                      ? `Run #${runNumber} · Step 3 · Mark ${pkCount} claim(s) Claim Submitted · Pending · today`
                      : 'No Caspio PK_IDs stored on this log row'
                  }
                >
                  {marking ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Step 3{pkCount ? ` (${pkCount})` : ''}
                </Button>
              )
            ) : null}
          </div>
        </td>
      </tr>
      {expanded ? (
        <tr className="border-t bg-muted/20">
          <td colSpan={8} className="px-3 py-2 text-xs text-muted-foreground">
            <p className="mb-1 font-medium text-slate-700">Run #{runNumber}</p>
            {run.claims.length ? (
              <ul className="space-y-1">
                {run.claims.map((claim, index) => (
                  <li key={`${run.id}-${claim.caspioClaimPkId || claim.patientControlNumber || index}`}>
                    {[
                      claim.memberName,
                      claim.clientId2 ? `Client_ID2 ${claim.clientId2}` : '',
                      claim.dateOfService ? `DOS ${claim.dateOfService}` : '',
                      claim.caspioClaimPkId ? `PK ${claim.caspioClaimPkId}` : '',
                      claim.patientControlNumber ? `CLM01 ${claim.patientControlNumber}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No claim list stored for this older log entry.</p>
            )}
          </td>
        </tr>
      ) : null}
    </>
  );
}
