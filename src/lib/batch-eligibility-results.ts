import { format } from 'date-fns';
import * as XLSX from 'xlsx';
import {
  BATCH_ELIGIBILITY_PLAN_LABELS,
  formatDate,
  isAuthorizationOnHoldCalaimStatus,
  isKaiserEligibilityStatus,
  isKaiserMemberInactiveInCaspio,
  isMemberDiedCalaimStatus,
  type BatchEligibilityMember,
  type BatchEligibilityPlan,
} from '@/lib/batch-eligibility';
import { identityTokenLookupKeys } from '@/lib/member-identity';
import {
  coverageDates,
  decode271,
  otherEntities,
  primaryCoverageDate,
  summarizeCoverage,
  type EligibilityOutcome,
  type EligibilityResult,
} from '@/lib/x12-271';

export type EligibilityFlag =
  | 'lost'
  | 'gained'
  | 'active_again'
  | 'auth_hold_reauth'
  | 'unmatched'
  | 'none';

export type EligibilityResultRow = {
  key: string;
  result: EligibilityResult;
  member: BatchEligibilityMember | null;
  flag: EligibilityFlag;
  coverage: string;
  dates: string[];
  /** Single current plan-begin (or empty) for the results table. */
  primaryDate: string;
  entities: string[];
};

export const ELIGIBILITY_OUTCOME_LABELS: Record<EligibilityOutcome, string> = {
  active: 'Active',
  inactive: 'Inactive',
  rejected: 'Rejected / not found',
  unknown: 'Unclear',
};

export const ELIGIBILITY_FLAG_LABELS: Record<Exclude<EligibilityFlag, 'none'>, string> = {
  lost: 'Authorized in Caspio, not active',
  gained: 'Not authorized in Caspio, now active',
  active_again: 'Inactive in Caspio, active again — resume H2022 six-month visits',
  auth_hold_reauth:
    'Authorization on Hold in Caspio, now active — do reauthorization visits',
  unmatched: 'Not matched to Caspio cache (check plan tab, ID, or DOB)',
};

/**
 * ID keys for 271 ↔ Caspio match: leading-zero variants, 12-digit pad,
 * digit-only form, and last 8 digits (Kaiser MRN core — Claim.MD often returns 12 digits).
 */
const idKeys = (value: string): string[] => {
  const keys = new Set<string>();
  for (const key of identityTokenLookupKeys(value)) {
    const upper = key.toUpperCase();
    if (upper) keys.add(upper);
    if (/^\d+$/.test(upper) && upper.length > 8) keys.add(upper.slice(-8));
  }
  const digits = String(value || '').replace(/\D/g, '');
  if (digits) {
    keys.add(digits);
    const stripped = digits.replace(/^0+/, '') || '0';
    keys.add(stripped);
    if (stripped.length < 12) keys.add(stripped.padStart(12, '0'));
    if (digits.length >= 8) keys.add(digits.slice(-8));
    if (stripped.length >= 8) keys.add(stripped.slice(-8));
  }
  return [...keys];
};
const dobKey = (value: string) => {
  const formatted = formatDate(value, 'YYYYMMDD');
  if (/^\d{8}$/.test(formatted)) return formatted;
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length === 8 ? digits : formatted;
};
const normName = (value: string) =>
  String(value || '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');

export const isEligibilityFlagged = (row: EligibilityResultRow) =>
  row.flag === 'lost' ||
  row.flag === 'gained' ||
  row.flag === 'active_again' ||
  row.flag === 'auth_hold_reauth';

const isAuthorized = (member: BatchEligibilityMember | null) =>
  member?.calaimStatus.trim().toLowerCase() === 'authorized';

const isKaiserMember = (member: BatchEligibilityMember | null, plan?: BatchEligibilityPlan) => {
  if (plan === 'kaiser') return true;
  if (plan === 'healthnet') return false;
  if (!member) return false;
  const planName = String(member.healthPlan || '').toLowerCase();
  return planName.includes('kaiser') || Boolean(member.region);
};

