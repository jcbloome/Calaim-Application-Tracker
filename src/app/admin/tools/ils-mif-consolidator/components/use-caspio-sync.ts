// Caspio check / refresh / push-auth handlers for the ILS MIF consolidator.
// Extracted from page.tsx; handler bodies are unchanged. Page state is passed in explicitly.
import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Firestore } from 'firebase/firestore';
import type { useToast } from '@/hooks/use-toast';
import type { useUser } from '@/firebase';
import { fetchKaiserMembers } from '@/lib/fetch-kaiser-members';
import { isCaspioTokenError, forDisplay, isFirebaseCredentialError, needsAuthorizeStatusPush, declinedDocIdForRow } from './consolidator-helpers';
import { IlsMifMasterRow, dedupeIlsMifMasterRows, filterIlsMifNonDuplicateRows, ILS_MIF_MASTER_COLLECTION, isIlsMifPersistedMasterRow, withResolvedIlsMifMasterRowDate, ilsMifRowHasMifSourceData, ilsMifIdentityAliasKeys, recoverIlsMifRowProvenance, annotateIlsMifRowsWithCaspioMembers, annotateIlsMifRowsWithOtherPlanMembers, isNorthernCounty, ilsMifRowNeedsAuthorizedUpdate, ilsMifRowNeedsT2038ReceivedUpdate, ilsMifNeedsStatusUpdate, ilsMifRowNeedsAuthExtensionUpdate, ILS_MIF_TARGET_T2038_RECEIVED_STATUS, ilsMifRowHasT2038AuthForPush, mifAuthorizationExtendsPastCaspio, mergeMifOriginalColumnsPreferNonEmpty, resolveIlsMifAuthorizationFields, hydrateIlsMifRowFromOriginalColumns, isIlsMifCaspioAuthorizedStatus, ILS_MIF_CONSOLIDATION_RUNS_COLLECTION, ILS_MIF_RUN_MEMBERS_SUBCOLLECTION, isIlsMifRowInCaspio, ilsMifRowInactiveOutcome } from '@/lib/ils-mif-parse';
import { API_PATHS } from '@/lib/api-paths';
import { describeMifStaffEmailNotice } from '@/lib/ils-mif-staff-email-preview';
import { realStaffAssignmentName } from '@/lib/kaiser-staff-unassigned';
import { firebaseAuthHeaders, adminFetch } from '@/lib/admin-fetch';
import { getDocs, collection, setDoc, doc } from 'firebase/firestore';
import { appConfirm } from '@/components/AppDialogHost';
import { FilterMode } from './consolidator-types';

type Toast = ReturnType<typeof useToast>['toast'];
type AuthUser = ReturnType<typeof useUser>['user'];

export type UseCaspioSyncParams = {
  toast: Toast;
  user: AuthUser;
  firestore: Firestore | null;
  rows: IlsMifMasterRow[];
  setRows: Dispatch<SetStateAction<IlsMifMasterRow[]>>;
  setSelected: Dispatch<SetStateAction<Record<string, boolean>>>;
  setIsMatching: (value: boolean) => void;
  setSpreadsheetDuplicateLines: (value: number) => void;
  setLastMatchedLabel: (value: string) => void;
  hasCheckedCaspio: boolean;
  setHasCheckedCaspio: (value: boolean) => void;
  setFilter: (value: FilterMode) => void;
  scrollToMasterList: () => void;
  activeRunId: string;
};

