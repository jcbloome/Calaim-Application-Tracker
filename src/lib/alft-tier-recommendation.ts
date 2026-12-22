/** Short workflow line shown to MSW / admin / RN (internal; not on printed ISP). */
export const ALFT_TIER_REVIEW_WORKFLOW_SUMMARY =
  'MSW estimates tier → Admin reviews → RN agrees or suggests another tier from the definitions → Admin final review';

/** Printed / form label for the shared clinical commentary page. */
export const ALFT_COMMENTARY_SECTION_LABEL =
  'Page 14: Additional Details / MSW & RN Commentary — completed by MSW and RN with extensive notes that are only directly relevant to care needs and tier-level decisions:';

export const ALFT_COMMENTARY_SECTION_TITLE = 'ADDITIONAL DETAILS / MSW & RN COMMENTARY';

/** Screen-only helper under commentary (print:hidden). */
export const ALFT_COMMENTARY_STAFF_HELPER =
  'This commentary box is for MSW and RN clinical notes. MSW also enters an estimated tier rate separately (staff/RN only — not printed on the form). Admin reviews, then RN agrees or suggests another tier from the definitions, then admin does final review.';

/** Why the last-page commentary matters — shown in SW instructions, on the form, and in the SW invite. */
export const ALFT_COMMENTARY_IMPORTANCE_HEADLINE =
  'The last-page commentary is the most important part of the ALFT';

export const ALFT_COMMENTARY_IMPORTANCE_SUMMARY =
  'The commentary should summarize the entire form. The MSW commentary is reviewed by the RN, and Kaiser gives heavy weight to it when deciding whether our suggested tier level (reviewed by an RN) is correct, so the tier you suggest must be clearly supported by what you write.';

export const ALFT_COMMENTARY_IMPORTANCE_POINTS: string[] = [
  'Summarize the whole assessment, not just one section: ADLs/IADLs, health conditions, medications, cognition, behavior, supervision, and safety.',
  'Make it match the form. The commentary, the answers on the form, and your estimated tier should all tell the same story.',
  'Use the wording for the tier you are suggesting (see Tier Level Descriptions): how much help is needed, how often, and what supervision.',
  'Describe the member on their worst day, with specific observed examples (for example: constant redirecting, awake overnight staff, two-person transfers).',
  'Include only care-related information. Skip general or non-clinical remarks.',
];

/** One-paragraph plain-text version for emails. */
export const ALFT_COMMENTARY_IMPORTANCE_EMAIL_TEXT =
  'Please give the last-page commentary (Additional Details / Commentary) the most attention. It should summarize the entire form, the MSW commentary is reviewed by the RN, and Kaiser gives it heavy weight when deciding whether our suggested tier level (reviewed by an RN) is correct. Include only information that is directly relevant to care needs and tier-level decisions, and make sure it supports the tier you suggest. You must confirm this before you can submit.';

/** Who to interview: the SW must visit the member, but caregivers/family should supply most answers. */
export const ALFT_INFORMANT_HEADLINE = 'Visit the member, but get most answers from the caregiver or family';

export const ALFT_INFORMANT_SUMMARY =
  'You are required to visit the member in person. However, the member may not be a reliable source for their own care needs, so most of the questions should be answered by the caregiver, facility staff, family, or other person who knows the member’s daily care.';

export const ALFT_INFORMANT_POINTS: string[] = [
  'Observe the member and talk with them during the visit, but do not rely on the member alone for ADLs, medications, health conditions, cognition, behavior, or supervision needs.',
  'Ask the caregiver, facility staff, or family who provide daily care for the details, and compare what they tell you with what you observe.',
  'On the form, mark that someone besides the client answered (and enter their name and relationship) whenever the caregiver or family supplies the answers.',
];

export const ALFT_INFORMANT_EMAIL_TEXT =
  'You are required to visit the member in person. However, the member may not be a reliable source for their own care needs, so most of the questions should be answered by the caregiver, facility staff, family, or other person who knows the member’s daily care. Please note on the form when someone besides the member answered.';

/** Kaiser / ALFT assisted-living care tiers (1–5). */
export const ALFT_TIER_OPTIONS = ['1', '2', '3', '4', '5'] as const;
export type AlftTierOption = (typeof ALFT_TIER_OPTIONS)[number];

export const ALFT_TIER_DEFINITIONS_PATH = '/admin/tools/tier-level-definitions';
export const SW_TIER_DEFINITIONS_PATH = '/sw-portal/tier-level-definitions';

