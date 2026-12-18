import type { SwVisitState } from './use-sw-visit-state';
import type { useSwVisitDerived } from './use-sw-visit-derived';
import type { useSwVisitData } from './use-sw-visit-data';
import { MonthVisitStatus } from './sw-visit-helpers';
import { useCallback, useEffect, useMemo } from 'react';
import { useSocialWorker } from '@/hooks/use-social-worker';
import { useToast } from '@/hooks/use-toast';

export function useSwVisitMonthDrafts({ state, derived, data, user, isSocialWorker, toast }: { state: SwVisitState; derived: ReturnType<typeof useSwVisitDerived>; data: ReturnType<typeof useSwVisitData>; user: ReturnType<typeof useSocialWorker>['user']; isSocialWorker: boolean; toast: ReturnType<typeof useToast>['toast'] }) {
  const { selectedMember, questionnaire, setEditingVisitId, setQuestionnaire, setQuestionStep, setCurrentStep, setLoadingMonthStatuses, setMonthStatuses, selectedRCFE, setMemberEligibilityById, setIsLoading } = state;
  const { getIdToken, getMemberNameKey, claimDayKey } = derived;
  const { refreshDraftVisits, refreshMemberEligibility, fetchAssignedRCFEs } = data;

  const restartQuestionnaire = async () => {
    if (!selectedMember) return;

    const confirmed = typeof window !== 'undefined'
      ? window.confirm('Restart this questionnaire? This will clear all answers for this member.')
      : false;
    if (!confirmed) return;

    const socialWorkerId = user?.email || user?.displayName || user?.uid || questionnaire.socialWorkerId || 'unknown';
    const memberKey = selectedMember.id || selectedMember.name || questionnaire.memberId;

    setEditingVisitId(null);
    setQuestionnaire({
      visitId: `visit-${Date.now()}`,
      memberId: memberKey || `member-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      memberName: selectedMember.name,
      socialWorkerId,
      rcfeId: selectedMember.rcfeId,
      rcfeName: selectedMember.rcfeName,
      rcfeAddress: selectedMember.rcfeAddress,
      visitDate: new Date().toISOString().split('T')[0],
      memberRoomNumber: '',
      meetingLocation: {
        location: '',
        otherLocation: '',
        notes: '',
      },
      memberWellbeing: {
        physicalHealth: 0,
        mentalHealth: 0,
        socialEngagement: 0,
        overallMood: 0,
        notes: '',
      },
      careSatisfaction: {
        staffAttentiveness: 0,
        mealQuality: 0,
        cleanlinessOfRoom: 0,
        activitiesPrograms: 0,
        overallSatisfaction: 0,
        notes: '',
      },
      memberConcerns: {
        hasConcerns: null,
        nonResponsive: false,
        nonResponsiveReason: '',
        nonResponsiveDetails: '',
        concernTypes: {
          medical: false,
          staff: false,
          safety: false,
          food: false,
          social: false,
          financial: false,
          other: false,
        },
        urgencyLevel: 'low',
        detailedConcerns: '',
        actionRequired: false,
      },
      rcfeAssessment: {
        facilityCondition: 0,
        staffProfessionalism: 0,
        safetyCompliance: 0,
        careQuality: 0,
        overallRating: 0,
        wouldPlaceRelative: null,
        wouldNotPlaceReason: '',
        notes: '',
        flagForReview: false,
      },
      visitSummary: {
        totalScore: 0,
        flagged: false,
        additionalComments: '',
      },
    });
    setQuestionStep(1);
    setCurrentStep('questionnaire');
    toast({
      title: 'Questionnaire restarted',
      description: 'All answers have been cleared. You are back on Question 1.',
    });
  };

  const currentMonthKey = useMemo(() => {
    const d = String(questionnaire.visitDate || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d.slice(0, 7);
    return new Date().toISOString().slice(0, 7);
  }, [questionnaire.visitDate]);

  const refreshMonthStatuses = useCallback(async () => {
    if (!user) return;
    setLoadingMonthStatuses(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Not signed in');
      const res = await fetch('/api/sw-visits/monthly-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ month: currentMonthKey, dedupeByMemberMonth: true }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.error || `Failed to load statuses (${res.status})`);
      const rows: any[] = Array.isArray(data?.rows) ? data.rows : [];
      const map: Record<string, MonthVisitStatus> = {};
      rows.forEach((r) => {
        const memberId = String(r?.memberId || '').trim();
        const memberNameKey = getMemberNameKey(r?.memberName);
        const statusRow: MonthVisitStatus = {
          visitId: String(r?.visitId || '').trim(),
          memberId,
          memberName: String(r?.memberName || '').trim(),
          rcfeId: '', // filled client-side from selection when needed
          rcfeName: String(r?.rcfeName || '').trim(),
          signedOff: Boolean(r?.signedOff),
          claimStatus: String(r?.claimStatus || 'draft').trim(),
          claimSubmitted: Boolean(r?.claimSubmitted),
          claimPaid: Boolean(r?.claimPaid),
          claimId: String(r?.claimId || '').trim() || undefined,
        };
        if (memberId) map[memberId] = statusRow;
        if (memberNameKey) map[`name:${memberNameKey}`] = statusRow;
      });
      setMonthStatuses(map);
    } catch (e: any) {
      console.warn('⚠️ Could not load month statuses:', e);
    } finally {
      setLoadingMonthStatuses(false);
    }
  }, [currentMonthKey, getIdToken, getMemberNameKey, user]);

  useEffect(() => {
    if (!isSocialWorker) return;
    // Best-effort: load month statuses on mount/when month changes.
    void refreshMonthStatuses();
  }, [isSocialWorker, refreshMonthStatuses]);

  useEffect(() => {
    if (!isSocialWorker) return;
    if (!selectedRCFE?.id) return;
    void refreshDraftVisits();
  }, [isSocialWorker, refreshDraftVisits, selectedRCFE?.id]);

  useEffect(() => {
    if (!isSocialWorker) return;
    if (!selectedRCFE?.id) {
      setMemberEligibilityById({});
      return;
    }
    void refreshMemberEligibility();
  }, [claimDayKey, isSocialWorker, refreshMemberEligibility, selectedRCFE?.id]);

  // Auto-load assignments on mount.
  useEffect(() => {
    fetchAssignedRCFEs({ quiet: true });
  }, [fetchAssignedRCFEs]);

  const deleteCurrentDraft = useCallback(async () => {
    if (!user) return;
    const visitId = String(questionnaire.visitId || '').trim();
    if (!visitId) return;

    const ok =
      typeof window !== 'undefined'
        ? window.confirm(
            'Delete this draft questionnaire?\n\nThis will permanently remove the saved draft so you can start over.'
          )
        : false;
    if (!ok) return;

    setIsLoading(true);
    try {
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Not signed in');

      const res = await fetch('/api/sw-visits/draft-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ visitId }),
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to delete draft (${res.status})`);
      }

      // Clear editing state and start a fresh draft for this member.
      setEditingVisitId(null);
      if (selectedMember) {
        const socialWorkerId = user?.email || user?.displayName || user?.uid || questionnaire.socialWorkerId || 'unknown';
        const memberKey = selectedMember.id || selectedMember.name || questionnaire.memberId;
        setQuestionnaire({
          visitId: `visit-${Date.now()}`,
          memberId: memberKey || `member-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          memberName: selectedMember.name,
          socialWorkerId,
          rcfeId: selectedMember.rcfeId,
          rcfeName: selectedMember.rcfeName,
          rcfeAddress: selectedMember.rcfeAddress,
          visitDate: new Date().toISOString().split('T')[0],
          memberRoomNumber: '',
          meetingLocation: { location: '', otherLocation: '', notes: '' },
          memberWellbeing: { physicalHealth: 0, mentalHealth: 0, socialEngagement: 0, overallMood: 0, notes: '' },
          careSatisfaction: {
            staffAttentiveness: 0,
            mealQuality: 0,
            cleanlinessOfRoom: 0,
            activitiesPrograms: 0,
            overallSatisfaction: 0,
            notes: '',
          },
          memberConcerns: {
            hasConcerns: null,
            nonResponsive: false,
            nonResponsiveReason: '',
            nonResponsiveDetails: '',
            concernTypes: {
              medical: false,
              staff: false,
              safety: false,
              food: false,
              social: false,
              financial: false,
              other: false,
            },
            urgencyLevel: 'low',
            detailedConcerns: '',
            actionRequired: false,
          },
          rcfeAssessment: {
            facilityCondition: 0,
            staffProfessionalism: 0,
            safetyCompliance: 0,
            careQuality: 0,
            overallRating: 0,
            wouldPlaceRelative: null,
            wouldNotPlaceReason: '',
            notes: '',
            flagForReview: false,
          },
          visitSummary: { totalScore: 0, flagged: false, additionalComments: '' },
        });
      }
      setQuestionStep(1);
      setCurrentStep('questionnaire');

      void refreshDraftVisits();

      toast({ title: 'Draft deleted', description: 'Draft questionnaire removed. You can start over now.' });
    } catch (e: any) {
      toast({
        title: 'Delete failed',
        description: e?.message || 'Could not delete this draft.',
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
  }, [getIdToken, questionnaire.visitId, questionnaire.memberId, questionnaire.socialWorkerId, refreshDraftVisits, selectedMember, toast, user]);

  return {
    restartQuestionnaire,
    currentMonthKey,
    refreshMonthStatuses,
    deleteCurrentDraft,
  } as const;
}