export function useCaspioSync({
  toast,
  user,
  firestore,
  rows,
  setRows,
  setSelected,
  setIsMatching,
  setSpreadsheetDuplicateLines,
  setLastMatchedLabel,
  hasCheckedCaspio,
  setHasCheckedCaspio,
  setFilter,
  scrollToMasterList,
  activeRunId,
}: UseCaspioSyncParams) {
  const [authDetailRow, setAuthDetailRow] = useState<IlsMifMasterRow | null>(null);
  const [pushingAuthRowId, setPushingAuthRowId] = useState('');
  const [settingInactiveRowId, setSettingInactiveRowId] = useState('');
  const [authPushDialogRow, setAuthPushDialogRow] = useState<IlsMifMasterRow | null>(null);
  const [authPushAssignment, setAuthPushAssignment] = useState('');
  const [staffAssignmentOptions, setStaffAssignmentOptions] = useState<
    Array<{ id: string; name: string; email: string }>
  >([]);
  const [staffAssignmentLoading, setStaffAssignmentLoading] = useState(false);
  const [caspioLogRefreshKey, setCaspioLogRefreshKey] = useState(0);
  const [refreshingCaspioRowId, setRefreshingCaspioRowId] = useState('');

    const fetchKaiserMembersForConsolidator = async (
    retryAction: string,
    options?: { clientId2?: string }
  ) => {
    const authHeaders = await firebaseAuthHeaders().catch(() => ({}));
    try {
      const live = await fetchKaiserMembers({
        source: 'caspio',
        refresh: true,
        requireNonEmpty: true,
        headers: authHeaders,
        ...(options?.clientId2 ? { clientId2: options.clientId2 } : {}),
        retryAction,
      });
      return {
        ...live,
        usedCache: String(live.meta?.source || '').toLowerCase().includes('firestore'),
      };
    } catch (error) {
      if (!isCaspioTokenError(error)) throw error;
      toast({
        variant: 'destructive',
        title: 'Live Caspio auth failed — using saved cache',
        description:
          'Caspio token request failed (invalid client). Re-check continues with cached Kaiser members so you can keep working.',
      });
      try {
        const cached = await fetchKaiserMembers({
          source: 'cache',
          requireNonEmpty: true,
          headers: authHeaders,
          ...(options?.clientId2 ? { clientId2: options.clientId2 } : {}),
          retryAction,
        });
        return { ...cached, usedCache: true };
      } catch (cacheError) {
        // Keep the original Caspio auth error as the primary cause if both live + cache fail.
        throw error instanceof Error ? error : cacheError;
      }
    }
  };

  const checkCaspio = async (rowsOverride?: IlsMifMasterRow[]) => {
    const workingRows = rowsOverride && rowsOverride.length ? rowsOverride : rows;
    if (!workingRows.length) {
      toast({
        variant: 'destructive',
        title: 'Nothing to check',
        description: 'Upload MIF spreadsheets first.',
      });
      return null;
    }
    setIsMatching(true);
    try {
      // Primary match: Kaiser Caspio only (ILS Kaiser intake workflow).
      const { members: kaiserMembers, usedCache: kaiserFromCache } = await fetchKaiserMembersForConsolidator(
        'click Re-check Caspio again'
      );
      // Secondary: full members cache to flag rows already in Caspio under Health Net / other MCO.
      let allMembers: any[] = [];
      let otherPlanScanNote = '';
      try {
        const allRes = await fetch(API_PATHS.allMembers, { cache: 'no-store', headers: await firebaseAuthHeaders() });
        const allData = (await allRes.json().catch(() => ({}))) as {
          success?: boolean;
          members?: any[];
          error?: string;
        };
        if (allRes.ok && allData?.success && Array.isArray(allData.members)) {
          allMembers = allData.members;
        } else {
          otherPlanScanNote = String(
            allData?.error || 'Members cache unavailable — other health-plan scan skipped'
          );
          console.warn('ILS MIF other-plan Caspio scan skipped:', otherPlanScanNote);
        }
      } catch (otherPlanError) {
        otherPlanScanNote = 'Other health-plan scan failed';
        console.warn('ILS MIF other-plan Caspio scan skipped:', otherPlanError);
      }
      const deduped = dedupeIlsMifMasterRows(workingRows);
      const canonical = filterIlsMifNonDuplicateRows(deduped);
      setSpreadsheetDuplicateLines(
        Math.max(0, deduped.length - canonical.length)
      );

      // Rebuild MIF file/auth/service-delivery fields from Firestore master when the
      // session row only has identity + Caspio flags (common after partial saves).
      const provenanceByAlias = new Map<string, IlsMifMasterRow>();
      if (firestore) {
        try {
          const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
          masterSnap.forEach((docSnap) => {
            if (docSnap.id === '_meta') return;
            const data = docSnap.data() as IlsMifMasterRow;
            if (!isIlsMifPersistedMasterRow(data)) return;
            const richer = withResolvedIlsMifMasterRowDate({
              ...data,
              rowId: data.rowId || docSnap.id,
            });
            if (!ilsMifRowHasMifSourceData(richer) && !String(richer.authorizationNumberT2038 || '').trim()) {
              return;
            }
            for (const alias of ilsMifIdentityAliasKeys(richer)) {
              const existing = provenanceByAlias.get(alias);
              if (!existing) {
                provenanceByAlias.set(alias, richer);
                continue;
              }
              provenanceByAlias.set(
                alias,
                recoverIlsMifRowProvenance(existing, richer)
              );
            }
          });
        } catch (provenanceError) {
          console.warn('Unable to load MIF provenance from master for Caspio check:', provenanceError);
        }
      }

      const kaiserAnnotated = annotateIlsMifRowsWithCaspioMembers(canonical, kaiserMembers);
      const caspioPulledAtIso = new Date().toISOString();
      const annotated = annotateIlsMifRowsWithOtherPlanMembers(kaiserAnnotated, allMembers).map((row) => {
        // Stamp rows only when statuses came live from Caspio (not the saved Firestore mirror), so the
        // UI can show when Caspio was really queried and flag older/mirrored values.
        let next: IlsMifMasterRow = kaiserFromCache
          ? { ...row, caspioCheckedAtIso: '' }
          : { ...row, caspioCheckedAtIso: caspioPulledAtIso };
        // Preserve staff-marked Kaiser Inactive across re-check.
        const prior = workingRows.find((r) => r.rowId === row.rowId);
        if (prior?.markKaiserInactive) next = { ...next, markKaiserInactive: true };
        for (const alias of ilsMifIdentityAliasKeys(row)) {
          const richer = provenanceByAlias.get(alias);
          if (richer) {
            next = recoverIlsMifRowProvenance(next, richer);
            if (richer.markKaiserInactive) next = { ...next, markKaiserInactive: true };
            break;
          }
        }
        return forDisplay(next);
      });
      setRows(annotated);
      setSelected((prev) => {
        const next: Record<string, boolean> = {};
        annotated.forEach((row) => {
          next[row.rowId] = row.mergeStatus === 'unique' && !row.caspioOtherPlanExists
            ? Boolean(prev[row.rowId] ?? true)
            : false;
        });
        return next;
      });
      setLastMatchedLabel(new Date().toLocaleString());
      setHasCheckedCaspio(true);
      const newCount = annotated.filter((r) => r.mergeStatus === 'unique' && !r.caspioOtherPlanExists).length;
      const caspioCount = annotated.filter((r) => r.mergeStatus === 'already_in_caspio').length;
      const otherPlanCount = annotated.filter((r) => Boolean(r.caspioOtherPlanExists)).length;
      const northernCount = annotated.filter((r) => isNorthernCounty(r.memberCounty)).length;
      const needsAuthorizedCount = annotated.filter((r) => ilsMifRowNeedsAuthorizedUpdate(r)).length;
      const needsT2038Count = annotated.filter((r) => ilsMifRowNeedsT2038ReceivedUpdate(r)).length;
      const statusUpdateCount = annotated.filter((r) => ilsMifNeedsStatusUpdate(r)).length;
      if (statusUpdateCount > 0) {
        setFilter('status-updates');
        scrollToMasterList();
      } else {
        setFilter('all');
      }
      const needsAuthExtensionCount = annotated.filter((r) => ilsMifRowNeedsAuthExtensionUpdate(r)).length;
      const statusParts: string[] = [];
      if (needsAuthorizedCount > 0) {
        statusParts.push(`${needsAuthorizedCount} Pending → Authorized`);
      }
      if (needsAuthExtensionCount > 0) {
        statusParts.push(`${needsAuthExtensionCount} Authorized · MIF auth extends past Caspio`);
      }
      if (needsT2038Count > 0) {
        statusParts.push(
          `${needsT2038Count} Kaiser_Status T2038 Requested → ${ILS_MIF_TARGET_T2038_RECEIVED_STATUS}`
        );
      }
      if (otherPlanCount > 0) {
        statusParts.push(`${otherPlanCount} in Caspio under another health plan`);
      }
      if (otherPlanScanNote) {
        statusParts.push(otherPlanScanNote);
      }
      toast({
        title: 'Master list consolidated + Caspio checked',
        description:
          `Running master total: ${annotated.length} members · ${newCount} new · ${caspioCount} already in Caspio (Kaiser) · ${northernCount} northern.` +
          (statusParts.length ? ` · ${statusParts.join(' · ')}.` : ''),
        className:
          statusUpdateCount > 0 || otherPlanCount > 0
            ? 'bg-violet-100 text-violet-950 border-violet-200'
            : 'bg-green-100 text-green-900 border-green-200',
      });
      return annotated;
    } catch (error: any) {
      if (isCaspioTokenError(error) || isFirebaseCredentialError(error)) {
        toast({
          title: 'Caspio check skipped',
          description:
            'Could not refresh Caspio right now (credentials unavailable). Kept current on-screen statuses so you can still save the master.',
          className: 'bg-amber-100 text-amber-950 border-amber-200',
        });
        return filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows(workingRows));
      }
      toast({
        variant: 'destructive',
        title: 'Caspio check failed',
        description: String(error?.message || 'Unknown error'),
      });
      return null;
    } finally {
      setIsMatching(false);
    }
  };

    /** Newer MIF auth to push, and/or Pending that should become Authorized (even when dates already match). */
  const canPushAuthToCaspio = (row: IlsMifMasterRow) =>
    hasCheckedCaspio &&
    Boolean(row.caspioExists) &&
    row.mergeStatus !== 'duplicate_in_batch' &&
    ilsMifRowHasT2038AuthForPush(row) &&
    (needsAuthorizeStatusPush(row) ||
      mifAuthorizationExtendsPastCaspio({
        mifAuthorizationEnd: row.authorizationEndT2038,
        caspioAuthorizationEnd: row.caspioAuthorizationEndT2038,
      }));

  const loadStaffAssignmentOptions = async (): Promise<
    Array<{ id: string; name: string; email: string }>
  > => {
    if (staffAssignmentOptions.length) return staffAssignmentOptions;
    if (staffAssignmentLoading) return [];
    setStaffAssignmentLoading(true);
    let loaded: Array<{ id: string; name: string; email: string }> = [];
    try {
      const res = await fetch(
        '/api/staff-members?kaiserStaffOnly=true',
        { cache: 'no-store', headers: await firebaseAuthHeaders() }
      );
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        staff?: Array<{ id?: string; name?: string; email?: string }>;
      };
      const options = (Array.isArray(data.staff) ? data.staff : [])
        .map((s) => ({
          id: String(s.id || s.email || s.name || '').trim(),
          name: String(s.name || '').trim(),
          email: String(s.email || '').trim(),
        }))
        .filter((s) => s.name && s.email)
        .sort((a, b) => a.name.localeCompare(b.name));
      setStaffAssignmentOptions(options);
      loaded = options;
    } catch {
      toast({
        variant: 'destructive',
        title: 'Could not load staff list',
        description: 'Assign staff in Caspio manually, or retry Update Caspio.',
      });
    } finally {
      setStaffAssignmentLoading(false);
    }
    return loaded;
  };

  const executePushAuthFieldsToCaspio = async (
    row: IlsMifMasterRow,
    options?: { setAuthorizedWhenPending?: boolean; kaiserUserAssignment?: string }
  ) => {
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    const setAuthorizedWhenPending = Boolean(options?.setAuthorizedWhenPending);
    // "Unassigned" in Caspio is a placeholder, not a real assignment.
    const kaiserUserAssignment =
      realStaffAssignmentName(options?.kaiserUserAssignment) ||
      realStaffAssignmentName(row.caspioKaiserUserAssignment);
    if (!kaiserUserAssignment) {
      toast({
        variant: 'destructive',
        title: 'Staff assignment required',
        description:
          'This member is Unassigned in Caspio. Assign Kaiser staff before updating Caspio.',
      });
      return;
    }

    setPushingAuthRowId(row.rowId);
    try {
      const body = await adminFetch('/api/admin/ils-mif/push-auth-fields', {
        method: 'POST',
        user,
        json: {
          members: [
            {
              rowId: row.rowId,
              memberFirstName: row.memberFirstName,
              memberLastName: row.memberLastName,
              memberMrn: row.memberMrn,
              memberMediCalNum: row.memberMediCalNum,
              clientId2: row.clientId2,
              caspioMatchedClientId2: row.caspioMatchedClientId2,
              caspioMatchedBy: row.caspioMatchedBy,
              authorizationNumberT2038: row.authorizationNumberT2038,
              authorizationStartT2038: row.authorizationStartT2038,
              authorizationEndT2038: row.authorizationEndT2038,
              caspioCalAIMStatus: row.caspioCalAIMStatus,
              caspioKaiserStatus: row.caspioKaiserStatus,
              caspioKaiserUserAssignment: row.caspioKaiserUserAssignment,
              sourceFileName: row.sourceFileName,
              setAuthorizedWhenPending,
              kaiserUserAssignment,
            },
          ],
        },
      });
      const updated = Array.isArray(body.updated) ? body.updated : [];
      const skipped = Array.isArray(body.skipped) ? body.skipped : [];
      const failed = Array.isArray(body.failed) ? body.failed : [];
      const notifications = Array.isArray(body.notifications) ? body.notifications : [];
      const hit = updated.find((entry: any) => entry.rowId === row.rowId);
      if (hit) {
        const notify = notifications.find((entry: any) => entry.rowId === row.rowId);
        const authorizedBit = hit.calaimStatusUpdated
          ? ` CalAIM_Status → Authorized.`
          : '';
        const kaiserBit = hit.kaiserStatusUpdated
          ? ` Kaiser_Status → T2038 received, doc collection${
              hit.kaiserT2038ReceivedDate ? ` (${hit.kaiserT2038ReceivedDate})` : ''
            }.`
          : '';
        const noteBit =
          (hit.calaimStatusUpdated || hit.kaiserStatusUpdated) && hit.noteStatus === 'inserted'
            ? ' Member note added.'
            : (hit.calaimStatusUpdated || hit.kaiserStatusUpdated) && hit.noteStatus === 'failed'
              ? ` Member note failed: ${hit.noteError || 'unknown error'}.`
              : '';
        const notifyBit = notify || hit.calaimStatusUpdated
          ? [
              notify?.emailed
                ? `Emailed ${notify.email || kaiserUserAssignment}.`
                : notify?.error
                  ? `Staff email not sent: ${notify.error}.`
                  : kaiserUserAssignment
                    ? `Assigned to ${kaiserUserAssignment}.`
                    : '',
              notify?.claimsEmailed
                ? `Claims notice sent to ${notify.claimsEmail || 'alberto@carehomefinders.com'}.`
                : notify?.claimsEmailError
                  ? `Claims notice failed: ${notify.claimsEmailError}.`
                  : '',
            ]
              .filter(Boolean)
              .map((part) => ` ${part}`)
              .join('')
          : '';
        setRows((prev) =>
          prev.map((r) =>
            r.rowId === row.rowId
              ? {
                  ...r,
                  caspioKaiserUserAssignment: kaiserUserAssignment || r.caspioKaiserUserAssignment,
                  caspioCalAIMStatus: hit.calaimStatusUpdated
                    ? 'Authorized'
                    : r.caspioCalAIMStatus,
                  caspioKaiserStatus: hit.kaiserStatusUpdated
                    ? ILS_MIF_TARGET_T2038_RECEIVED_STATUS
                    : r.caspioKaiserStatus,
                  needsAuthorizedUpdate: hit.calaimStatusUpdated ? false : r.needsAuthorizedUpdate,
                  needsT2038ReceivedUpdate: hit.kaiserStatusUpdated
                    ? false
                    : r.needsT2038ReceivedUpdate,
                  statusNote: hit.calaimStatusUpdated
                    ? `MIF auth pushed · CalAIM_Status Authorized · Kaiser T2038 Received · assigned ${
                        kaiserUserAssignment || 'staff'
                      }${hit.noteStatus === 'inserted' ? ' · member note added' : ''}`
                    : hit.kaiserStatusUpdated
                      ? `MIF auth pushed · Kaiser_Status → ${ILS_MIF_TARGET_T2038_RECEIVED_STATUS}`
                      : 'MIF auth # and dates pushed to Caspio.',
                }
              : r
          )
        );
        toast({
          title: hit.calaimStatusUpdated ? 'Caspio authorized' : 'Caspio auth updated',
          description:
            `${hit.memberName}: ${hit.authorizationNumberT2038 ? `#${hit.authorizationNumberT2038} ` : ''}` +
            `(${hit.authorizationStartT2038} – ${hit.authorizationEndT2038}).` +
            authorizedBit +
            kaiserBit +
            noteBit +
            notifyBit +
            (!hit.calaimStatusUpdated && !hit.kaiserStatusUpdated && hit.noteError
              ? ` ${hit.noteError}.`
              : ''),
          className: 'bg-green-100 text-green-900 border-green-200',
        });
        setAuthPushDialogRow(null);
        setAuthPushAssignment('');
        await refreshMemberRowFromCaspio(row);
      } else {
        toast({
          variant: 'destructive',
          title: 'Caspio not updated',
          description: skipped[0]?.reason || failed[0]?.reason || 'No changes applied.',
        });
      }
    } catch (error: any) {
      const raw = String(error?.message || 'Unknown error');
      const isNetwork =
        raw === 'Failed to fetch' ||
        /networkerror|network error|load failed|fetch failed/i.test(raw);
      toast({
        variant: 'destructive',
        title: 'Caspio auth update failed',
        description: isNetwork
          ? 'Could not reach the server (network / timeout). Wait a moment and try Update Caspio again. If it keeps failing, refresh the page and retry.'
          : raw,
      });
    } finally {
      setPushingAuthRowId('');
      setCaspioLogRefreshKey((key) => key + 1);
    }
  };

  const pushAuthFieldsToCaspio = async (row: IlsMifMasterRow) => {
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    // Staff must be assigned before ANY Caspio update (not just Pending → Authorized): open the dialog
    // so one can be picked when Kaiser_User_Assignment is blank / "Unassigned".
    if (needsAuthorizeStatusPush(row) || !realStaffAssignmentName(row.caspioKaiserUserAssignment)) {
      setAuthPushDialogRow(row);
      // Never prefill the "Unassigned" placeholder — staff must pick a real Kaiser staff member.
      setAuthPushAssignment(realStaffAssignmentName(row.caspioKaiserUserAssignment));
      void loadStaffAssignmentOptions();
      return;
    }

    // Show who will be emailed (Kaiser_User_Assignment staff) so staff know before confirming.
    const staffOptions = await loadStaffAssignmentOptions();
    const emailNotice = describeMifStaffEmailNotice(row.caspioKaiserUserAssignment, staffOptions);
    const ok = await appConfirm({
      title: `Update ${row.memberLastName}, ${row.memberFirstName} in Caspio?`,
      description:
        `Authorization Number (T2038): ${row.authorizationNumberT2038}\n` +
        `Authorization Start: ${row.authorizationStartT2038}\n` +
        `Authorization End: ${row.authorizationEndT2038}\n\n` +
        'CalAIM_Status is not Pending needing Authorized — only auth # and dates will be updated.\n\n' +
        emailNotice,
      confirmText: 'Update Caspio',
    });
    if (!ok) return;
    await executePushAuthFieldsToCaspio(row, { setAuthorizedWhenPending: false });
  };

  const refreshMemberRowFromCaspio = async (targetRow: IlsMifMasterRow) => {
    const rowId = String(targetRow.rowId || '').trim();
    if (!rowId) return;
    setRefreshingCaspioRowId(rowId);
    try {
      // Use the latest in-memory row so edited auth / identity fields are included.
      const liveRow = rows.find((row) => row.rowId === rowId) || targetRow;
      const liveClientId2 = String(
        liveRow.caspioMatchedClientId2 || liveRow.clientId2 || ''
      ).trim();
      const { members: kaiserMembers, usedCache: rowFromCache } = await fetchKaiserMembersForConsolidator(
        'click Re-check Caspio on this row again',
        liveClientId2 ? { clientId2: liveClientId2 } : undefined
      );
      let allMembers: any[] = [];
      try {
        const allRes = await fetch(API_PATHS.allMembers, { cache: 'no-store', headers: await firebaseAuthHeaders() });
        const allData = (await allRes.json().catch(() => ({}))) as {
          success?: boolean;
          members?: any[];
        };
        if (allRes.ok && allData?.success && Array.isArray(allData.members)) {
          allMembers = allData.members;
        }
      } catch (otherPlanError) {
        console.warn('Single-row other-plan Caspio scan skipped:', otherPlanError);
      }

      const kaiserAnnotated = annotateIlsMifRowsWithCaspioMembers([liveRow], kaiserMembers);
      const annotated = annotateIlsMifRowsWithOtherPlanMembers(kaiserAnnotated, allMembers);
      let refreshed = forDisplay({
        ...(annotated[0] || liveRow),
        caspioCheckedAtIso: rowFromCache ? '' : new Date().toISOString(),
      });
      const aliasSet = new Set(ilsMifIdentityAliasKeys(liveRow));
      let richerProvenance: IlsMifMasterRow | null = null;
      // First, try to recover MIF provenance from rows already loaded in memory.
      for (const candidate of rows) {
        if (candidate.rowId === rowId) continue;
        const hasCandidateProvenance =
          ilsMifRowHasMifSourceData(candidate) ||
          Boolean(String(candidate.authorizationNumberT2038 || '').trim());
        if (!hasCandidateProvenance) continue;
        if (!ilsMifIdentityAliasKeys(candidate).some((alias) => aliasSet.has(alias))) continue;
        richerProvenance = richerProvenance
          ? recoverIlsMifRowProvenance(richerProvenance, candidate)
          : candidate;
      }
      // If needed, fall back to persisted master rows so old uploads can restore MIF date/source.
      if (!richerProvenance && firestore) {
        try {
          const masterSnap = await getDocs(collection(firestore, ILS_MIF_MASTER_COLLECTION));
          masterSnap.forEach((docSnap) => {
            if (docSnap.id === '_meta') return;
            const data = docSnap.data() as IlsMifMasterRow;
            if (!isIlsMifPersistedMasterRow(data)) return;
            const candidate = withResolvedIlsMifMasterRowDate({
              ...data,
              rowId: data.rowId || docSnap.id,
            });
            const hasCandidateProvenance =
              ilsMifRowHasMifSourceData(candidate) ||
              Boolean(String(candidate.authorizationNumberT2038 || '').trim());
            if (!hasCandidateProvenance) return;
            if (!ilsMifIdentityAliasKeys(candidate).some((alias) => aliasSet.has(alias))) return;
            richerProvenance = richerProvenance
              ? recoverIlsMifRowProvenance(richerProvenance, candidate)
              : candidate;
          });
        } catch (provenanceError) {
          console.warn('Single-row Caspio refresh provenance lookup failed:', provenanceError);
        }
      }
      if (richerProvenance) {
        refreshed = recoverIlsMifRowProvenance(refreshed, richerProvenance);
      }
      // Keep staff-marked Kaiser Inactive across single-row refresh.
      if (liveRow.markKaiserInactive) {
        refreshed = { ...refreshed, markKaiserInactive: true };
      }
      // Preserve locally edited auth / source fields (annotate updates Caspio flags + may fill blank CIN).
      refreshed = {
        ...refreshed,
        sourceFileName: liveRow.sourceFileName,
        sourceSheetName: liveRow.sourceSheetName || refreshed.sourceSheetName,
        mifDateKey: liveRow.mifDateKey || refreshed.mifDateKey,
        mifDateLabel: liveRow.mifDateLabel || refreshed.mifDateLabel,
        mifSourceHeaders:
          liveRow.mifSourceHeaders?.length
            ? liveRow.mifSourceHeaders
            : refreshed.mifSourceHeaders,
        mifOriginalColumns: mergeMifOriginalColumnsPreferNonEmpty(
          refreshed.mifOriginalColumns,
          liveRow.mifOriginalColumns
        ),
        extraAdminNotes: liveRow.extraAdminNotes,
        // Prefer Caspio-filled CIN when the live row was blank; keep staff-entered CIN otherwise.
        memberMediCalNum:
          String(liveRow.memberMediCalNum || '').trim() ||
          String(refreshed.memberMediCalNum || '').trim(),
        ...resolveIlsMifAuthorizationFields({
          ...refreshed,
          authorizationNumberT2038: liveRow.authorizationNumberT2038,
          authorizationStartT2038: liveRow.authorizationStartT2038,
          authorizationEndT2038: liveRow.authorizationEndT2038,
        }),
      };
      refreshed = withResolvedIlsMifMasterRowDate(hydrateIlsMifRowFromOriginalColumns(refreshed));
      const cinFilledFromCaspio =
        !String(liveRow.memberMediCalNum || '').trim() &&
        Boolean(String(refreshed.memberMediCalNum || '').trim());
      if (cinFilledFromCaspio && refreshed.mergeStatus === 'incomplete') {
        // annotate should already clear incomplete; belt-and-suspenders for PDF eligibility.
        refreshed = {
          ...refreshed,
          mergeStatus: isIlsMifCaspioAuthorizedStatus(refreshed.caspioCalAIMStatus)
            ? 'already_in_caspio'
            : 'unique',
          statusNote: refreshed.statusNote?.includes('Missing Medi-Cal')
            ? `Medi-Cal/CIN filled from Caspio (${refreshed.memberMediCalNum})`
            : refreshed.statusNote,
        };
      }

      setRows((prev) => prev.map((row) => (row.rowId === rowId ? refreshed : row)));
      setAuthDetailRow((prev) => (prev?.rowId === rowId ? refreshed : prev));
      setHasCheckedCaspio(true);
      setLastMatchedLabel(new Date().toLocaleString());

      if (firestore) {
        const docId = declinedDocIdForRow(refreshed);
        const caspioPatch = {
          caspioExists: Boolean(refreshed.caspioExists),
          caspioOtherPlanExists: Boolean(refreshed.caspioOtherPlanExists),
          caspioOtherPlanLabel: refreshed.caspioOtherPlanLabel || '',
          caspioOtherPlanMco: refreshed.caspioOtherPlanMco || '',
          caspioMatchLabel: refreshed.caspioMatchLabel || '',
          caspioMatchedClientId2: refreshed.caspioMatchedClientId2 || '',
          caspioMatchedBy: refreshed.caspioMatchedBy || '',
          caspioCalAIMStatus: refreshed.caspioCalAIMStatus || '',
          caspioKaiserStatus: refreshed.caspioKaiserStatus || '',
          needsAuthorizedUpdate: Boolean(refreshed.needsAuthorizedUpdate),
          needsT2038ReceivedUpdate: Boolean(refreshed.needsT2038ReceivedUpdate),
          mergeStatus: refreshed.mergeStatus,
          statusNote: refreshed.statusNote || '',
          memberCounty: refreshed.memberCounty || '',
          memberMediCalNum: refreshed.memberMediCalNum || '',
          authorizationNumberT2038: refreshed.authorizationNumberT2038 || '',
          authorizationStartT2038: refreshed.authorizationStartT2038 || '',
          authorizationEndT2038: refreshed.authorizationEndT2038 || '',
          markKaiserInactive: Boolean(refreshed.markKaiserInactive),
          caspioCheckedAtIso: refreshed.caspioCheckedAtIso || '',
        };
        try {
          await setDoc(doc(firestore, ILS_MIF_MASTER_COLLECTION, docId), caspioPatch, { merge: true });
          if (activeRunId) {
            await setDoc(
              doc(
                firestore,
                ILS_MIF_CONSOLIDATION_RUNS_COLLECTION,
                activeRunId,
                ILS_MIF_RUN_MEMBERS_SUBCOLLECTION,
                docId
              ),
              caspioPatch,
              { merge: true }
            );
          }
        } catch (persistError) {
          console.warn('Single-row Caspio refresh persist failed:', persistError);
        }
      }

      const name = `${refreshed.memberLastName}, ${refreshed.memberFirstName}`.trim();
      const statusLabel = refreshed.caspioOtherPlanExists
        ? `Other plan${refreshed.caspioOtherPlanMco ? ` (${refreshed.caspioOtherPlanMco})` : ''}`
        : isIlsMifRowInCaspio(refreshed)
          ? `In Caspio · ${refreshed.caspioCalAIMStatus || refreshed.caspioMatchLabel || 'matched'}`
          : 'Not in Caspio';
      const cinNote = cinFilledFromCaspio
        ? ` · CIN filled from Caspio (${refreshed.memberMediCalNum})`
        : !String(refreshed.memberMediCalNum || '').trim()
          ? ' · CIN still missing in Caspio'
          : '';
      toast({
        title: `Caspio refreshed · ${name}`,
        description:
          statusLabel +
          cinNote +
          (refreshed.needsAuthorizedUpdate ? ' · Authorize still needed' : ''),
        className: isIlsMifRowInCaspio(refreshed)
          ? 'bg-amber-100 text-amber-950 border-amber-200'
          : 'bg-green-100 text-green-900 border-green-200',
      });
    } catch (error: any) {
      if (isCaspioTokenError(error) || isFirebaseCredentialError(error)) {
        toast({
          title: 'Row Caspio refresh skipped',
          description:
            'Could not refresh this row from Caspio right now (credentials unavailable). Existing row values were kept.',
          className: 'bg-amber-100 text-amber-950 border-amber-200',
        });
        return;
      }
      toast({
        variant: 'destructive',
        title: 'Row Caspio refresh failed',
        description: String(error?.message || 'Could not refresh this member from Caspio.'),
      });
    } finally {
      setRefreshingCaspioRowId('');
    }
  };

  /** Members in Caspio that are not already Inactive / Member Died / Not Interested / Closed / Denied. */
  const canSetCalAimInactive = (row: IlsMifMasterRow) =>
    hasCheckedCaspio &&
    Boolean(row.caspioExists) &&
    row.mergeStatus !== 'duplicate_in_batch' &&
    !ilsMifRowInactiveOutcome(row);

  const setCalAimInactiveInCaspio = async (row: IlsMifMasterRow) => {
    if (!user) {
      toast({ variant: 'destructive', title: 'Sign in required' });
      return;
    }
    const name = `${row.memberLastName}, ${row.memberFirstName}`;
    const staffOptions = await loadStaffAssignmentOptions();
    const emailNotice = describeMifStaffEmailNotice(row.caspioKaiserUserAssignment, staffOptions);
    const ok = await appConfirm({
      title: `Set ${name} to Inactive in Caspio?`,
      description:
        `CalAIM_Status will change from "${row.caspioCalAIMStatus || 'unknown'}" to Inactive (Caspio "Non-Active").\n\n` +
        'A member note is added in Caspio, and this member is reported to ILS on the Monthly MIF status report as services discontinued.\n\n' +
        emailNotice,
      confirmText: 'Set Inactive',
    });
    if (!ok) return;

    setSettingInactiveRowId(row.rowId);
    try {
      const body = await adminFetch('/api/admin/ils-mif/set-calaim-inactive', {
        method: 'POST',
        user,
        json: {
          members: [
            {
              rowId: row.rowId,
              memberFirstName: row.memberFirstName,
              memberLastName: row.memberLastName,
              memberMrn: row.memberMrn,
              memberMediCalNum: row.memberMediCalNum,
              clientId2: row.clientId2,
              caspioMatchedClientId2: row.caspioMatchedClientId2,
              caspioCalAIMStatus: row.caspioCalAIMStatus,
              sourceFileName: row.sourceFileName,
            },
          ],
        },
      });
      const updated = Array.isArray(body.updated) ? body.updated : [];
      const skipped = Array.isArray(body.skipped) ? body.skipped : [];
      const failed = Array.isArray(body.failed) ? body.failed : [];
      const hit = updated.find((entry: any) => entry.rowId === row.rowId);
      if (hit) {
        setRows((prev) =>
          prev.map((r) =>
            r.rowId === row.rowId
              ? {
                  ...r,
                  caspioCalAIMStatus: hit.newCalAimStatus || 'Non-Active',
                  needsAuthorizedUpdate: false,
                  needsT2038ReceivedUpdate: false,
                  statusNote: 'CalAIM_Status set to Inactive · reported on Monthly MIF status report',
                }
              : r
          )
        );
        toast({
          title: 'CalAIM_Status set to Inactive',
          description:
            `${hit.memberName}: ${hit.previousCalAimStatus || 'status'} → Inactive.` +
            (hit.noteStatus === 'inserted' ? ' Member note added.' : '') +
            (hit.noteStatus === 'failed' ? ` Member note failed: ${hit.noteError || 'unknown error'}.` : '') +
            (() => {
              const notify = (Array.isArray(body.notifications) ? body.notifications : []).find(
                (entry: any) => entry.rowId === row.rowId
              );
              if (notify?.emailed) return ` Emailed ${notify.email || notify.assignmentName}.`;
              if (notify?.error) return ` Staff email not sent: ${notify.error}.`;
              return '';
            })(),
          className: 'bg-green-100 text-green-900 border-green-200',
        });
        await refreshMemberRowFromCaspio(row);
      } else {
        toast({
          variant: 'destructive',
          title: 'Caspio not updated',
          description: skipped[0]?.reason || failed[0]?.reason || 'No changes applied.',
        });
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Could not set Inactive',
        description: String(error?.message || 'Unknown error'),
      });
    } finally {
      setSettingInactiveRowId('');
      setCaspioLogRefreshKey((key) => key + 1);
    }
  };

  return {
    settingInactiveRowId,
    canSetCalAimInactive,
    setCalAimInactiveInCaspio,
    authDetailRow,
    setAuthDetailRow,
    pushingAuthRowId,
    authPushDialogRow,
    setAuthPushDialogRow,
    authPushAssignment,
    setAuthPushAssignment,
    staffAssignmentOptions,
    staffAssignmentLoading,
    caspioLogRefreshKey,
    refreshingCaspioRowId,
    checkCaspio,
    canPushAuthToCaspio,
    pushAuthFieldsToCaspio,
    executePushAuthFieldsToCaspio,
    refreshMemberRowFromCaspio,
  };
}
