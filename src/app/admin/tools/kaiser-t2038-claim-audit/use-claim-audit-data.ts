// Claim audit data loading, per-member refresh, activity log, Caspio sample and member-notes handlers.
// Extracted from page.tsx; bodies are unchanged. Shared page state arrives as `state`.
import type { useAuth } from '@/firebase';
import type { useToast } from '@/hooks/use-toast';
import { useCallback, useEffect } from 'react';
import { clean, type Summary, type Cms1500SampleRow, EMPTY_NOTES_MODAL, rowToKaiserMember } from './claim-audit-helpers';
import { type ClaimAuditActivityEntry, type KaiserT2038ClaimAuditRow, enrichKaiserT2038FutureClaimFields, type KaiserT2038ClaimAuditRunMode } from '@/lib/kaiser-t2038-claim-audit';
import type { ClaimAuditState } from './use-claim-audit-state';


type Toast = ReturnType<typeof useToast>['toast'];

export type UseClaimAuditDataParams = {
  state: ClaimAuditState;
  auth: ReturnType<typeof useAuth>;
  isAdmin: boolean;
  isAdminLoading: boolean;
  toast: Toast;
};

export function useClaimAuditData({ state, auth, isAdmin, isAdminLoading, toast }: UseClaimAuditDataParams) {
  const {
    setRows,
    setSummary,
    setFetchedAt,
    setSnapshotAt,
    setFirestoreStoredAt,
    setLastCaspioRefreshAt,
    setRunMode,
    setRunId,
    hasSavedRun,
    setHasSavedRun,
    setRefreshingMemberId,
    setClaimStats,
    setMemberStats,
    setIsLoading,
    setLoadingMode,
    setError,
    memberNotesModal,
    setMemberNotesModal,
    activityOpenId,
    setActivityOpenId,
    activityByClient,
    setActivityByClient,
    setActivityLoadingId,
    setCms1500Samples,
    setCms1500SampleId,
    setCms1500SampleLoading,
    setCms1500SampleError,
  } = state;

const getAdminToken = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) throw new Error('Please sign in again.');
    return user.getIdToken();
  }, [auth]);

  const loadMemberActivity = useCallback(
    async (clientId2: string, opts?: { force?: boolean }) => {
      const key = clean(clientId2);
      if (!key) return;
      if (!opts?.force && activityByClient[key]) return;
      const user = auth.currentUser;
      if (!user) return;
      setActivityLoadingId(key);
      try {
        const idToken = await user.getIdToken();
        const response = await fetch(
          `/api/admin/kaiser-t2038-claim-audit/activity?clientId2=${encodeURIComponent(key)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        );
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        const entries = Array.isArray(body.entries) ? (body.entries as ClaimAuditActivityEntry[]) : [];
        setActivityByClient((prev) => ({ ...prev, [key]: entries }));
      } catch (err: unknown) {
        toast({
          title: 'Activity log failed',
          description: String((err as { message?: string })?.message || err),
          variant: 'destructive',
        });
      } finally {
        setActivityLoadingId('');
      }
    },
    [activityByClient, auth.currentUser, toast]
  );

  const toggleMemberActivity = useCallback(
    (clientId2: string) => {
      const key = clean(clientId2);
      if (!key) return;
      if (activityOpenId === key) {
        setActivityOpenId('');
        return;
      }
      setActivityOpenId(key);
      void loadMemberActivity(key);
    },
    [activityOpenId, loadMemberActivity]
  );

  const applyAuditResponse = useCallback((body: Record<string, unknown>) => {
    const rawRows = Array.isArray(body.rows) ? (body.rows as KaiserT2038ClaimAuditRow[]) : [];
    setRows(rawRows.map((row) => enrichKaiserT2038FutureClaimFields(row)));
    setSummary((body.summary as Summary) || null);
    setFetchedAt(String(body.fetchedAt || ''));
    const stored = String(body.firestoreStoredAt || body.snapshotAt || body.fetchedAt || '');
    setSnapshotAt(String(body.snapshotAt || stored));
    setFirestoreStoredAt(stored);
    setLastCaspioRefreshAt(String(body.lastCaspioRefreshAt || ''));
    setRunMode((String(body.mode || '') as KaiserT2038ClaimAuditRunMode) || '');
    setRunId(String(body.runId || ''));
    setHasSavedRun(Boolean(body.hasSavedRun));
    setClaimStats({
      live: Number(body.claimRowsLive || 0) || 0,
      cached: Number(body.claimRowsCached || 0) || 0,
      targeted: Number(body.claimRowsTargeted || 0) || 0,
      newClaims: Number(body.claimRowsNew || 0) || 0,
      total: Number(body.claimRowsFetched || 0) || 0,
      clients: Number(body.claimClientsIndexed || 0) || 0,
    });
    setMemberStats(
      body.membersFromCache !== undefined
        ? {
            cursor: body.membersFromCursor === null ? null : Number(body.membersFromCursor) || 0,
            cache: Number(body.membersFromCache) || 0,
          }
        : null
    );
  }, []);

  const load = useCallback(
    async (
      mode: KaiserT2038ClaimAuditRunMode,
      opts?: { silent?: boolean; forceCaspio?: boolean }
    ) => {
      const user = auth.currentUser;
      if (!user) {
        setError('Sign in required.');
        return false;
      }
      setIsLoading(true);
      setLoadingMode(mode);
      setError('');
      try {
        const idToken = await user.getIdToken();
        const params = new URLSearchParams({ mode });
        // Refresh from Caspio must re-scrape live rows — otherwise inventory blanks stay stale.
        if (opts?.forceCaspio || mode === 'full') params.set('forceCaspio', 'true');
        const response = await fetch(`/api/admin/kaiser-t2038-claim-audit?${params.toString()}`, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        applyAuditResponse(body);
        if (!opts?.silent) {
          if (mode === 'incremental') {
            toast({
              title: 'Refreshed from Caspio',
              description: `${Number(body.claimRowsNew || 0) || 0} new · ${
                Number(body.claimRowsTargeted || 0) || 0
              } targeted for no-claims members · gaps recalculated`,
            });
          } else if (mode === 'full') {
            toast({
              title: 'Live Caspio refresh saved',
              description: `${Number(body.claimRowsLive || body.claimRowsFetched || 0) || 0} live claim rows · blank Claim_Status recalculated`,
            });
          }
        }
        return Boolean(body.hasSavedRun);
      } catch (err: unknown) {
        setError(String((err as { message?: string })?.message || 'Could not load claim audit.'));
        return false;
      } finally {
        setIsLoading(false);
        setLoadingMode('');
      }
    },
    [auth, applyAuditResponse, toast]
  );

  const refreshMemberClaims = useCallback(
    async (row: KaiserT2038ClaimAuditRow) => {
      const user = auth.currentUser;
      if (!user) {
        setError('Sign in required.');
        return;
      }
      const params = new URLSearchParams({ mode: 'refresh_member' });
      if (row.clientId2) params.set('clientId2', row.clientId2);
      if (row.mrn) params.set('mrn', row.mrn);
      if (row.memberFirstName) params.set('first', row.memberFirstName);
      if (row.memberLastName) params.set('last', row.memberLastName);
      setRefreshingMemberId(row.id);
      setError('');
      try {
        const idToken = await user.getIdToken();
        const response = await fetch(`/api/admin/kaiser-t2038-claim-audit?${params.toString()}`, {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: 'no-store',
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body?.success) {
          throw new Error(String(body?.error || `HTTP ${response.status}`));
        }
        applyAuditResponse(body);
        const refreshed = body.refreshedRow as KaiserT2038ClaimAuditRow | null;
        toast({
          title: 'Member claims refreshed',
          description: refreshed?.noClaimsYet
            ? `${row.memberName || row.clientId2}: still no submitted claims in Caspio`
            : `${row.memberName || row.clientId2}: ${Number(body.claimRowsLive || 0) || 0} claim row(s) pulled`,
        });
      } catch (err: unknown) {
        toast({
          title: 'Refresh failed',
          description: String((err as { message?: string })?.message || 'Could not refresh member claims.'),
          variant: 'destructive',
        });
      } finally {
        setRefreshingMemberId('');
      }
    },
    [auth, applyAuditResponse, toast]
  );

  // Instant paint from Firestore; Caspio only when staff refresh globally or per-member.
  useEffect(() => {
    if (!isAdminLoading && isAdmin) void load('saved', { silent: true });
  }, [isAdmin, isAdminLoading, load]);

  const loadCms1500Samples = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setCms1500SampleLoading(true);
    setCms1500SampleError('');
    try {
      const idToken = await user.getIdToken();
      const response = await fetch('/api/admin/kaiser-t2038-claim-submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'cms1500_samples' }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body?.success) {
        throw new Error(String(body?.error || `HTTP ${response.status}`));
      }
      const samples = (Array.isArray(body.samples) ? body.samples : []) as Cms1500SampleRow[];
      setCms1500Samples(samples);
      setCms1500SampleId((current) =>
        samples.some((row) => row.id === current) ? current : samples[0]?.id || ''
      );
    } catch (err: unknown) {
      setCms1500Samples([]);
      setCms1500SampleError(String((err as { message?: string })?.message || err));
    } finally {
      setCms1500SampleLoading(false);
    }
  }, [auth.currentUser]);

  useEffect(() => {
    if (!isAdminLoading && isAdmin && hasSavedRun) void loadCms1500Samples();
  }, [hasSavedRun, isAdmin, isAdminLoading, loadCms1500Samples]);

  const openMemberNotes = useCallback(
    async (row: KaiserT2038ClaimAuditRow) => {
      const clientId2 = String(row.clientId2 || '').trim();
      if (!clientId2) {
        toast({
          title: 'No Client_ID2',
          description: 'This row has no Client_ID2, so member notes cannot be opened.',
          variant: 'destructive',
        });
        return;
      }
      setMemberNotesModal({
        ...EMPTY_NOTES_MODAL,
        isOpen: true,
        member: rowToKaiserMember(row),
        isLoadingNotes: true,
      });
      try {
        const response = await fetch(
          `/api/member-notes?clientId2=${encodeURIComponent(clientId2)}&skipSync=true`,
          { cache: 'no-store' }
        );
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.success) {
          throw new Error(String(data?.error || `Failed to load notes (HTTP ${response.status})`));
        }
        setMemberNotesModal((prev) => ({
          ...prev,
          notes: Array.isArray(data.notes) ? data.notes : [],
          isLoadingNotes: false,
          lastSyncAt: String(data?.syncLastAt || ''),
          existingNotesCount: Number(data?.existingNotesCount || data?.notes?.length || 0),
          newNotesCount: Number(data?.newNotesCount || 0),
          didSync: false,
        }));
      } catch (err: unknown) {
        toast({
          title: 'Could not load notes',
          description: String((err as { message?: string })?.message || 'Failed to load member notes'),
          variant: 'destructive',
        });
        setMemberNotesModal((prev) => ({
          ...prev,
          notes: [],
          isLoadingNotes: false,
        }));
      }
    },
    [toast]
  );

  const syncMemberNotes = useCallback(async () => {
    const member = memberNotesModal.member;
    if (!member) return;
    const clientId2 = String(member.client_ID2 || '').trim();
    if (!clientId2) return;
    setMemberNotesModal((prev) => ({ ...prev, isLoadingNotes: true }));
    try {
      const response = await fetch(
        `/api/member-notes?clientId2=${encodeURIComponent(clientId2)}&forceSync=false&skipSync=false&repairIfEmpty=true`,
        { cache: 'no-store' }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.success) {
        throw new Error(String(data?.error || 'Failed to sync notes'));
      }
      setMemberNotesModal((prev) => ({
        ...prev,
        notes: Array.isArray(data.notes) ? data.notes : [],
        isLoadingNotes: false,
        lastSyncAt: String(data?.syncLastAt || ''),
        existingNotesCount: Number(data?.existingNotesCount || 0),
        newNotesCount: Number(data?.newNotesCount || 0),
        didSync: true,
      }));
      toast({
        title: 'Notes sync complete',
        description: `${data?.existingNotesCount || 0} existing + ${data?.newNotesCount || 0} new notes for ${
          member.memberFirstName
        } ${member.memberLastName}`,
      });
    } catch (err: unknown) {
      setMemberNotesModal((prev) => ({ ...prev, isLoadingNotes: false }));
      toast({
        title: 'Sync failed',
        description: String((err as { message?: string })?.message || 'Could not refresh member notes.'),
        variant: 'destructive',
      });
    }
  }, [memberNotesModal.member, toast]);

  return {
    getAdminToken,
    loadMemberActivity,
    toggleMemberActivity,
    applyAuditResponse,
    load,
    refreshMemberClaims,
    loadCms1500Samples,
    openMemberNotes,
    syncMemberNotes,
  };
}
