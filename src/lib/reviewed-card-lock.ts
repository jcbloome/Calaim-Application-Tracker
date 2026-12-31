export const REVIEWED_CARD_LOCKED_MESSAGE =
  'This card is reviewed and locked. Uncheck Reviewed or request a revision to edit it.';

export function isCsSummaryRequirementName(name: unknown): boolean {
  const normalized = String(name || '').trim();
  return normalized === 'CS Member Summary' || normalized === 'CS Summary';
}

export function isWaiverRequirementName(name: unknown): boolean {
  const normalized = String(name || '').trim().toLowerCase();
  return normalized === 'waivers & authorizations' || normalized === 'waivers';
}

export function isRequirementCardReviewed(
  application: { applicationChecked?: unknown; forms?: Array<{ name?: unknown; acknowledged?: unknown }> } | null | undefined,
  requirementTitle: unknown
): boolean {
  const title = String(requirementTitle || '').trim();
  if (!title) return false;
  if (isCsSummaryRequirementName(title)) {
    return Boolean(application?.applicationChecked);
  }
  const forms = Array.isArray(application?.forms) ? application.forms : [];
  const match = forms.find((form) => {
    const name = String(form?.name || '').trim();
    if (name === title) return true;
    return isWaiverRequirementName(title) && isWaiverRequirementName(name);
  });
  return Boolean(match?.acknowledged);
}
