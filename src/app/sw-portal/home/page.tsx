'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth, useFirestore } from '@/firebase';
import { useSocialWorker } from '@/hooks/use-social-worker';
import { fetchSwAlftAssignmentDocs } from '@/lib/sw-alft-assignments';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { CheckCircle2, ClipboardCheck, Loader2, Receipt, RefreshCw } from 'lucide-react';

// ── Helpers ────────────────────────────────────────────────────────────────────

const todayLocalKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const greetingWord = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

const formatDate = (iso: string) =>
  new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

const parseAssignmentTimestamp = (raw: unknown): string | null => {
  if (!raw) return null;
  try {
    if (typeof (raw as { toDate?: () => Date }).toDate === 'function') {
      return (raw as { toDate: () => Date }).toDate().toISOString();
    }
    const text = String(raw).trim();
    if (!text) return null;
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  } catch {
    return null;
  }
};

const formatShortDate = (iso: string | null | undefined) => {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

type AlftAssignmentRow = {
  id: string;
  memberName: string;
  memberMrn?: string;
  location?: string;
  status: string;
  workflowStatus?: string;
  needsSwRevision?: boolean;
  returnedToSwReason?: string;
  submittedAtIso?: string | null;
};

const isReturnedForRevision = (status: string, workflowStatus?: string) => {
  const hay = `${status || ''} ${workflowStatus || ''}`.trim().toLowerCase();
  return (
    hay.includes('returned_to_sw') ||
    hay.includes('rejected_returned') ||
    hay.includes('waiting_sw_revision')
  );
};

const isSubmittedAssignment = (status: string, workflowStatus?: string) => {
  if (isReturnedForRevision(status, workflowStatus)) return false;
  const normalized = String(status || '').trim().toLowerCase();
  const hay = `${normalized} ${String(workflowStatus || '').trim().toLowerCase()}`;
  return (
    normalized === 'submitted' ||
    normalized === 'completed' ||
    normalized.includes('awaiting_manager') ||
    normalized.includes('manager_review') ||
    hay.includes('pending_staff') ||
    hay.includes('pending_rn') ||
    hay.includes('returned_to_staff') ||
    hay.includes('returned_to_rn') ||
    hay.includes('awaiting_rn') ||
    hay.includes('awaiting_kaiser')
  );
};

// ── Main page ──────────────────────────────────────────────────────────────────

export default function SWHomePage() {
  const auth = useAuth();
  const firestore = useFirestore();
  const { user, socialWorkerData, isSocialWorker, isLoading: swLoading } = useSocialWorker();

  const swEmail = useMemo(
    () => String((user as any)?.email || auth?.currentUser?.email || '').trim().toLowerCase(),
    [auth?.currentUser?.email, user]
  );
  const swName = useMemo(
    () => String((user as any)?.displayName || (user as any)?.email || 'Social Worker').split('@')[0].trim(),
    [user]
  );

  const today = useMemo(() => todayLocalKey(), []);

  const [alftAssignments, setAlftAssignments] = useState<AlftAssignmentRow[]>([]);
  const [alftLoading, setAlftLoading] = useState(false);

  const loadAlftAssignments = useCallback(async () => {
    if (!firestore || !isSocialWorker || !swEmail) return;
    setAlftLoading(true);
    try {
      const swId = String((socialWorkerData as any)?.sw_id || (socialWorkerData as any)?.SW_ID || '')
        .trim()
        .toLowerCase();
      const docs = await fetchSwAlftAssignmentDocs({
        firestore,
        swEmail,
        swUid: String((user as any)?.uid || '').trim(),
        swId,
      });
      const byId = new Map<string, AlftAssignmentRow>();
      docs.forEach((d) => {
        const row = d.data() as any;
        const status = String(row?.status || 'assigned').trim().toLowerCase();
        const workflowStatus = String(row?.workflowStatus || row?.workflowStage || '').trim();
        if (status === 'completed' && !isReturnedForRevision(status, workflowStatus)) return;
        const id = String(row?.memberId || d.id || '').trim();
        if (!id) return;
        byId.set(id, {
          id,
          memberName: String(row?.memberName || 'Member').trim(),
          memberMrn: String(row?.memberMrn || '').trim() || undefined,
          location:
            String(row?.ispCurrentLocation || row?.ispFacilityName || row?.prefillVerification?.resolvedFields?.p2_facility_name || '').trim() ||
            undefined,
          status,
          workflowStatus,
          needsSwRevision: Boolean(row?.needsSwRevision) || isReturnedForRevision(status, workflowStatus),
          returnedToSwReason: String(row?.returnedToSwReason || '').trim() || undefined,
          submittedAtIso:
            parseAssignmentTimestamp(row?.submittedAt) ||
            parseAssignmentTimestamp(row?.workflowStepsAt?.swSubmittedAt) ||
            parseAssignmentTimestamp(row?.workflowStepsAt?.swSubmittedSignedAt),
        });
      });
      const rows = Array.from(byId.values()).sort((a, b) => {
        const aSubmitted = isSubmittedAssignment(a.status, a.workflowStatus) ? 1 : 0;
        const bSubmitted = isSubmittedAssignment(b.status, b.workflowStatus) ? 1 : 0;
        if (aSubmitted !== bSubmitted) return aSubmitted - bSubmitted;
        return a.memberName.localeCompare(b.memberName);
      });
      setAlftAssignments(rows);
    } catch {
      setAlftAssignments([]);
    } finally {
      setAlftLoading(false);
    }
  }, [firestore, isSocialWorker, socialWorkerData, swEmail, user]);

  useEffect(() => {
    if (swLoading || !isSocialWorker) return;
    void loadAlftAssignments();
  }, [isSocialWorker, loadAlftAssignments, swLoading]);

  const alftPending = useMemo(
    () => alftAssignments.filter((row) => !isSubmittedAssignment(row.status, row.workflowStatus)),
    [alftAssignments]
  );
  const alftSubmitted = useMemo(
    () => alftAssignments.filter((row) => isSubmittedAssignment(row.status, row.workflowStatus)),
    [alftAssignments]
  );

  if (swLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isSocialWorker) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertDescription>You must be logged in as a Social Worker to view this page.</AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pb-32 pt-6">
      {/* ── Header ── */}
      <div className="mb-6 rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Social Worker Portal</p>
            <h1 className="mt-1 text-2xl font-semibold leading-tight text-foreground">
              {greetingWord()}, {swName}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">{formatDate(today)}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadAlftAssignments()}
            disabled={alftLoading}
            className="mt-0.5 shrink-0"
          >
            {alftLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span className="ml-1.5 hidden sm:inline">Refresh</span>
          </Button>
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Pending assessments</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{alftLoading ? '…' : alftPending.length}</div>
        </div>
        <div className="rounded-xl border bg-emerald-50 p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-emerald-700">Submitted</div>
          <div className="mt-1 text-2xl font-bold text-emerald-900">{alftLoading ? '…' : alftSubmitted.length}</div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total active</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{alftLoading ? '…' : alftAssignments.length}</div>
        </div>
      </div>

      <div className="mb-6 rounded-2xl border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-base font-semibold">
              <ClipboardCheck className="h-5 w-5 text-blue-600" />
              ISP / ALFT assessments
            </div>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Complete Kaiser ISP / ALFT assessments (initial and every six months) for assigned members. Submitted
              forms move to staff review automatically.
            </p>
          </div>
          <Button asChild size="sm" className="h-9 shrink-0">
            <Link href="/sw-portal/alft-upload">Open ALFT queue</Link>
          </Button>
        </div>

        {alftLoading ? (
          <div className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading your assignments…
          </div>
        ) : alftAssignments.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed bg-slate-50 px-4 py-6 text-sm text-muted-foreground">
            No ALFT assessments are assigned to you right now. Check back after your ALFT manager assigns members.
          </div>
        ) : (
          <div className="mt-5 space-y-2">
            {alftAssignments.map((row) => {
              const needsRevision =
                Boolean(row.needsSwRevision) || isReturnedForRevision(row.status, row.workflowStatus);
              const submitted = isSubmittedAssignment(row.status, row.workflowStatus);
              const submittedLabel = formatShortDate(row.submittedAtIso);
              return (
                <div
                  key={row.id}
                  className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${
                    submitted
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : needsRevision
                        ? 'border-amber-300 bg-amber-50/70'
                        : 'bg-white'
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                      submitted
                        ? 'bg-emerald-100 text-emerald-800'
                        : needsRevision
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-blue-100 text-blue-800'
                    }`}
                  >
                    {row.memberName.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{row.memberName}</span>
                      {submitted ? (
                        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                          Submitted{submittedLabel ? ` · ${submittedLabel}` : ''}
                        </Badge>
                      ) : needsRevision ? (
                        <Badge className="bg-amber-600 text-white hover:bg-amber-600">
                          Needs revision
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="border-amber-300 text-amber-800">
                          Ready to complete
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {needsRevision && row.returnedToSwReason
                        ? `Staff notes: ${row.returnedToSwReason}`
                        : [row.memberMrn ? `MRN ${row.memberMrn}` : null, row.location].filter(Boolean).join(' · ') ||
                          (submitted ? 'Sent to staff for review' : 'Assessment not yet submitted')}
                    </p>
                  </div>
                  {!submitted ? (
                    <Button asChild size="sm" variant="outline" className="shrink-0">
                      <Link href="/sw-portal/alft-upload">{needsRevision ? 'Revise' : 'Start'}</Link>
                    </Button>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      Done
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="mb-6 rounded-xl border bg-gradient-to-r from-slate-50 to-blue-50 p-5 text-sm text-slate-700">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="flex items-center gap-2 font-medium text-slate-900">
              <Receipt className="h-4 w-4" />
              Invoices
            </p>
            <p className="mt-1 text-muted-foreground">
              Invoice each ISP visit after you submit it, and track payment progress under My Invoices. Use the{' '}
              <span className="font-medium">ISP Tools</span> menu in the header for assessments and uploaded guides.
            </p>
          </div>
          <Button asChild size="sm" variant="outline" className="shrink-0">
            <Link href="/sw-portal/invoices">My Invoices</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
