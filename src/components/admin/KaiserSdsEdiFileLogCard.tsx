'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, Download, Loader2, RefreshCw } from 'lucide-react';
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

export function KaiserSdsEdiFileLogCard({
  getToken,
  refreshToken = 0,
}: {
  getToken: () => Promise<string>;
  refreshToken?: number;
}) {
  const [open, setOpen] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [runs, setRuns] = useState<KaiserSdsEdiFileLogEntry[]>([]);
  const [expandedId, setExpandedId] = useState('');
  const [downloadingId, setDownloadingId] = useState('');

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
              Every Kaiser batch file built on Claim Audit or the SDS claims page is stored here so
              staff can re-download the same `.edi` after an SDS upload.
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
              No generated 837P files logged yet. Download a batch from Claim Audit or the SDS claims
              page to start the log.
            </p>
          ) : null}
          {runs.length ? (
            <div className="overflow-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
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
                  {runs.map((run) => (
                    <FragmentRow
                      key={run.id}
                      run={run}
                      expanded={expandedId === run.id}
                      downloading={downloadingId === run.id}
                      onToggle={() => setExpandedId((current) => (current === run.id ? '' : run.id))}
                      onDownload={() => void downloadRun(run)}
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
  run,
  expanded,
  downloading,
  onToggle,
  onDownload,
}: {
  run: KaiserSdsEdiFileLogEntry;
  expanded: boolean;
  downloading: boolean;
  onToggle: () => void;
  onDownload: () => void;
}) {
  return (
    <>
      <tr className="border-t">
        <td className="px-3 py-2 whitespace-nowrap">{formatWhen(run.createdAtIso)}</td>
        <td className="px-3 py-2">
          {SOURCE_LABEL[run.source] || 'Kaiser SDS'}
          <div className="text-xs text-muted-foreground">{ACTION_LABEL[run.action] || run.action || 'Download'}</div>
        </td>
        <td className="px-3 py-2">
          <button type="button" className="text-left font-mono text-xs underline-offset-2 hover:underline" onClick={onToggle}>
            {run.fileName || 'unnamed.edi'}
          </button>
        </td>
        <td className="px-3 py-2">{run.claimCount}</td>
        <td className="px-3 py-2 font-mono text-xs">{run.isaControl || '—'}</td>
        <td className="px-3 py-2">{run.createdByName || run.createdByEmail || '—'}</td>
        <td className="px-3 py-2 text-right">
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
        </td>
      </tr>
      {expanded ? (
        <tr className="border-t bg-muted/20">
          <td colSpan={7} className="px-3 py-2 text-xs text-muted-foreground">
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
