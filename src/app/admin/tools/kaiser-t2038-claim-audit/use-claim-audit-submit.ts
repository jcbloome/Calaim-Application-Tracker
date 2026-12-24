// Claimable-month submit flow, pushed-claims log and pushed-claims EDI download.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useAuth } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { useCallback, useMemo } from 'react';
import { type KaiserT2038ClaimAuditRow, isPushedAwaitingClaimStatusMonth, type ClaimPushedLogEntry, formatMonthLabel, recomputeKaiserT2038FutureClaimFields } from '@/lib/kaiser-t2038-claim-audit';
import { dateOfServiceForClaimMonth } from '@/lib/kaiser-t2038-connections-claim-submit';
import { type ClaimSubmitTarget, type ClaimPushResult } from './ClaimableClaimSubmitModal';
import { clean, downloadBlobFile } from './claim-audit-helpers';
import type { ClaimAuditState } from './use-claim-audit-state';
import type { useClaimAuditData } from './use-claim-audit-data';
import type { useClaimAuditView } from './use-claim-audit-view';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseClaimAuditSubmitParams = {
  state: ClaimAuditState;
  auditData: ReturnType<typeof useClaimAuditData>;
  auditView: ReturnType<typeof useClaimAuditView>;
  auth: ReturnType<typeof useAuth>;
  toast: Toast;
};