export function buildEligibilityResultRows(
  results: EligibilityResult[],
  members: BatchEligibilityMember[],
  options?: { plan?: BatchEligibilityPlan }
): EligibilityResultRow[] {
  const plan = options?.plan;
  const byId = new Map<string, BatchEligibilityMember>();
  const byClientId = new Map<string, BatchEligibilityMember>();
  const byNameDob = new Map<string, BatchEligibilityMember>();
  const byLastFirstDob = new Map<string, BatchEligibilityMember>();
  const preferMember = (existing: BatchEligibilityMember | undefined, next: BatchEligibilityMember) => {
    if (!existing) return next;
    // Prefer the Caspio row that has RCFE_Name / owner email when IDs collide (e.g. MRN last-8).
    const existingScore =
      (existing.rcfeName ? 2 : 0) +
      (existing.rcfeOwnerEmail || existing.rcfeAdminEmail ? 1 : 0) +
      (existing.rcfeOwnerFirst || existing.rcfeOwnerLast ? 1 : 0);
    const nextScore =
      (next.rcfeName ? 2 : 0) +
      (next.rcfeOwnerEmail || next.rcfeAdminEmail ? 1 : 0) +
      (next.rcfeOwnerFirst || next.rcfeOwnerLast ? 1 : 0);
    return nextScore > existingScore ? next : existing;
  };
  const addId = (raw: string, member: BatchEligibilityMember) => {
    for (const key of idKeys(raw)) {
      if (!key) continue;
      byId.set(key, preferMember(byId.get(key), member));
    }
  };
  for (const m of members) {
    if (m.medicalId) addId(m.medicalId, m);
    if (m.mrn) addId(m.mrn, m);
    if (m.clientId2) {
      const cid = String(m.clientId2).trim();
      byClientId.set(cid, preferMember(byClientId.get(cid), m));
      addId(m.clientId2, m);
    }
    const dob = dobKey(m.birthDate);
    if (dob && /^\d{8}$/.test(dob)) {
      const last = normName(m.lastName);
      const first = normName(m.firstName);
      if (last) byNameDob.set(`${last}|${dob}`, preferMember(byNameDob.get(`${last}|${dob}`), m));
      if (last && first) {
        const key = `${last}|${first}|${dob}`;
        byLastFirstDob.set(key, preferMember(byLastFirstDob.get(key), m));
      }
    }
  }
  const lookupId = (raw: string) => {
    for (const key of idKeys(raw)) {
      const hit = byId.get(key);
      if (hit) return hit;
    }
    return undefined;
  };
  return results
    .map((result, i) => {
      const last = normName(result.lastName);
      const first = normName(result.firstName);
      const dob = dobKey(result.birthDate);
      const refIds = (result.references || [])
        .map((ref) => {
          const raw = String(ref || '');
          const colon = raw.indexOf(':');
          return colon >= 0 ? raw.slice(colon + 1).trim() : raw.trim();
        })
        .filter(Boolean);
      const member =
        result.traceNumbers.map((t) => byClientId.get(t.trim()) || lookupId(t)).find(Boolean) ||
        lookupId(result.memberId) ||
        refIds.map((id) => lookupId(id)).find(Boolean) ||
        (last && first && /^\d{8}$/.test(dob) ? byLastFirstDob.get(`${last}|${first}|${dob}`) : undefined) ||
        (last && /^\d{8}$/.test(dob) ? byNameDob.get(`${last}|${dob}`) : undefined) ||
        null;
      let flag: EligibilityFlag = 'none';
      if (!member) flag = 'unmatched';
      else if (isKaiserMember(member, plan)) {
        // Failsafe: Caspio inactive (Kaiser/CalAIM) but 271 active → resume H2022 visits.
        if (result.outcome === 'active' && isKaiserMemberInactiveInCaspio(member)) {
          flag = 'active_again';
        } else if (
          result.outcome === 'active' &&
          isAuthorizationOnHoldCalaimStatus(member.calaimStatus)
        ) {
          // Authorization / Authorized on Hold — coverage is back; schedule reauth visits.
          flag = 'auth_hold_reauth';
        } else if (isKaiserEligibilityStatus(member.calaimStatus) && result.outcome !== 'active') {
          flag = 'lost';
        } else if (!isKaiserEligibilityStatus(member.calaimStatus) && result.outcome === 'active') {
          flag = 'gained';
        }
      } else if (isAuthorized(member) && result.outcome !== 'active') {
        flag = 'lost';
      } else if (!isAuthorized(member) && result.outcome === 'active') {
        flag = 'gained';
      }
      return {
        key: `${i}-${result.memberId}`,
        result,
        member,
        flag,
        coverage: summarizeCoverage(result),
        dates: coverageDates(result),
        primaryDate: primaryCoverageDate(result),
        entities: otherEntities(result),
      };
    })
    .filter((row) => !isMemberDiedCalaimStatus(row.member?.calaimStatus));
}

