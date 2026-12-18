// CSV exports, unsubmitted SDS queue (EDI download / reopen / mark submitted) and month dispositions.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { MutableRefObject } from 'react';
import type { useAuth } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { useCallback, useEffect } from 'react';
import { type KaiserT2038ClaimAuditRow, formatMonthLabel, isPushedAwaitingClaimStatusMonth, isUnpushedClaimableMonth, isNoWorkJustification, type MonthDisposition, DEFAULT_CLAIMABLE_OVERRIDE_REASON, DEFAULT_CLAIMABLE_REASON, DEFAULT_JUSTIFY_REASON, DEFAULT_NOTES_CLAIMABLE_REASON, DEFAULT_NO_WORK_REASON, summarizeKaiserT2038ClaimAudit } from '@/lib/kaiser-t2038-claim-audit';
import { clean, downloadCsv, FILTER_EXPORT_HEADERS, type UnsubmittedSdsRow, downloadBlobFile, todayIsoDate, type Summary } from './claim-audit-helpers';
import type { ClaimAuditState } from './use-claim-audit-state';
import type { useClaimAuditData } from './use-claim-audit-data';
import type { useClaimAuditView } from './use-claim-audit-view';

type Toast = ReturnType<typeof useToast>['toast'];

export type UseClaimAuditSdsParams = {
  state: ClaimAuditState;
  auditData: ReturnType<typeof useClaimAuditData>;
  auditView: ReturnType<typeof useClaimAuditView>;
  auth: ReturnType<typeof useAuth>;
  isAdmin: boolean;
  isAdminLoading: boolean;
  toast: Toast;
  searchParams: Pick<URLSearchParams, 'get'>;
  sdsFocusOpenedRef: MutableRefObject<boolean>;
};

