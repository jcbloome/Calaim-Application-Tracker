/**
 * The application "Generate Kaiser Referral Form (Pre-Filled)" button stays greyed
 * until CalAIM Status and Kaiser Status are filled. It comes before Push to Caspio
 * so the Kaiser_T2038_Requested date can be pushed after the referral is sent.
 * Staff may stay Unassigned.
 */

export type KaiserReferralGeneratorGateInput = {
  assignedStaffName?: unknown;
  calaimStatus?: unknown;
  kaiserStatus?: unknown;
  caspioPushed?: boolean;
};

export type KaiserReferralGeneratorGate = {
  ready: boolean;
  missing: string[];
};

const clean = (value: unknown) => String(value ?? '').trim();

export function getKaiserReferralGeneratorGate(
  input: KaiserReferralGeneratorGateInput
): KaiserReferralGeneratorGate {
  const missing: string[] = [];
  if (!clean(input.calaimStatus)) missing.push('CalAIM Status');
  if (!clean(input.kaiserStatus)) missing.push('Kaiser Status');
  return { ready: missing.length === 0, missing };
}

export function kaiserReferralGeneratorBlockedReason(missing: string[]): string {
  if (missing.length === 0) return '';
  if (missing.length === 1) {
    return `Available after ${missing[0]}.`;
  }
  const last = missing[missing.length - 1];
  return `Available after ${missing.slice(0, -1).join(', ')}, and ${last}.`;
}
