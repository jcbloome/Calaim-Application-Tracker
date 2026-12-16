import { identityTokenLookupKeys } from '@/lib/member-identity';
import {
  extractMifGeneratedDateKey,
  formatMifGeneratedDateLabel,
  resolveIlsMifAuthorizationFields,
} from '@/lib/ils-mif-parse';
import { formatUsDate, parseDateOnly } from '@/lib/t2038-claims';

export const T2038_AUTH_MIN_DIGITS = 13;

export type T2038AuthDigitIssue =
  | 'ok'
  | 'missing_digits'
  | 'caspio_blank'
  | 'mismatch'
  | 'no_mif';

export type T2038MifAuthAppearance = {
  source: 'master' | 'run' | 'upload';
  sourceFileName: string;
  mifDateKey: string;
  mifDateLabel: string;
  runId: string;
  authorizationNumber: string;
  authorizationDigits: string;
  digitCount: number;
  authorizationStart: string;
  authorizationEnd: string;
  matchesCaspio: boolean;
  missingDigitsVsCaspio: boolean;
  shortMifNumber: boolean;
};

export type T2038AuthDigitCheckRow = {
  clientId2: string;
  memberName: string;
  memberFirstName: string;
  memberLastName: string;
  mrn: string;
  cin: string;
  calaimStatus: string;
  kaiserStatus: string;
  caspioAuthorizationNumber: string;
  caspioAuthorizationDigits: string;
  caspioDigitCount: number;
  caspioAuthorizationStart: string;
  caspioAuthorizationEnd: string;
  nextAuthNumber: string;
  expectedMifAuthorizationNumber: string;
  expectedMifDigitCount: number;
  expectedMifDateLabel: string;
  expectedMifFileName: string;
  mifAppearanceCount: number;
  issue: T2038AuthDigitIssue;
  issueLabel: string;
  appearances: T2038MifAuthAppearance[];
};

export type T2038AuthDigitCheckSummary = {
  members: number;
  ok: number;
  missingDigits: number;
  caspioBlank: number;
  mismatch: number;
  noMif: number;
  issues: number;
  mifAppearances: number;
  uploadedFiles: number;
  consolidationRuns: number;
};

const clean = (value: unknown) => String(value ?? '').trim();

export function digitsOnlyAuth(value: unknown): string {
  return clean(value).replace(/\D/g, '');
}

export function isAuthDigitSubsequence(shortDigits: string, longDigits: string): boolean {
  if (!shortDigits || !longDigits || shortDigits.length >= longDigits.length) return false;
  let index = 0;
  for (const ch of longDigits) {
    if (ch === shortDigits[index]) index += 1;
    if (index === shortDigits.length) return true;
  }
  return false;
}