export function useClaimAuditSds({ state, auditData, auditView, auth, isAdmin, isAdminLoading, toast, searchParams, sdsFocusOpenedRef }: UseClaimAuditSdsParams) {
  const {
    rows,
    setRows,
    setSummary,
    coverageFilter,
    setSummaryUnsubmittedOpen,
    setSavingKey,
    setIsBuildingEdi,
    setUnsubmittedSdsRows,
    setUnsubmittedSdsOpen,
    setUnsubmittedSdsLoading,
    selectedUnsubmittedPkIds,
    setSelectedUnsubmittedPkIds,
    setSdsResubmitRows,
    selectedSdsResubmitPkIds,
    setSelectedSdsResubmitPkIds,
    setIsReopeningSds,
    setSdsSubmitDate,
    setIsMarkingSdsSubmitted,
    lastSdsBatchPkIds,
    setLastSdsBatchPkIds,
    lastSdsBatchFileLogId,
    setLastSdsBatchFileLogId,
    setEdiFileLogRefresh,
  } = state;
  const {
    loadMemberActivity,
    load,
  } = auditData;
  const {
    filteredRows,
    focusMemberInList,
    queueSummary,
  } = auditView;

const birthdateForRow = useCallback((row: KaiserT2038ClaimAuditRow) => {
    if (clean(row.birthdate)) return clean(row.birthdate);
    for (const claim of row.submittedClaims || []) {
      const raw = claim.raw || {};
      const fromClaim = clean(
        raw.Client_Birthdate || raw.Birth_Date || raw.Senior_DOB || raw.DOB || ''
      );
      if (fromClaim) return fromClaim;
    }
    return '';
  }, []);

  const exportRowsForMembers = useCallback(
    (
      members: KaiserT2038ClaimAuditRow[],
      opts: { mode: 'unsubmitted' | 'member' | 'months'; label: string; filenameSlug: string }
    ) => {
      const out: Array<Array<unknown>> = [];
      for (const row of members) {
        const base = [
          row.memberName || '',
          row.memberFirstName || '',
          row.memberLastName || '',
          row.clientId2 || '',
          birthdateForRow(row),
          row.mrn || '',
          row.calaimStatus || '',
          row.kaiserStatus || '',
          row.authorizationStart || '',
          row.authorizationEnd || '',
        ];
        if (opts.mode === 'unsubmitted') {
          const dates = row.unsubmittedClaimDates || [];
          if (!dates.length) {
            out.push([
              ...base,
              '',
              '',
              '(blank)',
              opts.label,
              `${row.unsubmittedClaimCount || 0} blank Claim_Status row(s)`,
            ]);
            continue;
          }
          for (const dos of dates) {
            const monthKey = (() => {
              const match = String(dos || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
              if (!match) return '';
              return `${match[3]}-${match[1].padStart(2, '0')}`;
            })();
            out.push([
              ...base,
              dos,
              monthKey ? formatMonthLabel(monthKey) : '',
              '(blank)',
              opts.label,
              'Inputted in Caspio · Claim_Status blank',
            ]);
          }
          continue;
        }
        if (opts.mode === 'months') {
          const months = (row.months || []).filter((month) => {
            if (opts.label.includes('claimable for preview')) return isPushedAwaitingClaimStatusMonth(month);
            if (opts.label.includes('ready to push')) return isUnpushedClaimableMonth(month);
            if (opts.label.includes('gap')) return month.status === 'missing';
            if (opts.label.includes('no work')) {
              return month.status === 'justified' && isNoWorkJustification(month.justificationReason);
            }
            return true;
          });
          if (!months.length) {
            out.push([...base, '', '', '', opts.label, '']);
            continue;
          }
          for (const month of months) {
            out.push([
              ...base,
              month.caspioDateOfService || month.unsubmittedDates?.[0] || '',
              month.label || month.monthKey,
              month.status === 'claimed' ? 'submitted' : month.caspioPushedAt ? '(blank)' : '',
              opts.label,
              month.justificationReason || '',
            ]);
          }
          continue;
        }
        out.push([
          ...base,
          (row.unsubmittedClaimDates || []).join('; '),
          '',
          Number(row.unsubmittedClaimCount || 0) > 0 ? '(blank)' : '',
          opts.label,
          row.noClaimsYet
            ? 'No claims yet'
            : `${row.openMissingMonthCount || 0} open gaps · ${row.claimableMonthCount || 0} claimable`,
        ]);
      }
      if (!out.length) {
        toast({
          title: 'Nothing to download',
          description: 'No members in this filter set.',
          variant: 'destructive',
        });
        return;
      }
      downloadCsv(
        `kaiser-t2038-${opts.filenameSlug}-${new Date().toISOString().slice(0, 10)}.csv`,
        FILTER_EXPORT_HEADERS,
        out
      );
      toast({
        title: 'CSV ready',
        description: `${out.length} row${out.length === 1 ? '' : 's'} · ${opts.label}`,
      });
    },
    [birthdateForRow, toast]
  );

  const downloadCurrentFilterCsv = useCallback(() => {
    if (coverageFilter === 'unsubmitted') {
      exportRowsForMembers(filteredRows, {
        mode: 'unsubmitted',
        label: 'Inputted · no Claim_Status',
        filenameSlug: 'unsubmitted-blank-claim-status',
      });
      return;
    }
    if (coverageFilter === 'claimable') {
      exportRowsForMembers(filteredRows, {
        mode: 'months',
        label: 'claimable (notes / preview)',
        filenameSlug: 'claimable',
      });
      return;
    }
    if (coverageFilter === 'gaps_only' || coverageFilter === 'incomplete') {
      exportRowsForMembers(filteredRows, {
        mode: 'months',
        label: coverageFilter === 'gaps_only' ? 'gap months' : 'incomplete gaps/claimable',
        filenameSlug: coverageFilter,
      });
      return;
    }
    if (coverageFilter === 'no_work') {
      exportRowsForMembers(filteredRows, {
        mode: 'months',
        label: 'not claimable no work',
        filenameSlug: 'no-work',
      });
      return;
    }
    exportRowsForMembers(filteredRows, {
      mode: 'member',
      label: `coverage ${coverageFilter}`,
      filenameSlug: `filter-${coverageFilter}`,
    });
  }, [coverageFilter, exportRowsForMembers, filteredRows]);

  const downloadUnsubmittedQueueCsv = useCallback(() => {
    const ids = new Set(queueSummary.unsubmittedMembers.map((m) => m.clientId2 || m.id));
    const members = rows.filter(
      (row) => ids.has(row.clientId2) || ids.has(row.id)
    );
    exportRowsForMembers(members, {
      mode: 'unsubmitted',
      label: 'Inputted · no Claim_Status',
      filenameSlug: 'unsubmitted-blank-claim-status',
    });
  }, [exportRowsForMembers, queueSummary.unsubmittedMembers, rows]);

  const loadUnsubmittedSdsBatch = useCallback(
    async (opts?: {
      preferClientId2?: string;
      preferClientId2s?: string[];
      preferMemberId?: string;
      selectAll?: boolean;
    }) => {
      const user = auth.currentUser;
      if (!user) return;
      setUnsubmittedSdsLoading(true);
      try {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ action: 'list_unsubmitted' }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        const entries = (Array.isArray(body.entries) ? body.entries : []) as UnsubmittedSdsRow[];
        setUnsubmittedSdsRows(entries);
        let resubmitEntries: UnsubmittedSdsRow[] = [];
        try {
          const resubmitResponse = await fetch('/api/admin/kaiser-t2038-claim-submit', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${idToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ action: 'list_sds_resubmit' }),
          });
          const resubmitBody = await resubmitResponse.json().catch(() => ({}));
          if (resubmitResponse.ok && resubmitBody?.success) {
            resubmitEntries = (
              Array.isArray(resubmitBody.entries) ? resubmitBody.entries : []
            ) as UnsubmittedSdsRow[];
          }
        } catch {
          resubmitEntries = [];
        }
        setSdsResubmitRows(resubmitEntries);
        const preferId = clean(opts?.preferClientId2 || '');
        const preferIds = new Set(
          (opts?.preferClientId2s || []).map((id) => clean(id)).filter(Boolean)
        );
        if (preferId) preferIds.add(preferId);
        const preferMemberId = clean(opts?.preferMemberId || '');
        const matchesPrefer = (row: UnsubmittedSdsRow) =>
          preferIds.has(clean(row.clientId2)) ||
          (preferMemberId && clean(row.id) === preferMemberId);
        if (preferIds.size || preferMemberId) {
          const matched = entries.filter(matchesPrefer);
          setSelectedUnsubmittedPkIds(new Set(matched.map((row) => row.caspioClaimPkId)));
          const resubmitMatched = resubmitEntries.filter(matchesPrefer);
          // Individual resubmit: pre-check only this member's recent SDS claims.
          setSelectedSdsResubmitPkIds(new Set(resubmitMatched.map((row) => row.caspioClaimPkId)));
          if (!matched.length && !resubmitMatched.length) {
            toast({
              title: 'No SDS rows for this selection',
              description:
                'No blank Claim_Status claims in inventory under current DOS rules (last 3 months, ≤ today, ≥30 days after last claimed DOS, one claim per calendar month). Members with no Caspio rows need Preview & push first.',
            });
          } else if (!matched.length && resubmitMatched.length) {
            toast({
              title: 'Claims already marked Claim Submitted',
              description: `${resubmitMatched.length} recent SDS claim(s) for this member — download individually and upload to SDS again.`,
            });
          }
        } else if (opts?.selectAll !== false) {
          // Default: pre-check all blank rows so SDS EDI download works without an extra Select-all click.
          setSelectedUnsubmittedPkIds(new Set(entries.map((row) => row.caspioClaimPkId)));
          // Resubmit stays unchecked so staff pick Shannon / Perez claims one at a time.
          setSelectedSdsResubmitPkIds(new Set());
        } else {
          setSelectedUnsubmittedPkIds(new Set());
          setSelectedSdsResubmitPkIds(new Set());
        }
        setUnsubmittedSdsOpen(true);
        setSummaryUnsubmittedOpen(true);
        // Deep-link from old SDS Claims URL (?focus=sds) lands on the SDS batch panel.
        if (typeof document !== 'undefined') {
          window.requestAnimationFrame(() => {
            document
              .getElementById('claim-audit-sds-batch')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
      } catch (err: unknown) {
        toast({
          title: 'Could not load blank Claim_Status claims',
          description: String((err as { message?: string })?.message || err),
          variant: 'destructive',
        });
      } finally {
        setUnsubmittedSdsLoading(false);
      }
    },
    [auth.currentUser, toast]
  );

  // Old /admin/tools/kaiser-sds-claims redirects here with ?focus=sds.
  useEffect(() => {
    if (!isAdmin || isAdminLoading) return;
    if (searchParams.get('focus') !== 'sds') return;
    if (sdsFocusOpenedRef.current) return;
    sdsFocusOpenedRef.current = true;
    void loadUnsubmittedSdsBatch();
  }, [isAdmin, isAdminLoading, loadUnsubmittedSdsBatch, searchParams]);

  /** Open SDS checkbox selection for one queue member (blank Claim_Status already in Caspio). */
  const openSdsSelectionForMember = useCallback(
    (member: { id: string; clientId2?: string; name?: string }) => {
      // Use 'all' so pushed-awaiting members still expand even when claimableMonthCount is 0
      // (old 'claimable' coverage hid everyone except members who also had unpushed months).
      focusMemberInList({
        id: member.id,
        clientId2: member.clientId2,
        name: member.name,
        coverage: 'all',
      });
      void loadUnsubmittedSdsBatch({
        preferClientId2: member.clientId2,
        preferMemberId: member.id,
      });
    },
    [focusMemberInList, loadUnsubmittedSdsBatch]
  );

  const downloadUnsubmittedSdsEdi = useCallback(async () => {
    const pkIds = [...selectedUnsubmittedPkIds];
    if (!pkIds.length) {
      toast({
        title: 'Select claims for SDS',
        description: 'Check blank Claim_Status rows already in Caspio — do not re-push to Caspio.',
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
          action: 'edi_unsubmitted',
          claimPkIds: pkIds,
          fileName: `kaiser-t2038-sds-unsubmitted-${new Date().toISOString().slice(0, 10)}.edi`,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const edi = String(body.edi || '');
      if (!edi) {
        const skipped = Array.isArray(body.skipped) ? body.skipped : [];
        const reasons = skipped
          .slice(0, 4)
          .map((row: { memberName?: string; reason?: string }) =>
            [row.memberName, row.reason].filter(Boolean).join(': ')
          )
          .filter(Boolean);
        throw new Error(
          reasons.length
            ? `EDI empty — ${reasons.join(' · ')}${skipped.length > 4 ? '…' : ''}`
            : String(body.error || body.message || 'EDI builder returned an empty file.')
        );
      }
      if (Number(body.included || 0) <= 0 && !edi.trim()) {
        throw new Error('EDI builder returned an empty file.');
      }
      const blob = new Blob([edi], { type: 'text/plain;charset=utf-8' });
      downloadBlobFile(
        `kaiser-t2038-sds-unsubmitted-${new Date().toISOString().slice(0, 10)}.edi`,
        blob
      );
      setEdiFileLogRefresh((value) => value + 1);
      setLastSdsBatchPkIds(pkIds);
      setLastSdsBatchFileLogId(String(body.fileLogId || '').trim());
      setSelectedUnsubmittedPkIds(new Set(pkIds));
      setSdsSubmitDate(todayIsoDate());
      toast({
        title: 'Step 2 done — SDS EDI downloaded',
        description: `${body.included || pkIds.length} claim(s). Upload the file in SDS, then Step 3 marks Claim Submitted · Pending · today’s date.`,
      });
    } catch (err: unknown) {
      toast({
        title: 'SDS EDI failed',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsBuildingEdi(false);
    }
  }, [auth.currentUser, selectedUnsubmittedPkIds, toast]);

  const downloadSdsResubmitEdi = useCallback(
    async (pkIdsArg?: string[]) => {
      const pkIds = (pkIdsArg && pkIdsArg.length ? pkIdsArg : [...selectedSdsResubmitPkIds]).filter(
        Boolean
      );
      if (!pkIds.length) {
        toast({
          title: 'Select claims to resubmit',
          description: 'Check one claim (or a few) from the SDS resubmit list, then download 837P.',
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
            action: 'edi_resubmit',
            claimPkIds: pkIds,
            fileName: `kaiser-t2038-sds-resubmit-${pkIds.length === 1 ? pkIds[0] : 'batch'}-${new Date()
              .toISOString()
              .slice(0, 10)}.edi`,
          }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        const edi = String(body.edi || '');
        if (!edi) {
          throw new Error(String(body.error || body.message || 'EDI builder returned an empty file.'));
        }
        const blob = new Blob([edi], { type: 'text/plain;charset=utf-8' });
        downloadBlobFile(
          `kaiser-t2038-sds-resubmit-${pkIds.length === 1 ? pkIds[0] : 'batch'}-${new Date()
            .toISOString()
            .slice(0, 10)}.edi`,
          blob
        );
        setEdiFileLogRefresh((value) => value + 1);
        toast({
          title: 'SDS resubmit EDI ready',
          description: `${body.included || pkIds.length} claim(s) — upload in SDS. Caspio status stays as-is unless you reopen blank Claim_Status first.`,
        });
      } catch (err: unknown) {
        toast({
          title: 'SDS resubmit EDI failed',
          description: String((err as { message?: string })?.message || err),
          variant: 'destructive',
        });
      } finally {
        setIsBuildingEdi(false);
      }
    },
    [auth.currentUser, selectedSdsResubmitPkIds, toast]
  );

  const reopenSelectedSdsClaims = useCallback(async () => {
    const pkIds = [...selectedSdsResubmitPkIds];
    if (!pkIds.length) {
      toast({
        title: 'Nothing selected',
        description: 'Select the SDS claims that did not submit correctly.',
        variant: 'destructive',
      });
      return;
    }
    const ok = window.confirm(
      `Reopen ${pkIds.length} Caspio claim row${pkIds.length === 1 ? '' : 's'} to blank Claim_Status?\n\nUse this when SDS rejected the first upload. After a successful SDS transmit, Update Caspio again.`
    );
    if (!ok) return;
    const user = auth.currentUser;
    if (!user) return;
    setIsReopeningSds(true);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'reopen_sds_unsubmitted', claimPkIds: pkIds }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || body?.message || `HTTP ${response.status}`));
      }
      toast({
        title: 'Claim_Status reopened',
        description: `${body.updatedCount || pkIds.length} claim(s) are blank again — download SDS EDI, upload, then Update Caspio.`,
      });
      await loadUnsubmittedSdsBatch({ selectAll: false });
      void load('incremental', { silent: true, forceCaspio: true });
    } catch (err: unknown) {
      toast({
        title: 'Could not reopen Claim_Status',
        description: String((err as { message?: string })?.message || err),
        variant: 'destructive',
      });
    } finally {
      setIsReopeningSds(false);
    }
  }, [auth.currentUser, load, loadUnsubmittedSdsBatch, selectedSdsResubmitPkIds, toast]);

  const markSdsSubmittedForPkIds = useCallback(
    async (
      pkIdsInput: string[],
      opts?: { label?: string; fileLogId?: string; override?: boolean }
    ) => {
      const pkIds = [...new Set(pkIdsInput.map((id) => String(id || '').trim()).filter(Boolean))];
      if (!pkIds.length) {
        toast({
          title: 'No claim PKs on this batch',
          description:
            opts?.label ||
            'This generated file log has no Caspio PK_IDs stored — download a new SDS EDI batch and use Step 3.',
          variant: 'destructive',
        });
        return;
      }
      // Step 3 always stamps today's date into Claim_Submit_Date_To_MCP.
      const submitDate = todayIsoDate();
      setSdsSubmitDate(submitDate);
      const ok = window.confirm(
        `${opts?.override ? 'Override — re-mark' : 'Mark'} ${pkIds.length} claim${
          pkIds.length === 1 ? '' : 's'
        } in Caspio after SDS upload?\n\nClaim_Status → Claim Submitted\nClaim_Acceptance → Pending\nClaim_Submit_Date_To_MCP → ${submitDate}`
      );
      if (!ok) return;
      const user = auth.currentUser;
      if (!user) return;
      setIsMarkingSdsSubmitted(true);
      const postMark = async (forceAlreadySubmitted: boolean) => {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: 'mark_sds_submitted',
            claimPkIds: pkIds,
            claimSubmitToMcp: submitDate,
            fileLogId: opts?.fileLogId || lastSdsBatchFileLogId || undefined,
            forceAlreadySubmitted,
            override: Boolean(opts?.override),
          }),
        });
        return { response, body: await response.json().catch(() => ({})) };
      };
      try {
        // Always check live Caspio first so already-marked claims get a warning.
        let { response, body } = await postMark(false);
        if (
          (response.status === 409 || body?.needsConfirmAlreadyMarked) &&
          Array.isArray(body?.alreadyMarked) &&
          body.alreadyMarked.length
        ) {
          const sample = (body.alreadyMarked as Array<{
            memberName?: string;
            dateOfService?: string;
            pkId?: string;
            claimAcceptance?: string;
            claimSubmitToMcp?: string;
          }>)
            .slice(0, 8)
            .map((row) =>
              [
                row.memberName,
                row.dateOfService ? `DOS ${row.dateOfService}` : '',
                row.pkId ? `PK ${row.pkId}` : '',
                row.claimAcceptance ? `Acceptance ${row.claimAcceptance}` : '',
                row.claimSubmitToMcp ? `Submit ${row.claimSubmitToMcp}` : '',
              ]
                .filter(Boolean)
                .join(' · ')
            )
            .join('\n');
          const proceed = window.confirm(
            `Warning: ${body.alreadyMarkedCount || body.alreadyMarked.length} claim(s) already have Claim_Status = Claim Submitted (Step 3 was done before).\n\n${sample}${
              body.alreadyMarked.length > 8 ? '\n…' : ''
            }\n\nOverwrite Claim_Acceptance = Pending and Claim_Submit_Date_To_MCP = ${submitDate}?`
          );
          if (!proceed) {
            toast({
              title: 'Step 3 cancelled',
              description: 'Existing Claim Submitted rows were left unchanged.',
            });
            return;
          }
          ({ response, body } = await postMark(true));
        }
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || body?.message || `HTTP ${response.status}`));
        }
        toast({
          title: 'Caspio updated',
          description: `${body.updatedCount || pkIds.length} claim(s) · Claim_Status = Claim Submitted · Claim_Acceptance = Pending · Claim_Submit_Date_To_MCP ${body.claimSubmitToMcp || submitDate}.`,
        });
        setSelectedUnsubmittedPkIds(new Set());
        setLastSdsBatchPkIds([]);
        setLastSdsBatchFileLogId('');
        setEdiFileLogRefresh((value) => value + 1);
        await loadUnsubmittedSdsBatch();
        void load('incremental', { silent: true, forceCaspio: true });
      } catch (err: unknown) {
        toast({
          title: 'Could not mark SDS submitted',
          description: String((err as { message?: string })?.message || err),
          variant: 'destructive',
        });
      } finally {
        setIsMarkingSdsSubmitted(false);
      }
    },
    [auth.currentUser, lastSdsBatchFileLogId, load, loadUnsubmittedSdsBatch, toast]
  );

  const markSelectedSdsSubmitted = useCallback(async () => {
    // After SDS EDI download, Step 3 marks every claim in that file.
    const usingLastBatch = lastSdsBatchPkIds.length > 0;
    const pkIds = usingLastBatch ? [...lastSdsBatchPkIds] : [...selectedUnsubmittedPkIds];
    if (!pkIds.length) {
      toast({
        title: 'Download SDS EDI first',
        description: 'Step 2 downloads the batch; Step 3 then updates Caspio for those claims.',
        variant: 'destructive',
      });
      return;
    }
    await markSdsSubmittedForPkIds(pkIds, { fileLogId: lastSdsBatchFileLogId || undefined });
  }, [
    lastSdsBatchFileLogId,
    lastSdsBatchPkIds,
    markSdsSubmittedForPkIds,
    selectedUnsubmittedPkIds,
    toast,
  ]);

  const saveMonthDisposition = async (
    row: KaiserT2038ClaimAuditRow,
    monthKey: string,
    opts: { disposition?: MonthDisposition; clear?: boolean }
  ) => {
    const user = auth.currentUser;
    if (!user) return;
    const draftKey = `${row.clientId2}__${monthKey}`;
    const clear = Boolean(opts.clear);
    const disposition: MonthDisposition = opts.disposition || 'justified';
    const cell = row.months?.find((month) => month.monthKey === monthKey);
    const noNotes = cell?.noteEvidence === 'no_notes';
    const reason =
      disposition === 'claimable'
        ? noNotes
          ? DEFAULT_CLAIMABLE_OVERRIDE_REASON
          : DEFAULT_CLAIMABLE_REASON
        : DEFAULT_JUSTIFY_REASON;
    setSavingKey(draftKey);
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-audit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          clientId2: row.clientId2,
          monthKey,
          disposition: clear ? undefined : disposition,
          reason: clear ? '' : reason,
          clear,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      toast({
        title: clear
          ? 'Cleared'
          : disposition === 'claimable'
            ? noNotes
              ? 'Marked claimable (staff override)'
              : 'Marked claimable'
            : 'Marked no-claim',
        description: `${row.memberName} · ${monthKey}${
          disposition === 'claimable' && noNotes ? ' · no notes that month' : ''
        }`,
      });
      void loadMemberActivity(row.clientId2, { force: true });
      setRows((prev) => {
        const next = prev.map((item) => {
          if (item.clientId2 !== row.clientId2) return item;
          const months = item.months.map((month) => {
            if (month.monthKey !== monthKey) return month;
            if (clear) {
              if (month.claimDates.length > 0) {
                return {
                  ...month,
                  status: 'claimed' as const,
                  justificationReason: '',
                  justifiedBy: '',
                  justifiedAt: '',
                };
              }
              // Fall back to note evidence when staff clears a manual disposition.
              if (month.noteEvidence === 'has_notes') {
                return {
                  ...month,
                  status: 'claimable' as const,
                  justificationReason: DEFAULT_NOTES_CLAIMABLE_REASON,
                  justifiedBy: '',
                  justifiedAt: '',
                };
              }
              if (month.noteEvidence === 'no_notes') {
                return {
                  ...month,
                  status: 'justified' as const,
                  justificationReason: DEFAULT_NO_WORK_REASON,
                  justifiedBy: '',
                  justifiedAt: '',
                };
              }
              return {
                ...month,
                status: 'missing' as const,
                justificationReason: '',
                justifiedBy: '',
                justifiedAt: '',
              };
            }
            return {
              ...month,
              status: disposition === 'claimable' ? ('claimable' as const) : ('justified' as const),
              justificationReason: reason,
              justifiedBy: String(body?.justification?.justifiedBy || user.displayName || user.email || 'Admin'),
              justifiedAt: String(body?.justification?.updatedAt || new Date().toISOString()),
            };
          });
          const openMissingFromGrid = months.filter((m) => m.status === 'missing').length;
          const justifiedMonthCount = months.filter((m) => m.status === 'justified').length;
          const claimedMonthCount = months.filter((m) => m.status === 'claimed').length;
          const claimableMonthCount = months.filter((m) => isUnpushedClaimableMonth(m)).length;
          const noWorkMonthCount = months.filter(
            (m) => m.status === 'justified' && isNoWorkJustification(m.justificationReason)
          ).length;
          const resolvedCount = months.filter(
            (m) => m.status === 'justified' || m.status === 'claimable'
          ).length;
          return {
            ...item,
            months,
            claimedMonthCount,
            justifiedMonthCount,
            claimableMonthCount,
            noWorkMonthCount,
            missingMonthCount: item.noClaimsYet ? 1 : openMissingFromGrid + resolvedCount,
            openMissingMonthCount: item.noClaimsYet ? 1 : openMissingFromGrid,
            claimsComplete: !item.noClaimsYet && months.length > 0 && openMissingFromGrid === 0,
          };
        });
        setSummary(summarizeKaiserT2038ClaimAudit(next) as Summary);
        return next;
      });
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Could not save',
        description: String((err as { message?: string })?.message || 'Save failed'),
      });
    } finally {
      setSavingKey('');
    }
  };

  return {
    birthdateForRow,
    exportRowsForMembers,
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
  };
}
