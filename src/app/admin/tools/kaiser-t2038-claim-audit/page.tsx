'use client';

import { Suspense, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/firebase';
import { useAdmin } from '@/hooks/use-admin';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { isClaimableStaffOverride, isNoWorkJustification, isUnpushedClaimableMonth, T2038_CLAIM_AUDIT_RATE_USD } from '@/lib/kaiser-t2038-claim-audit';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Loader2,
  MessageSquare,
  RefreshCw,
} from 'lucide-react';
import { KaiserSdsCms1500Sample } from '@/components/admin/KaiserSdsCms1500Sample';
import { KaiserSdsEdiFileLogCard } from '@/components/admin/KaiserSdsEdiFileLogCard';
import { MemberNotesModal } from '@/app/admin/kaiser-tracker/components/MemberNotesModal';
import { KaiserMrnMcoMismatchCard } from './KaiserMrnMcoMismatchCard';
import { ClaimableClaimSubmitModal } from './ClaimableClaimSubmitModal';
import { dateOfServiceForClaimMonth } from '@/lib/kaiser-t2038-connections-claim-submit';

import { normalizeStatus, formatUsd, clean, downloadBlobFile, lastClaimDateFor, STATUS_BLUE, statusLine, windowBadge, calaimStatusBadge, kaiserStatusBadge, EMPTY_NOTES_MODAL, type CoverageFilter, type AuthFilter, type StatusFilter } from './claim-audit-helpers';
import { useClaimAuditState } from './use-claim-audit-state';
import { useClaimAuditData } from './use-claim-audit-data';
import { useClaimAuditView } from './use-claim-audit-view';
import { useClaimAuditSubmit } from './use-claim-audit-submit';
import { useClaimAuditSds } from './use-claim-audit-sds';

export default function KaiserT2038ClaimAuditPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading Claim Audit / SDS…
        </div>
      }
    >
      <KaiserT2038ClaimAuditPageInner />
    </Suspense>
  );
}

