'use client';

export type ApplicationDuplicateClientResult = {
  blocked: boolean;
  message: string;
  continueApplicationId: string | null;
  existingApplicationIds: string[];
  existingApplications: Array<{ applicationId: string; path: string }>;
};

type DuplicateUser = {
  getIdToken: () => Promise<string>;
};

export async function checkApplicationDuplicateClient(
  user: DuplicateUser | null | undefined,
  payload: {
    memberMrn?: string;
    memberFirstName?: string;
    memberLastName?: string;
    healthPlan?: string;
    excludeApplicationId?: string;
    allowLinkAdminSeed?: boolean;
  }
): Promise<ApplicationDuplicateClientResult> {
  const empty: ApplicationDuplicateClientResult = {
    blocked: false,
    message: '',
    continueApplicationId: null,
    existingApplicationIds: [],
    existingApplications: [],
  };
  const memberMrn = String(payload.memberMrn || '').trim();
  if (!user || !memberMrn) return empty;

  const token = await user.getIdToken();
  const response = await fetch('/api/applications/check-duplicate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      memberMrn,
      memberFirstName: payload.memberFirstName || '',
      memberLastName: payload.memberLastName || '',
      healthPlan: payload.healthPlan || '',
      excludeApplicationId: payload.excludeApplicationId || '',
      allowLinkAdminSeed: payload.allowLinkAdminSeed !== false,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.success === false) {
    throw new Error(String(data?.error || 'Could not check whether this member already has an application.'));
  }

  const matches = [
    ...(Array.isArray(data?.samePersonMatches) ? data.samePersonMatches : []),
    ...(Array.isArray(data?.differentNameMatches) ? data.differentNameMatches : []),
  ];
  return {
    blocked: Boolean(data?.blocked),
    message: String(data?.message || ''),
    continueApplicationId: String(data?.continueApplicationId || data?.linkableAdminSeedId || '').trim() || null,
    existingApplicationIds: matches
      .map((hit: { applicationId?: string }) => String(hit?.applicationId || '').trim())
      .filter(Boolean),
    existingApplications: matches
      .map((hit: { applicationId?: string; path?: string }) => ({
        applicationId: String(hit?.applicationId || '').trim(),
        path: String(hit?.path || '').trim(),
      }))
      .filter((hit) => hit.applicationId),
  };
}
