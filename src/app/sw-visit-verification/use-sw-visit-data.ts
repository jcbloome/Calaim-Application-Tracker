import type { SwVisitState } from './use-sw-visit-state';
import type { useSwVisitDerived } from './use-sw-visit-derived';
import { MemberEligibility } from './sw-visit-helpers';
import { clearStoredSwLoginDay, getTodayLocalDayKey, msUntilNextLocalMidnight, readStoredSwLoginDay, writeStoredSwLoginDay } from '@/lib/sw-daily-session';
import { useAuth } from '@/firebase';
import { useCallback, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useSocialWorker } from '@/hooks/use-social-worker';
import { useToast } from '@/hooks/use-toast';

export function useSwVisitData({ state, derived, user, isSocialWorker, toast, auth, router }: { state: SwVisitState; derived: ReturnType<typeof useSwVisitDerived>; user: ReturnType<typeof useSocialWorker>['user']; isSocialWorker: boolean; toast: ReturnType<typeof useToast>['toast']; auth: ReturnType<typeof useAuth>; router: ReturnType<typeof useRouter> }) {
  const { selectedRCFE, setDraftVisitsByMemberId, setLoadingDraftVisits, setMemberEligibilityById, setLoadingMemberEligibility, setQuestionnaire, isLoading, setIsLoadingRCFEs, setRcfeList, setMembersOnHold, setMembersNotOnHold, setMembersNotOnHoldMissingRcfe, setMembersCacheStatus } = state;
  const { getIdToken, claimMonthKey, getMemberNameKey, claimDayKey } = derived;

  const lastSelectionKey = useMemo(() => {
    const swKey = String((user as any)?.uid || (user as any)?.email || '').trim().toLowerCase();
    return swKey ? `sw-visit-last-selection:${swKey}` : '';
  }, [user]);

  const persistLastSelection = useCallback(
    (value: { rcfeId?: string; memberId?: string }) => {
      if (typeof window === 'undefined') return;
      if (!lastSelectionKey) return;
      try {
        const rcfeId = String(value?.rcfeId || '').trim();
        const memberId = String(value?.memberId || '').trim();
        window.localStorage.setItem(
          lastSelectionKey,
          JSON.stringify({
            rcfeId: rcfeId || null,
            memberId: memberId || null,
            updatedAt: new Date().toISOString(),
          })
        );
      } catch {
        // ignore
      }
    },
    [lastSelectionKey]
  );


  const refreshDraftVisits = useCallback(async () => {
    if (!user || !isSocialWorker || !selectedRCFE?.id) {
      setDraftVisitsByMemberId({});
      return;
    }
    setLoadingDraftVisits(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Not signed in');
      const res = await fetch(
        `/api/sw-visits/draft-candidates?rcfeId=${encodeURIComponent(String(selectedRCFE.id))}&month=${encodeURIComponent(
          claimMonthKey
        )}&rcfeName=${encodeURIComponent(String(selectedRCFE.name || ''))}`,
        { headers: { authorization: `Bearer ${idToken}` } }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setDraftVisitsByMemberId({});
        return;
      }
      const rows: any[] = Array.isArray(data?.visits) ? data.visits : [];
      const map: Record<string, { visitId: string; flagged: boolean }> = {};
      rows.forEach((r) => {
        const memberId = String(r?.memberId || '').trim();
        const memberNameKey = getMemberNameKey(r?.memberName);
        const visitId = String(r?.visitId || '').trim();
        if (!visitId) return;
        const next = { visitId, flagged: Boolean(r?.flagged) };
        if (memberId) map[memberId] = next;
        if (memberNameKey) map[`name:${memberNameKey}`] = next;
      });
      setDraftVisitsByMemberId(map);
    } catch (e) {
      console.warn('⚠️ Could not load draft visits (best-effort):', e);
      setDraftVisitsByMemberId({});
    } finally {
      setLoadingDraftVisits(false);
    }
  }, [claimDayKey, claimMonthKey, getMemberNameKey, getIdToken, isSocialWorker, selectedRCFE?.id, selectedRCFE?.name, user]);

  const refreshMemberEligibility = useCallback(async () => {
    if (!isSocialWorker || !selectedRCFE?.id) {
      setMemberEligibilityById({});
      return;
    }
    const memberIds = (Array.isArray(selectedRCFE.members) ? selectedRCFE.members : [])
      .map((m) => String((m as any)?.id || '').trim())
      .filter(Boolean);
    if (memberIds.length === 0) {
      setMemberEligibilityById({});
      return;
    }
    setLoadingMemberEligibility(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) {
        setMemberEligibilityById({});
        return;
      }
      const res = await fetch('/api/sw-visits/member-eligibility', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${idToken}` },
        body: JSON.stringify({
          memberIds,
          targetDate: String(claimDayKey || '').slice(0, 10),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setMemberEligibilityById({});
        return;
      }
      setMemberEligibilityById((data?.byMemberId || {}) as Record<string, MemberEligibility>);
    } catch {
      setMemberEligibilityById({});
    } finally {
      setLoadingMemberEligibility(false);
    }
  }, [claimDayKey, getIdToken, isSocialWorker, selectedRCFE?.id, selectedRCFE?.members]);

  // Update socialWorkerId when user data becomes available
  useEffect(() => {
    if (user && (user.displayName || user.email || user.uid)) {
      // Prefer email for assignment matching. Caspio sometimes stores SW names as "Last, First"
      // which won't necessarily match Firebase displayName (e.g. "Frodo Baggins").
      const socialWorkerId = user.email || user.displayName || user.uid || 'Billy Buckhalter';
      setQuestionnaire(prev => ({
        ...prev,
        socialWorkerId
      }));
    }
  }, [user]);

  const fetchAssignedRCFEs = useCallback(
    async (opts?: { quiet?: boolean }) => {
      if (!isSocialWorker || isLoading) return;

      setIsLoadingRCFEs(true);
      try {
        // Prefer email for assignment matching (see note above).
        const socialWorkerId = user?.email || user?.displayName || user?.uid;
        console.log('🔍 Fetching assignments for SW:', socialWorkerId);

        const response = await fetch(`/api/sw-visits?socialWorkerId=${encodeURIComponent(String(socialWorkerId || ''))}`);
        const data = await response.json();

        if (data.success) {
          setRcfeList(data.rcfeList || []);
          setMembersOnHold(data.membersOnHold || 0);
          setMembersNotOnHold(Number(data.totalMembersNotOnHold || data.totalMembers || 0));
          setMembersNotOnHoldMissingRcfe(Number(data.totalMembersNotOnHoldMissingRcfe || 0));
          setMembersCacheStatus(data.cacheStatus || null);

          console.log(`✅ Loaded ${data.totalRCFEs} RCFEs with ${data.totalMembers} assigned members`);
          if (data.membersOnHold > 0) {
            console.log(
              `🚫 ${data.membersOnHold} members excluded (hold=${data.membersSuspendedHold || 0}, authExpired=${data.membersSuspendedAuthExpired || 0})`
            );
          }
        } else {
          throw new Error(data.error || 'Failed to fetch assignments');
        }
      } catch (error) {
        console.error('Error fetching RCFE assignments:', error);
        if (!opts?.quiet) {
          toast({
            title: "Loading Error",
            description: "Failed to load your assigned RCFEs. Using demo data.",
            variant: "destructive"
          });
        }

        // Fallback to demo data
        setRcfeList([
          {
            id: 'demo-rcfe-1',
            name: 'Demo RCFE - Sunrise Manor',
            address: '123 Oak Street, Los Angeles, CA 90210',
            memberCount: 3,
            members: [
              { id: 'demo-1', name: 'John Smith', room: 'Room 101', rcfeId: 'demo-rcfe-1', rcfeName: 'Demo RCFE - Sunrise Manor', rcfeAddress: '123 Oak Street, Los Angeles, CA 90210' },
              { id: 'demo-2', name: 'Mary Johnson', room: 'Room 105', rcfeId: 'demo-rcfe-1', rcfeName: 'Demo RCFE - Sunrise Manor', rcfeAddress: '123 Oak Street, Los Angeles, CA 90210' },
              { id: 'demo-3', name: 'Robert Wilson', room: 'Room 203', rcfeId: 'demo-rcfe-1', rcfeName: 'Demo RCFE - Sunrise Manor', rcfeAddress: '123 Oak Street, Los Angeles, CA 90210' },
            ]
          }
        ]);
      } finally {
        setIsLoadingRCFEs(false);
      }
    },
    [isSocialWorker, isLoading, toast, user]
  );

  const handleSignOut = useCallback(async (target: unknown = '/sw-login') => {
    const nextTarget = typeof target === 'string' ? target : '/sw-login';
    try {
      if (auth) await auth.signOut();
    } catch {
      // ignore
    }
    try {
      await fetch('/api/auth/sw-session', { method: 'DELETE' });
    } catch {
      // ignore
    }
    router.push(nextTarget);
  }, [auth, router]);

  // Daily SW login enforcement: force re-login on a new day (and at midnight).
  useEffect(() => {
    if (!isSocialWorker) return;
    const today = getTodayLocalDayKey();
    const stored = readStoredSwLoginDay();
    if (!stored) {
      writeStoredSwLoginDay(today);
    } else if (stored !== today) {
      clearStoredSwLoginDay();
      void handleSignOut('/sw-login?reason=daily');
      return;
    }

    const timeoutMs = msUntilNextLocalMidnight() + 1000;
    const t = window.setTimeout(() => {
      clearStoredSwLoginDay();
      void handleSignOut('/sw-login?reason=daily');
    }, timeoutMs);
    return () => window.clearTimeout(t);
  }, [handleSignOut, isSocialWorker]);

  return {
    lastSelectionKey,
    persistLastSelection,
    refreshDraftVisits,
    refreshMemberEligibility,
    fetchAssignedRCFEs,
    handleSignOut,
  } as const;
}
