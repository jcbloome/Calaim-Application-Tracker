'use client';

import {
  memberPortalVisitSessionKey,
  normalizeMemberPortalApplicationId,
  shouldRecordMemberPortalVisit,
} from '@/lib/member-portal-activity';

type RecordVisitUser = {
  getIdToken: () => Promise<string>;
};

export async function recordMemberPortalApplicationVisitClient(
  user: RecordVisitUser | null | undefined,
  applicationId: unknown
): Promise<void> {
  const id = normalizeMemberPortalApplicationId(applicationId);
  if (!user || !id || typeof window === 'undefined') return;

  const key = memberPortalVisitSessionKey(id);
  const lastMs = Number(window.sessionStorage.getItem(key) || 0);
  const nowMs = Date.now();
  if (!shouldRecordMemberPortalVisit(lastMs, nowMs)) return;

  try {
    const token = await user.getIdToken();
    const response = await fetch('/api/applications/record-member-portal-activity', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ applicationId: id }),
    });
    if (!response.ok) return;
    window.sessionStorage.setItem(key, String(nowMs));
  } catch (error) {
    console.warn('[member-portal-activity] Failed to record application visit:', error);
  }
}