export function countEligibilityRows(rows: EligibilityResultRow[]) {
  const c: Record<EligibilityOutcome, number> = { active: 0, inactive: 0, rejected: 0, unknown: 0 };
  let lost = 0;
  let gained = 0;
  let activeAgain = 0;
  let authHoldReauth = 0;
  let unmatched = 0;
  for (const row of rows) {
    c[row.result.outcome]++;
    if (row.flag === 'lost') lost++;
    else if (row.flag === 'gained') gained++;
    else if (row.flag === 'active_again') activeAgain++;
    else if (row.flag === 'auth_hold_reauth') authHoldReauth++;
    else if (row.flag === 'unmatched') unmatched++;
  }
  return {
    ...c,
    lost,
    gained,
    activeAgain,
    authHoldReauth,
    unmatched,
    flagged: lost + gained + activeAgain + authHoldReauth,
  };
}

export function reviewBucketLabel(row: EligibilityResultRow) {
  const buckets: string[] = [];
  if (isEligibilityFlagged(row)) buckets.push('Needs review');
  if (row.result.outcome === 'unknown') buckets.push('Unclear');
  if (row.result.outcome === 'rejected') buckets.push('Rejected / not found');
  return buckets.join('; ');
}

/** Inactive / Rejected / Unclear — staff can confirm for RCFE owner outreach. */
export function canConfirmInactiveForOwnerEmail(row: EligibilityResultRow) {
  const outcome = row.result.outcome;
  return outcome === 'inactive' || outcome === 'rejected' || outcome === 'unknown';
}

/** Compact sheet for emailing RCFE owners about confirmed eligibility issues. */
export function buildOwnerEmailOutreachSheet(rowsToExport: EligibilityResultRow[]): {
  columns: string[];
  data: string[][];
} {
  const columns = [
    'Last name',
    'First name',
    'DOB',
    'Medi-Cal / MRN',
    'Caspio Client_ID2',
    'Eligibility result',
    'Coverage',
    'Caspio CalAIM status',
    'Caspio Kaiser status',
    'RCFE name',
    'RCFE owner first',
    'RCFE owner last',
    'RCFE owner email',
    'RCFE contact emails',
    'Health plan',
  ];
  const data = rowsToExport.map((row) => [
    row.result.lastName,
    row.result.firstName,
    row.result.birthDate,
    row.result.memberId || row.member?.medicalId || row.member?.mrn || '',
    row.member?.clientId2 || '',
    ELIGIBILITY_OUTCOME_LABELS[row.result.outcome],
    row.coverage,
    row.member?.calaimStatus || '',
    row.member?.kaiserStatus || '',
    row.member?.rcfeName || '',
    row.member?.rcfeOwnerFirst || '',
    row.member?.rcfeOwnerLast || '',
    row.member?.rcfeOwnerEmail || '',
    row.member?.rcfeAdminEmail || '',
    [row.member?.healthPlan, row.member?.region].filter(Boolean).join(' · ') || row.result.payerName || '',
  ]);
  return { columns, data };
}

export function downloadOwnerEmailOutreachCsv(
  rowsToExport: EligibilityResultRow[],
  plan: BatchEligibilityPlan,
  options?: { createdAtIso?: string }
) {
  const { columns, data } = buildOwnerEmailOutreachSheet(rowsToExport);
  downloadEligibilityWorkbook(columns, data, plan, 'confirmed owner email list', options?.createdAtIso);
}

/** Human label for the results table outcome filter (used in CSV filenames). */
export function eligibilityFilterFileLabel(
  filter: EligibilityOutcome | 'all' | 'flagged',
  options?: { search?: string }
) {
  const search = String(options?.search || '').trim();
  const base =
    filter === 'all'
      ? 'All'
      : filter === 'flagged'
        ? 'Needs review'
        : filter === 'unknown'
          ? 'Unclear'
          : filter === 'rejected'
            ? 'Rejected not found'
            : ELIGIBILITY_OUTCOME_LABELS[filter];
  return search ? `${base} search` : base;
}