/** Shared shape for SW / RN internal tier recommendations (not printed on the ISP PDF). */
export type AlftInternalTierRecommendation = {
  tier: string;
  /** Official definition text snapshot (so admin/RN language matches what SW saw). */
  definitionSnapshot?: string | null;
  levelLabel?: string | null;
  justification?: string | null;
  recommendedByName?: string | null;
  recommendedByEmail?: string | null;
  recommendedByUid?: string | null;
  recommendedAtIso?: string | null;
  status?: 'pending_admin_review' | 'admin_reviewed' | string;
  adminReviewedAtIso?: string | null;
  adminReviewedByName?: string | null;
  adminReviewedByEmail?: string | null;
  adminReviewedByUid?: string | null;
  adminNotes?: string | null;
  /** Tier (1–5) the admin requests at final approval — the RN's tier, or the admin's own suggestion. */
  adminApprovedTier?: string | null;
  adminAgreesWithRnTier?: boolean | null;
};

/** @deprecated Prefer AlftInternalTierRecommendation — kept for existing RN call sites. */
export type AlftRnTierRecommendation = AlftInternalTierRecommendation;
export type AlftSwTierRecommendation = AlftInternalTierRecommendation;

/** Official five-tier definitions used for RN recommendation + tier-level request wording. */
export type AlftTierDefinition = {
  tier: AlftTierOption;
  levelLabel: string;
  definition: string;
  primaryIndicators: string[];
  placementReviewNotes: string;
};

export const ALFT_TIER_DEFINITIONS: AlftTierDefinition[] = [
  {
    tier: '1',
    levelLabel: 'Independent / Minimal 1:1 support',
    definition:
      'Meets ALF-A level of care criteria with minimal ADL/IADL assistance needs and limited medical, cognitive, or behavioral complexity. Member is generally stable, can participate in routine care planning, and typically needs intermittent cueing, reminders, setup help, or brief one-to-one support rather than continuous hands-on assistance. Appropriate when routine ALF services, medication oversight, meals, transportation, and periodic care coordination are sufficient to maintain safety, dignity, and independence.',
    primaryIndicators: [
      'Mostly independent or minimal assistance',
      'Stable medical conditions',
      'Limited behavioral complexity',
    ],
    placementReviewNotes:
      'Place when routine ALF supports can meet needs with only intermittent one-to-one assistance. Review if ADL needs, medical instability, or supervision needs increase.',
  },
  {
    tier: '2',
    levelLabel: 'Moderate Assistance / Limited 1:1 assistance',
    definition:
      'Requires consistent assistance with selected ADLs/IADLs while medical conditions remain stable and behavioral or cognitive supervision needs are limited and manageable. Member may need scheduled hands-on help, repeated reminders, medication oversight, or closer monitoring to remain safely housed, but does not show an intensive nursing pattern or unpredictable safety needs. Appropriate when the support plan can reliably meet predictable daily needs through routine ALF staffing and care coordination.',
    primaryIndicators: [
      'Consistent support for selected ADLs/IADLs',
      'No intensive nursing pattern',
      'Behavioral risk limited or manageable',
    ],
    placementReviewNotes:
      'Place when the support plan can address predictable ADL/IADL assistance and routine monitoring. Review if assistance becomes frequent across multiple domains or supervision needs rise.',
  },
  {
    tier: '3',
    levelLabel: 'High Assistance / Extensive 1:1 assistance',
    definition:
      'Requires extensive assistance with multiple ADLs/IADLs or moderate cognitive/behavioral supervision, creating higher daily service intensity and increased care coordination needs. Member may need frequent hands-on support for transfers, toileting, bathing, dressing, medication follow-through, or safety monitoring, but needs remain manageable within ALF scope when staffing is consistent. Appropriate when risks are active enough to require structured oversight, regular review, and clear escalation planning.',
    primaryIndicators: [
      'Multiple ADL assistance needs',
      'Moderate cognitive or behavioral supervision',
      'Higher coordination needs',
    ],
    placementReviewNotes:
      'Place when extensive daily assistance or moderate supervision is needed but remains manageable within ALF scope. Review care coordination, staffing consistency, and any change in cognitive or behavioral risk.',
  },
  {
    tier: '4',
    levelLabel: 'Very High Assistance / Total 1:1 dependence',
    definition:
      "Requires very high assistance across multiple ADL domains, significant cognitive impairment, substantial supervision needs, or frequent support to prevent safety concerns. Member may be unable to complete key self-care tasks without ongoing one-to-one assistance and may need close observation for wandering, falls, medication safety, behavioral escalation, or medical instability. Appropriate only when the ALF can safely deliver the required intensity without exceeding facility scope, staffing capacity, or the member's care plan limits.",
    primaryIndicators: [
      'Extensive multi-domain assistance',
      'Significant cognitive impairment',
      'Substantial supervision needs',
    ],
    placementReviewNotes:
      'Place only when very high assistance or substantial supervision can be delivered safely in the ALF setting. Review frequently for safety, staffing capacity, and whether needs exceed ALF scope.',
  },
  {
    tier: '5',
    levelLabel: 'Exceptional Cases / Highest level of 1:1 support',
    definition:
      'Reserved for exceptional highest-support cases requiring the most intensive one-to-one assistance and coordination within the ALF setting. Member needs may include traumatic brain injury, very high ADL dependency, significant cognitive impairment, complex behavioral/safety risk, or extensive supervision that is rare and clinically urgent. Appropriate only after confirming specialized needs, safety risks, staffing capability, authorization requirements, and whether a higher level of care may be more clinically appropriate.',
    primaryIndicators: [
      'Specialized criteria',
      'High ADL dependency',
      'Significant cognitive impairment',
      'Extensive assistance/supervision',
    ],
    placementReviewNotes:
      'Use for exceptional highest-support cases after confirming specialized needs can be safely managed in ALF. Review eligibility, safety risk, staffing capability, and whether a higher level of care is indicated.',
  },
];

