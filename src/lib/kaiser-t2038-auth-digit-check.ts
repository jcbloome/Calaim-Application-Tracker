import { identityTokenLookupKeys } from '@/lib/member-identity';
import {
  extractMifGeneratedDateKey,
  formatMifGeneratedDateLabel,
  resolveIlsMifAuthorizationFields,
} from '@/lib/ils-mif-parse';
import { isPlaceholderRcfeName } from '@/lib/rcfe-utils';
import { formatUsDate, parseDateOnly } from '@/lib/t2038-claims';

export const T2038_AUTH_MIN_DIGITS = 13;

export type T2038AuthDigitIssue =
  | 'ok'
  | 'missing_digits'
  | 'caspio_blank'
  | 'mismatch'
  | 'no_mif';

export type T2038AddressIssue = 'ok' | 'mismatch' | 'caspio_blank' | 'no_mif';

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

export type T2038HousingAddress = {
  street: string;
  city: string;
  state: string;
  zip: string;
};

export type T2038AddressFieldDiff = {
  field: 'street' | 'city' | 'state' | 'zip';
  label: string;
  caspioValue: string;
  mifValue: string;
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
  caspioHousing: T2038HousingAddress;
  mifHousing: T2038HousingAddress;
  mifHousingDateLabel: string;
  mifHousingFileName: string;
  addressIssue: T2038AddressIssue;
  addressIssueLabel: string;
  addressDiffs: T2038AddressFieldDiff[];
  rcfeName: string;
  hasRcfeName: boolean;
  rcfeNameIsPlaceholder: boolean;
  rcfeHousing: T2038HousingAddress;
  caspioAddressIsRcfeAddress: boolean;
  mifAddressIsRcfeAddress: boolean;
  canUpdateAuthFromMif: boolean;
  canUpdateAddressFromMif: boolean;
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
  addressOk: number;
  addressMismatch: number;
  addressBlank: number;
  addressNoMif: number;
  addressIssues: number;
  updatableAuth: number;
  updatableAddress: number;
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

const ADDRESS_ISSUE_LABEL: Record<T2038AddressIssue, string> = {
  ok: 'Address matches MIF',
  mismatch: 'Address does not match MIF',
  caspio_blank: 'Caspio address blank',
  no_mif: 'No MIF address on file',
};

export function issueLabelFor(issue: T2038AuthDigitIssue): string {
  return ISSUE_LABEL[issue];
}

export function addressIssueLabelFor(issue: T2038AddressIssue): string {
  return ADDRESS_ISSUE_LABEL[issue];
}

const US_STATE_NAMES: Record<string, string> = {
  california: 'CA',
  arizona: 'AZ',
  nevada: 'NV',
  oregon: 'OR',
  washington: 'WA',
  texas: 'TX',
  florida: 'FL',
  newyork: 'NY',
};

export function normalizeUsStateCode(value: unknown): string {
  const raw = clean(value);
  if (!raw) return '';
  if (/^[A-Za-z]{2}$/.test(raw)) return raw.toUpperCase();
  const key = raw.toLowerCase().replace(/[^a-z]/g, '');
  return US_STATE_NAMES[key] || raw.toUpperCase();
}

export function normalizeStreetForCompare(value: unknown): string {
  return clean(value)
    .toLowerCase()
    .replace(/[.,#]/g, ' ')
    .replace(/\b(street)\b/g, 'st')
    .replace(/\b(avenue)\b/g, 'ave')
    .replace(/\b(boulevard)\b/g, 'blvd')
    .replace(/\b(drive)\b/g, 'dr')
    .replace(/\b(road)\b/g, 'rd')
    .replace(/\b(lane)\b/g, 'ln')
    .replace(/\b(court)\b/g, 'ct')
    .replace(/\b(apartment|apt)\b/g, 'apt')
    .replace(/\b(suite|ste)\b/g, 'ste')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCityForCompare(value: unknown): string {
  return clean(value)
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeZipForCompare(value: unknown): string {
  const digits = clean(value).replace(/\D/g, '');
  return digits.slice(0, 5);
}

function originalColumnValue(
  columns: Record<string, unknown> | null | undefined,
  aliases: string[]
): string {
  if (!columns) return '';
  const wanted = aliases.map((alias) => alias.toLowerCase().replace(/[^a-z0-9]/g, ''));
  for (const [key, value] of Object.entries(columns)) {
    const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!wanted.includes(normalized)) continue;
    const text = clean(value);
    if (text) return text;
  }
  return '';
}

function housingHasAny(address: T2038HousingAddress): boolean {
  return Boolean(address.street || address.city || address.state || address.zip);
}

function emptyHousing(): T2038HousingAddress {
  return { street: '', city: '', state: '', zip: '' };
}

export function extractMifResidentialHousing(row: {
  memberResidentialAddress?: unknown;
  memberResidentialCity?: unknown;
  memberResidentialZip?: unknown;
  memberResidentialState?: unknown;
  memberAddress?: unknown;
  memberCity?: unknown;
  memberZip?: unknown;
  memberState?: unknown;
  mifOriginalColumns?: Record<string, unknown> | null;
}): T2038HousingAddress {
  const columns = row.mifOriginalColumns;
  const street =
    clean(row.memberResidentialAddress) ||
    originalColumnValue(columns, ['Member Residential Address', 'Residential Address']) ||
    clean(row.memberAddress);
  const city =
    clean(row.memberResidentialCity) ||
    originalColumnValue(columns, ['Member Residential City', 'Residential City']) ||
    clean(row.memberCity);
  const zip =
    clean(row.memberResidentialZip) ||
    originalColumnValue(columns, [
      'Member Residential Zip Code',
      'Member Resdidential Zip Code',
      'Member Resdential Zip Code',
      'Member Residential Zip',
      'Residential Zip Code',
      'Residential Zip',
    ]) ||
    clean(row.memberZip);
  const state =
    normalizeUsStateCode(row.memberResidentialState) ||
    normalizeUsStateCode(
      originalColumnValue(columns, [
        'Member Residential State',
        'Residential State',
        'Member State',
        'State',
      ])
    ) ||
    normalizeUsStateCode(row.memberState);
  return {
    street,
    city,
    state: state || (street || city || zip ? 'CA' : ''),
    zip,
  };
}

export function compareHousingAddresses(
  caspio: T2038HousingAddress,
  mif: T2038HousingAddress
): { issue: T2038AddressIssue; diffs: T2038AddressFieldDiff[] } {
  if (!housingHasAny(mif) || !(mif.street || mif.city || mif.zip)) {
    return { issue: 'no_mif', diffs: [] };
  }
  const diffs: T2038AddressFieldDiff[] = [];
  if (mif.street && normalizeStreetForCompare(caspio.street) !== normalizeStreetForCompare(mif.street)) {
    diffs.push({
      field: 'street',
      label: 'Normal_Housing_Street',
      caspioValue: caspio.street,
      mifValue: mif.street,
    });
  }
  if (mif.city && normalizeCityForCompare(caspio.city) !== normalizeCityForCompare(mif.city)) {
    diffs.push({
      field: 'city',
      label: 'Normal_Housing_City',
      caspioValue: caspio.city,
      mifValue: mif.city,
    });
  }
  if (mif.state && normalizeUsStateCode(caspio.state) !== normalizeUsStateCode(mif.state)) {
    diffs.push({
      field: 'state',
      label: 'Normal_Housing_State',
      caspioValue: caspio.state,
      mifValue: mif.state,
    });
  }
  if (mif.zip && normalizeZipForCompare(caspio.zip) !== normalizeZipForCompare(mif.zip)) {
    diffs.push({
      field: 'zip',
      label: 'Normal_Housing_Zip',
      caspioValue: caspio.zip,
      mifValue: mif.zip,
    });
  }
  if (!diffs.length) return { issue: 'ok', diffs: [] };
  const caspioBlank = !caspio.street && !caspio.city && !caspio.state && !caspio.zip;
  return { issue: caspioBlank ? 'caspio_blank' : 'mismatch', diffs };
}

export function housingAddressesMatch(left: T2038HousingAddress, right: T2038HousingAddress): boolean {
  if (!(right.street || right.city || right.zip) || !(left.street || left.city || left.zip)) return false;
  return compareHousingAddresses(left, right).issue === 'ok';
}

export function formatHousingAddress(address: T2038HousingAddress): string {
  return [address.street, address.city, address.state, address.zip].filter(Boolean).join(', ');
}

export function caspioAuthUpdateFromMif(row: Pick<T2038AuthDigitCheckRow, 'expectedMifAuthorizationNumber' | 'canUpdateAuthFromMif'>): Record<string, string> | null {
  if (!row.canUpdateAuthFromMif) return null;
  const auth = clean(row.expectedMifAuthorizationNumber);
  if (!auth) return null;
  return { Authorization_Number_T2038: auth };
}

export function caspioHousingUpdateFromMif(
  row: Pick<T2038AuthDigitCheckRow, 'mifHousing' | 'canUpdateAddressFromMif'>
): Record<string, string> | null {
  if (!row.canUpdateAddressFromMif) return null;
  const patch: Record<string, string> = {};
  if (row.mifHousing.street) patch.Normal_Housing_Street = row.mifHousing.street;
  if (row.mifHousing.city) patch.Normal_Housing_City = row.mifHousing.city;
  if (row.mifHousing.state) patch.Normal_Housing_State = row.mifHousing.state;
  if (row.mifHousing.zip) patch.Normal_Housing_Zip = row.mifHousing.zip;
  return Object.keys(patch).length ? patch : null;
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
  normalHousingStreet?: string;
  normalHousingCity?: string;
  normalHousingState?: string;
  normalHousingZip?: string;
  rcfeName?: string;
  rcfeStreet?: string;
  rcfeCity?: string;
  rcfeState?: string;
  rcfeZip?: string;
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
  memberResidentialAddress?: unknown;
  memberResidentialCity?: unknown;
  memberResidentialZip?: unknown;
  memberResidentialState?: unknown;
  memberAddress?: unknown;
  memberCity?: unknown;
  memberZip?: unknown;
  memberState?: unknown;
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
    normalHousingStreet: clean(
      raw.Normal_Housing_Street ||
        raw['Normal Housing Street'] ||
        raw['Normal Housing_Street'] ||
        raw.Normal_Housing_Address ||
        raw.Home_Address
    ),
    normalHousingCity: clean(
      raw.Normal_Housing_City || raw['Normal Housing City'] || raw['Normal Housing_City'] || raw.Home_City
    ),
    normalHousingState: clean(
      raw.Normal_Housing_State || raw['Normal Housing State'] || raw['Normal Housing_State'] || raw.Home_State
    ),
    normalHousingZip: clean(
      raw.Normal_Housing_Zip || raw['Normal Housing Zip'] || raw['Normal Housing_Zip'] || raw.Home_Zip
    ),
    rcfeName: clean(raw.RCFE_Name || raw.rcfeName || raw.Assisted_Living_Facility_Name),
    rcfeStreet: clean(raw.RCFE_Address || raw.RCFE_Street || raw.rcfeAddress),
    rcfeCity: clean(raw.RCFE_City || raw.rcfeCity),
    rcfeState: clean(raw.RCFE_State || raw.rcfeState),
    rcfeZip: clean(raw.RCFE_Zip || raw.rcfeZip),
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

type MifHousingSnapshot = T2038HousingAddress & {
  source: T2038MifAuthAppearance['source'];
  sourceFileName: string;
  mifDateKey: string;
  mifDateLabel: string;
};

const SOURCE_RANK: Record<T2038MifAuthAppearance['source'], number> = {
  master: 3,
  run: 2,
  upload: 1,
};

function pickExpectedHousing(snapshots: MifHousingSnapshot[]): MifHousingSnapshot | null {
  const withAddress = snapshots.filter((row) => row.street || row.city || row.zip);
  if (!withAddress.length) return null;
  return [...withAddress].sort((a, b) => {
    const date = String(b.mifDateKey).localeCompare(String(a.mifDateKey));
    if (date) return date;
    const source = SOURCE_RANK[b.source] - SOURCE_RANK[a.source];
    if (source) return source;
    const aComplete = Number(Boolean(a.street)) + Number(Boolean(a.city)) + Number(Boolean(a.zip));
    const bComplete = Number(Boolean(b.street)) + Number(Boolean(b.city)) + Number(Boolean(b.zip));
    return bComplete - aComplete;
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
  const housingByClient = new Map<string, MifHousingSnapshot[]>();
  const seenAppearance = new Set<string>();
  const seenHousing = new Set<string>();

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

    const fileName = clean(row.sourceFileName);
    const mifDateKey = clean(row.mifDateKey) || extractMifGeneratedDateKey(fileName);
    const housing = extractMifResidentialHousing(row);
    if (housing.street || housing.city || housing.zip) {
      const housingKey = [clientId2, fileName.toLowerCase(), housing.street, housing.city, housing.zip, housing.state].join('|');
      if (!seenHousing.has(housingKey)) {
        seenHousing.add(housingKey);
        const list = housingByClient.get(clientId2) || [];
        list.push({
          ...housing,
          source: row.source,
          sourceFileName: fileName,
          mifDateKey,
          mifDateLabel: formatMifGeneratedDateLabel(mifDateKey) || mifDateKey,
        });
        housingByClient.set(clientId2, list);
      }
    }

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
    const caspioHousing: T2038HousingAddress = {
      street: clean(member.normalHousingStreet),
      city: clean(member.normalHousingCity),
      state: clean(member.normalHousingState),
      zip: clean(member.normalHousingZip),
    };
    const expectedHousing = pickExpectedHousing(housingByClient.get(member.clientId2) || []);
    const mifHousing = expectedHousing
      ? {
          street: expectedHousing.street,
          city: expectedHousing.city,
          state: expectedHousing.state,
          zip: expectedHousing.zip,
        }
      : emptyHousing();
    const addressCompared = compareHousingAddresses(caspioHousing, mifHousing);
    const rcfeName = clean(member.rcfeName);
    const rcfeHousing: T2038HousingAddress = {
      street: clean(member.rcfeStreet),
      city: clean(member.rcfeCity),
      state: clean(member.rcfeState),
      zip: clean(member.rcfeZip),
    };
    const canUpdateAuthFromMif = Boolean(
      expected?.authorizationNumber &&
        digitsOnlyAuth(expected.authorizationNumber) &&
        digitsOnlyAuth(expected.authorizationNumber) !== caspioDigits &&
        (issue === 'missing_digits' || issue === 'caspio_blank' || issue === 'mismatch')
    );
    const canUpdateAddressFromMif =
      Boolean(mifHousing.street || mifHousing.city || mifHousing.zip) &&
      (addressCompared.issue === 'mismatch' || addressCompared.issue === 'caspio_blank');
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
      caspioHousing,
      mifHousing,
      mifHousingDateLabel: expectedHousing?.mifDateLabel || '',
      mifHousingFileName: expectedHousing?.sourceFileName || '',
      addressIssue: addressCompared.issue,
      addressIssueLabel: addressIssueLabelFor(addressCompared.issue),
      addressDiffs: addressCompared.diffs,
      rcfeName,
      hasRcfeName: Boolean(rcfeName),
      rcfeNameIsPlaceholder: isPlaceholderRcfeName(rcfeName),
      rcfeHousing,
      caspioAddressIsRcfeAddress: housingAddressesMatch(caspioHousing, rcfeHousing),
      mifAddressIsRcfeAddress: housingAddressesMatch(mifHousing, rcfeHousing),
      canUpdateAuthFromMif,
      canUpdateAddressFromMif,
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
    const aAddress = a.addressIssue === 'ok' || a.addressIssue === 'no_mif' ? 1 : 0;
    const bAddress = b.addressIssue === 'ok' || b.addressIssue === 'no_mif' ? 1 : 0;
    if (aAddress !== bAddress) return aAddress - bAddress;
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
    addressOk: 0,
    addressMismatch: 0,
    addressBlank: 0,
    addressNoMif: 0,
    addressIssues: 0,
    updatableAuth: 0,
    updatableAddress: 0,
  };
  for (const row of rows) {
    summary.mifAppearances += row.mifAppearanceCount;
    if (row.issue === 'ok') summary.ok += 1;
    else summary.issues += 1;
    if (row.issue === 'missing_digits') summary.missingDigits += 1;
    if (row.issue === 'caspio_blank') summary.caspioBlank += 1;
    if (row.issue === 'mismatch') summary.mismatch += 1;
    if (row.issue === 'no_mif') summary.noMif += 1;
    if (row.addressIssue === 'ok') summary.addressOk += 1;
    if (row.addressIssue === 'mismatch') summary.addressMismatch += 1;
    if (row.addressIssue === 'caspio_blank') summary.addressBlank += 1;
    if (row.addressIssue === 'no_mif') summary.addressNoMif += 1;
    if (row.addressIssue === 'mismatch' || row.addressIssue === 'caspio_blank') summary.addressIssues += 1;
    if (row.canUpdateAuthFromMif) summary.updatableAuth += 1;
    if (row.canUpdateAddressFromMif) summary.updatableAddress += 1;
  }
  return summary;
}

export type { CaspioMemberInput as T2038AuthCheckCaspioMember, MifRowInput as T2038AuthCheckMifRow };