function KaiserT2038ClaimAuditPageInner() {
  const auth = useAuth();
  const getClaimSubmitIdToken = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) throw new Error('Not signed in');
    return user.getIdToken();
  }, [auth]);
  const { isAdmin, isLoading: isAdminLoading } = useAdmin();
  const { toast } = useToast();
  const searchParams = useSearchParams() ?? new URLSearchParams();
  const sdsFocusOpenedRef = useRef(false);
  const pageState = useClaimAuditState();
  const {
    rows,
    summary,
    fetchedAt,
    snapshotAt,
    firestoreStoredAt,
    lastCaspioRefreshAt,
    runMode,
    runId,
    hasSavedRun,
    refreshingMemberId,
    claimStats,
    memberStats,
    isLoading,
    loadingMode,
    error,
    query,
    setQuery,
    lastNameFilter,
    setLastNameFilter,
    mrnFilter,
    setMrnFilter,
    coverageFilter,
    setCoverageFilter,
    authFilter,
    setAuthFilter,
    statusFilter,
    setStatusFilter,
    expandedId,
    setExpandedId,
    summaryGapsOpen,
    setSummaryGapsOpen,
    summaryNoClaimsOpen,
    setSummaryNoClaimsOpen,
    summaryClaimableOpen,
    setSummaryClaimableOpen,
    summaryNoWorkOpen,
    setSummaryNoWorkOpen,
    summaryNextClaimOpen,
    setSummaryNextClaimOpen,
    summaryUnsubmittedOpen,
    setSummaryUnsubmittedOpen,
    summaryDuplicateMonthsOpen,
    setSummaryDuplicateMonthsOpen,
    summaryExAuthOpen,
    setSummaryExAuthOpen,
    savingKey,
    memberNotesModal,
    setMemberNotesModal,
    claimSubmitOpen,
    setClaimSubmitOpen,
    claimSubmitTargets,
    activityOpenId,
    activityByClient,
    activityLoadingId,
    pushedLog,
    pushedLogLoading,
    pushedLogOpen,
    selectedPushedLogIds,
    setSelectedPushedLogIds,
    isBuildingEdi,
    setIsBuildingEdi,
    unsubmittedSdsRows,
    unsubmittedSdsOpen,
    unsubmittedSdsLoading,
    selectedUnsubmittedPkIds,
    setSelectedUnsubmittedPkIds,
    sdsResubmitRows,
    selectedSdsResubmitPkIds,
    setSelectedSdsResubmitPkIds,
    isReopeningSds,
    isMarkingSdsSubmitted,
    lastSdsBatchPkIds,
    valueCardFocus,
    setValueCardFocus,
    cms1500Samples,
    cms1500SampleId,
    setCms1500SampleId,
    cms1500SampleLoading,
    cms1500SampleError,
    cms1500SampleOpen,
    setCms1500SampleOpen,
    ediFileLogRefresh,
    setEdiFileLogRefresh,
  } = pageState;
  const auditData = useClaimAuditData({ state: pageState, auth, isAdmin, isAdminLoading, toast });
  const {
    getAdminToken,
    toggleMemberActivity,
    load,
    refreshMemberClaims,
    loadCms1500Samples,
    openMemberNotes,
    syncMemberNotes,
  } = auditData;
  const auditView = useClaimAuditView({ state: pageState });
  const {
    formatStamp,
    statusOptions,
    filteredRows,
    cardSummary,
    valueSummary,
    focusMemberInList,
    selectAuditCard,
    queueSummary,
  } = auditView;
  const auditSubmit = useClaimAuditSubmit({ state: pageState, auditData: auditData, auditView: auditView, auth, toast });
  const {
    isMonthPushReadyNow,
    openClaimableSubmit,
    markMonthsPushed,
    pushedClaimTargets,
    loadPushedLog,
    downloadSelectedPushedClaimsEdi,
    togglePushedLogSelection,
  } = auditSubmit;
  const auditSds = useClaimAuditSds({ state: pageState, auditData: auditData, auditView: auditView, auth, isAdmin, isAdminLoading, toast, searchParams, sdsFocusOpenedRef });
  const {
    downloadCurrentFilterCsv,
    downloadUnsubmittedQueueCsv,
    loadUnsubmittedSdsBatch,
    openSdsSelectionForMember,
    downloadUnsubmittedSdsEdi,
    downloadSdsResubmitEdi,
    reopenSelectedSdsClaims,
    markSdsSubmittedForPkIds,
    markSelectedSdsSubmitted,
    saveMonthDisposition,
  } = auditSds;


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
        <AlertDescription>Sign in as an admin to audit Kaiser T2038 claim months.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kaiser T2038 Claim Audit / SDS</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Claim month audit plus SDS 837P batch download, CMS-1500 sample, and EDI file log (merged from the old
            Kaiser SDS Claims page). Kaiser members (<span className="font-medium">Authorized</span> or{' '}
            <span className="font-medium">H2022</span>, plus ended auths) vs{' '}
            <span className="font-medium">Kaiser-only</span>{' '}
            <code className="text-xs">CalAIM_Claim_Submit_T2038</code> rows (<code className="text-xs">MCP</code>).{' '}
            <span className="font-medium">Unsubmitted</span> = blank <code className="text-xs">Claim_Status</code>{' '}
            (entered in Caspio, not sent to clearinghouse). SDS steps: select → download EDI → mark{' '}
            <code className="text-xs">Claim_Status</code> Claim Submitted,{' '}
            <code className="text-xs">Claim_Acceptance</code> Pending, and today&apos;s{' '}
            <code className="text-xs">Claim_Submit_Date_To_MCP</code>.{' '}
            <span className="font-medium">No claims yet</span> = no clearinghouse-submitted rows on the member (prior
            auths count). Gap months start at the first claim on/after the current auth start through auth end / today;
            gaps from <span className="font-medium">2025</span> or <span className="font-medium">older than 3 months</span>{' '}
            are ignored.
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
            <p>
              <span className="font-medium text-foreground/80">Last Firestore stored:</span>{' '}
              {formatStamp(firestoreStoredAt || snapshotAt || fetchedAt)}
              {runMode === 'saved' ? ' · loaded from snapshot' : null}
              {runMode && runMode !== 'saved' ? ` · last run ${runMode}` : null}
              {runId ? ` · ${runId.slice(0, 8)}…` : ''}
            </p>
            <p>
              <span className="font-medium text-foreground/80">Last Caspio refresh:</span>{' '}
              {formatStamp(lastCaspioRefreshAt)}
              {claimStats.total
                ? ` · ${claimStats.total} claims · ${claimStats.clients} Client_ID2 keys`
                : ''}
              {claimStats.newClaims ? ` · +${claimStats.newClaims} new` : ''}
              {claimStats.targeted ? ` · targeted ${claimStats.targeted}` : ''}
              {memberStats ? ` · members cursor ${memberStats.cursor ?? 'n/a'} / cache ${memberStats.cache}` : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void load('saved')} disabled={isLoading || isAdminLoading || !isAdmin}>
            {isLoading && loadingMode === 'saved' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Database className="mr-2 h-4 w-4" />
            )}
            Load saved
          </Button>
          <Button
            onClick={() => void load('incremental')}
            disabled={isLoading || isAdminLoading || !isAdmin}
          >
            {isLoading && loadingMode === 'incremental' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Refresh from Caspio
          </Button>
          <Button variant="secondary" onClick={() => void load('full')} disabled={isLoading || isAdminLoading || !isAdmin}>
            {isLoading && loadingMode === 'full' ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Full rebuild
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load audit</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {!hasSavedRun && !isLoading && !error ? (
        <Alert>
          <AlertTitle>No saved audit yet</AlertTitle>
          <AlertDescription>
            Run <span className="font-medium">Full rebuild</span> or{' '}
            <span className="font-medium">Refresh from Caspio</span> once to store the audit in Firestore. After that,
            the page loads the saved snapshot on open; use global refresh or per-member{' '}
            <span className="font-medium">Refresh claims</span> as you submit claims in Caspio.
          </AlertDescription>
        </Alert>
      ) : null}

      <KaiserMrnMcoMismatchCard enabled={!isAdminLoading && isAdmin} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-muted/40 ${
            coverageFilter === 'all' ? 'ring-2 ring-slate-400' : ''
          }`}
          onClick={() => selectAuditCard({ coverage: 'all', scrollTo: 'members' })}
        >
          <div className="p-4 pb-2">
            <div className="text-sm text-muted-foreground">Kaiser members in scope</div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.total ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            Open auth {cardSummary?.openAuth ?? 0} · Ended {cardSummary?.authEnded ?? 0}
            {summary && cardSummary && cardSummary.total !== summary.total
              ? ` · ${summary.total} total before CalAIM_Status / auth filters`
              : ''}
            <span className="mt-1 block text-[11px]">Click to show all members</span>
          </div>
        </button>
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-amber-50/60 ${
            cardSummary?.incomplete ? 'border-amber-400' : ''
          } ${coverageFilter === 'incomplete' ? 'ring-2 ring-amber-400' : ''}`}
          onClick={() =>
            selectAuditCard({ coverage: 'incomplete', openQueue: 'gaps', scrollTo: 'members' })
          }
        >
          <div className="p-4 pb-2">
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Incomplete claims
            </div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.incomplete ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            {cardSummary?.openMissingMonths ?? 0} gap month
            {cardSummary?.openMissingMonths === 1 ? '' : 's'} after first claim ·{' '}
            {cardSummary?.noClaimsYet ?? 0} with no claims yet
            <span className="mt-1 block text-[11px]">Click to filter member list</span>
          </div>
        </button>
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-sky-50/60 ${
            cardSummary?.noClaimsYet ? 'border-sky-300' : ''
          } ${coverageFilter === 'no_claims_yet' ? 'ring-2 ring-sky-400' : ''}`}
          onClick={() =>
            selectAuditCard({
              coverage: 'no_claims_yet',
              openQueue: 'noClaims',
              scrollTo: 'queues',
            })
          }
        >
          <div className="p-4 pb-2">
            <div className="text-sm text-muted-foreground">No claims yet</div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.noClaimsYet ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            Auth on file, zero clearinghouse-submitted rows — blank Claim_Status Caspio rows can still SDS
            <span className="mt-1 block text-[11px]">Click to filter · use SDS prepare in queue</span>
          </div>
        </button>
        <button
          type="button"
          className={`rounded-lg border bg-card text-left shadow-sm transition hover:bg-muted/40 ${
            coverageFilter === 'complete' ? 'ring-2 ring-emerald-400' : ''
          }`}
          onClick={() => selectAuditCard({ coverage: 'complete', scrollTo: 'members' })}
        >
          <div className="p-4 pb-2">
            <div className="text-sm text-muted-foreground">Claims complete</div>
            <div className="text-2xl font-semibold tracking-tight">{cardSummary?.complete ?? '—'}</div>
          </div>
          <div className="px-4 pb-4 text-xs text-muted-foreground">
            Every month claimed or no-work · claimable months stay in the member table
            <span className="mt-1 block text-[11px]">Click to filter member list</span>
          </div>
        </button>
      </div>

      {hasSavedRun ? (
        <Card className="border-violet-200/80">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Value at ${T2038_CLAIM_AUDIT_RATE_USD}/claim</CardTitle>
            <CardDescription>
              Pick a filter card for that work queue. SDS (Inputted) and Caspio push (Ready to push)
              are separate so they are not mixed.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                className={`rounded border border-amber-200 bg-amber-50/40 px-3 py-2 text-left transition hover:bg-amber-100/60 ${
                  valueCardFocus === 'unsubmitted' ? 'ring-2 ring-amber-400' : ''
                }`}
                onClick={() => {
                  setValueCardFocus('unsubmitted');
                  selectAuditCard({
                    coverage: 'unsubmitted',
                    status: 'Authorized',
                    openQueue: 'unsubmitted',
                    scrollTo: 'queues',
                  });
                  void loadUnsubmittedSdsBatch();
                }}
              >
                <div className="text-xs font-medium text-amber-950">
                  Inputted · no Claim_Status
                </div>
                <div className="text-2xl font-semibold tabular-nums">
                  {valueSummary.unsubmittedClaims ?? 0}{' '}
                  <span className="text-base font-medium text-amber-800/80">rows</span>
                </div>
                <div className="text-sm font-medium text-amber-900">
                  {formatUsd(valueSummary.unsubmittedAmountUsd)} · {valueSummary.unsubmittedMemberCount ?? 0}{' '}
                  member{(valueSummary.unsubmittedMemberCount ?? 0) === 1 ? '' : 's'}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  SDS only: select → download EDI → mark Submitted / Pending / today
                </p>
              </button>
              <button
                type="button"
                className={`rounded border border-blue-200 bg-blue-50/50 px-3 py-2 text-left transition hover:bg-blue-100/70 ${
                  valueCardFocus === 'ready_push' ? 'ring-2 ring-blue-400' : ''
                }`}
                disabled={queueSummary.readyToPushMembers.length === 0}
                onClick={() => {
                  setValueCardFocus('ready_push');
                  selectAuditCard({
                    coverage: 'claimable',
                    status: 'Authorized',
                    openQueue: 'claimable',
                    scrollTo: 'queues',
                  });
                  openClaimableSubmit(queueSummary.readyToPushMembers);
                }}
              >
                <div className="text-xs font-medium text-blue-950">Ready to push to Caspio</div>
                <div className="text-2xl font-semibold tabular-nums text-blue-950">
                  {queueSummary.readyToPushMonthTotal}{' '}
                  <span className="text-base font-medium text-blue-800/80">months</span>
                </div>
                <div className="text-sm font-medium text-blue-900">
                  {queueSummary.readyToPushMembers.length} member
                  {queueSummary.readyToPushMembers.length === 1 ? '' : 's'}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Insert new blank Claim_Status rows (not SDS). Then use Inputted for EDI.
                </p>
              </button>
              <button
                type="button"
                className={`rounded border border-emerald-200 bg-emerald-50/40 px-3 py-2 text-left transition hover:bg-emerald-100/60 ${
                  valueCardFocus === 'claimable' ? 'ring-2 ring-emerald-400' : ''
                }`}
                onClick={() => {
                  setValueCardFocus('claimable');
                  selectAuditCard({
                    coverage: 'claimable',
                    status: 'Authorized',
                    openQueue: 'claimable',
                    scrollTo: 'members',
                  });
                }}
              >
                <div className="text-xs font-medium text-emerald-950">Claimable · notes on file</div>
                <div className="text-2xl font-semibold tabular-nums">{valueSummary.claimableMonths}</div>
                <div className="text-sm font-medium text-emerald-900">
                  {formatUsd(valueSummary.claimableAmountUsd)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Notes that month · includes Authorization Ended for past-window back-claims
                </p>
              </button>
              <button
                type="button"
                className={`rounded border border-sky-200 bg-sky-50/40 px-3 py-2 text-left transition hover:bg-sky-100/60 ${
                  valueCardFocus === 'no_work' ? 'ring-2 ring-sky-400' : ''
                }`}
                onClick={() => {
                  setValueCardFocus('no_work');
                  selectAuditCard({
                    coverage: 'no_work',
                    status: 'Authorized',
                    openQueue: 'noWork',
                    scrollTo: 'members',
                  });
                }}
              >
                <div className="text-xs font-medium text-sky-950">Not claimable · no work</div>
                <div className="text-2xl font-semibold tabular-nums">{valueSummary.noWorkMonths}</div>
                <div className="text-sm font-medium text-sky-900">
                  {formatUsd(valueSummary.noWorkAmountUsd)}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  No notes that month · click for members &amp; why
                </p>
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pushedLogLoading}
                onClick={() => void loadPushedLog()}
              >
                {pushedLogLoading ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Tool-pushed log
                {pushedClaimTargets.length ? ` (${pushedClaimTargets.length})` : ''}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-rose-300 bg-rose-50 text-rose-950 hover:bg-rose-100"
                disabled={unsubmittedSdsLoading}
                onClick={() => void loadUnsubmittedSdsBatch({ selectAll: false })}
              >
                SDS resubmit
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div id="claim-audit-sds" className="scroll-mt-20 space-y-6">
      <KaiserSdsEdiFileLogCard
        getToken={getAdminToken}
        refreshToken={ediFileLogRefresh}
        markingSdsSubmitted={isMarkingSdsSubmitted}
        onMarkSdsSubmitted={(pkIds, opts) =>
          markSdsSubmittedForPkIds(pkIds, {
            fileLogId: opts?.fileLogId,
            override: opts?.override,
          })
        }
      />

      {hasSavedRun ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <button
              type="button"
              className="flex flex-1 items-start justify-between gap-3 text-left"
              onClick={() => setCms1500SampleOpen((open) => !open)}
              aria-expanded={cms1500SampleOpen}
            >
              <div>
                <CardTitle>Sample CMS-1500 claim</CardTitle>
                <CardDescription>
                  Collapsed by default. Expand to preview blank Claim_Status claims and confirm the
                  filled CMS-1500 matches the SDS 837P file before upload.
                </CardDescription>
              </div>
              {cms1500SampleOpen ? (
                <ChevronDown className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
              )}
            </button>
            {cms1500SampleOpen ? (
              <div className="flex flex-wrap items-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cms1500SampleLoading}
                  onClick={() => void loadCms1500Samples()}
                >
                  {cms1500SampleLoading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  Refresh sample
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={cms1500Samples.findIndex((row) => row.id === cms1500SampleId) <= 0}
                  onClick={() => {
                    const index = cms1500Samples.findIndex((row) => row.id === cms1500SampleId);
                    const prev = cms1500Samples[index - 1];
                    if (prev) setCms1500SampleId(prev.id);
                  }}
                >
                  <ChevronLeft className="mr-1 h-4 w-4" />
                  Previous
                </Button>
                <label className="min-w-[16rem] space-y-1 text-sm">
                  <span className="text-xs text-muted-foreground">Claim to preview</span>
                  <select
                    className="block h-9 w-full rounded-md border bg-white px-2 text-sm"
                    value={cms1500SampleId}
                    disabled={!cms1500Samples.length}
                    onChange={(event) => setCms1500SampleId(event.target.value)}
                  >
                    {cms1500Samples.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.memberName || row.clientId2} · DOS {row.dateOfService || '—'} · PK{' '}
                        {row.caspioClaimPkId}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    cms1500Samples.findIndex((row) => row.id === cms1500SampleId) < 0 ||
                    cms1500Samples.findIndex((row) => row.id === cms1500SampleId) >=
                      cms1500Samples.length - 1
                  }
                  onClick={() => {
                    const index = cms1500Samples.findIndex((row) => row.id === cms1500SampleId);
                    const next = cms1500Samples[index + 1];
                    if (next) setCms1500SampleId(next.id);
                  }}
                >
                  Next
                  <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            ) : null}
          </CardHeader>
          {cms1500SampleOpen ? (
            <CardContent className="space-y-3">
              {cms1500SampleLoading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading sample claim…
                </p>
              ) : cms1500SampleError ? (
                <p className="text-sm text-rose-700">{cms1500SampleError}</p>
              ) : cms1500Samples.length ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    Showing{' '}
                    {Math.max(1, cms1500Samples.findIndex((row) => row.id === cms1500SampleId) + 1)} of{' '}
                    {cms1500Samples.length} inputted claim{cms1500Samples.length === 1 ? '' : 's'}.
                  </p>
                  {cms1500Samples.find((row) => row.id === cms1500SampleId)?.sample ? (
                    <KaiserSdsCms1500Sample
                      sample={cms1500Samples.find((row) => row.id === cms1500SampleId)!.sample}
                    />
                  ) : null}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No blank Claim_Status claims ready for SDS right now. Push a claimable month or open
                  Already inputted → SDS batch, then refresh this sample.
                </p>
              )}
            </CardContent>
          ) : null}
        </Card>
      ) : null}
      </div>

      {pushedLogOpen ? (
        <Card className="border-emerald-200/80">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Tool-pushed claims log → SDS batch</CardTitle>
            <CardDescription>
              Claims this tool inserted into Caspio. Select rows for an 837P. Already-inputted blank
              Claim_Status rows use <span className="font-medium">Already inputted → SDS batch</span>{' '}
              instead — do not re-insert.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!pushedLog.length}
                onClick={() => setSelectedPushedLogIds(new Set(pushedLog.map((entry) => entry.id)))}
              >
                Select all ({pushedLog.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={selectedPushedLogIds.size === 0}
                onClick={() => setSelectedPushedLogIds(new Set())}
              >
                Clear selection
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={isBuildingEdi || (selectedPushedLogIds.size === 0 && pushedClaimTargets.length === 0)}
                onClick={() => void downloadSelectedPushedClaimsEdi()}
              >
                {isBuildingEdi ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                SDS EDI for selected ({selectedPushedLogIds.size || 'all in view'})
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => void loadPushedLog()}>
                Refresh log
              </Button>
            </div>
            <div className="max-h-72 overflow-auto rounded border bg-white">
              {pushedLogLoading ? (
                <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading pushed claims…
                </div>
              ) : pushedLog.length === 0 ? (
                <p className="px-3 py-6 text-sm text-muted-foreground">
                  No pushed claims logged yet. Push a claimable month to Caspio first.
                </p>
              ) : (
                <ul className="divide-y text-xs">
                  {pushedLog.map((entry) => {
                    const selected = selectedPushedLogIds.has(entry.id);
                    return (
                      <li key={entry.id} className="flex items-start gap-2 px-3 py-2">
                        <Checkbox
                          checked={selected}
                          onCheckedChange={(value) =>
                            togglePushedLogSelection(entry.id, value === true)
                          }
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-900">
                            {entry.memberName || entry.clientId2} · {entry.monthLabel || entry.monthKey}
                            {entry.wasRepushOverride ? (
                              <Badge variant="outline" className="ml-1.5 border-amber-300 bg-amber-50 text-amber-950">
                                override
                              </Badge>
                            ) : null}
                            {entry.shortGapAuthEndException ? (
                              <Badge variant="outline" className="ml-1.5 border-sky-300 bg-sky-50 text-sky-950">
                                auth-end short gap
                              </Badge>
                            ) : null}
                          </div>
                          <div className="text-muted-foreground">
                            {[
                              entry.clientId2,
                              entry.caspioDateOfService ? `DOS ${entry.caspioDateOfService}` : '',
                              entry.caspioClaimPkId ? `PK ${entry.caspioClaimPkId}` : '',
                              entry.caspioPushedAt
                                ? new Date(entry.caspioPushedAt).toLocaleString()
                                : '',
                              entry.actorName || entry.actorEmail || '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                          {entry.repushOverrideReason ? (
                            <div className="text-amber-900">Override: {entry.repushOverrideReason}</div>
                          ) : null}
                          {entry.shortGapAuthEndReason ? (
                            <div className="text-sky-900">{entry.shortGapAuthEndReason}</div>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {hasSavedRun ? (
        <Card id="kaiser-t2038-gap-queues" className="border-amber-200/80">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Gap months &amp; no claims yet</CardTitle>
            <CardDescription>
              For current filters
              {statusFilter !== 'all' ? ` · CalAIM_Status ${statusFilter}` : ''}
              {authFilter !== 'all' ? ` · auth ${authFilter}` : ''} · {queueSummary.scopedCount} members ·{' '}
              {queueSummary.totalOpenGapMonths} open gap month
              {queueSummary.totalOpenGapMonths === 1 ? '' : 's'} · {queueSummary.noClaimsMembers.length} no
              claims yet · {queueSummary.claimableMembers.length} awaiting Claim_Status ·{' '}
              {queueSummary.readyToPushMembers.length} ready to push ·{' '}
              {queueSummary.noWorkMembers.length} not claimable
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {queueSummary.gapMonthsByMonth.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pb-1">
                {queueSummary.gapMonthsByMonth.map((month) => (
                  <Badge
                    key={month.key}
                    variant="outline"
                    className="bg-amber-50 text-amber-950 border-amber-300 font-normal"
                  >
                    {month.label}
                    <span className="ml-1 text-amber-800/80">· {month.count}</span>
                  </Badge>
                ))}
              </div>
            ) : null}

            <div className="rounded border">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-amber-50/70"
                onClick={() => setSummaryGapsOpen((open) => !open)}
              >
                {summaryGapsOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="font-medium text-amber-950">Gap members</span>
                <Badge variant="outline" className="bg-amber-50 text-amber-950 border-amber-300">
                  {queueSummary.gapMembers.length}
                </Badge>
                <span className="truncate text-xs text-muted-foreground">
                  {queueSummary.totalOpenGapMonths} open gap month
                  {queueSummary.totalOpenGapMonths === 1 ? '' : 's'}
                </span>
              </button>
              {summaryGapsOpen ? (
                <div className="max-h-56 space-y-0.5 overflow-y-auto border-t bg-white px-2 py-1.5 text-xs">
                  {queueSummary.gapMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">No gap members in this filter set.</p>
                  ) : (
                    queueSummary.gapMembers.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-amber-50"
                        onClick={() =>
                          focusMemberInList({
                            id: member.id,
                            clientId2: member.clientId2,
                            name: member.name,
                            coverage: 'gaps_only',
                          })
                        }
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 text-muted-foreground sm:inline">
                          Auth {member.authorizationStart || '—'} → {member.authorizationEnd || '—'}
                        </span>
                        <span className="hidden shrink-0 text-muted-foreground md:inline">
                          First {member.firstClaimDate || '—'}
                        </span>
                        <span className="hidden shrink-0 text-muted-foreground lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-muted-foreground">
                          {member.months.map((month) => month.label).join(', ') || `${member.openGaps} gaps`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-emerald-200">
              <div className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:opacity-90"
                  onClick={() => setSummaryClaimableOpen((open) => !open)}
                >
                  {summaryClaimableOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-emerald-950">
                    Claimable for preview · pushed, blank Claim_Status
                  </span>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-950 border-emerald-300">
                    {queueSummary.claimableMembers.length}
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    {queueSummary.claimableMonthTotal} month
                    {queueSummary.claimableMonthTotal === 1 ? '' : 's'} · leaves when Claim_Status is set
                  </span>
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="h-7 shrink-0"
                  disabled={queueSummary.claimableMembers.length === 0}
                  onClick={() => openClaimableSubmit(queueSummary.claimableMembers, { previewPushed: true })}
                >
                  Preview pushed…
                </Button>
              </div>
              {summaryClaimableOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-emerald-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.claimableMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No Caspio-pushed claims with blank Claim_Status in this filter. They leave this list when
                      Claim_Status is set in Caspio.
                    </p>
                  ) : (
                    queueSummary.claimableMembers.map((member) => (
                      <div
                        key={`claimable-${member.id}`}
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 hover:bg-emerald-100/70"
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left"
                          onClick={() => openSdsSelectionForMember(member)}
                          title="Open SDS checkmark selection for this member’s blank Claim_Status rows"
                        >
                          <span className="min-w-0 truncate font-medium">{member.name}</span>
                          <span className="hidden shrink-0 lg:inline">
                            {statusLine(member.calaimStatus, member.kaiserStatus)}
                          </span>
                          <span className="text-emerald-900">{member.why}</span>
                          <span className="ml-auto min-w-0 truncate text-emerald-950">
                            {member.months.map((month) => month.label).join(', ')}
                          </span>
                        </button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-6 shrink-0 px-2 text-[11px]"
                          onClick={() => openClaimableSubmit([member], { previewPushed: true })}
                        >
                          Preview
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-sky-200">
              <div className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:opacity-90"
                  onClick={() => setSummaryNextClaimOpen((open) => !open)}
                >
                  {summaryNextClaimOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-sky-950">Next claim due · next open month</span>
                  <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                    {queueSummary.nextClaimDueMembers.length}
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    Past claimables done · show last Date_of_Service · push next month
                  </span>
                </button>
              </div>
              {summaryNextClaimOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-sky-50/40 px-2 py-1.5 text-xs">
                  {queueSummary.nextClaimDueMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No members ready for a future claim yet (need past gaps/claimables cleared and an open
                      next calendar month).
                    </p>
                  ) : (
                    queueSummary.nextClaimDueMembers.map((member) => (
                      <div
                        key={`nextdue-${member.id}`}
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 hover:bg-sky-100/70"
                      >
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left"
                          onClick={() =>
                            focusMemberInList({
                              id: member.id,
                              clientId2: member.clientId2,
                              name: member.name,
                              coverage: 'next_claim_due',
                            })
                          }
                        >
                          <span className="min-w-0 truncate font-medium">{member.name}</span>
                          <span className="shrink-0 text-sky-950">
                            Last DOS {member.lastClaimDate || '—'}
                            {member.daysSinceLastClaim != null
                              ? ` · ${member.daysSinceLastClaim}d ago`
                              : ''}
                          </span>
                          <span className="ml-auto min-w-0 truncate text-muted-foreground">
                            Eligible {member.nextClaimEligibleDate || '—'} · next{' '}
                            {member.nextClaimMonthKey || '—'}
                          </span>
                        </button>
                        {member.nextClaimMonthKey ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 shrink-0 px-2 text-[11px]"
                            onClick={() =>
                              openClaimableSubmit(undefined, {
                                single: {
                                  clientId2: member.clientId2,
                                  monthKey: member.nextClaimMonthKey,
                                  memberName: member.name,
                                },
                              })
                            }
                          >
                            Preview
                          </Button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-slate-300">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50"
                onClick={() => setSummaryNoWorkOpen((open) => !open)}
              >
                {summaryNoWorkOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="font-medium text-slate-900">Not claimable · no work</span>
                <Badge variant="outline" className="bg-slate-100 text-slate-900 border-slate-300">
                  {queueSummary.noWorkMembers.length}
                </Badge>
                <span className="truncate text-xs text-muted-foreground">
                  {queueSummary.noWorkMonthTotal} month
                  {queueSummary.noWorkMonthTotal === 1 ? '' : 's'} · no notes that month · click to view
                </span>
              </button>
              {summaryNoWorkOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-slate-50/50 px-2 py-1.5 text-xs">
                  {queueSummary.noWorkMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No not-claimable (no notes) months in this filter set.
                    </p>
                  ) : (
                    queueSummary.noWorkMembers.map((member) => (
                      <button
                        key={`nowork-${member.id}`}
                        type="button"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left hover:bg-slate-100"
                        onClick={() =>
                          focusMemberInList({
                            id: member.id,
                            clientId2: member.clientId2,
                            name: member.name,
                            coverage: 'no_work',
                          })
                        }
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="text-slate-700">{member.why}</span>
                        <span className="ml-auto min-w-0 truncate text-slate-900">
                          {member.months.map((month) => month.label).join(', ')}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-rose-200">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:bg-rose-50/70"
                  onClick={() => setSummaryDuplicateMonthsOpen((open) => !open)}
                >
                  {summaryDuplicateMonthsOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-rose-950">Duplicate month claims</span>
                  <Badge variant="outline" className="bg-rose-50 text-rose-950 border-rose-300">
                    {queueSummary.duplicateMonthMembers.length} members
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    2+ Caspio rows in the same calendar month · blocked from SDS / new push for that month
                  </span>
                </button>
              </div>
              {summaryDuplicateMonthsOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-rose-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.duplicateMonthMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No members currently have more than one claim in the same calendar month.
                    </p>
                  ) : (
                    queueSummary.duplicateMonthMembers.map((member) => (
                      <div
                        key={`dup-month-${member.id}`}
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left"
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-rose-950">
                          {member.duplicates
                            .map(
                              (dup) =>
                                `${dup.monthKey} ×${dup.count}${
                                  dup.statuses.length ? ` (${dup.statuses.join(', ')})` : ''
                                }`
                            )
                            .join(' · ')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>

            <div id="claim-audit-sds-batch" className="scroll-mt-20 rounded border border-amber-200">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:bg-amber-50/70"
                  onClick={() => setSummaryUnsubmittedOpen((open) => !open)}
                >
                  {summaryUnsubmittedOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-amber-950">Inputted in Caspio · no Claim_Status</span>
                  <Badge variant="outline" className="bg-amber-50 text-amber-950 border-amber-300">
                    {queueSummary.unsubmittedMembers.length} members
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    {queueSummary.unsubmittedClaimTotal} Caspio row
                    {queueSummary.unsubmittedClaimTotal === 1 ? '' : 's'} · blank Claim_Status · last 3
                    mo · DOS ≤ today · ≥30d (or auth-end short gap) · one per month · SDS only
                  </span>
                </button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0"
                  disabled={queueSummary.unsubmittedMembers.length === 0}
                  onClick={() => downloadUnsubmittedQueueCsv()}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 shrink-0"
                  disabled={unsubmittedSdsLoading}
                  onClick={() => void loadUnsubmittedSdsBatch()}
                >
                  {unsubmittedSdsLoading ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  SDS batch
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0"
                  disabled={unsubmittedSdsLoading}
                  onClick={() => void loadUnsubmittedSdsBatch({ selectAll: false })}
                >
                  SDS resubmit
                </Button>
              </div>
              {summaryUnsubmittedOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-amber-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.unsubmittedMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No blank Claim_Status rows claimable now (last 3 months, DOS ≤ today, ≥30 days
                      after last claimed DOS, one per month).
                    </p>
                  ) : (
                    queueSummary.unsubmittedMembers.map((member) => (
                      <button
                        key={`unsubmitted-${member.id}`}
                        type="button"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left hover:bg-amber-100/70"
                        onClick={() => openSdsSelectionForMember(member)}
                        title="Open SDS checkmark selection for this member"
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 lg:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-amber-950">
                          {member.unsubmittedClaimCount} blank status
                          {member.unsubmittedClaimDates.length
                            ? ` · DOS ${member.unsubmittedClaimDates.slice(0, 4).join(', ')}${
                                member.unsubmittedClaimDates.length > 4 ? '…' : ''
                              }`
                            : ''}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}

              {unsubmittedSdsOpen ? (
                <div className="space-y-4 border-t border-amber-200 bg-white px-3 py-3">
                  <ol className="grid gap-3 text-sm sm:grid-cols-3">
                    <li className="rounded border border-amber-200 bg-amber-50/50 px-3 py-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                        Step 1 · Select
                      </div>
                      <p className="mt-1 text-xs text-amber-950">
                        Check the blank Claim_Status rows already in Caspio (no re-insert).
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7"
                          disabled={!unsubmittedSdsRows.length}
                          onClick={() =>
                            setSelectedUnsubmittedPkIds(
                              new Set(unsubmittedSdsRows.map((row) => row.caspioClaimPkId))
                            )
                          }
                        >
                          Select all ({unsubmittedSdsRows.length})
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7"
                          disabled={selectedUnsubmittedPkIds.size === 0}
                          onClick={() => setSelectedUnsubmittedPkIds(new Set())}
                        >
                          Clear
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7"
                          onClick={() => void loadUnsubmittedSdsBatch()}
                        >
                          Refresh
                        </Button>
                      </div>
                    </li>
                    <li className="rounded border border-amber-200 bg-amber-50/50 px-3 py-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                        Step 2 · Download SDS EDI
                      </div>
                      <p className="mt-1 text-xs text-amber-950">
                        Generate the 837P, then upload that file in the SDS portal.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        className="mt-2 h-8"
                        disabled={isBuildingEdi || selectedUnsubmittedPkIds.size === 0}
                        onClick={() => void downloadUnsubmittedSdsEdi()}
                      >
                        {isBuildingEdi ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Download SDS EDI ({selectedUnsubmittedPkIds.size})
                      </Button>
                    </li>
                    <li
                      className={`rounded border px-3 py-2 ${
                        lastSdsBatchPkIds.length > 0
                          ? 'border-emerald-300 bg-emerald-50/70'
                          : 'border-dashed border-slate-200 bg-slate-50/60'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-semibold uppercase tracking-wide ${
                          lastSdsBatchPkIds.length > 0 ? 'text-emerald-800' : 'text-slate-500'
                        }`}
                      >
                        Step 3 · Mark Caspio
                      </div>
                      <p className="mt-1 text-xs text-slate-700">
                        After SDS upload: Claim_Status = Claim Submitted, Claim_Acceptance =
                        Pending, Claim_Submit_Date_To_MCP = today.
                      </p>
                      {lastSdsBatchPkIds.length > 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          className="mt-2 h-8 bg-emerald-700 hover:bg-emerald-800"
                          disabled={isMarkingSdsSubmitted}
                          onClick={() => void markSelectedSdsSubmitted()}
                        >
                          {isMarkingSdsSubmitted ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          Mark Claim Submitted · Pending · today (
                          {lastSdsBatchPkIds.length})
                        </Button>
                      ) : (
                        <p className="mt-2 text-[11px] text-muted-foreground">
                          Finish Step 2 first — this button unlocks for the downloaded batch.
                        </p>
                      )}
                    </li>
                  </ol>
                  <div className="max-h-72 overflow-auto rounded border">
                    {unsubmittedSdsLoading ? (
                      <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading blank Claim_Status
                        claims…
                      </div>
                    ) : unsubmittedSdsRows.length === 0 ? (
                      <p className="px-3 py-6 text-sm text-muted-foreground">
                        No blank Claim_Status claims in inventory.
                      </p>
                    ) : (
                      <ul className="divide-y text-xs">
                        {unsubmittedSdsRows.map((row) => {
                          const selected = selectedUnsubmittedPkIds.has(row.caspioClaimPkId);
                          return (
                            <li
                              key={row.caspioClaimPkId}
                              className="flex items-start gap-2 px-3 py-2"
                            >
                              <Checkbox
                                checked={selected}
                                onCheckedChange={(value) => {
                                  setSelectedUnsubmittedPkIds((prev) => {
                                    const next = new Set(prev);
                                    if (value === true) next.add(row.caspioClaimPkId);
                                    else next.delete(row.caspioClaimPkId);
                                    return next;
                                  });
                                }}
                                className="mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-slate-900">
                                  {row.memberName || row.clientId2} ·{' '}
                                  {row.monthLabel || row.monthKey || '—'}
                                </div>
                                <div className="text-muted-foreground">
                                  {[
                                    row.clientId2,
                                    row.caspioDateOfService
                                      ? `DOS ${row.caspioDateOfService}`
                                      : '',
                                    `PK ${row.caspioClaimPkId}`,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 shrink-0"
                                disabled={isBuildingEdi}
                                onClick={() => {
                                  setSelectedUnsubmittedPkIds(new Set([row.caspioClaimPkId]));
                                  void (async () => {
                                    const user = auth.currentUser;
                                    if (!user) return;
                                    setIsBuildingEdi(true);
                                    try {
                                      const idToken = await user.getIdToken();
                                      const response = await fetch(
                                        '/api/admin/kaiser-t2038-claim-submit',
                                        {
                                          method: 'POST',
                                          headers: {
                                            Authorization: `Bearer ${idToken}`,
                                            'Content-Type': 'application/json',
                                          },
                                          body: JSON.stringify({
                                            action: 'edi_unsubmitted',
                                            claimPkIds: [row.caspioClaimPkId],
                                            fileName: `kaiser-t2038-sds-${row.caspioClaimPkId}-${new Date()
                                              .toISOString()
                                              .slice(0, 10)}.edi`,
                                          }),
                                        }
                                      );
                                      const body = await response.json().catch(() => ({}));
                                      if (!response.ok || !body?.success) {
                                        throw new Error(String(body?.error || `HTTP ${response.status}`));
                                      }
                                      const edi = String(body.edi || '');
                                      if (!edi) {
                                        throw new Error(
                                          String(body.error || 'EDI builder returned an empty file.')
                                        );
                                      }
                                      downloadBlobFile(
                                        `kaiser-t2038-sds-${row.caspioClaimPkId}-${new Date()
                                          .toISOString()
                                          .slice(0, 10)}.edi`,
                                        new Blob([edi], { type: 'text/plain;charset=utf-8' })
                                      );
                                      setEdiFileLogRefresh((value) => value + 1);
                                    } catch (err: unknown) {
                                      toast({
                                        title: 'SDS EDI failed',
                                        description: String(
                                          (err as { message?: string })?.message || err
                                        ),
                                        variant: 'destructive',
                                      });
                                    } finally {
                                      setIsBuildingEdi(false);
                                    }
                                  })();
                                }}
                              >
                                SDS EDI
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <div className="space-y-2 rounded border border-rose-200 bg-rose-50/40 px-3 py-3">
                    <p className="text-xs text-rose-950">
                      SDS resubmit — claims this tool already marked Claim Submitted (last 30 days).
                      If SDS rejected Shannon / Perez, check one claim at a time, download 837P, and
                      upload again. Reopen Claim_Status only when the first SDS upload did not stick.
                    </p>
                    <div className="flex flex-wrap items-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!sdsResubmitRows.length}
                        onClick={() =>
                          setSelectedSdsResubmitPkIds(
                            new Set(sdsResubmitRows.map((row) => row.caspioClaimPkId))
                          )
                        }
                      >
                        Select all ({sdsResubmitRows.length})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={selectedSdsResubmitPkIds.size === 0}
                        onClick={() => setSelectedSdsResubmitPkIds(new Set())}
                      >
                        Clear
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isBuildingEdi || selectedSdsResubmitPkIds.size === 0}
                        onClick={() => void downloadSdsResubmitEdi()}
                      >
                        {isBuildingEdi ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        SDS EDI ({selectedSdsResubmitPkIds.size})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={isReopeningSds || selectedSdsResubmitPkIds.size === 0}
                        onClick={() => void reopenSelectedSdsClaims()}
                      >
                        {isReopeningSds ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        Reopen blank Claim_Status ({selectedSdsResubmitPkIds.size})
                      </Button>
                    </div>
                    <div className="max-h-72 overflow-auto rounded border bg-white">
                      {unsubmittedSdsLoading ? (
                        <div className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" /> Loading SDS resubmit claims…
                        </div>
                      ) : sdsResubmitRows.length === 0 ? (
                        <p className="px-3 py-6 text-sm text-muted-foreground">
                          No recent SDS-marked claims to resubmit.
                        </p>
                      ) : (
                        <ul className="divide-y text-xs">
                          {sdsResubmitRows.map((row) => {
                            const selected = selectedSdsResubmitPkIds.has(row.caspioClaimPkId);
                            return (
                              <li
                                key={`resubmit-${row.caspioClaimPkId}`}
                                className="flex items-start gap-2 px-3 py-2"
                              >
                                <Checkbox
                                  checked={selected}
                                  onCheckedChange={(value) => {
                                    setSelectedSdsResubmitPkIds((prev) => {
                                      const next = new Set(prev);
                                      if (value === true) next.add(row.caspioClaimPkId);
                                      else next.delete(row.caspioClaimPkId);
                                      return next;
                                    });
                                  }}
                                  className="mt-0.5"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium text-slate-900">
                                    {row.memberName || row.clientId2} ·{' '}
                                    {row.monthLabel || row.monthKey || '—'}
                                  </div>
                                  <div className="text-muted-foreground">
                                    {[
                                      row.clientId2,
                                      row.caspioDateOfService
                                        ? `DOS ${row.caspioDateOfService}`
                                        : '',
                                      `PK ${row.caspioClaimPkId}`,
                                      row.claimStatus || 'Claim Submitted',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 shrink-0"
                                  disabled={isBuildingEdi}
                                  onClick={() => {
                                    setSelectedSdsResubmitPkIds(new Set([row.caspioClaimPkId]));
                                    void downloadSdsResubmitEdi([row.caspioClaimPkId]);
                                  }}
                                >
                                  SDS EDI
                                </Button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            <div
              className={`rounded border border-sky-200 ${
                coverageFilter === 'no_claims_yet' ? 'ring-2 ring-sky-300' : ''
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm hover:bg-sky-50/70"
                  onClick={() => {
                    const next = !summaryNoClaimsOpen;
                    setSummaryNoClaimsOpen(next);
                    if (next) {
                      selectAuditCard({
                        coverage: 'no_claims_yet',
                        openQueue: 'noClaims',
                        scrollTo: 'members',
                      });
                    }
                  }}
                >
                  {summaryNoClaimsOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <span className="font-medium text-sky-950">No claims yet</span>
                  <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                    {queueSummary.noClaimsMembers.length}
                  </Badge>
                  <span className="truncate text-xs text-muted-foreground">
                    Authorized / H2022 with no clearinghouse claims on file
                  </span>
                </button>
                <Button
                  type="button"
                  size="sm"
                  className="h-7 shrink-0"
                  disabled={
                    unsubmittedSdsLoading ||
                    !queueSummary.noClaimsMembers.some((m) => Number(m.unsubmittedClaimCount || 0) > 0)
                  }
                  title="Prepare SDS 837P for no-claims-yet members who already have blank Claim_Status in Caspio"
                  onClick={() => {
                    selectAuditCard({
                      coverage: 'no_claims_yet',
                      openQueue: 'noClaims',
                      scrollTo: 'queues',
                    });
                    const clientIds = queueSummary.noClaimsMembers
                      .filter((m) => Number(m.unsubmittedClaimCount || 0) > 0)
                      .map((m) => m.clientId2)
                      .filter(Boolean) as string[];
                    void loadUnsubmittedSdsBatch({ preferClientId2s: clientIds });
                  }}
                >
                  {unsubmittedSdsLoading ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  SDS prepare
                </Button>
              </div>
              {summaryNoClaimsOpen ? (
                <div className="max-h-56 space-y-0.5 overflow-y-auto border-t bg-sky-50/40 px-2 py-1.5 text-xs">
                  {queueSummary.noClaimsMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No Authorized / H2022 members missing clearinghouse claims in this filter set.
                    </p>
                  ) : (
                    queueSummary.noClaimsMembers.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-sky-100/80"
                        onClick={() => {
                          if (Number(member.unsubmittedClaimCount || 0) > 0) {
                            openSdsSelectionForMember(member);
                          } else {
                            focusMemberInList({
                              id: member.id,
                              clientId2: member.clientId2,
                              name: member.name,
                              coverage: 'no_claims_yet',
                            });
                          }
                        }}
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <span className="hidden shrink-0 text-muted-foreground sm:inline">
                          Auth {member.authorizationStart || '—'} → {member.authorizationEnd || '—'}
                        </span>
                        <span className="hidden shrink-0 text-muted-foreground md:inline">
                          {statusLine(member.calaimStatus, member.kaiserStatus)}
                        </span>
                        <span className="ml-auto shrink-0 text-muted-foreground">
                          Client_ID2 {member.clientId2 || 'none yet'} ·{' '}
                          {member.unsubmittedClaimCount
                            ? `${member.unsubmittedClaimCount} in Caspio, not sent to clearinghouse`
                            : 'No claims on file'}
                        </span>
                      </button>
                    ))
                  )}
                  {queueSummary.hiddenNoClaims.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-sky-200 px-1 pt-2 pb-1 text-muted-foreground">
                      <span>
                        Hidden by filters:{' '}
                        {queueSummary.hiddenNoClaims.map(([label, count]) => `${label} ${count}`).join(' · ')}
                      </span>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0 text-xs"
                        onClick={() => {
                          setStatusFilter('all');
                          setAuthFilter('all');
                          setCoverageFilter('no_claims_yet');
                        }}
                      >
                        Show all statuses
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="rounded border border-rose-200">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-rose-50/70"
                onClick={() => setSummaryExAuthOpen((open) => !open)}
              >
                {summaryExAuthOpen ? (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="font-medium text-rose-950">Auth ended — still claimable</span>
                <Badge variant="outline" className="bg-rose-50 text-rose-950 border-rose-300">
                  {queueSummary.exAuthGapMembers.length}
                </Badge>
                <span className="truncate text-xs text-muted-foreground">
                  T2038 dates ended (incl. H2022) · billed before ·{' '}
                  {queueSummary.exAuthOpenGapMonths} open/claimable month
                  {queueSummary.exAuthOpenGapMonths === 1 ? '' : 's'} (last 3 mo, all filters ignored)
                </span>
              </button>
              {summaryExAuthOpen ? (
                <div className="max-h-72 space-y-0.5 overflow-y-auto border-t bg-rose-50/30 px-2 py-1.5 text-xs">
                  {queueSummary.exAuthGapMembers.length === 0 ? (
                    <p className="px-1 py-2 text-muted-foreground">
                      No auth-ended members (including H2022) with recent open gaps or unpushed claimable
                      months. Blank Claim_Status rows still show under Inputted · no Claim_Status.
                    </p>
                  ) : (
                    queueSummary.exAuthGapMembers.map((member) => (
                      <button
                        key={member.id}
                        type="button"
                        className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left hover:bg-rose-100/70"
                        onClick={() =>
                          focusMemberInList({
                            id: member.id,
                            clientId2: member.clientId2,
                            name: member.name,
                            coverage: 'gaps_only',
                            status: 'all',
                            auth: 'all',
                          })
                        }
                      >
                        <span className="min-w-0 truncate font-medium">{member.name}</span>
                        <Badge variant="outline" className={`${STATUS_BLUE} font-normal`}>
                          {member.calaimStatus || 'No CalAIM_Status'}
                        </Badge>
                        <Badge variant="outline" className={`${STATUS_BLUE} font-normal`}>
                          Kaiser {member.kaiserStatus || '—'}
                        </Badge>
                        <span className="text-muted-foreground">
                          Auth {member.authorizationStart || '—'} → {member.authorizationEnd || '—'}
                        </span>
                        <span className="text-muted-foreground">
                          First {member.firstClaimDate || '—'} · Last {member.lastClaimDate || '—'}
                        </span>
                        <span className="ml-auto min-w-0 truncate text-rose-900">
                          Still open: {member.months.map((month) => month.label).join(', ') || `${member.openGaps}`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            Default shows open gaps after the first claim, plus new auths with no claims submitted yet.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Last name</span>
            <Input
              value={lastNameFilter}
              onChange={(event) => setLastNameFilter(event.target.value)}
              placeholder="e.g. Davis"
              className="w-40"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">MRN</span>
            <Input
              value={mrnFilter}
              onChange={(event) => setMrnFilter(event.target.value)}
              placeholder="Kaiser MRN"
              className="w-44"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Search</span>
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name, Client_ID2, auth #"
              className="w-56"
            />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Claim coverage</span>
            <select
              className="block h-10 rounded-md border bg-white px-3 text-sm"
              value={coverageFilter}
              onChange={(event) => setCoverageFilter(event.target.value as CoverageFilter)}
            >
              <option value="incomplete">Gaps + claimable + no claims yet</option>
              <option value="gaps_only">Gaps only</option>
              <option value="claimable">Claimable (notes that month)</option>
              <option value="unsubmitted">Inputted in Caspio · no Claim_Status</option>
              <option value="no_work">Not claimable (no notes / no work)</option>
              <option value="no_claims_yet">No claims only</option>
              <option value="next_claim_due">Next claim due (next open month)</option>
              <option value="complete">Complete / justified</option>
              <option value="all">All members</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">Authorization</span>
            <select
              className="block h-10 rounded-md border bg-white px-3 text-sm"
              value={authFilter}
              onChange={(event) => setAuthFilter(event.target.value as AuthFilter)}
            >
              <option value="all">Open + ended</option>
              <option value="open">Open auth only</option>
              <option value="ended">Auth ended only</option>
              <option value="missing_dates">Missing auth dates</option>
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-xs text-muted-foreground">CalAIM_Status</span>
            <select
              className="block h-10 min-w-[12rem] rounded-md border bg-white px-3 text-sm"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
            >
              <option value="all">All statuses</option>
              <option value="Authorized">Authorized + H2022 (+ Ended on submit queues)</option>
              {statusOptions
                .filter(([label]) => {
                  const n = normalizeStatus(label);
                  return n !== 'authorized' && n !== 'h2022';
                })
                .map(([label, count]) => (
                  <option key={label} value={label}>
                    {label}
                    {count ? ` (${count})` : ''}
                  </option>
                ))}
            </select>
          </label>
          <div className="text-sm text-muted-foreground pb-2">
            Showing {filteredRows.length} of {rows.length}
            {statusFilter !== 'all' ? ` · ${statusFilter}` : ''}
            {(coverageFilter === 'unsubmitted' || coverageFilter === 'claimable') &&
            normalizeStatus(statusFilter) === 'authorized'
              ? ' · Authorization Ended kept for submit'
              : ''}
          </div>
        </CardContent>
      </Card>

      <Card id="kaiser-t2038-members">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="space-y-1.5">
            <CardTitle>Members</CardTitle>
            <CardDescription>
              Expand a row for the month grid (claimed / not claimed + DOS) and No claim / Claimable checkoffs.
              Download exports the current filter (member, DOB, MRN, dates of service, etc.).
            </CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={filteredRows.length === 0}
            onClick={() => downloadCurrentFilterCsv()}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Download CSV ({filteredRows.length})
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {isLoading && rows.length === 0 ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading Kaiser members and T2038 claims…
            </div>
          ) : null}
          {!isLoading && filteredRows.length === 0 ? (
            <div className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">
              No members match these filters.
            </div>
          ) : null}
          {filteredRows.map((row) => {
            const badge = windowBadge(row);
            const calaimBadge = calaimStatusBadge(row.calaimStatus);
            const kaiserBadge = kaiserStatusBadge(row.kaiserStatus);
            const expanded = expandedId === row.id;
            const gapMonths = (row.months || []).filter((month) => month.status === 'missing');
            const gapMonthLabels = gapMonths.map((month) => month.label || month.monthKey);
            const claimableMonths = (row.months || []).filter((month) => isUnpushedClaimableMonth(month));
            const claimableMonthLabels = claimableMonths.map((month) => month.label || month.monthKey);
            const noWorkMonths = (row.months || []).filter(
              (month) => month.status === 'justified' && isNoWorkJustification(month.justificationReason)
            );
            const isCompactQueueRow =
              row.noClaimsYet || gapMonthLabels.length > 0 || claimableMonthLabels.length > 0;
            return (
              <div key={row.id} className="rounded border">
                <div
                  className={`flex w-full items-stretch gap-1 px-1 ${
                    isCompactQueueRow && !expanded ? 'py-1' : 'py-1.5'
                  }`}
                >
                  <button
                    type="button"
                    className={`flex min-w-0 flex-1 items-center gap-3 rounded px-2 text-left hover:bg-muted/40 ${
                      isCompactQueueRow && !expanded ? 'py-1.5' : 'items-start py-2'
                    }`}
                    onClick={() => setExpandedId(expanded ? '' : row.id)}
                  >
                    <span className="shrink-0 text-muted-foreground">
                      {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </span>
                    <div className={`min-w-0 flex-1 ${isCompactQueueRow && !expanded ? '' : 'space-y-1'}`}>
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="truncate font-medium">{row.memberName || row.clientId2}</span>
                        <Badge variant="outline" className={badge.className}>
                          {badge.label}
                        </Badge>
                        <Badge variant="outline" className={calaimBadge.className} title="CalAIM_Status">
                          {calaimBadge.label}
                        </Badge>
                        {row.kaiserStatus ? (
                          <Badge variant="outline" className={kaiserBadge.className} title="Kaiser_Status">
                            {kaiserBadge.label}
                          </Badge>
                        ) : null}
                        {row.noClaimsYet ? (
                          <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                            No claims yet
                          </Badge>
                        ) : row.openMissingMonthCount > 0 ? (
                          <Badge variant="outline" className="bg-amber-50 text-amber-950 border-amber-300">
                            {row.openMissingMonthCount} gap month{row.openMissingMonthCount === 1 ? '' : 's'}
                          </Badge>
                        ) : null}
                        {claimableMonthLabels.length > 0 ? (
                          <Badge variant="outline" className="bg-violet-50 text-violet-950 border-violet-300">
                            {claimableMonthLabels.length} claimable
                          </Badge>
                        ) : null}
                        {row.futureClaimDue ? (
                          <Badge variant="outline" className="bg-sky-50 text-sky-950 border-sky-300">
                            Next claim due
                          </Badge>
                        ) : null}
                        {!row.noClaimsYet &&
                        row.openMissingMonthCount <= 0 &&
                        claimableMonthLabels.length === 0 &&
                        row.claimsComplete &&
                        !row.futureClaimDue ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-900 border-emerald-300">
                            Claims complete
                          </Badge>
                        ) : null}
                        {isCompactQueueRow && !expanded ? (
                          <>
                            <span className="hidden text-xs text-muted-foreground md:inline">
                              {row.clientId2 || '—'}
                            </span>
                            <span className="min-w-0 truncate text-xs text-muted-foreground">
                              Auth {row.authorizationStart || '—'} → {row.authorizationEnd || '—'}
                            </span>
                            <span className="min-w-0 truncate text-xs text-muted-foreground">
                              {row.noClaimsYet
                                ? 'First claim —'
                                : `First claim ${row.firstClaimDate || '—'}`}
                            </span>
                            {row.noClaimsYet ? (
                              <span className="truncate text-xs text-sky-900/80">
                                {row.unsubmittedClaimCount
                                  ? `No clearinghouse claims · ${row.unsubmittedClaimCount} Caspio-only (blank Claim_Status)`
                                  : 'No claims on file'}
                              </span>
                            ) : gapMonthLabels.length > 0 || claimableMonthLabels.length > 0 ? (
                              <span className="min-w-0 truncate text-xs">
                                {gapMonthLabels.length > 0 ? (
                                  <span className="text-amber-900">Gaps {gapMonthLabels.join(' · ')}</span>
                                ) : null}
                                {gapMonthLabels.length > 0 && claimableMonthLabels.length > 0 ? ' · ' : ''}
                                {claimableMonthLabels.length > 0 ? (
                                  <span className="text-violet-900">
                                    Claimable {claimableMonthLabels.join(' · ')}
                                  </span>
                                ) : null}
                              </span>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                      {(!isCompactQueueRow || expanded) && (
                        <>
                          <div className="text-xs text-muted-foreground">
                            Client_ID2 {row.clientId2 || '—'}
                            {row.mrn ? ` · MRN ${row.mrn}` : ''} · Auth {row.authorizationStart || '—'} →{' '}
                            {row.authorizationEnd || '—'}
                            {row.authorizationNumber ? ` · #${row.authorizationNumber}` : ''} · CalAIM_Status{' '}
                            <span className="font-medium text-blue-700">{row.calaimStatus || '—'}</span>
                            {row.kaiserStatus ? (
                              <>
                                {' · Kaiser_Status '}
                                <span className="font-medium text-blue-700">{row.kaiserStatus}</span>
                              </>
                            ) : null}
                          </div>
                        <div className="text-xs">
                          {row.noClaimsYet
                            ? row.unsubmittedClaimCount
                              ? `No clearinghouse claims on file — ${row.unsubmittedClaimCount} Caspio-only row(s) with blank Claim_Status (not sent to clearinghouse; DOS ${
                                  (row.unsubmittedClaimDates || []).join(', ') || '—'
                                })`
                              : 'No CalAIM_Claim_Submit_T2038 rows on file (Authorized / H2022)'
                            : `First ${row.firstClaimDate || '—'} · Last DOS ${
                                lastClaimDateFor(row) || '—'
                              }${
                                row.daysSinceLastClaim != null ? ` (${row.daysSinceLastClaim}d ago)` : ''
                              }${
                                row.nextClaimEligibleDate
                                  ? ` · Next eligible ${row.nextClaimEligibleDate}`
                                  : ''
                              } · Gap window ${row.gapStartMonthKey || '—'} → auth end/today · Claimed ${
                                row.claimedMonthCount
                              } · Justified ${row.justifiedMonthCount} · Open gaps ${row.openMissingMonthCount}`}
                        </div>
                        {row.futureClaimDue && row.nextClaimMonthKey ? (
                          <div className="pt-0.5 text-[11px] font-medium text-sky-950">
                            Future claim ready · {row.nextClaimMonthKey} (last DOS{' '}
                            {lastClaimDateFor(row) || '—'}, next open month)
                          </div>
                        ) : null}
                        {!row.noClaimsYet &&
                        (gapMonthLabels.length > 0 || claimableMonthLabels.length > 0) ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {gapMonthLabels.length > 0 ? (
                              <>
                                <span className="text-[11px] font-medium text-amber-900">Gaps:</span>
                                {gapMonthLabels.map((label) => (
                                  <Badge
                                    key={`${row.id}-gap-${label}`}
                                    variant="outline"
                                    className="bg-amber-50 text-amber-950 border-amber-300 text-[11px] font-normal"
                                  >
                                    {label}
                                  </Badge>
                                ))}
                              </>
                            ) : null}
                            {claimableMonthLabels.length > 0 ? (
                              <>
                                <span className="text-[11px] font-medium text-violet-900">Claimable:</span>
                                {claimableMonthLabels.map((label) => (
                                  <Badge
                                    key={`${row.id}-claimable-${label}`}
                                    variant="outline"
                                    className="bg-violet-50 text-violet-950 border-violet-300 text-[11px] font-normal"
                                  >
                                    {label}
                                  </Badge>
                                ))}
                              </>
                            ) : null}
                          </div>
                        ) : null}
                        </>
                      )}
                    </div>
                  </button>
                  <div className="flex shrink-0 flex-col justify-center gap-1 py-1 pr-2">
                    {row.futureClaimDue && row.nextClaimMonthKey ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8"
                        onClick={(e) => {
                          e.stopPropagation();
                          openClaimableSubmit(undefined, {
                            single: {
                              clientId2: row.clientId2,
                              monthKey: row.nextClaimMonthKey!,
                              memberName: row.memberName,
                            },
                          });
                        }}
                      >
                        Preview / Push
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={!String(row.clientId2 || '').trim()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void openMemberNotes(row);
                      }}
                      title="View member notes (same as Kaiser Tracker)"
                    >
                      <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                      Notes
                    </Button>
                  </div>
                </div>

                {expanded ? (
                  <div className="space-y-4 border-t bg-slate-50/60 px-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-medium">
                        {row.noClaimsYet
                          ? 'No claim months yet'
                          : 'Months — check No claim or Claimable'}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!String(row.clientId2 || '').trim()}
                          onClick={() => void openMemberNotes(row)}
                          title="View member notes (same as Kaiser Tracker)"
                        >
                          <MessageSquare className="mr-2 h-3.5 w-3.5" />
                          Notes
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoading || refreshingMemberId === row.id}
                          onClick={() => void refreshMemberClaims(row)}
                        >
                          {refreshingMemberId === row.id ? (
                            <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="mr-2 h-3.5 w-3.5" />
                          )}
                          Refresh claims
                        </Button>
                        {(row.months || []).some((month) => month.caspioPushedAt) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={pushedLogLoading}
                            onClick={() => void loadPushedLog()}
                            title="Open pushed claims log to select SDS EDI batch"
                          >
                            <Download className="mr-2 h-3.5 w-3.5" />
                            SDS log
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    <div>
                      {row.noClaimsYet ? (
                        <div className="rounded border border-sky-200 bg-sky-50/80 p-3 text-xs text-muted-foreground">
                          No clearinghouse-submitted claims on file for this Client_ID2 / MRN
                          {row.unsubmittedClaimCount
                            ? ` — ${row.unsubmittedClaimCount} row(s) exist in Caspio with blank Claim_Status (not sent to clearinghouse yet)`
                            : ''}
                          . Use <span className="font-medium">Refresh claims</span> to live-check Caspio (covers older
                          Payment Received rows below the incremental PK cursor).
                        </div>
                      ) : null}
                      {!row.noClaimsYet && row.months.length === 0 ? (
                        <div className="text-xs text-muted-foreground">
                          No gap months to show — add T2038 authorization dates or confirm claim DOS fields.
                        </div>
                      ) : null}
                      {!row.noClaimsYet && row.months.length > 0 ? (
                        <div className="overflow-x-auto rounded border bg-white">
                          <div className="min-w-[40rem]">
                            <div className="flex h-8 items-center gap-3 border-b bg-muted/40 px-3 text-[11px] font-medium text-muted-foreground">
                              <span className="w-24 shrink-0">Month</span>
                              <span className="w-20 shrink-0">Status</span>
                              <span className="ml-auto flex shrink-0 items-center gap-3">
                                <span className="w-[4.25rem] text-center">No claim</span>
                                <span className="w-[4.75rem] text-center">Claimable</span>
                                <span className="w-[7.25rem] text-right">Preview / Push</span>
                              </span>
                            </div>
                            {row.months.map((month) => {
                              const draftKey = `${row.clientId2}__${month.monthKey}`;
                              const isSaving = savingKey === draftKey;
                              const isClaimed = month.status === 'claimed';
                              const isNoWork =
                                month.status === 'justified' && isNoWorkJustification(month.justificationReason);
                              const isJustified = month.status === 'justified';
                              const isStaffNoClaim = isJustified && !isNoWork;
                              const isClaimable = month.status === 'claimable';
                              const isPushed = Boolean(month.caspioPushedAt);
                              const noNotes = month.noteEvidence === 'no_notes';
                              const pushReady =
                                isClaimable &&
                                !isPushed &&
                                !isClaimed &&
                                Boolean(row.clientId2) &&
                                isMonthPushReadyNow(row, month.monthKey);
                              const canPush = pushReady;
                              const statusLabel = isClaimed
                                ? 'claimed'
                                : isPushed
                                  ? 'pushed'
                                  : isNoWork
                                    ? 'not claimable'
                                    : isJustified
                                      ? 'no claim'
                                      : isClaimable
                                        ? 'claimable'
                                        : 'not claimed';
                              return (
                                <div
                                  key={month.monthKey}
                                  className={`flex min-h-9 flex-col gap-0.5 border-t px-3 py-1.5 text-sm ${
                                    isPushed
                                      ? 'bg-emerald-50/50'
                                      : month.status === 'missing'
                                        ? 'bg-amber-50/40'
                                        : isClaimable
                                          ? 'bg-violet-50/50'
                                          : isNoWork
                                            ? 'bg-slate-50/70'
                                            : isJustified
                                              ? 'bg-sky-50/40'
                                              : ''
                                  }`}
                                >
                                  <div className="flex items-center gap-3">
                                  <span className="w-24 shrink-0 truncate font-medium">{month.label}</span>
                                  <Badge
                                    variant="outline"
                                    className={`w-20 shrink-0 justify-center text-[10px] ${
                                      isClaimed || isPushed
                                        ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                        : isClaimable
                                          ? 'bg-violet-50 text-violet-900 border-violet-300'
                                          : isNoWork
                                            ? 'bg-slate-100 text-slate-800'
                                            : isJustified
                                              ? 'bg-sky-50 text-sky-900'
                                              : 'bg-amber-50 text-amber-950 border-amber-300'
                                    }`}
                                  >
                                    {statusLabel}
                                  </Badge>
                                  <span className="ml-auto flex shrink-0 items-center gap-3">
                                    <label
                                      className="flex w-[4.25rem] cursor-pointer items-center justify-center gap-1 text-[11px]"
                                      title="Staff: no claim this month"
                                    >
                                      <Checkbox
                                        checked={isStaffNoClaim && !isPushed}
                                        disabled={isSaving || isClaimed || isPushed}
                                        onCheckedChange={(checked) => {
                                          if (checked === true) {
                                            void saveMonthDisposition(row, month.monthKey, {
                                              disposition: 'justified',
                                            });
                                          } else if (isJustified) {
                                            void saveMonthDisposition(row, month.monthKey, { clear: true });
                                          }
                                        }}
                                      />
                                    </label>
                                    <label
                                      className="flex w-[4.75rem] cursor-pointer items-center justify-center gap-1 text-[11px]"
                                      title={
                                        noNotes && !isClaimable
                                          ? 'No member notes that month — check to mark claimable as staff override'
                                          : undefined
                                      }
                                    >
                                      <Checkbox
                                        checked={isClaimable}
                                        disabled={isSaving || isClaimed || isPushed}
                                        onCheckedChange={(checked) => {
                                          if (checked === true) {
                                            if (noNotes) {
                                              const ok = window.confirm(
                                                `${month.label || month.monthKey} has no member notes, so it is not claimable by default.\n\nOverride and mark claimable anyway?`
                                              );
                                              if (!ok) return;
                                            }
                                            void saveMonthDisposition(row, month.monthKey, {
                                              disposition: 'claimable',
                                            });
                                          } else if (isClaimable) {
                                            void saveMonthDisposition(row, month.monthKey, { clear: true });
                                          }
                                        }}
                                      />
                                    </label>
                                    <span className="flex w-[7.25rem] items-center justify-end gap-1">
                                      {isPushed ? (
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          className="h-7 px-2 text-[11px]"
                                          title="View pushed claim (override required to re-push)"
                                          onClick={() =>
                                            openClaimableSubmit(undefined, {
                                              single: {
                                                clientId2: row.clientId2,
                                                monthKey: month.monthKey,
                                                memberName: row.memberName,
                                              },
                                            })
                                          }
                                        >
                                          Pushed
                                        </Button>
                                      ) : isClaimable && !isClaimed && !pushReady ? (
                                        <span
                                          className="max-w-[7.25rem] text-right text-[10px] leading-tight text-amber-800"
                                          title={
                                            dateOfServiceForClaimMonth(
                                              month.monthKey,
                                              row.authorizationStart,
                                              row.authorizationEnd,
                                              row.lastClaimDate || null,
                                              new Set(
                                                (row.submittedClaims || [])
                                                  .map((claim) => String(claim.monthKey || '').trim())
                                                  .filter(Boolean)
                                              )
                                            ).blockers.join(' · ') ||
                                            'Waiting on one-claim-per-month / DOS date'
                                          }
                                        >
                                          Not yet
                                        </span>
                                      ) : canPush ? (
                                        <>
                                          <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 px-2 text-[11px]"
                                            title="Preview Caspio claim fields"
                                            onClick={() =>
                                              openClaimableSubmit(undefined, {
                                                single: {
                                                  clientId2: row.clientId2,
                                                  monthKey: month.monthKey,
                                                  memberName: row.memberName,
                                                },
                                              })
                                            }
                                          >
                                            Preview
                                          </Button>
                                          <Button
                                            type="button"
                                            size="sm"
                                            className="h-7 px-2 text-[11px]"
                                            title="Push this month to Caspio"
                                            onClick={() =>
                                              openClaimableSubmit(undefined, {
                                                single: {
                                                  clientId2: row.clientId2,
                                                  monthKey: month.monthKey,
                                                  memberName: row.memberName,
                                                },
                                              })
                                            }
                                          >
                                            Push
                                          </Button>
                                        </>
                                      ) : (
                                        <span className="text-[11px] text-muted-foreground">—</span>
                                      )}
                                    </span>
                                  </span>
                                  </div>
                                  {isNoWork || (noNotes && !isClaimed && !isPushed && !isClaimable) ? (
                                    <div className="pl-0 text-[10px] leading-snug text-slate-600 sm:pl-[7.5rem]">
                                      <span className="font-medium text-slate-800">Why not claimable:</span>{' '}
                                      no member notes were entered in {month.label || month.monthKey}, so
                                      there is no work evidence to bill that month. Stays not claimable
                                      unless staff confirms an override.
                                    </div>
                                  ) : null}
                                  {isClaimable &&
                                  noNotes &&
                                  !isPushed &&
                                  isClaimableStaffOverride(month.justificationReason) ? (
                                    <div className="pl-0 text-[10px] leading-snug text-amber-900 sm:pl-[7.5rem]">
                                      <span className="font-medium">Staff override:</span> claimable despite
                                      no member notes in {month.label || month.monthKey}.
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                      <div className="mt-2 border-t pt-2">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-[12px] font-medium text-sky-800 hover:underline"
                          onClick={() => toggleMemberActivity(row.clientId2)}
                        >
                          {activityOpenId === clean(row.clientId2) ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          Activity log
                          {activityByClient[clean(row.clientId2)]
                            ? ` (${activityByClient[clean(row.clientId2)].length})`
                            : ''}
                        </button>
                        {activityOpenId === clean(row.clientId2) ? (
                          <div className="mt-1.5 max-h-48 overflow-auto rounded border bg-white px-2 py-1.5 text-[11px]">
                            {activityLoadingId === clean(row.clientId2) ? (
                              <div className="flex items-center gap-1.5 text-muted-foreground py-1">
                                <Loader2 className="h-3 w-3 animate-spin" /> Loading activity…
                              </div>
                            ) : (activityByClient[clean(row.clientId2)] || []).length === 0 ? (
                              <div className="py-1 text-muted-foreground">
                                No logged activity yet for this member (pushes and disposition changes appear here).
                              </div>
                            ) : (
                              <ul className="divide-y">
                                {(activityByClient[clean(row.clientId2)] || []).map((entry) => (
                                  <li key={entry.id} className="py-1.5">
                                    <div className="font-medium text-slate-900">{entry.summary || entry.action}</div>
                                    <div className="text-muted-foreground">
                                      {[
                                        entry.createdAt
                                          ? new Date(entry.createdAt).toLocaleString()
                                          : '',
                                        entry.actorName || entry.actorEmail || '',
                                        entry.monthKey || '',
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ) : null}
                      </div>
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        New claimable months: Preview / Push inserts into Caspio (blank Claim_Status). Already
                        inputted blank-status rows: use{' '}
                        <span className="font-medium">Already inputted → SDS batch</span> (837P only — no re-insert),
                        then Step 3 marks Claim Submitted · Pending · Claim_Submit_Date_To_MCP (today). Push stays locked after insert unless staff
                        override. Rate ${T2038_CLAIM_AUDIT_RATE_USD}/claim.
                        {noWorkMonths.length > 0
                          ? ` · ${noWorkMonths.length} month${
                              noWorkMonths.length === 1 ? '' : 's'
                            } not claimable because no member notes that month.`
                          : ''}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <MemberNotesModal
        isOpen={memberNotesModal.isOpen}
        onClose={() => setMemberNotesModal(EMPTY_NOTES_MODAL)}
        member={memberNotesModal.member}
        notes={memberNotesModal.notes}
        isLoadingNotes={memberNotesModal.isLoadingNotes}
        lastSyncAt={memberNotesModal.lastSyncAt}
        existingNotesCount={memberNotesModal.existingNotesCount}
        newNotesCount={memberNotesModal.newNotesCount}
        didSync={memberNotesModal.didSync}
        onSyncNotes={() => void syncMemberNotes()}
      />

      <ClaimableClaimSubmitModal
        open={claimSubmitOpen}
        onOpenChange={setClaimSubmitOpen}
        targets={claimSubmitTargets}
        onPushed={(results) => {
          markMonthsPushed(results);
          setEdiFileLogRefresh((value) => value + 1);
        }}
        getIdToken={getClaimSubmitIdToken}
      />
    </div>
  );
}