/** Compact wording shown inline on RN sign / justification prompts. */
export const ALFT_TIER_RATE_WORDING: Array<{ tier: AlftTierOption; label: string; wording: string }> =
  ALFT_TIER_DEFINITIONS.map((row) => ({
    tier: row.tier,
    label: `Tier ${row.tier} — ${row.levelLabel}`,
    wording: row.definition,
  }));

export const MIN_ALFT_TIER_JUSTIFICATION_CHARS = 80;

export function isAlftTierOption(value: unknown): value is AlftTierOption {
  return ALFT_TIER_OPTIONS.includes(String(value || '').trim() as AlftTierOption);
}

export function getAlftTierDefinition(tier: unknown): AlftTierDefinition | null {
  const key = String(tier || '').trim();
  if (!isAlftTierOption(key)) return null;
  return ALFT_TIER_DEFINITIONS.find((row) => row.tier === key) || null;
}

export function buildInternalTierRecommendation(params: {
  tier: unknown;
  recommendedByName?: string | null;
  recommendedByEmail?: string | null;
  recommendedByUid?: string | null;
  justification?: string | null;
  recommendedAtIso?: string | null;
}): AlftInternalTierRecommendation | null {
  const tier = String(params.tier || '').trim();
  if (!isAlftTierOption(tier)) return null;
  const def = getAlftTierDefinition(tier);
  return {
    tier,
    levelLabel: def?.levelLabel || null,
    definitionSnapshot: def?.definition || null,
    justification: String(params.justification || '').trim() || null,
    recommendedByName: String(params.recommendedByName || '').trim() || null,
    recommendedByEmail: String(params.recommendedByEmail || '').trim() || null,
    recommendedByUid: String(params.recommendedByUid || '').trim() || null,
    recommendedAtIso: String(params.recommendedAtIso || '').trim() || new Date().toISOString(),
    status: 'pending_admin_review',
  };
}

export function sanitizeAlftTierRecommendation(raw: unknown): AlftInternalTierRecommendation | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const tier = String(obj.tier || '').trim();
  const justification = String(obj.justification || '').trim();
  // RN path historically required justification; SW path uses buildInternalTierRecommendation instead.
  if (!isAlftTierOption(tier) || !justification) return null;
  const def = getAlftTierDefinition(tier);
  return {
    tier,
    levelLabel: String(obj.levelLabel || '').trim() || def?.levelLabel || null,
    definitionSnapshot: String(obj.definitionSnapshot || '').trim() || def?.definition || null,
    justification,
    recommendedByName: String(obj.recommendedByName || '').trim() || null,
    recommendedByEmail: String(obj.recommendedByEmail || '').trim() || null,
    recommendedByUid: String(obj.recommendedByUid || '').trim() || null,
    recommendedAtIso: String(obj.recommendedAtIso || '').trim() || null,
    status: String(obj.status || '').trim() || 'pending_admin_review',
    adminReviewedAtIso: String(obj.adminReviewedAtIso || '').trim() || null,
    adminReviewedByName: String(obj.adminReviewedByName || '').trim() || null,
    adminReviewedByEmail: String(obj.adminReviewedByEmail || '').trim() || null,
    adminReviewedByUid: String(obj.adminReviewedByUid || '').trim() || null,
    adminNotes: String(obj.adminNotes || '').trim() || null,
  };
}

