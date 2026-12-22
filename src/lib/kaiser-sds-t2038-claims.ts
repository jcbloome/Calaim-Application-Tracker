/**
 * Kaiser T2038 → Smart Data Solutions 837P batch helpers.
 */
import { resolveKaiserRegion } from '@/lib/kaiser-region';
import { isPlaceholderRcfeName } from '@/lib/rcfe-utils';
import {
  formatCompactDate,
  parseDateOnly,
  serviceDateWithinAuth,
  startOfToday,
  T2038_PROC_CODE,
  sdsBillingZip,
  type T2038ClaimMemberRow,
  type T2038ClaimSettings,
} from '@/lib/t2038-claims';
import {
  build837P,
  isValidIcd10Code,
  missing837Settings,
  normalizeDiagnosisCode,
  validate837ClaimInput,
  type X12_837P_Billing,
  type X12_837P_ClaimInput,
} from '@/lib/x12-837p';
import { type Edi270Settings } from '@/lib/x12-270';

export type KaiserSdsClaimRow = T2038ClaimMemberRow & {
  region: string;
  /** Caspio RCFE_Name; empty / CalAIM Use = not a real placement. */
  rcfeName: string;
  /** True when RCFE_Name is a real facility (already placed). */
  isPlaced: boolean;
};

export type KaiserSdsPlacementFilter = 'all' | 'placed' | 'not_placed';

const pickRcfeName = (raw?: Record<string, unknown> | null) => {
  if (!raw) return '';
  for (const key of ['RCFE_Name', 'rcfeName', 'Assisted_Living_Facility_Name'] as const) {
    const value = String(raw[key] ?? '').trim();
    if (value) return value;
  }
  return '';
};

/** Real RCFE placement (excludes blank and CalAIM Use placeholders). */
export function isKaiserMemberPlaced(rcfeName: unknown): boolean {
  const name = String(rcfeName ?? '').trim();
  return Boolean(name) && !isPlaceholderRcfeName(name);
}

export function billingFromT2038Settings(settings: T2038ClaimSettings): X12_837P_Billing {
  return {
    billName: settings.providerName || settings.billName,
    billNpi: settings.billNpi,
    billTaxId: settings.billTaxId,
    billAddress: settings.billAddress,
    billCity: settings.billCity,
    billState: settings.billState,
    billZip: sdsBillingZip(settings.billZip),
    billTaxonomy: settings.billTaxonomy,
    // SDS requires Loop 1000A PER (Submitter EDI Contact Information).
    billContactPhone: settings.billPhone || '800-330-5993',
    billContactName: settings.providerName || settings.billName,
    billContactEmail: 'calaim@carehomefinders.com',
    renderLastName: settings.renderLastName || 'BLOOME',
    renderFirstName: settings.renderFirstName || 'JASON',
    facilityName: settings.facilityName || settings.billName,
    facilityNpi: settings.facilityNpi || settings.billNpi,
  };
}

/** SDS claims use ILS payer 81397 (settings.kaiserPayerId) plus envelope + billing. */
export function missingKaiserSdsClaimSettings(edi: Edi270Settings, settings: T2038ClaimSettings): string[] {
  const missing = missing837Settings(edi, billingFromT2038Settings(settings), settings.charge);
  if (!settings.kaiserPayerId.trim()) missing.push('Kaiser ILS payer ID (81397)');
  if (!isValidIcd10Code(settings.diag1)) missing.push('Kaiser diagnosis (valid ICD-10, default R69)');
  if (!/^\d{2}$/.test(settings.placeOfService.trim())) missing.push('Place of service (13)');
  if (!(settings.providerName || settings.billName).trim()) missing.push('Provider / organization name');
  if (!(settings.renderLastName || '').trim()) missing.push('Rendering provider last name');
  if (!(settings.renderFirstName || '').trim()) missing.push('Rendering provider first name');
  if (String(settings.billPhone || '').replace(/\D/g, '').length < 10) missing.push('Billing phone (10 digits)');
  if (!(settings.facilityName || settings.billName).trim()) missing.push('Service facility name');
  if (!/^\d{10}$/.test(String(settings.facilityNpi || settings.billNpi).replace(/\D/g, ''))) {
    missing.push('Facility NPI (10 digits)');
  }
  return [...new Set(missing)];
}

export function filterKaiserAuthorizedRows(rows: T2038ClaimMemberRow[]): T2038ClaimMemberRow[] {
  return rows.filter((row) => row.plan === 'Kaiser');
}

/** Attach Kaiser region + RCFE placement from Caspio raw fields. */
export function withKaiserRegion(
  row: T2038ClaimMemberRow,
  raw?: Record<string, unknown> | null
): KaiserSdsClaimRow {
  const region = resolveKaiserRegion({
    county: raw?.Member_County || raw?.memberCounty,
    city: raw?.MemberCity || raw?.Member_City,
    mrn: row.memberId,
  });
  const rawRcfe = pickRcfeName(raw);
  const isPlaced = isKaiserMemberPlaced(rawRcfe);
  return {
    ...row,
    region,
    rcfeName: isPlaced ? rawRcfe : '',
    isPlaced,
  };
}