export function useClaimAuditSubmit({ state, auditData, auditView, auth, toast }: UseClaimAuditSubmitParams) {
  const {
    rows,
    setRows,
    setClaimSubmitOpen,
    setClaimSubmitTargets,
    pushedLog,
    setPushedLog,
    setPushedLogLoading,
    setPushedLogOpen,
    selectedPushedLogIds,
    setSelectedPushedLogIds,
    setIsBuildingEdi,
    setEdiFileLogRefresh,
  } = state;
  const {
    loadMemberActivity,
  } = auditData;
  const {
    queueSummary,
  } = auditView;

/** True when DOS is today-or-earlier, ≥30 days after the prior DOS, and that service month is open.
   * Pass chainedLastDos / chainedOccupied when checking several months for the same member in one pass. */
  const isMonthPushReadyNow = useCallback(
    (
      row: KaiserT2038ClaimAuditRow | undefined,
      monthKey: string,
      chainedLastDos?: string | null,
      chainedOccupied?: Set<string>
    ) => {
      if (!row || !monthKey) return false;
      const occupied =
        chainedOccupied ||
        new Set(
          (row.submittedClaims || [])
            .map((claim) => String(claim.monthKey || '').trim())
            .filter(Boolean)
        );
      const dos = dateOfServiceForClaimMonth(
        monthKey,
        row.authorizationStart,
        row.authorizationEnd,
        chainedLastDos ?? row.lastClaimDate ?? null,
        occupied
      );
      return Boolean(dos.date) && dos.blockers.length === 0;
    },
    []
  );

  const openClaimableSubmit = useCallback(
    (
      members?: typeof queueSummary.claimableMembers,
      opts?: {
        onlyUnpushed?: boolean;
        /** Open pushed blank-Claim_Status months for preview / SDS (default for claimable list Preview). */
        previewPushed?: boolean;
        single?: { clientId2: string; monthKey: string; memberName?: string };
      }
    ) => {
      const previewPushed = Boolean(opts?.previewPushed);
      if (opts?.single) {
        const row = rows.find((item) => item.clientId2 === opts.single!.clientId2);
        const cell = row?.months?.find((month) => month.monthKey === opts.single!.monthKey);
        const alreadyPushed = Boolean(cell?.caspioPushedAt) || Boolean(cell?.unsubmittedDates?.length);
        if (previewPushed || alreadyPushed) {
          if (cell && cell.status === 'claimed') {
            toast({
              title: 'Claim_Status already set',
              description: `${opts.single.memberName || opts.single.clientId2} · ${opts.single.monthKey} left claimable preview (Claim_Status is no longer blank).`,
            });
            return;
          }
          setClaimSubmitTargets([
            {
              ...opts.single,
              alreadyPushed: true,
              caspioDateOfService: cell?.caspioDateOfService || cell?.unsubmittedDates?.[0] || '',
            },
          ]);
          setClaimSubmitOpen(true);
          return;
        }
        // Fresh Caspio push path — skip not-yet-ready future / <30d months.
        if (!isMonthPushReadyNow(row, opts.single.monthKey)) {
          const dos = row
            ? dateOfServiceForClaimMonth(
                opts.single.monthKey,
                row.authorizationStart,
                row.authorizationEnd,
                row.lastClaimDate || null
              )
            : null;
          toast({
            title: 'Not ready to push yet',
            description:
              dos?.blockers?.join(' · ') ||
              `${opts.single.memberName || opts.single.clientId2} · ${opts.single.monthKey} is waiting on the one-claim-per-month / DOS date rule.`,
          });
          return;
        }
        setClaimSubmitTargets([
          {
            ...opts.single,
            alreadyPushed: false,
            caspioDateOfService: cell?.caspioDateOfService || '',
          },
        ]);
        setClaimSubmitOpen(true);
        return;
      }

      // Preview all pushed blank-Claim_Status months for the selected members.
      if (previewPushed) {
        const source = members || queueSummary.claimableMembers;
        const targets: ClaimSubmitTarget[] = [];
        for (const member of source) {
          const row = rows.find((item) => item.id === member.id || item.clientId2 === member.clientId2);
          for (const month of member.months || []) {
            if (!member.clientId2 || !month.key) continue;
            const cell = row?.months?.find((m) => m.monthKey === month.key);
            if (!cell || !isPushedAwaitingClaimStatusMonth(cell)) continue;
            targets.push({
              clientId2: member.clientId2,
              monthKey: month.key,
              memberName: member.name,
              alreadyPushed: true,
              caspioDateOfService: cell.caspioDateOfService || cell.unsubmittedDates?.[0] || '',
            });
          }
        }
        if (!targets.length) {
          toast({
            title: 'Nothing to preview',
            description: 'No Caspio-pushed claims with blank Claim_Status for this selection.',
            variant: 'destructive',
          });
          return;
        }
        setClaimSubmitTargets(targets);
        setClaimSubmitOpen(true);
        return;
      }

      const source = members || queueSummary.readyToPushMembers;
      const targets: ClaimSubmitTarget[] = [];
      let skippedNotReady = 0;
      const onlyUnpushed = opts?.onlyUnpushed !== false;
      for (const member of source) {
        const row = rows.find((item) => item.id === member.id || item.clientId2 === member.clientId2);
        // Earliest service month first so each later month's DOS is ≥30 days after the one before it.
        const months = [...(member.months || [])].sort((a, b) => String(a.key || '').localeCompare(String(b.key || '')));
        const occupied = new Set(
          (row?.submittedClaims || [])
            .map((claim) => String(claim.monthKey || '').trim())
            .filter(Boolean)
        );
        let chainedLastDos = row?.lastClaimDate || null;
        for (const month of months) {
          if (!member.clientId2 || !month.key) continue;
          const cell = row?.months?.find((m) => m.monthKey === month.key);
          if (onlyUnpushed && cell?.caspioPushedAt) continue;
          if (!cell?.caspioPushedAt && !isMonthPushReadyNow(row, month.key, chainedLastDos, occupied)) {
            skippedNotReady += 1;
            continue;
          }
          targets.push({
            clientId2: member.clientId2,
            monthKey: month.key,
            memberName: member.name,
            alreadyPushed: Boolean(cell?.caspioPushedAt),
            caspioDateOfService: cell?.caspioDateOfService || '',
          });
          if (!cell?.caspioPushedAt && row) {
            const dos = dateOfServiceForClaimMonth(
              month.key,
              row.authorizationStart,
              row.authorizationEnd,
              chainedLastDos,
              occupied
            );
            if (dos.date) {
              const y = dos.date.getFullYear();
              const m = String(dos.date.getMonth() + 1).padStart(2, '0');
              const d = String(dos.date.getDate()).padStart(2, '0');
              chainedLastDos = `${m}/${d}/${y}`;
              occupied.add(month.key);
            }
          }
        }
      }
      if (!targets.length) {
        toast({
          title: skippedNotReady > 0 ? 'No claims ready to push yet' : onlyUnpushed ? 'Nothing left to push' : 'No claimable months',
          description:
            skippedNotReady > 0
              ? `${skippedNotReady} claimable month${skippedNotReady === 1 ? '' : 's'} still waiting (month already claimed, or DOS after today).`
              : onlyUnpushed
                ? 'All claimable months for this selection are already pushed to Caspio.'
                : 'Mark or auto-detect claimable months (notes on file) first.',
          variant: 'destructive',
        });
        return;
      }
      if (skippedNotReady > 0) {
        toast({
          title: 'Skipped not-ready months',
          description: `${skippedNotReady} month${skippedNotReady === 1 ? '' : 's'} excluded (future DOS or month already has a claim). Opening ${targets.length} ready claim${targets.length === 1 ? '' : 's'}.`,
        });
      }
      setClaimSubmitTargets(targets);
      setClaimSubmitOpen(true);
    },
    [isMonthPushReadyNow, queueSummary.claimableMembers, queueSummary.readyToPushMembers, rows, toast]
  );

  const markMonthsPushed = useCallback(
    (results: ClaimPushResult[]) => {
      if (!results.length) return;
      const clientIds = [...new Set(results.map((result) => clean(result.clientId2)).filter(Boolean))];
      for (const clientId2 of clientIds) {
        void loadMemberActivity(clientId2, { force: true });
      }
      setPushedLog((prev) => {
        const additions: ClaimPushedLogEntry[] = results.map((hit, index) => ({
          id: `local-${hit.clientId2}-${hit.monthKey}-${hit.caspioPushedAt}-${index}`,
          clientId2: hit.clientId2,
          monthKey: hit.monthKey,
          memberName: '',
          monthLabel: formatMonthLabel(hit.monthKey),
          caspioPushedAt: hit.caspioPushedAt,
          caspioClaimPkId: hit.caspioClaimPkId || '',
          caspioDateOfService: hit.caspioDateOfService || '',
          table: 'CalAIM_Claim_Submit_T2038',
          actorName: '',
          actorEmail: '',
          actorUid: '',
          wasRepushOverride: Boolean(hit.alreadyPushed),
          repushOverrideReason: '',
        }));
        const seen = new Set(additions.map((entry) => `${entry.clientId2}__${entry.monthKey}__${entry.caspioPushedAt}`));
        const kept = prev.filter(
          (entry) => !seen.has(`${entry.clientId2}__${entry.monthKey}__${entry.caspioPushedAt}`)
        );
        return [...additions, ...kept];
      });
      setRows((prev) =>
        prev.map((row) => {
          const hits = results.filter((result) => result.clientId2 === row.clientId2);
          if (!hits.length) return row;
          let months = row.months.map((month) => {
            const hit = hits.find((result) => result.monthKey === month.monthKey);
            if (!hit) return month;
            return {
              ...month,
              status: 'claimable' as const,
              caspioPushedAt: hit.caspioPushedAt,
              caspioClaimPkId: hit.caspioClaimPkId || month.caspioClaimPkId || '',
              caspioDateOfService: hit.caspioDateOfService || month.caspioDateOfService || '',
            };
          });
          // Next-claim months may not be in the gap grid — keep a cell so re-push stays locked.
          for (const hit of hits) {
            if (months.some((month) => month.monthKey === hit.monthKey)) continue;
            months = [
              ...months,
              {
                monthKey: hit.monthKey,
                label: formatMonthLabel(hit.monthKey),
                status: 'claimable' as const,
                claimDates: [],
                unsubmittedDates: [],
                justificationReason: '',
                justifiedBy: '',
                justifiedAt: '',
                noteEvidence: 'unknown' as const,
                noteCount: 0,
                caspioPushedAt: hit.caspioPushedAt,
                caspioClaimPkId: hit.caspioClaimPkId || '',
                caspioDateOfService: hit.caspioDateOfService || '',
              },
            ];
          }
          return recomputeKaiserT2038FutureClaimFields({ ...row, months });
        })
      );
    },
    [loadMemberActivity]
  );

  const pushedClaimTargets = useMemo(() => {
    const targets: ClaimSubmitTarget[] = [];
    for (const row of rows) {
      for (const month of row.months || []) {
        if (month.status !== 'claimable' || !month.caspioPushedAt) continue;
        if (!row.clientId2) continue;
        targets.push({
          clientId2: row.clientId2,
          monthKey: month.monthKey,
          memberName: row.memberName,
        });
      }
    }
    return targets;
  }, [rows]);

  const loadPushedLog = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setPushedLogLoading(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'list_pushed' }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const entries = (Array.isArray(body.entries) ? body.entries : []) as ClaimPushedLogEntry[];
      setPushedLog(entries);
      setSelectedPushedLogIds(new Set());
      setPushedLogOpen(true);
    } catch (err: unknown) {
      toast({
        title: 'Could not load pushed claims log',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setPushedLogLoading(false);
    }
  }, [auth.currentUser, toast]);

  const downloadSelectedPushedClaimsEdi = useCallback(async () => {
    const selected = pushedLog.filter((entry) => selectedPushedLogIds.has(entry.id));
    const targets =
      selected.length > 0
        ? selected.map((entry) => ({
            clientId2: entry.clientId2,
            monthKey: entry.monthKey,
            memberName: entry.memberName,
          }))
        : pushedClaimTargets;
    if (!targets.length) {
      toast({
        title: 'No pushed claims selected',
        description: 'Load the pushed claims log and check rows, or push claimable months first.',
        variant: 'destructive',
      });
      return;
    }
    const user = auth.currentUser;
    if (!user) return;
    setIsBuildingEdi(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'edi_pushed',
          fileName: `kaiser-t2038-sds-pushed-${new Date().toISOString().slice(0, 10)}.edi`,
          targets: targets.map((target) => ({
            clientId2: target.clientId2,
            monthKey: target.monthKey,
          })),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const edi = String(body.edi || '');
      if (!edi) {
        throw new Error('EDI builder returned an empty file.');
      }
      const blob = new Blob([edi], { type: 'text/plain;charset=utf-8' });
      downloadBlobFile(
        `kaiser-t2038-sds-pushed-${new Date().toISOString().slice(0, 10)}.edi`,
        blob
      );
      setEdiFileLogRefresh((value) => value + 1);
      toast({
        title: 'SDS EDI ready',
        description: `${body.included || targets.length} claim(s) for SDS 837P test upload — select logged rows to control the batch.`,
      });
    } catch (err: unknown) {
      toast({
        title: 'EDI download failed',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsBuildingEdi(false);
    }
  }, [auth.currentUser, pushedClaimTargets, pushedLog, selectedPushedLogIds, toast]);

  const togglePushedLogSelection = useCallback((id: string, checked: boolean) => {
    setSelectedPushedLogIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  return {
    isMonthPushReadyNow,
    openClaimableSubmit,
    markMonthsPushed,
    pushedClaimTargets,
    loadPushedLog,
    downloadSelectedPushedClaimsEdi,
    togglePushedLogSelection,
  };
}
