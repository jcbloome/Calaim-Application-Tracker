/**
 * Single place for Caspio county / "In ALW County" value rules.
 *
 * Caspio `ALW_Counties` holds a county name, or the phrase "Member Does Not Live in ALW County".
 * The Kaiser cover-sheet PDF uses slightly different spellings ("San Juaquin", "Member does not live
 * in an ALW county"). Keep all of that matching here so the cover sheet, reports, and Create
 * Application cannot drift apart.
 */
import { KAISER_COVER_COUNTY_OPTIONS } from '@/lib/kaiser-cover-sheet-tier-rates';

/** Canonical match key for the "does not live in ALW county" option. */
export const MEMBER_NOT_IN_ALW_COUNTY_KEY = 'memberdoesnotliveinalwcounty';

/** Display form: trimmed, with a trailing " County" removed (e.g. "Orange County" -> "Orange"). */
export function normalizeCountyDisplay(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+county$/i, '')
    .trim();
}

/**
 * Comparison key: lowercase letters only, typo San Juaquin mapped to San Joaquin, and both
 * "does not live in (an) ALW county" phrasings collapsed to one key.
 */
export function countyMatchKey(value: unknown): string {
  const key = normalizeCountyDisplay(value)
    .toLowerCase()
    .replace(/juaquin/g, 'joaquin')
    .replace(/[^a-z]/g, '');
  if (/doesnotlive/.test(key) && /alw/.test(key)) return MEMBER_NOT_IN_ALW_COUNTY_KEY;
  return key;
}

export function isMemberNotInAlwCountyValue(value: unknown): boolean {
  return countyMatchKey(value) === MEMBER_NOT_IN_ALW_COUNTY_KEY;
}

/**
 * Derive the cover-sheet "In ALW County" answer from Caspio `ALW_Counties` when the explicit
 * `In_ALW_County` field is blank. Returns '' when there is no county value to derive from.
 */
export function deriveInAlwCountyFromAlwCounties(alwCountiesRaw: unknown): 'Yes' | 'No' | '' {
  const raw = String(alwCountiesRaw ?? '').trim();
  if (!raw) return '';
  return isMemberNotInAlwCountyValue(raw) ? 'No' : 'Yes';
}

/** Kaiser cover-sheet county options that a real county value maps to (placeholder excluded). */
export function findKaiserCoverCountyOption(value: unknown): string | null {
  const wanted = countyMatchKey(value);
  if (!wanted) return null;
  return (
    KAISER_COVER_COUNTY_OPTIONS.find(
      (option) => !/^select from/i.test(option) && countyMatchKey(option) === wanted
    ) || null
  );
}
