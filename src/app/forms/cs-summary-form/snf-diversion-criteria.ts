/** Stricter California SNF Diversion criteria shown on program information and the CS Summary form. */

export const SNF_PATHWAY_DIFFERENCE_INTRO =
  'SNF Diversion and SNF Transition both help a member move to assisted living, an RCFE or ARF. The difference is where the member is coming from.';

export const SNF_DIVERSION_PATHWAY_FIRST_SENTENCE =
  'SNF Diversion is for a member transferring to assisted living from home, a hospital, assisted living, or another community setting.';

export const SNF_DIVERSION_PATHWAY_REST =
  'Without this support, the member would need to reside in a SNF. A hospital stay or a short-term SNF rehab stay is considered under SNF Diversion when the member otherwise meets the diversion rules.';

export const SNF_TRANSITION_PATHWAY_EXPLANATION =
  'SNF Transition is for a member transferring from a skilled nursing facility to assisted living. The member has resided in a SNF for at least 60 consecutive days. Those days may combine Medicare and Medi-Cal stays, including back-and-forth stays between the SNF and a hospital. A member recently discharged from a SNF after that 60-day stay is also considered SNF Transition.';

export const SNF_DIVERSION_BASE_REQUIREMENTS = [
  'Interested in remaining in the community; and',
  'Is able to safely reside in an RCFE with appropriate and cost-effective supports and services; and',
  'Must be currently at medically necessary SNF level of care: for example, require substantial help with activities of daily living (help with dressing, bathing, incontinence, etc.) or be at risk of premature institutionalization; and meet the criteria to receive those services in an RCFE or ARF.',
] as const;

export const SNF_DIVERSION_CRITERIA_INTRO =
  'The state has imposed stricter SNF Diversion criteria. The Reason for Diversion notes must address the items that apply to this member.';

export const SNF_DIVERSION_ELIGIBILITY_CRITERIA_INTRO =
  'As of January, 2027, the state has imposed stricter SNF Diversion eligibility requirements.';

export const SNF_DIVERSION_HOME_SUPPORT_CRITERIA = [
  'IHSS exhaustion: If the member lives in a private home or subsidized housing, the referral must document that authorized or available In-Home Supportive Services (IHSS) cannot reliably meet Activities of Daily Living (ADL) or Instrumental Activities of Daily Living (IADL) needs, making it unsafe to remain at home.',
  'Change in circumstance for current ALF residents: A member already living in an RCFE or ARF cannot qualify only by meeting the general nursing facility level of care. The care team must document a new change in circumstance or medical condition that puts the member at imminent 90-day risk of SNF admission without ALFT funding.',
] as const;

export const SNF_DIVERSION_CLINICAL_CRITERIA = [
  'No self-attestation for risk: The 90-day imminent risk of SNF admission cannot be based only on a family or member request. It must be substantiated in medical records by the member’s health care team.',
  'Short-term facility stays: A member in an acute hospital or short-term post-acute SNF rehab stay is not automatically treated as diversion. The member must still meet every community-diversion risk trigger, such as documented home care failure or functional decline, to be considered outside the standard 60-day SNF residency rule, as attested by the care team (for example, a doctor).',
] as const;

export function buildSnfDiversionExtraCriteriaDefinition(): string {
  return [
    SNF_DIVERSION_ELIGIBILITY_CRITERIA_INTRO,
    'The extra SNF Diversion criteria we require are:',
    ...SNF_DIVERSION_HOME_SUPPORT_CRITERIA.map((item) => `• ${item}`),
    ...SNF_DIVERSION_CLINICAL_CRITERIA.map((item) => `• ${item}`),
  ].join('\n');
}

export function snfDiversionLocationHint(currentLocation?: string | null): string | null {
  const location = String(currentLocation || '').trim().toLowerCase();
  if (location === 'home' || location === 'unhoused') {
    return 'This member’s current location is a home or community setting. The notes should document that authorized or available IHSS cannot reliably meet ADL or IADL needs.';
  }
  if (location === 'assisted living') {
    return 'This member already lives in assisted living. The notes should document the new change in circumstance or medical condition and the imminent 90-day risk of SNF admission.';
  }
  if (location === 'hospital' || location === 'sub-acute' || location === 'skilled nursing') {
    return 'A hospital or short-term SNF stay does not by itself qualify the member for diversion. The notes should document the community-diversion risk trigger, such as home care failure or functional decline, as attested by the care team.';
  }
  return null;
}
