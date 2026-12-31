'use client';

import { useEffect } from 'react';
import { useUser } from '@/firebase';
import { recordMemberPortalApplicationVisitClient } from '@/lib/member-portal-activity-client';

/** Records a family portal visit for this application, not a general portal login. */
export function useRecordMemberPortalVisit(
  applicationId: string | null | undefined,
  enabled = true
) {
  const { user, isUserLoading } = useUser();

  useEffect(() => {
    if (!enabled || isUserLoading || !user || !applicationId) return;
    void recordMemberPortalApplicationVisitClient(user, applicationId);
  }, [enabled, isUserLoading, user, applicationId]);
}