export function authDateKey(value: unknown): string {
  const parsed = parseDateOnly(value);
  if (!parsed) return '';
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${parsed.getFullYear()}${mm}${dd}`;
}

export function classifyCaspioVsMifAuth(caspioNumber: unknown, mifNumber: unknown): {
  caspioDigits: string;
  mifDigits: string;
  exact: boolean;
  missingDigits: boolean;
  subsequence: boolean;
} {
  const caspioDigits = digitsOnlyAuth(caspioNumber);
  const mifDigits = digitsOnlyAuth(mifNumber);
  const exact = Boolean(caspioDigits) && caspioDigits === mifDigits;
  const subsequence = isAuthDigitSubsequence(caspioDigits, mifDigits);
  const missingDigits =
    Boolean(mifDigits) &&
    (!caspioDigits ||
      caspioDigits.length < mifDigits.length ||
      subsequence ||
      (caspioDigits.length < T2038_AUTH_MIN_DIGITS && mifDigits.length >= T2038_AUTH_MIN_DIGITS));
  return { caspioDigits, mifDigits, exact, missingDigits, subsequence };
}

const ISSUE_LABEL: Record<T2038AuthDigitIssue, string> = {
  ok: 'Caspio matches MIF',
  missing_digits: 'Missing digits',
  caspio_blank: 'Caspio auth blank',
  mismatch: 'Caspio does not match MIF',
  no_mif: 'No MIF auth on file',
};

export function issueLabelFor(issue: T2038AuthDigitIssue): string {
  return ISSUE_LABEL[issue];
}

type CaspioMemberInput = {
  clientId2: string;
  memberFirstName: string;
  memberLastName: string;
  mrn: string;
  cin: string;
  dob: string;
  calaimStatus: string;
  kaiserStatus: string;
  authorizationNumber: string;
  authorizationStart: string;
  authorizationEnd: string;
  nextAuthNumber: string;
};

type MifRowInput = {
  source: T2038MifAuthAppearance['source'];
  sourceFileName: string;
  mifDateKey: string;
  runId: string;
  clientId2: string;
  memberFirstName: string;
  memberLastName: string;
  memberMrn: string;
  memberMediCalNum: string;
  memberDob: string;
  authorizationNumberT2038?: unknown;
  authorizationStartT2038?: unknown;
  authorizationEndT2038?: unknown;
  mifOriginalColumns?: Record<string, unknown> | null;
};

function memberName(last: string, first: string) {
  return [last, first].filter(Boolean).join(', ');
}

function nameDobKey(first: string, last: string, dob: string) {
  const name = `${clean(last).toLowerCase()}|${clean(first).toLowerCase()}`;
  const date = authDateKey(dob);
  if (!clean(last) || !clean(first) || !date) return '';
  return `${name}|${date}`;
}

function addLookup(map: Map<string, string>, key: string, clientId2: string) {
  if (!key || !clientId2) return;
  if (!map.has(key)) map.set(key, clientId2);
}

export function mapCaspioMemberForAuthCheck(raw: Record<string, unknown>): CaspioMemberInput | null {
  const clientId2 = clean(raw.Client_ID2 || raw.client_ID2 || raw.clientId2);
  const memberFirstName = clean(raw.Senior_First || raw.memberFirstName);
  const memberLastName = clean(raw.Senior_Last || raw.memberLastName);
  if (!clientId2 && !memberLastName) return null;
  return {
    clientId2,
    memberFirstName,
    memberLastName,
    mrn: clean(raw.MCP_CIN || raw.Member_MRN || raw.memberMrn || raw.MRN),
    cin: clean(raw.MediCal_Number || raw.memberMediCalNum || raw.CIN || raw.MCP_CIN),
    dob: formatUsDate(parseDateOnly(raw.Birth_Date || raw.memberDob || raw.DOB)),
    calaimStatus: clean(raw.CalAIM_Status || raw.calaimStatus),
    kaiserStatus: clean(raw.Kaiser_Status || raw.kaiserStatus),
    authorizationNumber: clean(raw.Authorization_Number_T2038 || raw.Authorization_Number_T038),
    authorizationStart: formatUsDate(
      parseDateOnly(raw.Authorization_Start_Date_T2038 || raw.Authorization_Start_T2038)
    ),
    authorizationEnd: formatUsDate(
      parseDateOnly(raw.Authorization_End_Date_T2038 || raw.Authorization_End_T2038)
    ),
    nextAuthNumber: clean(raw.Next_Auth_T2038_Number),
  };
}

function appearanceFromMif(row: MifRowInput, caspioDigits: string): T2038MifAuthAppearance | null {
  const auth = resolveIlsMifAuthorizationFields(row);
  const authorizationNumber = clean(auth.authorizationNumberT2038);
  const authorizationDigits = digitsOnlyAuth(authorizationNumber);
  if (!authorizationNumber) return null;
  const fileName = clean(row.sourceFileName);
  const mifDateKey = clean(row.mifDateKey) || extractMifGeneratedDateKey(fileName);
  const compared = classifyCaspioVsMifAuth(caspioDigits, authorizationDigits);
  return {
    source: row.source,
    sourceFileName: fileName,
    mifDateKey,
    mifDateLabel: formatMifGeneratedDateLabel(mifDateKey) || mifDateKey,
    runId: clean(row.runId),
    authorizationNumber,
    authorizationDigits,
    digitCount: authorizationDigits.length,
    authorizationStart: formatUsDate(parseDateOnly(auth.authorizationStartT2038)),
    authorizationEnd: formatUsDate(parseDateOnly(auth.authorizationEndT2038)),
    matchesCaspio: compared.exact,
    missingDigitsVsCaspio: compared.missingDigits,
    shortMifNumber: Boolean(authorizationDigits) && authorizationDigits.length < T2038_AUTH_MIN_DIGITS,
  };
}

function pickExpectedAppearance(
  appearances: T2038MifAuthAppearance[],
  caspioStart: string
): T2038MifAuthAppearance | null {
  const withAuth = appearances.filter((row) => row.authorizationDigits);
  if (!withAuth.length) return null;
  const startKey = authDateKey(caspioStart);
  const samePeriod = startKey
    ? withAuth.filter((row) => authDateKey(row.authorizationStart) === startKey)
    : [];
  const pool = samePeriod.length ? samePeriod : withAuth;
  return [...pool].sort((a, b) => {
    if (b.digitCount !== a.digitCount) return b.digitCount - a.digitCount;
    return String(b.mifDateKey).localeCompare(String(a.mifDateKey));
  })[0];
}

function classifyMemberIssue(
  caspioDigits: string,
  expected: T2038MifAuthAppearance | null,
  appearances: T2038MifAuthAppearance[]
): T2038AuthDigitIssue {
  if (!appearances.some((row) => row.authorizationDigits)) {
    return caspioDigits ? 'no_mif' : 'caspio_blank';
  }
  if (!caspioDigits) return 'caspio_blank';
  if (expected) {
    const compared = classifyCaspioVsMifAuth(caspioDigits, expected.authorizationDigits);
    if (compared.missingDigits) return 'missing_digits';
    if (!compared.exact) return 'mismatch';
  }
  const samePeriodMissing = appearances.some((row) => {
    if (!expected) return false;
    if (authDateKey(row.authorizationStart) !== authDateKey(expected.authorizationStart)) return false;
    return classifyCaspioVsMifAuth(caspioDigits, row.authorizationDigits).missingDigits;
  });
  if (samePeriodMissing) return 'missing_digits';
  if (caspioDigits.length < T2038_AUTH_MIN_DIGITS) return 'missing_digits';
  return 'ok';
}

export function buildT2038AuthDigitCheckRows(opts: {
  caspioMembers: CaspioMemberInput[];
  mifRows: MifRowInput[];
}): T2038AuthDigitCheckRow[] {
  const byClient = new Map<string, CaspioMemberInput>();
  const byId = new Map<string, string>();
  const byNameDob = new Map<string, string>();

  for (const member of opts.caspioMembers) {
    if (!member.clientId2) continue;
    byClient.set(member.clientId2, member);
    addLookup(byId, member.clientId2.toLowerCase(), member.clientId2);
    for (const key of identityTokenLookupKeys(member.mrn)) addLookup(byId, key, member.clientId2);
    for (const key of identityTokenLookupKeys(member.cin)) addLookup(byId, key, member.clientId2);
    addLookup(byNameDob, nameDobKey(member.memberFirstName, member.memberLastName, member.dob), member.clientId2);
  }

  const appearancesByClient = new Map<string, T2038MifAuthAppearance[]>();
  const seenAppearance = new Set<string>();

  const resolveClientId = (row: MifRowInput) => {
    const direct = clean(row.clientId2);
    if (direct && byClient.has(direct)) return direct;
    for (const token of [direct, row.memberMrn, row.memberMediCalNum]) {
      for (const key of identityTokenLookupKeys(token)) {
        const hit = byId.get(key);
        if (hit) return hit;
      }
    }
    return byNameDob.get(nameDobKey(row.memberFirstName, row.memberLastName, row.memberDob)) || '';
  };

  for (const row of opts.mifRows) {
    const clientId2 = resolveClientId(row);
    if (!clientId2) continue;
    const member = byClient.get(clientId2);
    if (!member) continue;
    const appearance = appearanceFromMif(row, digitsOnlyAuth(member.authorizationNumber));
    if (!appearance) continue;
    const dedupe = [
      clientId2,
      appearance.sourceFileName.toLowerCase(),
      appearance.authorizationDigits,
      authDateKey(appearance.authorizationStart),
      authDateKey(appearance.authorizationEnd),
    ].join('|');
    if (seenAppearance.has(dedupe)) continue;
    seenAppearance.add(dedupe);
    const list = appearancesByClient.get(clientId2) || [];
    list.push(appearance);
    appearancesByClient.set(clientId2, list);
  }

  const rows: T2038AuthDigitCheckRow[] = [];
  for (const member of opts.caspioMembers) {
    if (!member.clientId2) continue;
    const appearances = (appearancesByClient.get(member.clientId2) || []).sort((a, b) =>
      String(b.mifDateKey).localeCompare(String(a.mifDateKey))
    );
    const hasAuthHistory =
      Boolean(member.authorizationNumber) ||
      Boolean(member.authorizationStart) ||
      appearances.length > 0;
    if (!hasAuthHistory) continue;

    const expected = pickExpectedAppearance(appearances, member.authorizationStart);
    const caspioDigits = digitsOnlyAuth(member.authorizationNumber);
    const issue = classifyMemberIssue(caspioDigits, expected, appearances);
    rows.push({
      clientId2: member.clientId2,
      memberName: memberName(member.memberLastName, member.memberFirstName),
      memberFirstName: member.memberFirstName,
      memberLastName: member.memberLastName,
      mrn: member.mrn,
      cin: member.cin,
      calaimStatus: member.calaimStatus,
      kaiserStatus: member.kaiserStatus,
      caspioAuthorizationNumber: member.authorizationNumber,
      caspioAuthorizationDigits: caspioDigits,
      caspioDigitCount: caspioDigits.length,
      caspioAuthorizationStart: member.authorizationStart,
      caspioAuthorizationEnd: member.authorizationEnd,
      nextAuthNumber: member.nextAuthNumber,
      expectedMifAuthorizationNumber: expected?.authorizationNumber || '',
      expectedMifDigitCount: expected?.digitCount || 0,
      expectedMifDateLabel: expected?.mifDateLabel || '',
      expectedMifFileName: expected?.sourceFileName || '',
      mifAppearanceCount: appearances.length,
      issue,
      issueLabel: issueLabelFor(issue),
      appearances,
    });
  }

  const issueRank: Record<T2038AuthDigitIssue, number> = {
    missing_digits: 0,
    caspio_blank: 1,
    mismatch: 2,
    no_mif: 3,
    ok: 4,
  };
  rows.sort((a, b) => {
    const rank = issueRank[a.issue] - issueRank[b.issue];
    if (rank) return rank;
    return a.memberName.localeCompare(b.memberName, undefined, { sensitivity: 'base' });
  });
  return rows;
}

export function summarizeT2038AuthDigitCheck(
  rows: T2038AuthDigitCheckRow[],
  extras?: { uploadedFiles?: number; consolidationRuns?: number }
): T2038AuthDigitCheckSummary {
  const summary: T2038AuthDigitCheckSummary = {
    members: rows.length,
    ok: 0,
    missingDigits: 0,
    caspioBlank: 0,
    mismatch: 0,
    noMif: 0,
    issues: 0,
    mifAppearances: 0,
    uploadedFiles: extras?.uploadedFiles || 0,
    consolidationRuns: extras?.consolidationRuns || 0,
  };
  for (const row of rows) {
    summary.mifAppearances += row.mifAppearanceCount;
    if (row.issue === 'ok') summary.ok += 1;
    else summary.issues += 1;
    if (row.issue === 'missing_digits') summary.missingDigits += 1;
    if (row.issue === 'caspio_blank') summary.caspioBlank += 1;
    if (row.issue === 'mismatch') summary.mismatch += 1;
    if (row.issue === 'no_mif') summary.noMif += 1;
  }
  return summary;
}

export type { CaspioMemberInput as T2038AuthCheckCaspioMember, MifRowInput as T2038AuthCheckMifRow };
