const clean = (value: unknown) => String(value ?? '').trim();

/** Member application URL used after an initial Kaiser referral is generated and sent. */
export function kaiserReferralMemberApplicationHref(params: {
  applicationId?: unknown;
  userId?: unknown;
  returnTo?: unknown;
}): string {
  const returnTo = clean(params.returnTo);
  if (returnTo && !returnTo.startsWith('/admin/applications/')) {
    return '';
  }
  if (returnTo.startsWith('/admin/applications/')) {
    return returnTo.includes('#') ? returnTo : `${returnTo}#member-quick-actions`;
  }

  const applicationId = clean(params.applicationId);
  if (!applicationId) return '';
  const userId = clean(params.userId);
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  return `/admin/applications/${encodeURIComponent(applicationId)}${query}#member-quick-actions`;
}