export function buildEligibilityRowsSheet(
  rowsToExport: EligibilityResultRow[],
  options?: { includeReviewBucket?: boolean }
): { columns: string[]; data: string[][] } {
  const columns = [
    ...(options?.includeReviewBucket ? ['Review status'] : []),
    'Last name',
    'First name',
    'Health plan',
    'Medi-Cal ID',
    'DOB',
    'Eligibility result',
    'Coverage',
    'Coverage dates',
    'Client_ID2',
    'Caspio CalAIM status',
    'Caspio Kaiser status',
    'RCFE name',
    'RCFE owner first',
    'RCFE owner last',
    'RCFE owner email',
    'RCFE contact emails',
    'Needs review detail',
  ];
  const data = rowsToExport.map((row) => [
    ...(options?.includeReviewBucket ? [reviewBucketLabel(row)] : []),
    row.result.lastName,
    row.result.firstName,
    [row.member?.healthPlan, row.member?.region].filter(Boolean).join(' · ') || row.result.payerName || '',
    row.result.memberId,
    row.result.birthDate,
    ELIGIBILITY_OUTCOME_LABELS[row.result.outcome],
    row.coverage,
    row.primaryDate || row.dates.join('; '),
    row.member?.clientId2 || '',
    row.member?.calaimStatus || '',
    row.member?.kaiserStatus || '',
    row.member?.rcfeName || '',
    row.member?.rcfeOwnerFirst || '',
    row.member?.rcfeOwnerLast || '',
    row.member?.rcfeOwnerEmail || '',
    row.member?.rcfeAdminEmail || '',
    row.flag === 'none' ? '' : ELIGIBILITY_FLAG_LABELS[row.flag],
  ]);
  return { columns, data };
}

/** @deprecated Use buildEligibilityRowsSheet — kept for any callers expecting a CSV string. */
export function buildEligibilityRowsCsv(
  rowsToExport: EligibilityResultRow[],
  options?: { includeReviewBucket?: boolean }
) {
  const { columns, data } = buildEligibilityRowsSheet(rowsToExport, options);
  const csvCell = (value: string) =>
    /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return [columns, ...data].map((row) => row.map((cell) => csvCell(String(cell ?? ''))).join(',')).join('\r\n');
}

/** Safe download basename segment (Windows / macOS friendly). */
export function eligibilityCsvNamePart(value: string) {
  return String(value || '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Filename: `{MCO} - {filter or list type} - {run date}.xlsx`
 * e.g. `Health Net - Unclear - 2026-12-02.xlsx`
 */
export function buildEligibilityCsvFilename(
  plan: BatchEligibilityPlan,
  fileLabel: string,
  createdAtIso?: string,
  extension: 'xlsx' | 'csv' = 'xlsx'
) {
  const stamp = createdAtIso
    ? format(new Date(createdAtIso), 'yyyy-MM-dd')
    : format(new Date(), 'yyyy-MM-dd');
  const mco = eligibilityCsvNamePart(BATCH_ELIGIBILITY_PLAN_LABELS[plan] || plan);
  const label = eligibilityCsvNamePart(fileLabel) || 'eligibility results';
  return `${mco} - ${label} - ${stamp}.${extension}`;
}

function applyEligibilitySheetColumnWidths(sheet: XLSX.WorkSheet, matrix: string[][]) {
  const widths: number[] = [];
  for (const row of matrix) {
    row.forEach((cell, i) => {
      const len = String(cell ?? '').length;
      widths[i] = Math.max(widths[i] || 10, len);
    });
  }
  sheet['!cols'] = widths.map((wch) => ({
    // Readable in Excel (CSV has no column widths; that caused #### / cut-off text).
    wch: Math.max(12, Math.min(48, wch + 2)),
  }));
}

function downloadEligibilityWorkbook(
  columns: string[],
  data: string[][],
  plan: BatchEligibilityPlan,
  fileLabel: string,
  createdAtIso?: string
) {
  const matrix = [columns, ...data];
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  applyEligibilitySheetColumnWidths(sheet, matrix);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Eligibility');
  const out = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = buildEligibilityCsvFilename(plan, fileLabel, createdAtIso, 'xlsx');
  link.click();
  URL.revokeObjectURL(url);
}

/** Trigger a browser download of eligibility result rows as Excel (.xlsx) with sized columns. */
export function downloadEligibilityRowsCsv(
  rowsToExport: EligibilityResultRow[],
  plan: BatchEligibilityPlan,
  fileLabel: string,
  options?: { includeReviewBucket?: boolean; createdAtIso?: string }
) {
  const { columns, data } = buildEligibilityRowsSheet(rowsToExport, options);
  downloadEligibilityWorkbook(columns, data, plan, fileLabel, options?.createdAtIso);
}

/** Decode one or more 271 texts and match them to Caspio members for CSV export. */
export function decodeEligibilityFilesToRows(
  files: Array<{ name: string; text: string }>,
  members: BatchEligibilityMember[],
  options?: { plan?: BatchEligibilityPlan }
) {
  const decoded: EligibilityResult[] = [];
  for (const file of files) {
    decoded.push(...decode271(file.text));
  }
  return buildEligibilityResultRows(decoded, members, options);
}
