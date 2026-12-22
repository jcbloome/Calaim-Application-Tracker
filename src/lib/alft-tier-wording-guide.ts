import {
  ALFT_TIER_DEFINITIONS,
  type AlftTierDefinition,
  type AlftTierOption,
} from '@/lib/alft-tier-recommendation';

/**
 * Plain-language wording guide for each Kaiser ALFT / assisted-living tier.
 *
 * Everything here is drawn from the official definitions in `ALFT_TIER_DEFINITIONS` — the goal is to make
 * those definitions quick to scan and to show the words Social Workers should use (and avoid) when writing the
 * CS Summary / ALFT commentary so the narrative matches the tier being requested.
 */
export type AlftTierWordingGuide = {
  tier: AlftTierOption;
  /** One-line, plain-language version of the tier. */
  plainSummary: string;
  /** Short "how much help" label used in the compare table. */
  helpLevel: string;
  /** Short plain wording for medical / cognitive / behavior in the compare table. */
  medicalAndBehavior: string;
  supervision: string;
  /** Phrases that fit this tier — use when they truthfully describe the member. */
  useWords: string[];
  /** Phrases that point to a different tier — avoid when requesting this tier. */
  avoidWords: string[];
  /** Example CS Summary sentence. Adapt to what you observed; never copy facts that do not apply. */
  exampleWording: string;
  /** Extra search keywords (synonyms) so SWs can find the right tier by what they saw. */
  searchTerms: string[];
};

