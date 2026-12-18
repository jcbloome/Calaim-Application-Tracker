import { Member, MemberEligibility, MemberVisitQuestionnaire, MonthVisitStatus, RCFE } from './sw-visit-helpers';
import { useRef, useState } from 'react';

export function useSwVisitState() {

  const deepLinkMemberAppliedRef = useRef(false);
  const restoredSelectionAppliedRef = useRef(false);
  
  const [currentStep, setCurrentStep] = useState<'select-rcfe' | 'select-member' | 'questionnaire' | 'sign-off' | 'visit-completed'>('select-rcfe');
  const [selectedRCFE, setSelectedRCFE] = useState<RCFE | null>(null);
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [questionStep, setQuestionStep] = useState(1);
  const [isLoading, setIsLoading] = useState(false);
  const [isRequestingLocation, setIsRequestingLocation] = useState(false);
  const [capturedGeolocation, setCapturedGeolocation] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
    capturedAt: string;
  } | null>(null);
  const [locationPermissionStatus, setLocationPermissionStatus] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [locationMessage, setLocationMessage] = useState('');

  // Initialize questionnaire data
  const [questionnaire, setQuestionnaire] = useState<MemberVisitQuestionnaire>({
    visitId: '',
    memberId: '',
    memberName: '',
    socialWorkerId: 'Billy Buckhalter', // Default for testing
    rcfeId: '',
    rcfeName: '',
    rcfeAddress: '',
    visitDate: new Date().toISOString().split('T')[0],
    memberRoomNumber: '',

    meetingLocation: {
      location: '',
      otherLocation: '',
      notes: ''
    },

    memberWellbeing: {
      physicalHealth: 0,
      mentalHealth: 0,
      socialEngagement: 0,
      overallMood: 0,
      notes: ''
    },

    careSatisfaction: {
      staffAttentiveness: 0,
      mealQuality: 0,
      cleanlinessOfRoom: 0,
      activitiesPrograms: 0,
      overallSatisfaction: 0,
      notes: ''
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
        other: false
      },
      urgencyLevel: 'low',
      detailedConcerns: '',
      actionRequired: false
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
      flagForReview: false
    },

    visitSummary: {
      totalScore: 0,
      flagged: false,
      additionalComments: ''
    },
  });
  
  // Track completed visits for sign-off
  const [completedVisits, setCompletedVisits] = useState<Array<{
    memberId: string;
    memberName: string;
    visitId: string;
    rcfeId: string;
    rcfeName: string;
    claimDay: string;
    completedAt: string;
    flagged: boolean;
  }>>([]);

  // UI progress markers (for checkmarks)
  const [visitedByRcfeId, setVisitedByRcfeId] = useState<Record<string, string[]>>({});
  const [signedOffByRcfeId, setSignedOffByRcfeId] = useState<Record<string, {
    signedAt: string;
    staffName: string;
    memberIds: string[];
    claimDay: string;
    visitCount: number;
    visitFees: number;
    gasAmount: number;
    totalAmount: number;
  }>>({});

  const [selectedSignoffVisitIds, setSelectedSignoffVisitIds] = useState<string[]>([]);

  // Sign-off data
  const [signOffData, setSignOffData] = useState({
    rcfeStaffName: '',
    rcfeStaffTitle: '',
    signature: '',
    signedAt: '',
    geolocation: null as any,
    locationVerified: false
  });

  
  // Fetch SW's assigned RCFEs and members
  const [rcfeList, setRcfeList] = useState<RCFE[]>([]);
  const [isLoadingRCFEs, setIsLoadingRCFEs] = useState(false);
  const [membersOnHold, setMembersOnHold] = useState(0);
  const [membersNotOnHold, setMembersNotOnHold] = useState(0);
  const [membersNotOnHoldMissingRcfe, setMembersNotOnHoldMissingRcfe] = useState(0);
  const [membersCacheStatus, setMembersCacheStatus] = useState<{
    lastRunAt?: string | null;
    lastSyncAt?: string | null;
    lastMode?: string | null;
  } | null>(null);
  const [monthStatuses, setMonthStatuses] = useState<Record<string, MonthVisitStatus>>({});
  const [, setLoadingMonthStatuses] = useState(false);
  const [editingVisitId, setEditingVisitId] = useState<string | null>(null);
  const [draftVisitsByMemberId, setDraftVisitsByMemberId] = useState<
    Record<string, { visitId: string; flagged: boolean }>
  >({});
  const [, setLoadingDraftVisits] = useState(false);
  const [memberEligibilityById, setMemberEligibilityById] = useState<Record<string, MemberEligibility>>({});
  const [loadingMemberEligibility, setLoadingMemberEligibility] = useState(false);

  return {
    deepLinkMemberAppliedRef,
    restoredSelectionAppliedRef,
    currentStep,
    setCurrentStep,
    selectedRCFE,
    setSelectedRCFE,
    selectedMember,
    setSelectedMember,
    questionStep,
    setQuestionStep,
    isLoading,
    setIsLoading,
    isRequestingLocation,
    setIsRequestingLocation,
    capturedGeolocation,
    setCapturedGeolocation,
    locationPermissionStatus,
    setLocationPermissionStatus,
    locationMessage,
    setLocationMessage,
    questionnaire,
    setQuestionnaire,
    completedVisits,
    setCompletedVisits,
    visitedByRcfeId,
    setVisitedByRcfeId,
    signedOffByRcfeId,
    setSignedOffByRcfeId,
    selectedSignoffVisitIds,
    setSelectedSignoffVisitIds,
    signOffData,
    setSignOffData,
    rcfeList,
    setRcfeList,
    isLoadingRCFEs,
    setIsLoadingRCFEs,
    membersOnHold,
    setMembersOnHold,
    membersNotOnHold,
    setMembersNotOnHold,
    membersNotOnHoldMissingRcfe,
    setMembersNotOnHoldMissingRcfe,
    membersCacheStatus,
    setMembersCacheStatus,
    monthStatuses,
    setMonthStatuses,
    setLoadingMonthStatuses,
    editingVisitId,
    setEditingVisitId,
    draftVisitsByMemberId,
    setDraftVisitsByMemberId,
    setLoadingDraftVisits,
    memberEligibilityById,
    setMemberEligibilityById,
    loadingMemberEligibility,
    setLoadingMemberEligibility,
  };
}

export type SwVisitState = ReturnType<typeof useSwVisitState>;
