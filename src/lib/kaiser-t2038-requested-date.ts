/** Caspio date for when the Kaiser T2038 authorization request was sent. */
export const KAISER_T2038_REQUESTED_FIELD_CANDIDATES = [
  'Kaiser_T2038_Requested',
  'Kaiser_T2038_Requested_Date',
  'Kaiser_T038_Requested',
];

const clean = (value: unknown) => String(value ?? '').trim();

export function isKaiserReferralSubmitted(application: Record<string, unknown> | null | undefined): boolean {
  const submission = (application?.kaiserReferralSubmission || {}) as Record<string, unknown>;
  return Boolean(
    submission.submitted ||
      submission.submittedAt ||
      clean(submission.submittedAtIso) ||
      clean(submission.providerMessageId)
  );
}

export function isKaiserReferralFormGenerated(application: Record<string, unknown> | null | undefined): boolean {
  return Boolean(application?.kaiserReferralFormGeneratedAt);
}

/** Kaiser referral generated and sent, and the member is not yet in Caspio. */
export function needsCaspioPushAfterKaiserReferralSend(
  application: Record<string, unknown> | null | undefined
): boolean {
  const healthPlan = clean(application?.healthPlan).toLowerCase();
  if (!healthPlan.includes('kaiser')) return false;
  if (application?.caspioSent) return false;
  return isKaiserReferralFormGenerated(application) && isKaiserReferralSubmitted(application);
}

/** MM/DD/YYYY in America/Los_Angeles, matching the Kaiser referral send stamp. */
export function formatKaiserT2038RequestedDate(raw: unknown): string {
  const value = clean(raw);
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  }).formatToParts(parsed);
  const month = parts.find((part) => part.type === 'month')?.value || '';
  const day = parts.find((part) => part.type === 'day')?.value || '';
  const year = parts.find((part) => part.type === 'year')?.value || '';
  if (!month || !day || !year) return '';
  return `${month}/${day}/${year}`;
}

export function kaiserT2038RequestedDateFromApplication(
  application: Record<string, unknown> | null | undefined
): string {
  const submission = (application?.kaiserReferralSubmission || {}) as Record<string, unknown>;
  return (
    formatKaiserT2038RequestedDate(submission.submittedAtIso) ||
    formatKaiserT2038RequestedDate(submission.submittedAt) ||
    ''
  );
}
