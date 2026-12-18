import type { SwVisitState } from './use-sw-visit-state';
import { Member } from './sw-visit-helpers';
import { useAuth } from '@/firebase';
import { useCallback, useEffect, useMemo } from 'react';
import { useSocialWorker } from '@/hooks/use-social-worker';

export function useSwVisitDerived({ state, user, auth }: { state: SwVisitState; user: ReturnType<typeof useSocialWorker>['user']; auth: ReturnType<typeof useAuth> }) {
  const { selectedRCFE, completedVisits, currentStep, setSelectedSignoffVisitIds, selectedSignoffVisitIds, visitedByRcfeId, signedOffByRcfeId, questionnaire } = state;

  const VISIT_FEE_RATE = 45;
  const DAILY_GAS_AMOUNT = 20;

  const completedVisitsForSelectedRcfe = useMemo(() => {
    if (!selectedRCFE?.id) return [];
    return completedVisits.filter((v) => v.rcfeId === selectedRCFE.id);
  }, [completedVisits, selectedRCFE?.id]);

  useEffect(() => {
    if (currentStep !== 'sign-off') return;
    // Default to selecting all completed visits for this RCFE.
    setSelectedSignoffVisitIds((prev) => {
      const all = completedVisitsForSelectedRcfe.map((v) => String(v.visitId || '').trim()).filter(Boolean);
      if (all.length === 0) return [];
      const allSet = new Set(all);
      const isSubset = prev.length > 0 && prev.every((id) => allSet.has(id));
      if (isSubset) return prev.filter((id) => allSet.has(id));
      return all;
    });
  }, [completedVisitsForSelectedRcfe, currentStep]);

  const selectedVisitsForSignoff = useMemo(() => {
    const set = new Set(selectedSignoffVisitIds.map((x) => String(x).trim()).filter(Boolean));
    return completedVisitsForSelectedRcfe.filter((v) => set.has(String(v.visitId || '').trim()));
  }, [completedVisitsForSelectedRcfe, selectedSignoffVisitIds]);

  const getMemberKey = useCallback((member: any) => {
    const id = String(member?.id || '').trim();
    if (id) return id;
    const name = String(member?.name || '').trim();
    const room = String(member?.room || '').trim();
    const composite = `${name}${room ? `|${room}` : ''}`.trim();
    return composite;
  }, []);

  const getMemberNameKey = useCallback((value: unknown) => {
    return String(value ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
  }, []);

  const membersAtSelectedRcfe = useMemo(() => {
    const members = Array.isArray(selectedRCFE?.members) ? selectedRCFE.members : [];
    const seen = new Set<string>();
    const out: Member[] = [];
    for (const m of members) {
      const key = getMemberKey(m);
      if (!key) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(m);
    }
    return out;
  }, [getMemberKey, selectedRCFE?.members]);

  const nextMemberAtSelectedRcfe = useMemo(() => {
    if (!selectedRCFE?.id) return null;
    const visited = new Set<string>(Array.isArray(visitedByRcfeId[selectedRCFE.id]) ? visitedByRcfeId[selectedRCFE.id] : []);
    const signed = new Set<string>(
      Array.isArray(signedOffByRcfeId[selectedRCFE.id]?.memberIds) ? signedOffByRcfeId[selectedRCFE.id].memberIds : []
    );
    for (const m of membersAtSelectedRcfe) {
      const k = getMemberKey(m);
      if (!k) continue;
      if (signed.has(k)) continue;
      if (visited.has(k)) continue;
      return m as any;
    }
    return null;
  }, [getMemberKey, membersAtSelectedRcfe, selectedRCFE, signedOffByRcfeId, visitedByRcfeId]);

  const claimDayKey = useMemo(() => {
    const d = String(questionnaire.visitDate || '').trim().slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    return new Date().toISOString().slice(0, 10);
  }, [questionnaire.visitDate]);
  const claimMonthKey = useMemo(() => String(claimDayKey || '').slice(0, 7), [claimDayKey]);

  const getIdToken = useCallback(async () => {
    try {
      const current = (auth as any)?.currentUser;
      const tok = await current?.getIdToken?.();
      if (tok) return String(tok);
    } catch {
      // ignore
    }
    try {
      const tok = await (user as any)?.getIdToken?.();
      if (tok) return String(tok);
    } catch {
      // ignore
    }
    return '';
  }, [auth, user]);

  return {
    VISIT_FEE_RATE,
    DAILY_GAS_AMOUNT,
    completedVisitsForSelectedRcfe,
    selectedVisitsForSignoff,
    getMemberKey,
    getMemberNameKey,
    membersAtSelectedRcfe,
    nextMemberAtSelectedRcfe,
    claimDayKey,
    claimMonthKey,
    getIdToken,
  } as const;
}
