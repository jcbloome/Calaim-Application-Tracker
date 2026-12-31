/**
 * The application "Generate Kaiser Referral Form (Pre-Filled)" button stays greyed
 * until CalAIM Status and Kaiser Status are filled. It comes before Push to Caspio
 * so the Kaiser_T2038_Requested date can be pushed after the referral is sent.
 * Staff may stay Unassigned. Once authorization is already received, the button
 * stays greyed; later authorization or extension requests use the standalone
 * Kaiser Referral Generator.
 */

import {
  KAISER_STATUS_PROGRESSION,
  normalizeKaiserStatusName,
} from '@/lib/kaiser-status-progression';
import { normalizePushableCalAimStatus } from '@/lib/inactive-calaim-status';

export type KaiserReferralGeneratorGateInput = {
  assignedStaffName?: unknown;
  calaimStatus?: unknown;
  kaiserStatus?: unknown;
  caspioPushed?: boolean;
  authorizationReceivedAtIntake?: boolean;
};

export type KaiserReferralGeneratorGate = {
  ready: boolean;
  missing: string[];
  authorizationAlreadyReceived: boolean;
};

const clean = (value: unknown) => String(value ?? '').trim();

const statusKey = (value: unknown) =>
  clean(value)
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

/** True when this application already has a Kaiser T2038 authorization. */
export function kaiserAuthorizationAlreadyReceived(input: {
  authorizationReceivedAtIntake?: boolean;
  calaimStatus?: unknown;
  kaiserStatus?: unknown;
}): boolean {
  if (input.authorizationReceivedAtIntake) return true;
  if (normalizePushableCalAimStatus(input.calaimStatus) === 'Authorized') return true;

  const normalized = normalizeKaiserStatusName(clean(input.kaiserStatus));
  const key = statusKey(normalized);
  if (!key) return false;
  if (key.includes('t2038 received')) return true;

  const entry = KAISER_STATUS_PROGRESSION.find((status) => statusKey(status.status) === key);
  if (!entry || entry.category === 'inactive' || entry.category === 'initial') return false;
  return entry.sortOrder >= 4;
}

export function getKaiserReferralGeneratorGate(
  input: KaiserReferralGeneratorGateInput
): KaiserReferralGeneratorGate {
  const authorizationAlreadyReceived = kaiserAuthorizationAlreadyReceived({
    authorizationReceivedAtIntake: input.authorizationReceivedAtIntake,
    calaimStatus: input.calaimStatus,
    kaiserStatus: input.kaiserStatus,
  });
  const missing: string[] = [];
  if (!clean(input.calaimStatus)) missing.push('CalAIM Status');
  if (!clean(input.kaiserStatus)) missing.push('Kaiser Status');
  return {
    ready: !authorizationAlreadyReceived && missing.length === 0,
    missing,
    authorizationAlreadyReceived,
  };
}

const present = (value: unknown) => {
  if (value == null || value === false) return false;
  if (typeof value === 'string') return Boolean(value.trim());
  return Boolean(value);
};

/** True when this application already sent the initial Kaiser referral. */
export function kaiserReferralAlreadySubmitted(input: {
  submitted?: unknown;
  submittedAt?: unknown;
  submittedAtIso?: unknown;
  providerMessageId?: unknown;
  step5Acknowledged?: unknown;
  step5AcknowledgedAt?: unknown;
  step5AcknowledgedAtIso?: unknown;
}): boolean {
  return Boolean(
    input.submitted ||
      present(input.submittedAt) ||
      present(input.submittedAtIso) ||
      present(input.providerMessageId) ||
      input.step5Acknowledged ||
      present(input.step5AcknowledgedAt) ||
      present(input.step5AcknowledgedAtIso)
  );
}

export function kaiserReferralGeneratorBlockedReason(
  missing: string[],
  authorizationAlreadyReceived = false
): string {
  if (authorizationAlreadyReceived) {
    return 'Authorization is already received. Use the Kaiser Referral Generator for a later authorization or extension request.';
  }
  if (missing.length === 0) return '';
  if (missing.length === 1) {
    return `Available after ${missing[0]}.`;
  }
  const last = missing[missing.length - 1];
  return `Available after ${missing.slice(0, -1).join(', ')}, and ${last}.`;
}
