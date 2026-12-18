import React from 'react';
import { Star } from 'lucide-react';


export interface MemberVisitQuestionnaire {
  visitId: string;
  memberId: string;
  memberName: string;
  socialWorkerId: string;
  rcfeId: string;
  rcfeName: string;
  rcfeAddress: string;
  visitDate: string;
  memberRoomNumber: string;
  
  meetingLocation: {
    location: string;
    otherLocation?: string;
    notes?: string;
  };
  
  memberWellbeing: {
    physicalHealth: number;
    mentalHealth: number;
    socialEngagement: number;
    overallMood: number;
    notes: string;
  };
  
  careSatisfaction: {
    staffAttentiveness: number;
    mealQuality: number;
    cleanlinessOfRoom: number;
    activitiesPrograms: number;
    overallSatisfaction: number;
    notes: string;
  };
  
  memberConcerns: {
    hasConcerns: boolean | null;
    nonResponsive?: boolean;
    nonResponsiveReason?: string;
    nonResponsiveDetails?: string;
    concernTypes: {
      medical: boolean;
      staff: boolean;
      safety: boolean;
      food: boolean;
      social: boolean;
      financial: boolean;
      other: boolean;
    };
    urgencyLevel: string;
    detailedConcerns: string;
    actionRequired: boolean;
  };
  
  rcfeAssessment: {
    facilityCondition: number;
    staffProfessionalism: number;
    safetyCompliance: number;
    careQuality: number;
    overallRating: number;
    wouldPlaceRelative: boolean | null;
    wouldNotPlaceReason: string;
    notes: string;
    flagForReview: boolean;
  };
  
  visitSummary: {
    totalScore: number;
    flagged: boolean;
    additionalComments?: string;
  };
}

export interface Member {
  id: string;
  name: string;
  room?: string;
  rcfeId: string;
  rcfeName: string;
  rcfeAddress: string;
  lastVisitDate?: string;
}

export interface RCFE {
  id: string;
  name: string;
  address: string;
  city?: string | null;
  zip?: string | null;
  administrator?: string | null;
  administratorPhone?: string | null;
  memberCount: number;
  members: Member[];
}

export type MonthVisitStatus = {
  visitId: string;
  memberId: string;
  memberName: string;
  rcfeId: string;
  rcfeName: string;
  signedOff: boolean;
  claimStatus: string;
  claimSubmitted: boolean;
  claimPaid: boolean;
  claimId?: string;
};

export type MemberEligibility = {
  memberId: string;
  eligible: boolean;
  blockedReason: 'within_30_days' | null;
  lastSubmittedDate: string | null;
  nextEligibleDate: string | null;
  daysRemaining: number;
};

export const formatPersonName = (raw: unknown) => {
  const value = String(raw || '').trim();
  if (!value) return '';
  const base = value.includes('@') ? value.split('@')[0] : value;
  return base
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (_m, sep: string, chr: string) => `${sep}${chr.toUpperCase()}`);
};

// Star Rating Component
export const StarRating: React.FC<{
  value: number;
  onChange: (value: number) => void;
  label: string;
}> = ({ value, onChange, label }) => {
  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">{label}</label>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onChange(star)}
            className={`p-1 transition-colors ${
              star <= value 
                ? 'text-yellow-400' 
                : 'text-gray-300 hover:text-yellow-200'
            }`}
          >
            <Star className="h-8 w-8 fill-current" />
          </button>
        ))}
        <span className="ml-2 text-sm text-muted-foreground">
          {value === 0 ? 'Not rated' : 
           value === 1 ? 'Poor' :
           value === 2 ? 'Fair' :
           value === 3 ? 'Good' :
           value === 4 ? 'Very Good' :
           'Excellent'}
        </span>
      </div>
    </div>
  );
};