export function sdsClaimBlockers(
  row: KaiserSdsClaimRow,
  settings: T2038ClaimSettings,
  serviceDate: Date
): string[] {
  const blockers: string[] = [...row.batchBlockers];
  if (row.window !== 'in_window' && row.window !== 'ending_soon') {
    blockers.push('Not inside the current authorization window');
  }
  if (!serviceDateWithinAuth(row, serviceDate)) {
    blockers.push('Date of service is outside the authorization');
  }
  if (!row.dateOfBirth) blockers.push('Missing date of birth');
  if (!row.memberId) blockers.push('Missing Kaiser MRN');
  if (!row.clientId2) blockers.push('Missing Client_ID2');
  if (!row.authorizationNumber) blockers.push('Missing T2038 authorization number');
  // Kaiser T2038 diagnosis is always R69 from settings (not Caspio member ICD).
  // Blank => default R69; a non-blank but malformed code is flagged before the batch is created.
  if (!isValidIcd10Code(settings.diag1)) {
    blockers.push(`Diagnosis code "${String(settings.diag1 || '').trim()}" is not a valid ICD-10 code`);
  }
  if (!settings.kaiserPayerId.trim()) blockers.push('Kaiser ILS payer ID (81397)');
  if (!/^\d{9}$/.test(settings.billTaxId.replace(/\D/g, ''))) blockers.push('Billing tax ID (9 digits)');
  const charge = Number(settings.charge);
  if (!Number.isFinite(charge) || charge <= 0) blockers.push('T2038 charge amount');
  return [...new Set(blockers)];
}

export function to837ClaimInput(
  row: KaiserSdsClaimRow,
  settings: T2038ClaimSettings,
  serviceDate: Date
): X12_837P_ClaimInput | null {
  const dos = startOfToday(serviceDate);
  const dosYmd = formatCompactDate(dos);
  const dob = formatCompactDate(parseDateOnly(row.dateOfBirth));
  const diagnosis = normalizeDiagnosisCode(settings.diag1);
  const chargeNumber = Number(settings.charge);
  if (!dosYmd || !dob || !row.memberId || !row.clientId2) return null;
  if (!Number.isFinite(chargeNumber) || chargeNumber <= 0) return null;
  return {
    patientControlNumber: String(row.clientId2 || '').trim().slice(0, 38),
    lastName: row.memberLastName,
    firstName: row.memberFirstName,
    birthDateYyyymmdd: dob,
    sex: row.gender === 'M' || row.gender === 'F' ? row.gender : '',
    memberId: row.memberId.replace(/[^A-Za-z0-9]/g, ''),
    address: row.address,
    city: row.city,
    state: row.state || 'CA',
    zip: row.zip,
    region: row.region,
    priorAuth: row.authorizationNumber,
    diagnosis,
    serviceDateYyyymmdd: dosYmd,
    charge: chargeNumber.toFixed(2),
    units: settings.units || '1',
    placeOfService: settings.placeOfService || '13',
    procedureCode: T2038_PROC_CODE,
    mod1: settings.mod1 || 'U4',
    payerId: settings.kaiserPayerId || '81397',
  };
}

export function buildKaiserSdsT2038Edi(
  rows: KaiserSdsClaimRow[],
  edi: Edi270Settings,
  settings: T2038ClaimSettings,
  serviceDate: Date
): {
  edi: string;
  included: number;
  skipped: Array<{ id: string; memberName: string; reason: string }>;
  claims: X12_837P_ClaimInput[];
} {
  const skipped: Array<{ id: string; memberName: string; reason: string }> = [];
  const claims: X12_837P_ClaimInput[] = [];
  for (const row of rows) {
    const blockers = sdsClaimBlockers(row, settings, serviceDate);
    if (blockers.length) {
      skipped.push({ id: row.id, memberName: row.memberName, reason: blockers.join('; ') });
      continue;
    }
    const input = to837ClaimInput(row, settings, serviceDate);
    if (!input) {
      skipped.push({ id: row.id, memberName: row.memberName, reason: 'Could not build claim line' });
      continue;
    }
    const problems = validate837ClaimInput(input);
    if (problems.length) {
      skipped.push({ id: row.id, memberName: row.memberName, reason: problems.join('; ') });
      continue;
    }
    claims.push(input);
  }
  if (!claims.length) {
    return { edi: '', included: 0, skipped, claims };
  }
  const uniqueClaims = uniquifySdsPatientControlNumbers(claims);
  return {
    edi: build837P(uniqueClaims, edi, billingFromT2038Settings(settings)),
    included: uniqueClaims.length,
    skipped,
    claims: uniqueClaims,
  };
}

/**
 * Box 26 is Client_ID2. 837 CLM01 must still be unique in the file, so a second
 * claim for the same member gets Client_ID2-DOS.
 */
export function uniquifySdsPatientControlNumbers(
  claims: X12_837P_ClaimInput[]
): X12_837P_ClaimInput[] {
  const seen = new Set<string>();
  return claims.map((claim) => {
    const base = String(claim.patientControlNumber || '').trim();
    if (base && !seen.has(base)) {
      seen.add(base);
      return claim;
    }
    const unique = `${base}-${String(claim.serviceDateYyyymmdd || '').trim()}`.slice(0, 38);
    seen.add(unique);
    return { ...claim, patientControlNumber: unique };
  });
}
