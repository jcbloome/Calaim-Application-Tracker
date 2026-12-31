export const MEMBER_PORTAL_ACTIVITY_COLLECTION = 'memberPortalActivity';
export const MEMBER_PORTAL_VISIT_ACTION = 'application_open';
export const MEMBER_PORTAL_VISIT_DEBOUNCE_MS = 20 * 60 * 1000;

export type MemberPortalActivityRecord = {
  applicationId?: unknown;
  action?: unknown;
  userId?: unknown;
  userEmail?: unknown;
  timestamp?: unknown;
  createdAt?: unknown;
};

export function normalizeMemberPortalApplicationId(value: unknown): string {
  return String(value || '').trim();
}

export function isMemberPortalVisitAction(value: unknown): boolean {
  return String(value || '').trim().toLowerCase() === MEMBER_PORTAL_VISIT_ACTION;
}

/** True only when a portal event is tied to this application. */
export function isApplicationScopedPortalActivity(
  record: MemberPortalActivityRecord | null | undefined,
  applicationId: unknown
): boolean {
  const expected = normalizeMemberPortalApplicationId(applicationId);
  if (!expected || !record) return false;
  return normalizeMemberPortalApplicationId(record.applicationId) === expected;
}

export function shouldRecordMemberPortalVisit(
  lastRecordedAtMs: number,
  nowMs: number,
  debounceMs = MEMBER_PORTAL_VISIT_DEBOUNCE_MS
): boolean {
  if (!Number.isFinite(nowMs) || nowMs <= 0) return false;
  if (!Number.isFinite(lastRecordedAtMs) || lastRecordedAtMs <= 0) return true;
  return nowMs - lastRecordedAtMs >= debounceMs;
}

export function memberPortalVisitSessionKey(applicationId: unknown): string {
  return `member-portal-visit:${normalizeMemberPortalApplicationId(applicationId)}`;
}
