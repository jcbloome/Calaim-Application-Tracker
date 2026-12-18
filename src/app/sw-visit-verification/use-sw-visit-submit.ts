import type { SwVisitState } from './use-sw-visit-state';
import type { useSwVisitDerived } from './use-sw-visit-derived';
import type { useSwVisitData } from './use-sw-visit-data';
import { formatPersonName } from './sw-visit-helpers';
import { useCallback, useMemo } from 'react';
import { useSocialWorker } from '@/hooks/use-social-worker';
import { useToast } from '@/hooks/use-toast';

export function useSwVisitSubmit({ state, derived, data, user, toast }: { state: SwVisitState; derived: ReturnType<typeof useSwVisitDerived>; data: ReturnType<typeof useSwVisitData>; user: ReturnType<typeof useSocialWorker>['user']; toast: ReturnType<typeof useToast>['toast'] }) {
  const { questionnaire, questionStep, setQuestionStep, membersCacheStatus, setLocationPermissionStatus, setLocationMessage, setIsRequestingLocation, setCapturedGeolocation, setIsLoading, capturedGeolocation, editingVisitId, setQuestionnaire, setCompletedVisits, setVisitedByRcfeId, setEditingVisitId, setCurrentStep } = state;
  const { getIdToken } = derived;
  const { refreshDraftVisits } = data;

  // Form validation functions
  const validateCurrentQuestion = () => {
    const nonResponsive = Boolean(questionnaire.memberConcerns?.nonResponsive);
    switch (questionStep) {
      case 1: // Meeting Location
        return questionnaire.meetingLocation.location.trim() !== '' && questionnaire.memberRoomNumber.trim() !== '';
      case 2: // Member Wellbeing
        if (nonResponsive) return true;
        return questionnaire.memberWellbeing.physicalHealth > 0 && 
               questionnaire.memberWellbeing.mentalHealth > 0 &&
               questionnaire.memberWellbeing.socialEngagement > 0 &&
               questionnaire.memberWellbeing.overallMood > 0;
      case 3: // Care Satisfaction
        if (nonResponsive) return true;
        return questionnaire.careSatisfaction.staffAttentiveness > 0 &&
               questionnaire.careSatisfaction.mealQuality > 0 &&
               questionnaire.careSatisfaction.cleanlinessOfRoom > 0 &&
               questionnaire.careSatisfaction.activitiesPrograms > 0 &&
               questionnaire.careSatisfaction.overallSatisfaction > 0;
      case 4: // Member Concerns
        if (questionnaire.memberConcerns.hasConcerns === true) {
          return String(questionnaire.memberConcerns.detailedConcerns || '').trim().length > 0;
        }
        return nonResponsive ? true : questionnaire.memberConcerns.hasConcerns !== null;
      case 5: // RCFE Assessment
        return questionnaire.rcfeAssessment.facilityCondition > 0 &&
               questionnaire.rcfeAssessment.staffProfessionalism > 0 &&
               questionnaire.rcfeAssessment.careQuality > 0 &&
               questionnaire.rcfeAssessment.overallRating > 0 &&
               questionnaire.rcfeAssessment.wouldPlaceRelative !== null &&
               (questionnaire.rcfeAssessment.wouldPlaceRelative
                 ? true
                 : String(questionnaire.rcfeAssessment.wouldNotPlaceReason || '').trim().length > 0);
      case 6: // SW Notes  
        return true; // Visit summary doesn't require additional input
      default:
        return true;
    }
  };

  const getValidationMessage = () => {
    const nonResponsive = Boolean(questionnaire.memberConcerns?.nonResponsive);
    switch (questionStep) {
      case 1:
        return "Please enter the member's room number and select where you met the member";
      case 2:
        return nonResponsive ? "Member is marked non-responsive (ratings optional)" : "Please rate all aspects of member wellbeing";
      case 3:
        return nonResponsive ? "Member is marked non-responsive (ratings optional)" : "Please rate all aspects of care satisfaction";
      case 4:
        if (questionnaire.memberConcerns.hasConcerns === true) return "Please describe the member's concerns";
        return nonResponsive ? "Member is marked non-responsive (concerns optional)" : "Please indicate if the member has concerns";
      case 5:
        return "Please complete RCFE ratings and the overall MSW placement impression question";
      case 6:
        return "Please provide your observations";
      default:
        return "Please complete all required fields";
    }
  };

  const nextQuestion = () => {
    if (!validateCurrentQuestion()) {
      toast({
        title: "Required Fields Missing",
        description: getValidationMessage(),
        variant: "destructive"
      });
      return;
    }
    
    if (questionStep < 6) {
      setQuestionStep(questionStep + 1);
    }
  };

  const prevQuestion = () => {
    if (questionStep > 1) {
      setQuestionStep(questionStep - 1);
    }
  };

  const validateCompleteForm = () => {
    // Check all required fields are completed
    const errors = [];
    const nonResponsive = Boolean(questionnaire.memberConcerns?.nonResponsive);
    
    if (!questionnaire.memberRoomNumber.trim()) {
      errors.push("Member room number is required");
    }

    if (!questionnaire.meetingLocation.location.trim()) {
      errors.push("Meeting location is required");
    }
    
    if (!nonResponsive && questionnaire.memberWellbeing.physicalHealth === 0) {
      errors.push("Physical health rating is required");
    }
    
    if (!nonResponsive && questionnaire.memberWellbeing.mentalHealth === 0) {
      errors.push("Mental health rating is required");
    }
    
    if (!nonResponsive && questionnaire.memberWellbeing.socialEngagement === 0) {
      errors.push("Social engagement rating is required");
    }
    
    if (!nonResponsive && questionnaire.memberWellbeing.overallMood === 0) {
      errors.push("Overall mood rating is required");
    }
    
    if (!nonResponsive && questionnaire.careSatisfaction.staffAttentiveness === 0) {
      errors.push("Staff attentiveness rating is required");
    }
    
    if (!nonResponsive && questionnaire.careSatisfaction.mealQuality === 0) {
      errors.push("Meal quality rating is required");
    }
    
    if (!nonResponsive && questionnaire.careSatisfaction.cleanlinessOfRoom === 0) {
      errors.push("Cleanliness of room rating is required");
    }
    
    if (!nonResponsive && questionnaire.careSatisfaction.activitiesPrograms === 0) {
      errors.push("Activities & programs rating is required");
    }
    
    if (!nonResponsive && questionnaire.careSatisfaction.overallSatisfaction === 0) {
      errors.push("Overall satisfaction rating is required");
    }
    
    if (!nonResponsive && questionnaire.memberConcerns.hasConcerns === null) {
      errors.push("Member concerns indication is required");
    }

    if (questionnaire.memberConcerns.hasConcerns === true && !String(questionnaire.memberConcerns.detailedConcerns || '').trim()) {
      errors.push("Please provide a detailed description of member concerns");
    }
    
    if (questionnaire.rcfeAssessment.facilityCondition === 0) {
      errors.push("Facility condition rating is required");
    }
    
    if (questionnaire.rcfeAssessment.staffProfessionalism === 0) {
      errors.push("Staff professionalism rating is required");
    }

    if (questionnaire.rcfeAssessment.careQuality === 0) {
      errors.push("Care quality rating is required");
    }
    
    if (questionnaire.rcfeAssessment.overallRating === 0) {
      errors.push("Overall rating is required");
    }
    if (questionnaire.rcfeAssessment.wouldPlaceRelative === null) {
      errors.push("MSW placement impression is required");
    }
    if (
      questionnaire.rcfeAssessment.wouldPlaceRelative === false &&
      !String(questionnaire.rcfeAssessment.wouldNotPlaceReason || '').trim()
    ) {
      errors.push("Please explain why you would not place your relative there");
    }
    
    // Note: Social worker observations are captured in rcfeAssessment.notes
    // No additional observations required for visit summary
    
    return errors;
  };

  const cacheFreshness = useMemo(() => {
    const raw = String(membersCacheStatus?.lastRunAt || membersCacheStatus?.lastSyncAt || '').trim();
    const d = raw ? new Date(raw) : null;
    const valid = d && !Number.isNaN(d.getTime()) ? d : null;
    const ageMs = valid ? Date.now() - valid.getTime() : Number.POSITIVE_INFINITY;
    const isStale = ageMs > 15 * 60 * 1000;
    const ageMinutes = Number.isFinite(ageMs) ? Math.max(0, Math.round(ageMs / 60000)) : null;
    return {
      lastUpdate: valid,
      ageMinutes,
      isStale,
    };
  }, [membersCacheStatus]);

  const visitMonthLabel = useMemo(() => {
    const raw = String(questionnaire.visitDate || '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
    const d = new Date(`${raw}T00:00:00`);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, { month: 'long', year: 'numeric' });
  }, [questionnaire.visitDate]);

  const requestLocationTracking = useCallback(async () => {
    if (typeof window === 'undefined') return;
    if (!navigator.geolocation) {
      setLocationPermissionStatus('denied');
      setLocationMessage('Geolocation is not supported on this device/browser.');
      toast({
        title: 'Geolocation not supported',
        description: 'Use a browser/device with location services enabled.',
        variant: 'destructive',
      });
      return;
    }

    setIsRequestingLocation(true);
    setLocationMessage('');
    try {
      const position = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          // Use a longer timeout for poor indoor/field signal conditions.
          timeout: 20_000,
          maximumAge: 0,
        });
      });

      const nextGeo = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        capturedAt: new Date().toISOString(),
      };
      setCapturedGeolocation(nextGeo);
      setLocationPermissionStatus('granted');
      setLocationMessage(`Location captured (±${Math.round(position.coords.accuracy)}m).`);
      toast({
        title: 'Location ready',
        description: 'Location permission granted and captured for this questionnaire.',
      });
    } catch (error: any) {
      const code = Number(error?.code || 0);
      setLocationPermissionStatus(code === 1 ? 'denied' : 'unknown');
      setCapturedGeolocation(null);
      const msg =
        code === 1
          ? 'Location permission denied. Please allow location services and try again.'
          : code === 2
            ? 'Location unavailable. Move to a better signal area and retry.'
            : code === 3
              ? 'Location request timed out. Retry when GPS/network is stronger.'
              : 'Unable to capture location right now.';
      setLocationMessage(msg);
      toast({
        title: 'Location not captured',
        description: msg,
        variant: 'destructive',
      });
    } finally {
      setIsRequestingLocation(false);
    }
  }, [toast]);

  const submitQuestionnaire = async () => {
    // Validate all required fields before submission
    const validationErrors = validateCompleteForm();
    if (validationErrors.length > 0) {
      toast({
        title: "Required Fields Missing",
        description: `Please complete: ${validationErrors.slice(0, 3).join(', ')}${validationErrors.length > 3 ? ` and ${validationErrors.length - 3} more` : ''}`,
        variant: "destructive"
      });
      return;
    }
    
    setIsLoading(true);
    try {
      // Prefer already-captured location from explicit permission button.
      let geolocation: any = capturedGeolocation;
      if (!geolocation && navigator.geolocation) {
        try {
          const position = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 20_000,
              maximumAge: 0
            });
          });
          
          geolocation = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
            capturedAt: new Date().toISOString(),
          };
          
          console.log('📍 Location captured:', geolocation);
        } catch (geoError) {
          console.warn('⚠️ Could not get location:', geoError);
        }
      }

      // Save draft to API (no claim yet)
      const submitData = {
        ...questionnaire,
        socialWorkerUid: user?.uid || null,
        socialWorkerEmail: (user?.email || '').toLowerCase() || null,
        socialWorkerName: formatPersonName(user?.displayName || user?.email || questionnaire.socialWorkerId || null) || null,
        geolocation
      };

      console.log('🔍 Submitting visit data:', {
        visitId: submitData.visitId,
        memberId: submitData.memberId,
        memberName: submitData.memberName,
        socialWorkerId: submitData.socialWorkerId,
        hasGeolocation: !!geolocation
      });

      // Validate required fields before submission
      if (!submitData.visitId || !submitData.memberId || !submitData.socialWorkerId) {
        throw new Error(`Missing required fields: ${!submitData.visitId ? 'visitId ' : ''}${!submitData.memberId ? 'memberId ' : ''}${!submitData.socialWorkerId ? 'socialWorkerId' : ''}`);
      }

      const isEditing = Boolean(editingVisitId) && String(editingVisitId) === String(submitData.visitId);
      const idToken = await getIdToken();
      if (!idToken) throw new Error('Not signed in');

      const response = await fetch('/api/sw-visits/draft', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(submitData)
      });

      const result = await response.json();
      
      if (!result.success) {
        throw new Error(result.error || 'Submission failed');
      }

      const savedVisitId = String(result?.visitId || submitData.visitId || '').trim();
      const didReuseExistingDraft = Boolean(savedVisitId) && savedVisitId !== String(submitData.visitId || '').trim();
      if (savedVisitId && savedVisitId !== questionnaire.visitId) {
        setQuestionnaire((prev) => ({ ...prev, visitId: savedVisitId }));
      }

      // Best-effort: refresh draft list.
      void refreshDraftVisits();

      const treatAsEditing = isEditing || didReuseExistingDraft;

      if (!treatAsEditing) {
        // Add to completed visits first
        setCompletedVisits(prev => [...prev, {
          memberId: questionnaire.memberId,
          memberName: questionnaire.memberName,
          visitId: savedVisitId || questionnaire.visitId,
          rcfeId: questionnaire.rcfeId,
          rcfeName: questionnaire.rcfeName,
          claimDay: String(questionnaire.visitDate || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
          completedAt: new Date().toISOString(),
          flagged: questionnaire.visitSummary.flagged
        }]);

        // Track visited member for checkmarks (today-only UX)
        setVisitedByRcfeId((prev) => {
          const rcfeId = String(questionnaire.rcfeId || '').trim();
          const memberId = String(questionnaire.memberId || '').trim();
          if (!rcfeId || !memberId) return prev;
          const existing = Array.isArray(prev[rcfeId]) ? prev[rcfeId] : [];
          if (existing.includes(memberId)) return prev;
          return { ...prev, [rcfeId]: [...existing, memberId] };
        });
      }
      
      // Show comprehensive success message
      toast({
        title: treatAsEditing ? "✅ Draft Updated" : "✅ Draft Saved",
        description: treatAsEditing
          ? `${questionnaire.memberName}'s questionnaire draft has been updated.`
          : `${questionnaire.memberName}'s questionnaire draft has been saved. When you’re done at this RCFE, go to Sign Off & Submit to submit questionnaires and the claim.`,
        variant: "default",
        duration: 5000 // Show longer for important message
      });

      if (result.nextActions && result.nextActions.length > 0) {
        console.log('📋 Next actions:', result.nextActions);
      }
      
      // Go to visit completed step with navigation options (or back to member list when editing).
      if (treatAsEditing) {
        setEditingVisitId(null);
        setCurrentStep('select-member');
      } else {
        setCurrentStep('visit-completed');
      }
      
    } catch (error: any) {
      console.error('Submission error:', error);
      toast({
        title: "Submission Error",
        description: error.message || "Failed to submit visit. Please try again.",
        variant: "destructive"
      });
    } finally {
      setIsLoading(false);
    }
  };

  return {
    validateCurrentQuestion,
    getValidationMessage,
    nextQuestion,
    prevQuestion,
    validateCompleteForm,
    cacheFreshness,
    visitMonthLabel,
    requestLocationTracking,
    submitQuestionnaire,
  } as const;
}