export function hasExtensiveTierJustification(text: unknown): boolean {
  return String(text || '')
    .trim()
    .replace(/\s+/g, ' ').length >= MIN_ALFT_TIER_JUSTIFICATION_CHARS;
}

export function formatRnTierRecommendationForMessage(rec: AlftInternalTierRecommendation | null | undefined): string {
  if (!rec?.tier) return '';
  const just = String(rec.justification || '').trim();
  return just
    ? `RN recommended Tier ${rec.tier} for tier-level request.\nJustification: ${just}`
    : `RN recommended Tier ${rec.tier} for tier-level request.`;
}

export function formatSwTierRecommendationForStaff(rec: AlftInternalTierRecommendation | null | undefined): string {
  if (!rec?.tier) return '';
  const label = String(rec.levelLabel || '').trim();
  const def = String(rec.definitionSnapshot || '').trim();
  const who = String(rec.recommendedByName || rec.recommendedByEmail || '').trim();
  const parts = [
    `SW recommended Tier ${rec.tier}${label ? ` — ${label}` : ''}`,
    who ? `by ${who}` : '',
  ].filter(Boolean);
  if (def) parts.push(def);
  return parts.join('\n');
}

const isOverrideYesValue = (value: unknown) => {
  const raw = String(value ?? '')
    .trim()
    .toLowerCase();
  return raw === 'yes' || raw === 'true' || raw === '1';
};

/** True when admin overrode Leslie/default RN (e.g. SW is also an RN). */
export function isAlftRnAdminOverride(intakeOrRow: any): boolean {
  if (!intakeOrRow) return false;
  if (intakeOrRow?.alftSignature?.rnAdminOverride) return true;
  const answers =
    intakeOrRow?.alftForm?.exactPacketAnswers ||
    intakeOrRow?.exactPacketAnswers ||
    {};
  return isOverrideYesValue(answers?.p14_admin_override_rn);
}

/**
 * Effective RN recommended tier for final approval / download.
 * When RN is admin-overridden (SW-is-RN), fall back to SW recommended tier
 * so Leslie's signature/tier is not required.
 */
export function resolveEffectiveRnRecommendedTier(intakeOrRow: any): {
  tier: string;
  source: 'rn' | 'form' | 'sw_override_fallback' | '';
  justification: string;
  recommendedByName: string;
} {
  const answers =
    (intakeOrRow?.alftForm?.exactPacketAnswers ||
      intakeOrRow?.exactPacketAnswers ||
      {}) as Record<string, unknown>;
  const rnRec = (intakeOrRow?.alftRnTierRecommendation || {}) as Record<string, unknown>;
  const swRec = (intakeOrRow?.alftSwTierRecommendation || {}) as Record<string, unknown>;

  const rnTier =
    String(rnRec?.tier || '').trim() ||
    String(answers?.p14_rn_recommended_tier || '').trim() ||
    '';
  if (isAlftTierOption(rnTier)) {
    return {
      tier: rnTier,
      source: String(rnRec?.tier || '').trim() ? 'rn' : 'form',
      justification:
        String(rnRec?.justification || '').trim() ||
        String(answers?.p14_rn_tier_justification || answers?.p13_commentary_section || '').trim() ||
        '',
      recommendedByName:
        String(rnRec?.recommendedByName || '').trim() ||
        String(answers?.p14_rn_print_name || '').trim() ||
        String(intakeOrRow?.alftRnName || '').trim() ||
        'RN',
    };
  }

  const allowSwFallback = isAlftRnAdminOverride(intakeOrRow);
  const swTier = String(swRec?.tier || '').trim();
  if (allowSwFallback && isAlftTierOption(swTier)) {
    return {
      tier: swTier,
      source: 'sw_override_fallback',
      justification:
        String(swRec?.justification || '').trim() ||
        String(swRec?.definitionSnapshot || '').trim() ||
        String(answers?.p13_commentary_section || '').trim() ||
        'SW also serving as RN (admin RN override) — using SW recommended tier.',
      recommendedByName:
        String(swRec?.recommendedByName || '').trim() ||
        String(answers?.p14_print_name || '').trim() ||
        String(intakeOrRow?.alftSwName || '').trim() ||
        'SW/RN',
    };
  }

  return { tier: '', source: '', justification: '', recommendedByName: '' };
}

