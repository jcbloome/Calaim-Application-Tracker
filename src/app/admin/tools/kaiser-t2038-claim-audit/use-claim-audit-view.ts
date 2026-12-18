// Claim audit filters, derived summaries and queue calculations.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import { useMemo, useCallback } from 'react';
import { clean, COMMON_CALAIM_STATUSES, normalizeStatus, type Summary, type CoverageFilter, type StatusFilter, type AuthFilter, lastClaimDateFor } from './claim-audit-helpers';
import { type KaiserT2038ClaimAuditRow, isClaimAuditSubmitCalaimStatus, isClaimAuditActiveCalaimStatus, summarizeKaiserT2038ClaimAudit, T2038_CLAIM_AUDIT_RATE_USD, isUnpushedClaimableMonth, isPushedAwaitingClaimStatusMonth, isNoWorkJustification } from '@/lib/kaiser-t2038-claim-audit';
import { dateOfServiceForClaimMonth } from '@/lib/kaiser-t2038-connections-claim-submit';
import type { ClaimAuditState } from './use-claim-audit-state';


export type UseClaimAuditViewParams = {
  state: ClaimAuditState;
};

export function useClaimAuditView({ state }: UseClaimAuditViewParams) {
  const {
    rows,
    summary,
    query,
    setQuery,
    lastNameFilter,
    mrnFilter,
    coverageFilter,
    setCoverageFilter,
    authFilter,
    setAuthFilter,
    statusFilter,
    setStatusFilter,
    setExpandedId,
    setSummaryGapsOpen,
    setSummaryNoClaimsOpen,
    setSummaryClaimableOpen,
    setSummaryNoWorkOpen,
    setSummaryNextClaimOpen,
    setSummaryUnsubmittedOpen,
    setSummaryExAuthOpen,
  } = state;

const formatStamp = (iso: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
  };

  const statusOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const label = clean(row.calaimStatus) || '(blank)';
      counts.set(label, (counts.get(label) || 0) + 1);
    }
    // Ensure common CalAIM_Status values appear even if count is 0 in this run.
    for (const status of COMMON_CALAIM_STATUSES) {
      if (![...counts.keys()].some((key) => normalizeStatus(key) === normalizeStatus(status))) {
        counts.set(status, 0);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0], undefined, { sensitivity: 'base' });
    });
  }, [rows]);

  const matchesAuthFilter = useCallback(
    (row: KaiserT2038ClaimAuditRow) => {
      if (authFilter === 'open' && !(row.window === 'in_window' || row.window === 'ending_soon')) return false;
      if (authFilter === 'ended' && !row.authEnded) return false;
      if (authFilter === 'missing_dates' && row.window !== 'missing_dates') return false;
      return true;
    },
    [authFilter]
  );

  const matchesCalaimStatus = useCallback(
    (row: KaiserT2038ClaimAuditRow, includeAuthorizationEnded: boolean) => {
      if (statusFilter === 'all') return true;
      const wantStatus = normalizeStatus(statusFilter);
      // Default "Authorized" lane also includes H2022 (active members needing T2038 claim coverage).
      // Inputted / claimable submit queues also keep Authorization Ended for back-claims in the past auth window.
      if (wantStatus === 'authorized') {
        return includeAuthorizationEnded
          ? isClaimAuditSubmitCalaimStatus(row.calaimStatus)
          : isClaimAuditActiveCalaimStatus(row.calaimStatus);
      }
      if (wantStatus === 'non active' || wantStatus === 'nonactive' || wantStatus === 'inactive') {
        const got = normalizeStatus(row.calaimStatus);
        return got === 'non active' || got === 'nonactive' || got === 'inactive';
      }
      return normalizeStatus(row.calaimStatus) === wantStatus;
    },
    [statusFilter]
  );

  const matchesStatusAndAuth = useCallback(
    (row: KaiserT2038ClaimAuditRow) => matchesAuthFilter(row) && matchesCalaimStatus(row, false),
    [matchesAuthFilter, matchesCalaimStatus]
  );

  const matchesSubmitQueueStatusAndAuth = useCallback(
    (row: KaiserT2038ClaimAuditRow) => matchesAuthFilter(row) && matchesCalaimStatus(row, true),
    [matchesAuthFilter, matchesCalaimStatus]
  );

  const filteredRows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const lastNeedle = lastNameFilter.trim().toLowerCase();
    // Compare MRNs on digits/letters only; strip leading zeros so 000001732688 matches 1732688.
    const normalizeMrn = (value: unknown) =>
      String(value || '')
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, '')
        .replace(/^0+(?=\d)/, '');
    const mrnNeedle = normalizeMrn(mrnFilter);
    return rows.filter((row) => {
      const submitQueue = coverageFilter === 'unsubmitted' || coverageFilter === 'claimable';
      if (submitQueue ? !matchesSubmitQueueStatusAndAuth(row) : !matchesStatusAndAuth(row)) return false;
      const claimableCount = Number(row.claimableMonthCount || 0);
      const noWorkCount = Number(row.noWorkMonthCount || 0);
      // Keep members with claimable months visible after gaps are "satisfied".
      if (
        coverageFilter === 'incomplete' &&
        row.openMissingMonthCount <= 0 &&
        !row.noClaimsYet &&
        claimableCount <= 0
      ) {
        return false;
      }
      if (
        coverageFilter === 'gaps_only' &&
        (row.noClaimsYet || (row.openMissingMonthCount <= 0 && claimableCount <= 0))
      ) {
        return false;
      }
      if (coverageFilter === 'no_claims_yet' && !row.noClaimsYet) return false;
      if (coverageFilter === 'claimable' && claimableCount <= 0) return false;
      if (coverageFilter === 'unsubmitted' && Number(row.unsubmittedClaimCount || 0) <= 0) return false;
      if (coverageFilter === 'no_work' && noWorkCount <= 0) return false;
      if (coverageFilter === 'next_claim_due' && !row.futureClaimDue) return false;
      if (coverageFilter === 'complete' && (!row.claimsComplete || claimableCount > 0)) return false;
      if (lastNeedle) {
        const last = String(row.memberLastName || row.memberName.split(',')[0] || '').toLowerCase();
        if (!last.startsWith(lastNeedle) && !last.includes(lastNeedle)) return false;
      }
      if (mrnNeedle && !normalizeMrn(row.mrn).includes(mrnNeedle)) return false;
      if (!needle) return true;
      const haystack = [
        row.memberName,
        row.memberFirstName,
        row.memberLastName,
        row.mrn,
        row.clientId2,
        row.authorizationNumber,
        row.calaimStatus,
        row.kaiserStatus,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [rows, query, lastNameFilter, mrnFilter, coverageFilter, matchesStatusAndAuth, matchesSubmitQueueStatusAndAuth]);

  /** Top-of-page work summary for current CalAIM_Status + Authorization filters. */
  const cardSummary = useMemo(
    () => (rows.length ? (summarizeKaiserT2038ClaimAudit(rows.filter(matchesStatusAndAuth)) as Summary) : summary),
    [rows, matchesStatusAndAuth, summary]
  );

  /** Dollar portions for value cards — claimable / no-work / inputted follow auth + status filters. */
  const valueSummary = useMemo(() => {
    const rate = T2038_CLAIM_AUDIT_RATE_USD;
    const scoped = rows.filter(matchesStatusAndAuth);
    const submitScoped = rows.filter(matchesSubmitQueueStatusAndAuth);
    const claimableMonths = submitScoped.reduce((sum, row) => sum + Number(row.claimableMonthCount || 0), 0);
    const noWorkMonths = scoped.reduce((sum, row) => sum + Number(row.noWorkMonthCount || 0), 0);
    const unsubmittedMembers = submitScoped.filter((row) => Number(row.unsubmittedClaimCount || 0) > 0);
    const unsubmittedClaims = unsubmittedMembers.reduce(
      (sum, row) => sum + Number(row.unsubmittedClaimCount || 0),
      0
    );
    return {
      rate,
      claimableMonths,
      claimableAmountUsd: claimableMonths * rate,
      noWorkMonths,
      noWorkAmountUsd: noWorkMonths * rate,
      unsubmittedClaims,
      unsubmittedAmountUsd: unsubmittedClaims * rate,
      unsubmittedMemberCount: unsubmittedMembers.length,
    };
  }, [rows, matchesStatusAndAuth, matchesSubmitQueueStatusAndAuth]);

  const focusMemberInList = useCallback(
    (opts: {
      id: string;
      clientId2?: string;
      name?: string;
      coverage?: CoverageFilter;
      status?: StatusFilter;
      auth?: AuthFilter;
    }) => {
      if (opts.status) setStatusFilter(opts.status);
      if (opts.auth) setAuthFilter(opts.auth);
      setCoverageFilter(opts.coverage || 'incomplete');
      setQuery(opts.clientId2 || opts.name || '');
      setExpandedId(opts.id);
      requestAnimationFrame(() => {
        document.getElementById('kaiser-t2038-members')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    []
  );

  /** Click a summary / value / queue card → set coverage filter + scroll to filtered members. */
  const selectAuditCard = useCallback(
    (opts: {
      coverage: CoverageFilter;
      status?: StatusFilter;
      auth?: AuthFilter;
      openQueue?:
        | 'gaps'
        | 'claimable'
        | 'noWork'
        | 'nextClaim'
        | 'unsubmitted'
        | 'noClaims'
        | 'exAuth';
      scrollTo?: 'queues' | 'members';
    }) => {
      if (opts.status !== undefined) setStatusFilter(opts.status);
      if (opts.auth !== undefined) setAuthFilter(opts.auth);
      setCoverageFilter(opts.coverage);
      setQuery('');
      setExpandedId('');
      if (opts.openQueue === 'gaps') setSummaryGapsOpen(true);
      if (opts.openQueue === 'claimable') setSummaryClaimableOpen(true);
      if (opts.openQueue === 'noWork') setSummaryNoWorkOpen(true);
      if (opts.openQueue === 'nextClaim') setSummaryNextClaimOpen(true);
      if (opts.openQueue === 'unsubmitted') setSummaryUnsubmittedOpen(true);
      if (opts.openQueue === 'noClaims') setSummaryNoClaimsOpen(true);
      if (opts.openQueue === 'exAuth') setSummaryExAuthOpen(true);
      const targetId =
        opts.scrollTo === 'members' ? 'kaiser-t2038-members' : 'kaiser-t2038-gap-queues';
      requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    []
  );

  const queueSummary = useMemo(() => {
    const scoped = rows.filter(matchesStatusAndAuth);
    const submitScoped = rows.filter(matchesSubmitQueueStatusAndAuth);
    const toMonthList = (
      row: KaiserT2038ClaimAuditRow,
      predicate: (month: KaiserT2038ClaimAuditRow['months'][number]) => boolean
    ) =>
      (row.months || [])
        .filter(predicate)
        .map((month) => ({
          key: month.monthKey,
          label: month.label || month.monthKey,
          noteCount: Number(month.noteCount || 0),
          noteEvidence: month.noteEvidence || 'unknown',
          reason: month.justificationReason || '',
        }));
    const toGapMember = (row: KaiserT2038ClaimAuditRow) => {
      const months = toMonthList(row, (month) => month.status === 'missing');
      return {
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        authorizationStart: row.authorizationStart,
        authorizationEnd: row.authorizationEnd,
        firstClaimDate: row.firstClaimDate,
        lastClaimDate: lastClaimDateFor(row),
        openGaps: row.openMissingMonthCount,
        months,
      };
    };
    const toNoteQueueMember = (
      row: KaiserT2038ClaimAuditRow,
      months: ReturnType<typeof toMonthList>,
      kind: 'claimable' | 'no_work'
    ) => ({
      id: row.id,
      name: row.memberName || row.clientId2 || 'Member',
      clientId2: row.clientId2,
      calaimStatus: row.calaimStatus,
      kaiserStatus: row.kaiserStatus,
      authorizationStart: row.authorizationStart,
      authorizationEnd: row.authorizationEnd,
      firstClaimDate: row.firstClaimDate,
      kind,
      monthCount: months.length,
      months,
      why:
        kind === 'claimable'
          ? 'Notes on file that month → claimable'
          : 'No notes that month → not claimable (no work)',
    });
    const noClaimsMembers = scoped
      .filter((row) => row.noClaimsYet)
      .map((row) => ({
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        authorizationStart: row.authorizationStart,
        authorizationEnd: row.authorizationEnd,
        unsubmittedClaimCount: row.unsubmittedClaimCount || 0,
      }));
    const gapMembers = scoped.filter((row) => !row.noClaimsYet && row.openMissingMonthCount > 0).map(toGapMember);
    const monthPushReadyNow = (row: KaiserT2038ClaimAuditRow, monthKey: string) => {
      const occupied = new Set(
        (row.submittedClaims || [])
          .map((claim) => String(claim.monthKey || '').trim())
          .filter(Boolean)
      );
      const dos = dateOfServiceForClaimMonth(
        monthKey,
        row.authorizationStart,
        row.authorizationEnd,
        row.lastClaimDate || null,
        occupied
      );
      return Boolean(dos.date) && dos.blockers.length === 0;
    };
    // Notes-on-file, not yet pushed, and timing-ready — for Caspio push only.
    const readyToPushMembers = submitScoped
      .map((row) =>
        toNoteQueueMember(
          row,
          toMonthList(
            row,
            (month) => isUnpushedClaimableMonth(month) && monthPushReadyNow(row, month.monthKey)
          ),
          'claimable'
        )
      )
      .filter((member) => member.monthCount > 0)
      .sort((a, b) => b.monthCount - a.monthCount || a.name.localeCompare(b.name));
    // Claimable-for-preview: pushed to Caspio with blank Claim_Status (leaves when status set).
    const claimableMembers = submitScoped
      .map((row) => {
        const months = toMonthList(row, (month) => isPushedAwaitingClaimStatusMonth(month));
        return {
          ...toNoteQueueMember(row, months, 'claimable'),
          why: 'Pushed to Caspio · Claim_Status blank → preview / SDS until status set',
        };
      })
      .filter((member) => member.monthCount > 0)
      .sort((a, b) => b.monthCount - a.monthCount || a.name.localeCompare(b.name));
    const noWorkMembers = scoped
      .filter((row) => Number(row.noWorkMonthCount || 0) > 0)
      .map((row) =>
        toNoteQueueMember(
          row,
          toMonthList(
            row,
            (month) => month.status === 'justified' && isNoWorkJustification(month.justificationReason)
          ),
          'no_work'
        )
      )
      .sort((a, b) => b.monthCount - a.monthCount || a.name.localeCompare(b.name));
    const toUnsubmittedMember = (row: KaiserT2038ClaimAuditRow) => ({
      id: row.id,
      name: row.memberName || row.clientId2 || 'Member',
      clientId2: row.clientId2,
      calaimStatus: row.calaimStatus,
      kaiserStatus: row.kaiserStatus,
      authorizationStart: row.authorizationStart,
      authorizationEnd: row.authorizationEnd,
      unsubmittedClaimCount: Number(row.unsubmittedClaimCount || 0),
      unsubmittedClaimDates: row.unsubmittedClaimDates || [],
    });
    // Inputted in Caspio (any status) with blank Claim_Status — may never have been submitted.
    const unsubmittedMembers = submitScoped
      .filter((row) => Number(row.unsubmittedClaimCount || 0) > 0)
      .map(toUnsubmittedMember)
      .sort((a, b) => b.unsubmittedClaimCount - a.unsubmittedClaimCount || a.name.localeCompare(b.name));
    const duplicateMonthMembers = scoped
      .filter((row) => (row.duplicateClaimMonths || []).length > 0)
      .map((row) => ({
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        duplicates: row.duplicateClaimMonths || [],
        duplicateMonthCount: (row.duplicateClaimMonths || []).length,
        duplicateClaimCount: (row.duplicateClaimMonths || []).reduce(
          (sum, month) => sum + Number(month.count || 0),
          0
        ),
      }))
      .sort(
        (a, b) =>
          b.duplicateClaimCount - a.duplicateClaimCount || a.name.localeCompare(b.name)
      );
    // Ongoing claims after past claimables are done — next open calendar month.
    const nextClaimDueMembers = scoped
      .filter((row) => Boolean(row.futureClaimDue))
      .map((row) => ({
        id: row.id,
        name: row.memberName || row.clientId2 || 'Member',
        clientId2: row.clientId2,
        calaimStatus: row.calaimStatus,
        kaiserStatus: row.kaiserStatus,
        authorizationStart: row.authorizationStart,
        authorizationEnd: row.authorizationEnd,
        lastClaimDate: lastClaimDateFor(row),
        daysSinceLastClaim: row.daysSinceLastClaim ?? null,
        nextClaimEligibleDate: row.nextClaimEligibleDate || '',
        nextClaimMonthKey: row.nextClaimMonthKey || '',
      }))
      .sort(
        (a, b) =>
          Number(b.daysSinceLastClaim || 0) - Number(a.daysSinceLastClaim || 0) ||
          a.name.localeCompare(b.name)
      );
    // T2038 auth dates ended, but still billed history + remaining open gaps / unpushed
    // claimable months in the 3-month window (includes H2022 — still claimable for past auth).
    // Ignores status/auth filters so this queue stays visible.
    const exAuthGapMembers = rows
      .filter((row) => {
        if (!row.authEnded || row.noClaimsYet || !row.firstClaimDate) return false;
        if (row.openMissingMonthCount > 0) return true;
        return (row.months || []).some((month) => isUnpushedClaimableMonth(month));
      })
      .map((row) => {
        const months = toMonthList(
          row,
          (month) => month.status === 'missing' || isUnpushedClaimableMonth(month)
        );
        return {
          ...toGapMember(row),
          openGaps: months.length,
          months,
        };
      });
    const hiddenNoClaimsByStatus = new Map<string, number>();
    for (const row of rows) {
      if (!row.noClaimsYet || matchesStatusAndAuth(row)) continue;
      const label = clean(row.calaimStatus) || '(blank)';
      hiddenNoClaimsByStatus.set(label, (hiddenNoClaimsByStatus.get(label) || 0) + 1);
    }
    const monthRollup = new Map<string, { key: string; label: string; count: number }>();
    for (const member of gapMembers) {
      for (const month of member.months) {
        const existing = monthRollup.get(month.key);
        if (existing) existing.count += 1;
        else monthRollup.set(month.key, { key: month.key, label: month.label, count: 1 });
      }
    }
    const gapMonthsByMonth = Array.from(monthRollup.values()).sort((a, b) => a.key.localeCompare(b.key));
    return {
      scopedCount: scoped.length,
      noClaimsMembers,
      gapMembers,
      claimableMembers,
      readyToPushMembers,
      noWorkMembers,
      unsubmittedMembers,
      duplicateMonthMembers,
      nextClaimDueMembers,
      claimableMonthTotal: claimableMembers.reduce((sum, member) => sum + member.monthCount, 0),
      readyToPushMonthTotal: readyToPushMembers.reduce((sum, member) => sum + member.monthCount, 0),
      noWorkMonthTotal: noWorkMembers.reduce((sum, member) => sum + member.monthCount, 0),
      unsubmittedClaimTotal: unsubmittedMembers.reduce(
        (sum, member) => sum + member.unsubmittedClaimCount,
        0
      ),
      exAuthGapMembers,
      exAuthOpenGapMonths: exAuthGapMembers.reduce((sum, member) => sum + member.openGaps, 0),
      hiddenNoClaims: Array.from(hiddenNoClaimsByStatus.entries()).sort((a, b) => b[1] - a[1]),
      gapMonthsByMonth,
      totalOpenGapMonths: gapMembers.reduce((sum, member) => sum + member.openGaps, 0),
    };
  }, [rows, matchesStatusAndAuth, matchesSubmitQueueStatusAndAuth]);

  return {
    formatStamp,
    statusOptions,
    matchesAuthFilter,
    matchesCalaimStatus,
    matchesStatusAndAuth,
    matchesSubmitQueueStatusAndAuth,
    filteredRows,
    cardSummary,
    valueSummary,
    focusMemberInList,
    selectAuditCard,
    queueSummary,
  };
}
