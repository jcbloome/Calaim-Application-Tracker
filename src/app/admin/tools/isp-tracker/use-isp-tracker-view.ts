import type { IspTrackerState } from './use-isp-tracker-state';
import { ISP_STEPS, ISP_TRACKER_STEPS, actionNeededForRow, clean, currentStepKey, getStepStatus, isCompletedRow, isIspPacketComplete, isSentToIlsRow, memberLastNameSortKey, personSearchBlob, personSearchMatches, sentToIlsSortMs } from './isp-tracker-helpers';
import { useMemo } from 'react';

export function useIspTrackerView({ state }: { state: IspTrackerState }) {
  const { rows, stepFilter, listSort, search, actionFilter, showPendingOnly, stageIconFilterMode, setShowPendingOnly, setActionFilter, setListSort, setStepFilter, setStageIconFilterMode } = state;

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: 0,
      completed: 0,
      returned: 0,
      sent_to_ils: 0,
    };
    for (const step of ISP_TRACKER_STEPS) counts[step.key] = 0;
    for (const row of rows) {
      if (isCompletedRow(row)) {
        if (isSentToIlsRow(row)) counts.sent_to_ils += 1;
        counts.completed += 1;
        continue;
      }
      counts.all += 1;
      if (ISP_TRACKER_STEPS.some((step) => getStepStatus(row, step.key) === 'Returned')) {
        counts.returned += 1;
      }
      const key = currentStepKey(row);
      if (key === 'sent_to_ils') {
        // Final done, waiting on ILS mark — count under Final.
        counts.final_download = (counts.final_download || 0) + 1;
      } else {
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    return counts;
  }, [rows]);

  const stageCompleteCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const step of ISP_TRACKER_STEPS) {
      counts[step.key] = rows.filter(
        (row) => !isCompletedRow(row) && getStepStatus(row, step.key) === 'Completed'
      ).length;
    }
    return counts;
  }, [rows]);

  const actionCounts = useMemo(() => {
    const counts = { msw: 0, admin: 0, rn: 0, none: 0 };
    for (const row of rows) {
      if (isCompletedRow(row)) continue;
      const action = actionNeededForRow(row);
      counts[action] += 1;
    }
    return counts;
  }, [rows]);

  const viewingSentToIls =
    stepFilter === 'sent_to_ils' ||
    stepFilter === 'completed' ||
    listSort === 'ils_newest' ||
    listSort === 'ils_oldest';
  /** Browse/search across all ISPs including Sent to ILS archive. */
  const viewingGlobal = stepFilter === 'global' || Boolean(clean(search));

  const filteredRows = useMemo(() => {
    const q = clean(search).toLowerCase();
    const showIlsArchive = viewingSentToIls;
    const showGlobal = stepFilter === 'global' || Boolean(q);
    const filtered = rows.filter((row) => {
      if (q) {
        const hay = personSearchBlob(
          row.memberName,
          row.memberMrn,
          row.uploaderName,
          row.swName,
          row.swEmail,
          row.sentToSwRecipient,
          row.staffName,
          row.rnName,
          row.workflowStatus,
          row.latestActivityLabel,
          row.sentToSwLabel,
          row.lastActionReminderLabel,
          row.swViewedBy
        );
        if (!personSearchMatches(hay, q)) return false;
        // Name/MRN search is always global — do not hide Sent to ILS matches.
        return true;
      }
      if (showIlsArchive) {
        return stepFilter === 'completed' ? isCompletedRow(row) : isSentToIlsRow(row);
      }
      if (showGlobal) {
        // All ISPs including Completed / Sent to ILS; still allow action filter.
        if (actionFilter !== 'all' && actionNeededForRow(row) !== actionFilter) return false;
        return true;
      }
      // Default tracker: hide completed (Final done) and Sent to ILS packets.
      if (isCompletedRow(row)) return false;
      if (showPendingOnly && isIspPacketComplete(row)) return false;
      if (stepFilter === 'returned') {
        if (!ISP_TRACKER_STEPS.some((step) => getStepStatus(row, step.key) === 'Returned')) return false;
      } else if (stepFilter !== 'all' && stepFilter !== 'global') {
        if (stageIconFilterMode === 'complete') {
          if (getStepStatus(row, stepFilter) !== 'Completed') return false;
        } else {
          // Action needed at this stage (current pending step).
          let key = currentStepKey(row);
          if (key === 'sent_to_ils') key = 'final_download';
          if (key !== stepFilter) return false;
        }
      }
      if (actionFilter !== 'all' && actionNeededForRow(row) !== actionFilter) return false;
      return true;
    });
    if (listSort === 'none') return filtered;
    if (listSort === 'ils_newest' || listSort === 'ils_oldest') {
      const dir = listSort === 'ils_newest' ? -1 : 1;
      return [...filtered].sort((a, b) => {
        const aMs = sentToIlsSortMs(a);
        const bMs = sentToIlsSortMs(b);
        if (aMs !== bMs) {
          if (aMs === 0) return 1;
          if (bMs === 0) return -1;
          return (aMs - bMs) * dir;
        }
        return (
          memberLastNameSortKey(a.memberName).localeCompare(memberLastNameSortKey(b.memberName)) ||
          clean(a.memberName).localeCompare(clean(b.memberName))
        );
      });
    }
    if (listSort === 'requested_newest' || listSort === 'requested_oldest') {
      const dir = listSort === 'requested_newest' ? -1 : 1;
      return [...filtered].sort((a, b) => {
        const aMs = a.sentToSwAtMs > 0 ? a.sentToSwAtMs : 0;
        const bMs = b.sentToSwAtMs > 0 ? b.sentToSwAtMs : 0;
        if (aMs !== bMs) {
          // Rows with no sent/requested date sink to the end for both directions.
          if (aMs === 0) return 1;
          if (bMs === 0) return -1;
          return (aMs - bMs) * dir;
        }
        return (
          memberLastNameSortKey(a.memberName).localeCompare(memberLastNameSortKey(b.memberName)) ||
          clean(a.memberName).localeCompare(clean(b.memberName))
        );
      });
    }
    const dir = listSort === 'name_asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const lastCmp =
        memberLastNameSortKey(a.memberName).localeCompare(memberLastNameSortKey(b.memberName)) * dir;
      if (lastCmp !== 0) return lastCmp;
      return clean(a.memberName).localeCompare(clean(b.memberName)) * dir;
    });
  }, [
    rows,
    search,
    showPendingOnly,
    stepFilter,
    actionFilter,
    listSort,
    stageIconFilterMode,
    viewingSentToIls,
  ]);

  const stepFilterLabel = useMemo(() => {
    if (stepFilter === 'completed') return 'Completed';
    if (viewingSentToIls) return 'Sent to ILS';
    if (stepFilter === 'global' || clean(search)) return 'Global';
    if (stepFilter === 'all') return 'Active';
    if (stepFilter === 'returned') return 'Sent back';
    return ISP_STEPS.find((step) => step.key === stepFilter)?.label || 'Stage';
  }, [stepFilter, viewingSentToIls, search]);

  const applyStageIconFilter = (stepKey: string) => {
    setShowPendingOnly(false);
    setActionFilter('all');
    // Leave ILS archive when filtering active stages.
    if (listSort === 'ils_newest' || listSort === 'ils_oldest') {
      setListSort('name_asc');
    }
    if (stepFilter === stepKey) {
      // Second click clears → native tracker (no stage filter).
      setStepFilter('all');
      setStageIconFilterMode('action_needed');
      return;
    }
    setStepFilter(stepKey);
    setStageIconFilterMode('action_needed');
  };

  const clearStageFilters = () => {
    setStepFilter('all');
    setActionFilter('all');
    setShowPendingOnly(false);
    setStageIconFilterMode('action_needed');
    if (listSort === 'ils_newest' || listSort === 'ils_oldest') {
      setListSort('name_asc');
    }
  };

  const showGlobalIspList = () => {
    setStepFilter('global');
    setShowPendingOnly(false);
    setActionFilter('all');
    if (listSort === 'ils_newest' || listSort === 'ils_oldest') {
      setListSort('name_asc');
    }
  };

  const showCompletedList = () => {
    setStepFilter('completed');
    setShowPendingOnly(false);
    setActionFilter('all');
    if (listSort === 'ils_newest' || listSort === 'ils_oldest') {
      setListSort('name_asc');
    }
  };

  const showSentToIlsArchive = (sort: 'ils_newest' | 'ils_oldest' = 'ils_newest') => {
    setStepFilter('sent_to_ils');
    setShowPendingOnly(false);
    setActionFilter('all');
    setListSort(sort);
  };

  return {
    stageCounts,
    stageCompleteCounts,
    actionCounts,
    viewingSentToIls,
    viewingGlobal,
    filteredRows,
    stepFilterLabel,
    applyStageIconFilter,
    clearStageFilters,
    showGlobalIspList,
    showCompletedList,
    showSentToIlsArchive,
  };
}