export const ALFT_TIER_WORDING_GUIDE: Record<AlftTierOption, AlftTierWordingGuide> = {
  '1': {
    tier: '1',
    plainSummary:
      'Mostly independent. Needs only reminders, setup help, or brief check-ins. Health is stable and there are few behavior concerns.',
    helpLevel: 'Minimal — reminders, cueing, setup help',
    medicalAndBehavior: 'Stable medical conditions; limited behavioral complexity',
    supervision: 'Intermittent / periodic check-ins',
    useWords: [
      'mostly independent',
      'minimal assistance with ADLs/IADLs',
      'intermittent cueing',
      'reminders',
      'setup help',
      'brief one-to-one support',
      'medication oversight',
      'stable medical conditions',
      'limited behavioral complexity',
      'meets ALF-A level of care criteria',
      'routine ALF services are sufficient',
    ],
    avoidWords: [
      'continuous hands-on assistance',
      'extensive assistance',
      'frequent assistance',
      'unpredictable',
      'high safety risk',
    ],
    exampleWording:
      'Member meets ALF-A level of care criteria with minimal ADL/IADL assistance needs. Medical conditions are stable with limited behavioral complexity. Member needs intermittent cueing, reminders, and medication oversight; routine ALF services are sufficient to maintain safety, dignity, and independence.',
    searchTerms: ['independent', 'low', 'minimal', 'reminders', 'cueing', 'setup', 'ALF-A', 'stable', 'lowest'],
  },
  '2': {
    tier: '2',
    plainSummary:
      'Needs regular, predictable help with some daily tasks. Health is stable and supervision needs are limited and manageable.',
    helpLevel: 'Moderate — consistent help with selected ADLs/IADLs',
    medicalAndBehavior: 'Stable medical conditions; limited, manageable behavioral or cognitive needs',
    supervision: 'Closer monitoring; limited and manageable',
    useWords: [
      'consistent assistance with selected ADLs/IADLs',
      'scheduled hands-on help',
      'repeated reminders',
      'medication oversight',
      'closer monitoring',
      'medical conditions remain stable',
      'supervision needs are limited and manageable',
      'predictable daily needs',
      'routine ALF staffing can reliably meet needs',
      'no intensive nursing pattern',
    ],
    avoidWords: [
      'independent / minimal assistance only',
      'extensive assistance across multiple ADLs',
      'intensive nursing needs',
      'unpredictable safety needs',
      'total dependence',
    ],
    exampleWording:
      'Member requires consistent assistance with selected ADLs/IADLs, including scheduled hands-on help and medication oversight. Medical conditions remain stable and behavioral/cognitive supervision needs are limited and manageable. The support plan can reliably meet these predictable daily needs through routine ALF staffing.',
    searchTerms: ['moderate', 'limited', 'selected', 'scheduled', 'monitoring', 'predictable', 'some help'],
  },
  '3': {
    tier: '3',
    plainSummary:
      'Needs a lot of daily hands-on help with several tasks, or moderate supervision for memory/behavior. Still manageable in assisted living when staffing is consistent.',
    helpLevel: 'High — extensive help with multiple ADLs/IADLs',
    medicalAndBehavior: 'Moderate cognitive or behavioral supervision needs',
    supervision: 'Structured oversight, regular review, clear escalation plan',
    useWords: [
      'extensive assistance with multiple ADLs/IADLs',
      'frequent hands-on support (transfers, toileting, bathing, dressing)',
      'medication follow-through',
      'moderate cognitive/behavioral supervision',
      'safety monitoring',
      'higher daily service intensity',
      'increased care coordination',
      'structured oversight and regular review',
      'clear escalation planning',
      'manageable within ALF scope when staffing is consistent',
    ],
    avoidWords: [
      'minimal assistance',
      'occasional reminders only',
      'independent',
      'total 1:1 dependence',
      'exceeds ALF scope',
    ],
    exampleWording:
      'Member requires extensive assistance with multiple ADLs, including frequent hands-on support for transfers, toileting, and bathing, plus moderate cognitive supervision and medication follow-through. This creates higher daily service intensity and care coordination needs, but remains manageable within ALF scope with consistent staffing, structured oversight, and regular review.',
    searchTerms: ['high', 'extensive', 'multiple ADLs', 'transfers', 'toileting', 'bathing', 'dressing', 'moderate supervision', 'dementia', 'memory'],
  },
  '4': {
    tier: '4',
    plainSummary:
      'Needs very high, ongoing one-to-one help across many daily tasks, with significant memory/cognitive impairment or close supervision. Only if the facility can safely provide it.',
    helpLevel: 'Very high — total / ongoing 1:1 dependence',
    medicalAndBehavior: 'Significant cognitive impairment; possible medical instability or behavioral escalation',
    supervision: 'Substantial; close observation (wandering, falls, medication safety)',
    useWords: [
      'very high assistance across multiple ADL domains',
      'significant cognitive impairment',
      'substantial supervision needs',
      'unable to complete key self-care tasks without ongoing one-to-one assistance',
      'close observation',
      'wandering',
      'fall risk',
      'medication safety',
      'behavioral escalation',
      'medical instability',
      'ALF can safely deliver the required intensity',
      'within facility scope and staffing capacity',
    ],
    avoidWords: [
      'mild',
      'occasional',
      'minimal',
      'intermittent',
      'needs can be met with routine staffing',
    ],
    exampleWording:
      'Member requires very high assistance across multiple ADL domains and is unable to complete key self-care tasks without ongoing one-to-one assistance. Significant cognitive impairment creates substantial supervision needs, including close observation for wandering and falls. The ALF can safely deliver this intensity within facility scope, staffing capacity, and the member’s care plan limits.',
    searchTerms: ['very high', 'total', 'dependence', 'wandering', 'falls', 'cognitive impairment', 'dementia', 'close observation', 'one-to-one'],
  },
  '5': {
    tier: '5',
    plainSummary:
      'Exceptional, rare cases that need the most intensive one-to-one support (for example traumatic brain injury or complex behavioral/safety risk). Confirm specialized needs and whether a higher level of care is more appropriate.',
    helpLevel: 'Exceptional — highest level of 1:1 support',
    medicalAndBehavior: 'Specialized criteria (e.g., TBI); complex behavioral / safety risk',
    supervision: 'Extensive; rare and clinically urgent',
    useWords: [
      'exceptional highest-support case',
      'most intensive one-to-one assistance',
      'traumatic brain injury',
      'very high ADL dependency',
      'significant cognitive impairment',
      'complex behavioral/safety risk',
      'extensive supervision, rare and clinically urgent',
      'specialized needs confirmed',
      'staffing capability confirmed',
      'authorization requirements',
      'higher level of care considered',
    ],
    avoidWords: [
      'routine',
      'typical needs',
      'standard supervision',
      'general high needs (use Tier 3 or 4 instead)',
    ],
    exampleWording:
      'Exceptional highest-support case requiring the most intensive one-to-one assistance, including very high ADL dependency, significant cognitive impairment, and complex behavioral/safety risk. Specialized needs, safety risks, staffing capability, and authorization requirements were reviewed, and a higher level of care was considered.',
    searchTerms: ['exceptional', 'highest', 'TBI', 'traumatic brain injury', 'specialized', 'complex', 'rare', 'urgent', 'higher level of care'],
  },
};

