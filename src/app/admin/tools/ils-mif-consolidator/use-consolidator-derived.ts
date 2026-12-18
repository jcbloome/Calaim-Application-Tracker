import type { ConsolidatorState } from './components/use-consolidator-state';
import { type IlsMifAuditAction, IlsMifMasterRow, ilsMifNeedsStatusUpdate, ilsMifRowHasMifSourceData, ilsMifRowNeedsAuthorizedUpdate, ilsMifRowNeedsT2038ReceivedUpdate, isIlsMifCaspioAuthorizedStatus, isIlsMifCreateAppCandidate, isIlsMifRowCaspioCalAimPending, isIlsMifRowInCaspio, isIlsMifRowSouthernNotInCaspio, isNorthernCounty, resolveIlsMifAuthorizationFields } from '@/lib/ils-mif-parse';
import { addIlsMifAuditDoc } from '@/lib/log-change-event';
import { buildIlsMifDedupeKey } from './components/consolidator-types';
import { collectPossibleDeclinedDocIds, memberKey } from './components/consolidator-helpers';
import { serverTimestamp } from 'firebase/firestore';
import { useEffect, useMemo } from 'react';
import { useFirestore, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';

export function useConsolidatorDerived({ state, toast, firestore, user, masterListAnchorRef }: { state: ConsolidatorState; toast: ReturnType<typeof useToast>['toast']; firestore: ReturnType<typeof useFirestore>; user: ReturnType<typeof useUser>['user']; masterListAnchorRef: import('react').RefObject<HTMLDivElement> }) {
  const { setRows, setAuditEvents, rows, declinedMembers, spreadsheetDuplicateLines, hasCheckedCaspio, declinedKeys, queryText, filter, northernOnly, setMasterPage, masterPageSize, masterPage, selected, declinedCaspioStatusById, setSelected } = state;

  const copyText = async (label: string, value: string) => {
    const textValue = String(value || '').trim();
    if (!textValue) {
      toast({
        variant: 'destructive',
        title: 'Nothing to copy',
        description: `${label} is empty on this MIF line.`,
      });
      return;
    }
    try {
      await navigator.clipboard.writeText(textValue);
      toast({ title: 'Copied', description: `${label}: ${textValue}` });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Copy failed',
        description: 'Clipboard permission was denied.',
      });
    }
  };

  const scrollToMasterList = () => {
    window.setTimeout(() => {
      masterListAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

          const patchMasterRowAuthFields = (
    rowId: string,
    patch: Partial<
      Pick<
        IlsMifMasterRow,
        | 'authorizationNumberT2038'
        | 'authorizationStartT2038'
        | 'authorizationEndT2038'
        | 'sourceFileName'
        | 'markKaiserInactive'
      >
    >
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const next = { ...row, ...patch };
        return { ...next, ...resolveIlsMifAuthorizationFields(next) };
      })
    );
  };

      const writeIlsMifAudit = async (
    action: IlsMifAuditAction,
    summary: string,
    extra?: Record<string, unknown>
  ) => {
    if (!firestore) return;
    try {
      const atIso = new Date().toISOString();
      const actor = user?.email || user?.uid || '';
      const details = { ...(extra || {}) };
      const ref = await addIlsMifAuditDoc(firestore, {
        action,
        summary,
        atIso,
        atServer: serverTimestamp(),
        actor,
        ...details,
      });
      setAuditEvents((prev) =>
        [{ id: ref.id, action, summary, atIso, actor, details }, ...prev].slice(0, 40)
      );
    } catch (error) {
      console.warn('ILS MIF audit log write failed:', error);
    }
  };

  /**
   * Caspio-matched but not Authorized, with no MIF auth and no MIF file data — only requested in
   * Caspio (tracked under T2038 Requested in the Kaiser Tracker), so not consolidator work.
   */
  const listedRows = useMemo(
    () =>
      rows.filter((row) => {
        if (!row.caspioExists || isIlsMifCaspioAuthorizedStatus(row.caspioCalAIMStatus)) return true;
        if (resolveIlsMifAuthorizationFields(row).authorizationNumberT2038) return true;
        return ilsMifRowHasMifSourceData(row);
      }),
    [rows]
  );

  const declinedAtByKey = useMemo(() => {
    const map = new Map<string, { declinedAtIso: string; sourceType: string }>();
    declinedMembers.forEach((declined) => {
      const info = {
        declinedAtIso: declined.declinedAtIso || '',
        sourceType: declined.sourceType || '',
      };
      collectPossibleDeclinedDocIds(declined).forEach((id) => {
        if (!id) return;
        const existing = map.get(id);
        if (!existing || (info.declinedAtIso && info.declinedAtIso > (existing.declinedAtIso || ''))) {
          map.set(id, info);
        }
      });
      const rawKey = buildIlsMifDedupeKey({
        clientId2: declined.clientId2,
        memberMrn: declined.memberMrn,
        memberMediCalNum: declined.memberMediCalNum,
        memberFirstName: declined.memberFirstName,
        memberLastName: declined.memberLastName,
        memberDob: declined.memberDob,
      });
      if (rawKey) {
        const existing = map.get(rawKey);
        if (!existing || (info.declinedAtIso && info.declinedAtIso > (existing.declinedAtIso || ''))) {
          map.set(rawKey, info);
        }
      }
    });
    return map;
  }, [declinedMembers]);

  const declinedInfoForRow = (row: Pick<
    IlsMifMasterRow,
    'rowId' | 'memberMrn' | 'memberMediCalNum' | 'memberFirstName' | 'memberLastName' | 'memberDob' | 'clientId2'
  >) => {
    for (const id of collectPossibleDeclinedDocIds({
      id: row.rowId,
      dedupeKey: memberKey(row),
      clientId2: row.clientId2,
      memberMrn: row.memberMrn,
      memberMediCalNum: row.memberMediCalNum,
      memberFirstName: row.memberFirstName,
      memberLastName: row.memberLastName,
      memberDob: row.memberDob,
    })) {
      const hit = declinedAtByKey.get(id);
      if (hit) return hit;
    }
    return declinedAtByKey.get(memberKey(row)) || null;
  };

  const totals = useMemo(() => {
    const duplicateSpreadsheetLines = spreadsheetDuplicateLines;
    const incomplete = listedRows.filter((r) => r.mergeStatus === 'incomplete').length;
    // Include already-denied Northern members so monthly MIF updates still list them.
    const isNorthernOnList = (r: IlsMifMasterRow) =>
      isNorthernCounty(r.memberCounty) &&
      !r.caspioExists &&
      !r.caspioOtherPlanExists &&
      r.mergeStatus !== 'already_in_caspio';
    const northern = hasCheckedCaspio ? listedRows.filter(isNorthernOnList).length : 0;
    const northernNeedingDenial = hasCheckedCaspio
      ? listedRows.filter((r) => isNorthernOnList(r) && !declinedKeys.has(memberKey(r))).length
      : 0;
    const declined = listedRows.filter((r) => declinedKeys.has(memberKey(r))).length;
    const total = listedRows.length;
    const unique = hasCheckedCaspio
      ? listedRows.filter(
          (r) =>
            r.mergeStatus === 'unique' &&
            !r.caspioOtherPlanExists &&
            !declinedKeys.has(memberKey(r))
        ).length
      : 0;
    // S. California + Sacramento only — Northern CA is counted under Northern not in Caspio.
    const createApp = hasCheckedCaspio
      ? listedRows.filter(
          (r) =>
            !isNorthernCounty(r.memberCounty) &&
            isIlsMifCreateAppCandidate(r, declinedKeys.has(memberKey(r)))
        ).length
      : 0;
    const caspio = hasCheckedCaspio
      ? listedRows.filter((r) => r.mergeStatus === 'already_in_caspio').length
      : 0;
    const needsAuthorized = hasCheckedCaspio
      ? listedRows.filter((r) => ilsMifRowNeedsAuthorizedUpdate(r)).length
      : 0;
    const needsT2038Received = hasCheckedCaspio
      ? listedRows.filter((r) => ilsMifRowNeedsT2038ReceivedUpdate(r)).length
      : 0;
    const statusUpdates = hasCheckedCaspio
      ? listedRows.filter((r) => ilsMifNeedsStatusUpdate(r)).length
      : 0;
    // Create App candidates only — denied members belong under Northern not in Caspio / Declined, not here.
    const notInCaspioIncludingSkeleton = hasCheckedCaspio
      ? listedRows.filter(
          (r) => isIlsMifRowSouthernNotInCaspio(r) && !declinedKeys.has(memberKey(r))
        ).length
      : 0;
    const notInCaspioAll = notInCaspioIncludingSkeleton;
    const alreadyHaveSkeleton = Math.max(0, notInCaspioIncludingSkeleton - createApp);
    const caspioPending = hasCheckedCaspio
      ? listedRows.filter((r) => isIlsMifRowCaspioCalAimPending(r)).length
      : 0;
    return {
      total,
      unique,
      createApp,
      caspio,
      notInCaspioAll,
      alreadyHaveSkeleton,
      caspioPending,
      needsAuthorized,
      needsT2038Received,
      statusUpdates,
      duplicateSpreadsheetLines,
      incomplete,
      northern,
      northernNeedingDenial,
      declined,
    };
  }, [listedRows, declinedKeys, hasCheckedCaspio, spreadsheetDuplicateLines]);

  const visibleRows = useMemo(() => {
    const needle = queryText.trim().toLowerCase();
    const matchesSearch = (row: IlsMifMasterRow) => {
      if (!needle) return true;
      const fullName = `${row.memberFirstName} ${row.memberLastName}`.trim();
      const reverseName = `${row.memberLastName} ${row.memberFirstName}`.trim();
      const haystack = [
        row.memberFirstName,
        row.memberLastName,
        fullName,
        reverseName,
        row.memberMrn,
        row.memberMediCalNum,
        row.memberDob,
        row.memberCounty,
        row.clientId2,
        row.memberPhone,
        row.memberEmail,
        row.sourceFileName,
        row.caspioMatchLabel,
        row.statusNote,
        row.skeletonApplicationId,
        row.authorizationNumberT2038,
        row.authorizationStartT2038,
        row.authorizationEndT2038,
        row.dateReceivedRequestForAuthorization,
        row.dateOfReferralAuthorizationDecision,
      ]
        .join(' ')
        .toLowerCase();
      // Allow multi-token search (e.g. "smith 12345")
      return needle.split(/\s+/).filter(Boolean).every((token) => haystack.includes(token));
    };

    return listedRows.filter((row) => {
      // Member search looks across the full master (not only the active status filter).
      if (needle) {
        if (filter === 'duplicates') {
          return row.mergeStatus === 'duplicate_in_batch' && matchesSearch(row);
        }
        if (row.mergeStatus === 'duplicate_in_batch') return false;
        return matchesSearch(row);
      }

      if (northernOnly) {
        if (!isNorthernCounty(row.memberCounty)) return false;
        if (hasCheckedCaspio && (row.caspioExists || row.mergeStatus === 'already_in_caspio')) return false;
        // Keep already-denied Northern members visible with Denied badge + date.
      }
      // "Total" / All = full master list (one row per member)
      if (filter === 'duplicates') return false;
      if (filter === 'not-in-caspio' || filter === 'new') {
        if (!hasCheckedCaspio) return false;
        // Denied members are listed under Northern not in Caspio / Declined — not here.
        if (declinedKeys.has(memberKey(row))) return false;
        // Include Create App candidates and not-in-Caspio rows that already have a skeleton.
        // Southern California + Sacramento only; Northern CA stays under Northern not in Caspio.
        if (!isIlsMifRowSouthernNotInCaspio(row) || row.mergeStatus === 'duplicate_in_batch') return false;
      }
      if (filter === 'caspio') {
        if (!hasCheckedCaspio || row.mergeStatus !== 'already_in_caspio') return false;
      }
      if (filter === 'caspio-pending') {
        if (!hasCheckedCaspio || !isIlsMifRowCaspioCalAimPending(row)) return false;
      }
      if (filter === 'status-updates') {
        if (!hasCheckedCaspio || !ilsMifNeedsStatusUpdate(row) || row.mergeStatus === 'duplicate_in_batch') {
          return false;
        }
      }
      if (filter === 'incomplete' && row.mergeStatus !== 'incomplete') return false;
      if (filter === 'northern') {
        if (row.mergeStatus === 'duplicate_in_batch' || !isNorthernCounty(row.memberCounty)) return false;
        if (!hasCheckedCaspio) return false;
        if (row.caspioExists || row.caspioOtherPlanExists || row.mergeStatus === 'already_in_caspio') {
          return false;
        }
        // Include denied members so monthly consolidator updates still show them with date.
      }
      if (filter === 'declined') {
        if (row.mergeStatus === 'duplicate_in_batch' || !declinedKeys.has(memberKey(row))) return false;
      }
      return true;
    });
  }, [listedRows, filter, queryText, northernOnly, declinedKeys, hasCheckedCaspio]);

  useEffect(() => {
    setMasterPage(0);
  }, [filter, queryText, northernOnly, rows.length, masterPageSize]);

  const effectiveMasterPageSize =
    masterPageSize === 'all' ? Math.max(visibleRows.length, 1) : masterPageSize;
  const masterPageCount = Math.max(1, Math.ceil(visibleRows.length / effectiveMasterPageSize));
  const pagedVisibleRows = useMemo(() => {
    const start = masterPage * effectiveMasterPageSize;
    return visibleRows.slice(start, start + effectiveMasterPageSize);
  }, [visibleRows, masterPage, effectiveMasterPageSize]);

  const selectedNorthernForDecline = useMemo(
    () =>
      rows.filter(
        (row) =>
          selected[row.rowId] &&
          isNorthernCounty(row.memberCounty) &&
          !row.caspioExists &&
          !row.caspioOtherPlanExists &&
          row.mergeStatus !== 'already_in_caspio' &&
          !declinedKeys.has(memberKey(row))
      ),
    [rows, selected, declinedKeys]
  );

  const selectedDeclinedRows = useMemo(
    () => rows.filter((row) => selected[row.rowId] && declinedKeys.has(memberKey(row))),
    [rows, selected, declinedKeys]
  );

  const declinedCaspioDisplayById = useMemo(() => {
    const masterByKey = new Map<string, IlsMifMasterRow>();
    rows.forEach((row) => {
      const keys = collectPossibleDeclinedDocIds({
        clientId2: row.clientId2 || row.caspioMatchedClientId2,
        memberMrn: row.memberMrn,
        memberMediCalNum: row.memberMediCalNum,
        memberFirstName: row.memberFirstName,
        memberLastName: row.memberLastName,
        memberDob: row.memberDob,
      });
      keys.forEach((key) => masterByKey.set(key, row));
      const rawKey = memberKey(row);
      if (rawKey) masterByKey.set(rawKey, row);
    });

    const out: Record<string, { inCaspio: boolean | null; label: string }> = {};
    declinedMembers.forEach((declined) => {
      const probed = declinedCaspioStatusById[declined.id];
      if (probed) {
        out[declined.id] = probed;
        return;
      }
      const hit =
        collectPossibleDeclinedDocIds(declined)
          .map((key) => masterByKey.get(key))
          .find(Boolean) ||
        masterByKey.get(
          memberKey({
            memberMrn: declined.memberMrn,
            memberMediCalNum: declined.memberMediCalNum,
            memberFirstName: declined.memberFirstName,
            memberLastName: declined.memberLastName,
          })
        );
      if (hit) {
        const inCaspio = isIlsMifRowInCaspio(hit);
        out[declined.id] = {
          inCaspio,
          label: inCaspio
            ? String(
                hit.caspioMatchLabel ||
                  hit.caspioMatchedClientId2 ||
                  hit.caspioCalAIMStatus ||
                  'In Caspio'
              )
            : 'Not in Caspio',
        };
        return;
      }
      out[declined.id] = {
        inCaspio: null,
        label: 'Check Caspio',
      };
    });
    return out;
  }, [rows, declinedMembers, declinedCaspioStatusById]);

  const selectedNewRows = useMemo(
    () =>
      rows.filter(
        (row) => selected[row.rowId] && isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))
      ),
    [rows, selected, declinedKeys]
  );

  /** All remaining Create App candidates (no skeleton yet) — not only currently selected. */
  const remainingNewForCreateApp = useMemo(
    () => rows.filter((row) => isIlsMifCreateAppCandidate(row, declinedKeys.has(memberKey(row)))),
    [rows, declinedKeys]
  );

  const selectedVisibleRows = useMemo(
    () => visibleRows.filter((row) => selected[row.rowId]),
    [visibleRows, selected]
  );

  const selectedServiceDeliveryRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          selected[row.rowId] &&
          row.mergeStatus !== 'duplicate_in_batch' &&
          row.mergeStatus !== 'incomplete'
      ),
    [rows, selected]
  );

    const pendingAuthorizeCandidates = useMemo(
    () =>
      rows.filter(
        (row) =>
          row.mergeStatus !== 'duplicate_in_batch' &&
          row.mergeStatus !== 'incomplete' &&
          ilsMifRowNeedsAuthorizedUpdate(row)
      ),
    [rows]
  );

  const pendingT2038ReceivedCandidates = useMemo(
    () =>
      rows.filter(
        (row) =>
          row.mergeStatus !== 'duplicate_in_batch' &&
          row.mergeStatus !== 'incomplete' &&
          ilsMifRowNeedsT2038ReceivedUpdate(row)
      ),
    [rows]
  );

  const allVisibleSelected =
    visibleRows.length > 0 && selectedVisibleRows.length === visibleRows.length;
  const someVisibleSelected =
    selectedVisibleRows.length > 0 && selectedVisibleRows.length < visibleRows.length;

  const selectAllVisibleMasterRows = () => {
    setSelected((prev) => {
      const next = { ...prev };
      visibleRows.forEach((row) => {
        next[row.rowId] = true;
      });
      return next;
    });
  };

  const deselectAllMasterRows = () => {
    setSelected({});
  };

  const deselectVisibleMasterRows = () => {
    setSelected((prev) => {
      const next = { ...prev };
      visibleRows.forEach((row) => {
        delete next[row.rowId];
      });
      return next;
    });
  };

  return {
    copyText,
    scrollToMasterList,
    patchMasterRowAuthFields,
    writeIlsMifAudit,
    listedRows,
    declinedAtByKey,
    declinedInfoForRow,
    totals,
    visibleRows,
    effectiveMasterPageSize,
    masterPageCount,
    pagedVisibleRows,
    selectedNorthernForDecline,
    selectedDeclinedRows,
    declinedCaspioDisplayById,
    selectedNewRows,
    remainingNewForCreateApp,
    selectedVisibleRows,
    selectedServiceDeliveryRows,
    pendingAuthorizeCandidates,
    pendingT2038ReceivedCandidates,
    allVisibleSelected,
    someVisibleSelected,
    selectAllVisibleMasterRows,
    deselectAllMasterRows,
    deselectVisibleMasterRows,
  };
}
