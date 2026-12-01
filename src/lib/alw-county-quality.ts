import { findKaiserCoverCountyOption, isMemberNotInAlwCountyValue, normalizeCountyDisplay } from '@/lib/caspio-county';

export type AlwCountyQualityRow = {
  value: string;
  count: number;
};

export type AlwCountyQualitySummary = {
  totalMembers: number;
  /** ALW_Counties is empty — cover sheet county dropdown stays on the placeholder. */
  blankAlwCounties: number;
  /** "Member Does Not Live in ALW County". */
  notInAlwCounty: number;
  /** Members whose ALW_Counties matches a cover-sheet county option. */
  matchedCounties: number;
  /** Non-blank values that match no cover-sheet option (typos, extra spellings). */
  unmatchedValues: AlwCountyQualityRow[];
  /** Counts per matched cover-sheet county option. */
  countyCounts: AlwCountyQualityRow[];
  /** Blank In_ALW_County while ALW_Counties has a value (the cover sheet derives the answer). */
  blankInAlwCountyWithCounty: number;
};

const pickRaw = (raw: Record<string, unknown>, ...keys: string[]) => {
  for (const key of keys) {
    const text = String(raw[key] ?? '').trim();
    if (text) return text;
  }
  return '';
};

/**
 * Summarize Caspio ALW county data quality. Counts only — no names, IDs, or addresses.
 */
export function collectAlwCountyQuality(rawMembers: Array<Record<string, unknown>>): AlwCountyQualitySummary {
  let blankAlwCounties = 0;
  let notInAlwCounty = 0;
  let matchedCounties = 0;
  let blankInAlwCountyWithCounty = 0;
  const unmatched = new Map<string, number>();
  const matched = new Map<string, number>();

  for (const raw of rawMembers) {
    const alw = pickRaw(raw, 'ALW_Counties', 'ALW_County');
    const inAlw = pickRaw(raw, 'In_ALW_County');

    if (!alw) {
      blankAlwCounties += 1;
      continue;
    }
    if (!inAlw) blankInAlwCountyWithCounty += 1;

    if (isMemberNotInAlwCountyValue(alw)) {
      notInAlwCounty += 1;
      continue;
    }

    const option = findKaiserCoverCountyOption(alw);
    if (option) {
      matchedCounties += 1;
      matched.set(option, (matched.get(option) || 0) + 1);
      continue;
    }

    // Keep the display spelling of unmatched values so staff can find them in Caspio.
    const display = normalizeCountyDisplay(alw) || alw;
    unmatched.set(display, (unmatched.get(display) || 0) + 1);
  }

  const byCountThenName = (a: AlwCountyQualityRow, b: AlwCountyQualityRow) =>
    b.count - a.count || a.value.localeCompare(b.value);

  return {
    totalMembers: rawMembers.length,
    blankAlwCounties,
    notInAlwCounty,
    matchedCounties,
    unmatchedValues: [...unmatched.entries()].map(([value, count]) => ({ value, count })).sort(byCountThenName),
    countyCounts: [...matched.entries()].map(([value, count]) => ({ value, count })).sort(byCountThenName),
    blankInAlwCountyWithCounty,
  };
}