/** General tips shown above the tier cards and in the PDF. */
export const ALFT_TIER_WORDING_TIPS: string[] = [
  'Describe what you observed: which tasks the member needs help with, how often, and how much help.',
  'Pick the words from the tier you are requesting. The narrative and the tier should tell the same story.',
  'Use the amount-of-help ladder: intermittent (Tier 1) → consistent / scheduled (Tier 2) → frequent / extensive (Tier 3) → ongoing / very high (Tier 4) → most intensive (Tier 5).',
  'Include only care-related information — ADLs/IADLs, medical stability, cognition, behavior, safety, supervision. Skip general or non-clinical remarks.',
  'Do not copy example sentences word for word. Only keep the phrases that truthfully describe this member.',
  'Tier 5 is rare. Use it only after confirming specialized needs, safety risks, staffing capability, and authorization requirements.',
];

export const ALFT_TIER_WORDING_INTRO =
  'Use this guide when writing the CS Summary and the ALFT commentary. It shows, in plain language, what each tier means and the words that fit it.';

export type AlftTierGuideRow = AlftTierDefinition & { guide: AlftTierWordingGuide };

export function getAlftTierGuideRows(): AlftTierGuideRow[] {
  return ALFT_TIER_DEFINITIONS.map((row) => ({ ...row, guide: ALFT_TIER_WORDING_GUIDE[row.tier] }));
}

/** All searchable text for a tier (lower-cased). */
export function buildAlftTierSearchText(row: AlftTierGuideRow): string {
  return [
    `tier ${row.tier}`,
    row.levelLabel,
    row.definition,
    row.primaryIndicators.join(' '),
    row.placementReviewNotes,
    row.guide.plainSummary,
    row.guide.helpLevel,
    row.guide.medicalAndBehavior,
    row.guide.supervision,
    row.guide.useWords.join(' '),
    row.guide.avoidWords.join(' '),
    row.guide.exampleWording,
    row.guide.searchTerms.join(' '),
  ]
    .join(' ')
    .toLowerCase();
}

/** Every word typed must appear somewhere in the tier text. An empty query matches everything. */
export function alftTierMatchesQuery(row: AlftTierGuideRow, query: string): boolean {
  const tokens = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return true;
  const haystack = buildAlftTierSearchText(row);
  return tokens.every((token) => haystack.includes(token));
}

/** Plain-text version of one tier (used by the Copy button). */
export function formatAlftTierWordingForCopy(row: AlftTierGuideRow): string {
  return [
    `Tier ${row.tier}: ${row.levelLabel}`,
    '',
    `In plain words: ${row.guide.plainSummary}`,
    '',
    'Words to use:',
    ...row.guide.useWords.map((word) => `- ${word}`),
    '',
    `Example wording: ${row.guide.exampleWording}`,
    '',
    `Official definition: ${row.definition}`,
  ].join('\n');
}

/** Short invite-email line pointing Social Workers to the tier wording guide. */
export function swTierWordingInviteText(tierDefinitionsUrl: string): string {
  return (
    `Before you write the CS Summary / ALFT commentary, please review the Tier Level Descriptions for the wording that should be used for each tier ` +
    `(plain-language summaries, words to use, and example sentences; searchable, with a PDF download): ${tierDefinitionsUrl}`
  );
}
