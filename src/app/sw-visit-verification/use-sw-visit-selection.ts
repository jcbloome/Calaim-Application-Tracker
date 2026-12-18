import type { SwVisitState } from './use-sw-visit-state';
import type { useSwVisitDerived } from './use-sw-visit-derived';
import type { useSwVisitData } from './use-sw-visit-data';
import { Member, RCFE } from './sw-visit-helpers';
import { useCallback, useEffect } from 'react';
import { useSocialWorker } from '@/hooks/use-social-worker';
import { useToast } from '@/hooks/use-toast';

export function useSwVisitSelection({ state, derived, data, user, toast, deepLinkRcfeId, deepLinkMemberId }: { state: SwVisitState; derived: ReturnType<typeof useSwVisitDerived>; data: ReturnType<typeof useSwVisitData>; user: ReturnType<typeof useSocialWorker>['user']; toast: ReturnType<typeof useToast>['toast']; deepLinkRcfeId: string; deepLinkMemberId: string }) {
  const { questionnaire, setQuestionnaire, monthStatuses, draftVisitsByMemberId, setSelectedRCFE, setCurrentStep, setEditingVisitId, setQuestionStep, setSelectedMember, memberEligibilityById, rcfeList, selectedRCFE, deepLinkMemberAppliedRef, restoredSelectionAppliedRef } = state;
  const { getMemberNameKey, getIdToken } = derived;
  const { persistLastSelection, lastSelectionKey } = data;

  // Calculate total score and flags
  const calculateScore = () => {
    // If the member is non-responsive, exclude member-based ratings from scoring/flagging.
    const nonResponsive = Boolean(questionnaire.memberConcerns?.nonResponsive);
    const wellbeingScore = nonResponsive
      ? 0
      : questionnaire.memberWellbeing.physicalHealth +
        questionnaire.memberWellbeing.mentalHealth +
        questionnaire.memberWellbeing.socialEngagement +
        questionnaire.memberWellbeing.overallMood;
    
    const satisfactionScore = nonResponsive
      ? 0
      : questionnaire.careSatisfaction.staffAttentiveness +
        questionnaire.careSatisfaction.mealQuality +
        questionnaire.careSatisfaction.cleanlinessOfRoom +
        questionnaire.careSatisfaction.activitiesPrograms +
        questionnaire.careSatisfaction.overallSatisfaction;
    
    const rcfeScore = questionnaire.rcfeAssessment.facilityCondition +
                     questionnaire.rcfeAssessment.staffProfessionalism +
                     questionnaire.rcfeAssessment.careQuality +
                     questionnaire.rcfeAssessment.overallRating;
    
    const rawTotal = wellbeingScore + satisfactionScore + rcfeScore;
    const rawMax = nonResponsive ? 20 : 70;
    // Normalize to 0–100 for easier interpretation.
    const totalScore = rawMax > 0 ? Math.max(0, Math.min(100, Math.round((rawTotal / rawMax) * 100))) : 0;
    const hasCompleteScoringInputs =
      questionnaire.rcfeAssessment.facilityCondition > 0 &&
      questionnaire.rcfeAssessment.staffProfessionalism > 0 &&
      questionnaire.rcfeAssessment.careQuality > 0 &&
      questionnaire.rcfeAssessment.overallRating > 0 &&
      (nonResponsive
        ? true
        : questionnaire.memberWellbeing.physicalHealth > 0 &&
          questionnaire.memberWellbeing.mentalHealth > 0 &&
          questionnaire.memberWellbeing.socialEngagement > 0 &&
          questionnaire.memberWellbeing.overallMood > 0 &&
          questionnaire.careSatisfaction.staffAttentiveness > 0 &&
          questionnaire.careSatisfaction.mealQuality > 0 &&
          questionnaire.careSatisfaction.cleanlinessOfRoom > 0 &&
          questionnaire.careSatisfaction.activitiesPrograms > 0 &&
          questionnaire.careSatisfaction.overallSatisfaction > 0 &&
          questionnaire.memberConcerns.hasConcerns !== null);

    // Keep auto-flagging conservative to reduce false positives.
    const hasManualFlag = Boolean(questionnaire.rcfeAssessment.flagForReview);
    const hasCriticalUrgency = questionnaire.memberConcerns.urgencyLevel === 'critical';
    const hasSafetyConcernWithUrgency =
      Boolean(questionnaire.memberConcerns.concernTypes.safety) &&
      (questionnaire.memberConcerns.urgencyLevel === 'high' || questionnaire.memberConcerns.urgencyLevel === 'critical');
    const hasSevereScoringPattern =
      hasCompleteScoringInputs &&
      totalScore < 30 &&
      (questionnaire.rcfeAssessment.overallRating <= 1 ||
        (!nonResponsive && questionnaire.careSatisfaction.overallSatisfaction <= 1));

    const flagged = hasManualFlag || hasCriticalUrgency || hasSafetyConcernWithUrgency || hasSevereScoringPattern;
    
    setQuestionnaire(prev => ({
      ...prev,
      visitSummary: {
        ...prev.visitSummary,
        totalScore,
        flagged
      }
    }));
  };

  useEffect(() => {
    calculateScore();
  }, [questionnaire.memberWellbeing, questionnaire.careSatisfaction, questionnaire.rcfeAssessment, questionnaire.memberConcerns]);

  const getStatusForMember = useCallback(
    (member: Member | null | undefined) => {
      if (!member) return undefined;
      const memberId = String(member?.id || '').trim();
      const memberNameKey = getMemberNameKey(member?.name);
      return (memberId ? monthStatuses[memberId] : undefined) || (memberNameKey ? monthStatuses[`name:${memberNameKey}`] : undefined);
    },
    [getMemberNameKey, monthStatuses]
  );

  const getDraftForMember = useCallback(
    (member: Member | null | undefined) => {
      if (!member) return undefined;
      const memberId = String(member?.id || '').trim();
      const memberNameKey = getMemberNameKey(member?.name);
      return (memberId ? draftVisitsByMemberId[memberId] : undefined) || (memberNameKey ? draftVisitsByMemberId[`name:${memberNameKey}`] : undefined);
    },
    [draftVisitsByMemberId, getMemberNameKey]
  );

  const handleRCFESelect = (rcfe: RCFE) => {
    setSelectedRCFE(rcfe);
    setCurrentStep('select-member');
    persistLastSelection({ rcfeId: String(rcfe?.id || '').trim() });
  };

  const openExistingVisitForEdit = useCallback(
    async (visitId: string) => {
      if (!user) return;
      const idToken = await getIdToken();
      if (!idToken) {
        toast({ title: 'Please sign in again', description: 'No active session found.', variant: 'destructive' });
        return;
      }
      const res = await fetch(`/api/sw-visits/visit?visitId=${encodeURIComponent(visitId)}`, {
        headers: { authorization: `Bearer ${idToken}` },
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to load visit (${res.status})`);
      }
      const visit = data?.visit || {};
      const raw = (visit as any)?.raw || null;
      if (!raw) throw new Error('Visit does not have editable questionnaire data.');
      setEditingVisitId(visitId);
      setQuestionnaire((prev) => ({
        ...prev,
        ...(raw as any),
        visitId,
        visitDate: String((raw as any)?.visitDate || visit?.visitDate || prev.visitDate || '').slice(0, 10) || prev.visitDate,
        memberRoomNumber: String((raw as any)?.memberRoomNumber || visit?.memberRoomNumber || '').trim(),
      }));
      setQuestionStep(1);
      setCurrentStep('questionnaire');
    },
    [getIdToken, toast, user]
  );

  const handleMemberSelect = (member: Member) => {
    setSelectedMember(member);
    persistLastSelection({
      rcfeId: String(member?.rcfeId || '').trim(),
      memberId: String(member?.id || '').trim(),
    });
    const socialWorkerId = user?.email || user?.displayName || user?.uid || 'Billy Buckhalter';
    const memberKey = member.id || member.name;

    const memberId = memberKey || `member-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    console.log('🔍 Member selected:', { 
      originalId: member.id, 
      generatedId: memberId, 
      memberName: member.name 
    });
    
    const status = getStatusForMember(member);
    const memberEligibility = member?.id ? memberEligibilityById[String(member.id || '').trim()] : undefined;
    if (memberEligibility && !memberEligibility.eligible && memberEligibility.blockedReason === 'within_30_days') {
      const nextEligible = String(memberEligibility.nextEligibleDate || '').trim();
      const nextLabel = nextEligible
        ? new Date(`${nextEligible}T00:00:00`).toLocaleDateString()
        : 'after 30 days';
      toast({
        title: 'Member temporarily blocked',
        description: `${String(member.name || 'This member')} can be visited again on ${nextLabel}.`,
        variant: 'destructive',
      });
      return;
    }
    const statusClaim = String(status?.claimStatus || '').trim().toLowerCase();
    const alreadySubmitted = Boolean(status?.claimSubmitted) || ['submitted', 'approved', 'paid', 'rejected'].includes(statusClaim);
    if (status?.visitId) {
      // If already submitted/paid, block edits; otherwise open in edit mode.
      if (alreadySubmitted || Boolean(status?.claimPaid) || statusClaim === 'paid') {
        toast({
          title: 'Already submitted for this month',
          description: 'A claim has already been submitted for this member this month. You cannot submit another claim for the same member in the same month.',
          variant: 'destructive',
        });
        return;
      }
      void openExistingVisitForEdit(status.visitId);
      return;
    }

    const draft = getDraftForMember(member);
    if (draft?.visitId) {
      void openExistingVisitForEdit(draft.visitId);
      return;
    }

    setEditingVisitId(null);
    setQuestionnaire((prev) => ({
      ...prev,
      visitId: `visit-${Date.now()}`,
      memberId,
      memberName: member.name,
      socialWorkerId,
      rcfeId: member.rcfeId,
      rcfeName: member.rcfeName,
      rcfeAddress: member.rcfeAddress,
      memberRoomNumber: '',
    }));
    setQuestionStep(1);
    setCurrentStep('questionnaire');
  };

  // Deep-link support (used by the SW roster): auto-select RCFE and optionally a member.
  useEffect(() => {
    const wantsLink = Boolean(deepLinkRcfeId || deepLinkMemberId);
    if (!wantsLink) return;
    if (!Array.isArray(rcfeList) || rcfeList.length === 0) return;

    let targetRcfe: RCFE | null =
      deepLinkRcfeId ? (rcfeList.find((r) => String(r?.id || '').trim() === deepLinkRcfeId) as any) || null : null;

    if (!targetRcfe && deepLinkMemberId) {
      targetRcfe =
        (rcfeList.find((r: any) => Array.isArray(r?.members) && r.members.some((m: any) => String(m?.id || '').trim() === deepLinkMemberId)) as any) ||
        null;
    }

    if (targetRcfe && (!selectedRCFE || String(selectedRCFE.id || '').trim() !== String(targetRcfe.id || '').trim())) {
      handleRCFESelect(targetRcfe);
      return;
    }

    if (deepLinkMemberId && selectedRCFE && !deepLinkMemberAppliedRef.current) {
      const members = Array.isArray(selectedRCFE.members) ? selectedRCFE.members : [];
      const targetMember = members.find((m) => String((m as any)?.id || '').trim() === deepLinkMemberId) || null;
      if (targetMember) {
        deepLinkMemberAppliedRef.current = true;
        handleMemberSelect(targetMember as any);
      }
    }
  }, [deepLinkMemberId, deepLinkRcfeId, rcfeList, selectedRCFE]);

  useEffect(() => {
    if (restoredSelectionAppliedRef.current) return;
    if (typeof window === 'undefined') return;
    if (!lastSelectionKey) return;
    if (deepLinkRcfeId || deepLinkMemberId) return;
    if (!Array.isArray(rcfeList) || rcfeList.length === 0) return;
    if (selectedRCFE) return;
    try {
      const raw = window.localStorage.getItem(lastSelectionKey);
      if (!raw) {
        restoredSelectionAppliedRef.current = true;
        return;
      }
      const parsed = JSON.parse(raw) as { rcfeId?: string | null; memberId?: string | null };
      const restoredRcfeId = String(parsed?.rcfeId || '').trim();
      if (!restoredRcfeId) {
        restoredSelectionAppliedRef.current = true;
        return;
      }
      const matchedRcfe = rcfeList.find((r) => String(r?.id || '').trim() === restoredRcfeId) || null;
      if (!matchedRcfe) {
        restoredSelectionAppliedRef.current = true;
        return;
      }
      restoredSelectionAppliedRef.current = true;
      handleRCFESelect(matchedRcfe as any);
      const restoredMemberId = String(parsed?.memberId || '').trim();
      if (restoredMemberId) {
        const member = (Array.isArray(matchedRcfe.members) ? matchedRcfe.members : []).find(
          (m: any) => String(m?.id || '').trim() === restoredMemberId
        );
        if (member) {
          setTimeout(() => {
            handleMemberSelect(member as any);
          }, 0);
        }
      }
    } catch {
      restoredSelectionAppliedRef.current = true;
    }
  }, [deepLinkMemberId, deepLinkRcfeId, handleMemberSelect, handleRCFESelect, lastSelectionKey, rcfeList, selectedRCFE]);

  return {
    calculateScore,
    getStatusForMember,
    getDraftForMember,
    handleRCFESelect,
    openExistingVisitForEdit,
    handleMemberSelect,
  } as const;
}
