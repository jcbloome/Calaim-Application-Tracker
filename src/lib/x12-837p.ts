/**
 * X12 837P (005010X222A1) professional claim batch builder for Kaiser via Smart Data Solutions.
 */
import type { Edi270Settings } from '@/lib/x12-270';
import { missingEdiSettings, payerIdForMember } from '@/lib/x12-270';
import { sdsBillingZip } from '@/lib/t2038-claims';

export type X12_837P_ClaimInput = {
  /** Patient control / account number (CLM01 / CMS-1500 box 26) — Caspio Client_ID2. */
  patientControlNumber: string;
  lastName: string;
  firstName: string;
  birthDateYyyymmdd: string;
  sex: 'M' | 'F' | '';
  memberId: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  region: string;
  priorAuth: string;
  diagnosis: string;
  serviceDateYyyymmdd: string;
  charge: string;
  units: string;
  placeOfService: string;
  procedureCode: string;
  /** Procedure modifier 1 (e.g. U4). */
  mod1?: string;
  /** Claim payer ID (ILS 81397 for Kaiser). When set, overrides region-based EDI payer IDs. */
  payerId?: string;
};

export type X12_837P_Billing = {
  billName: string;
  billNpi: string;
  billTaxId: string;
  billAddress: string;
  billCity: string;
  billState: string;
  billZip: string;
  billTaxonomy: string;
  /**
   * Loop 1000A PER (Submitter EDI Contact Information) — required by SDS.
   * Digits-only preferred; non-digits are stripped for TE.
   */
  billContactPhone?: string;
  /** Optional PER02 contact name (defaults to billing org name). */
  billContactName?: string;
  /** Optional email for PER EM qualifier. */
  billContactEmail?: string;
  /** CMS-1500 box 31 rendering provider last name. */
  renderLastName?: string;
  /** CMS-1500 box 31 rendering provider first name. */
  renderFirstName?: string;
  /** CMS-1500 box 32 service facility name (defaults to billing name). */
  facilityName?: string;
  /** CMS-1500 box 32A facility NPI (defaults to billing NPI). */
  facilityNpi?: string;
};

/** CMS-1500 box 31 / 837 Loop 2310B rendering provider. */
export const DEFAULT_837P_RENDERING_LAST_NAME = 'BLOOME';
export const DEFAULT_837P_RENDERING_FIRST_NAME = 'JASON';

/**
 * CMS-1500 box 1 Other. SDS prints SBR09 CI as Group Health Plan, so the SDS
 * file uses 11 (Other Non-Federal Programs). MC would print Medicaid.
 */
export const SDS_837P_CLAIM_FILING_INDICATOR = '11';

/** Kaiser T2038 default diagnosis (ICD-10 R69, illness unspecified) when none is on file. */
export const DEFAULT_837P_DIAGNOSIS = 'R69';

/** ICD-10-CM without the decimal: letter, digit, alphanumeric, then up to 4 more (3–7 chars). */
const ICD10_NO_DOT = /^[A-TV-Z][0-9][0-9A-Z][0-9A-Z]{0,4}$/;

/** Upper-case, strip dots/spaces. Blank => R69 default. */
export function normalizeDiagnosisCode(value: unknown): string {
  const cleaned = String(value ?? '')
    .toUpperCase()
    .replace(/[\s.]/g, '');
  return cleaned || DEFAULT_837P_DIAGNOSIS;
}

/** True when the (normalized) code looks like a valid ICD-10-CM code. */
export function isValidIcd10Code(value: unknown): boolean {
  return ICD10_NO_DOT.test(normalizeDiagnosisCode(value));
}

/**
 * Pre-batch checks for one claim. Returns human-readable problems (empty = OK).
 * Diagnosis is defaulted to R69 when blank, so it only fails when a non-blank code is malformed.
 */
export function validate837ClaimInput(claim: X12_837P_ClaimInput): string[] {
  const problems: string[] = [];
  const text = (v: unknown) => String(v ?? '').trim();
  if (!text(claim.patientControlNumber)) problems.push('Missing patient control number (Client_ID2)');
  if (!text(claim.lastName) || !text(claim.firstName)) problems.push('Missing member first/last name');
  if (!/^\d{8}$/.test(text(claim.birthDateYyyymmdd))) problems.push('Missing or invalid date of birth');
  if (!text(claim.memberId)) problems.push('Missing member ID (Kaiser MRN)');
  if (!/^\d{8}$/.test(text(claim.serviceDateYyyymmdd))) problems.push('Missing or invalid date of service');
  const charge = Number(claim.charge);
  if (!Number.isFinite(charge) || charge <= 0) problems.push('Missing or invalid charge amount');
  if (!/^\d{2}$/.test(text(claim.placeOfService || '13'))) problems.push('Invalid place of service');
  if (!text(claim.procedureCode || 'T2038')) problems.push('Missing procedure code');
  if (!text(claim.priorAuth)) problems.push('Missing prior authorization number');
  if (!isValidIcd10Code(claim.diagnosis)) {
    problems.push(`Diagnosis code "${text(claim.diagnosis)}" is not a valid ICD-10 code`);
  }
  return problems;
}

const clean = (value: string, max: number) =>
  String(value || '')
    .toUpperCase()
    .replace(/[*~^:|\\\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const pad = (value: string, length: number) => clean(value, length).padEnd(length, ' ');

/**
 * Billing fields required before building an 837P.
 * SDS (Nov 2026): Sender ID / Receiver ID are not required yet for claim files;
 * ISA/GS still get safe placeholders when those fields are blank.
 */
export function missing837Settings(edi: Edi270Settings, billing: X12_837P_Billing, charge: string): string[] {
  // Keep provider NPI from eligibility EDI settings when billing NPI is empty.
  const missing = missingEdiSettings(edi).filter((item) => {
    if (item.includes('Sender') || item.includes('Receiver')) return false;
    // Billing defaults on the SDS page supply provider name / NPI when EDI envelope fields are blank.
    if (item.includes('Provider / organization name') && billing.billName.trim()) return false;
    if (item.includes('Provider NPI') && /^\d{10}$/.test(billing.billNpi.trim())) return false;
    if (item.includes('Kaiser payer ID')) return false;
    return true;
  });
  if (!billing.billName.trim()) missing.push('Billing name');
  if (!billing.billAddress.trim()) missing.push('Billing address');
  if (!billing.billCity.trim()) missing.push('Billing city');
  if (!/^[A-Z]{2}$/i.test(billing.billState.trim())) missing.push('Billing state');
  if (!/^\d{9}$/.test(sdsBillingZip(billing.billZip))) missing.push('Billing ZIP (9 digits)');
  if (!billing.billTaxonomy.trim()) missing.push('Billing taxonomy');
  if (!/^\d{10}$/.test(billing.billNpi.trim())) missing.push('Billing NPI (10 digits)');
  if (!/^\d{9}$/.test(billing.billTaxId.trim().replace(/\D/g, ''))) missing.push('Billing tax ID (9 digits)');
  // SDS rejects 837P without Loop 1000A PER (Submitter EDI Contact Information).
  const contactPhone = String(billing.billContactPhone || '')
    .replace(/\D/g, '')
    .slice(0, 10);
  if (contactPhone.length < 10) missing.push('Submitter contact phone (PER)');
  const amount = Number(charge);
  if (!Number.isFinite(amount) || amount <= 0) missing.push('T2038 charge amount');
  return missing;
}

/** Connections main line used on Caspio claim Payee_Telephone / SDS PER*IC. */
export const DEFAULT_837P_SUBMITTER_PHONE = '8003305993';

/**
 * Loop 1000A PER — Submitter EDI Contact Information (required by SDS / 005010X222A1).
 * PER*IC*[name]*TE*[phone][*EM*[email]]
 */
export function buildSubmitterPerSegment(billing: X12_837P_Billing): string {
  const phone = String(billing.billContactPhone || DEFAULT_837P_SUBMITTER_PHONE)
    .replace(/\D/g, '')
    .slice(0, 10);
  const name = clean(billing.billContactName || billing.billName || 'CONNECTIONS', 60);
  // Do not run email through clean() — that uppercases; SDS accepts lowercase emails.
  const email = String(billing.billContactEmail || '')
    .trim()
    .toLowerCase()
    .replace(/[*~^:|\\\r\n]/g, '')
    .slice(0, 80);
  const parts = ['PER', 'IC', name, 'TE', phone || DEFAULT_837P_SUBMITTER_PHONE];
  if (email) {
    parts.push('EM', email);
  }
  return parts.join('*');
}

/** SDS said dedicated Sender/Receiver IDs are optional for now — fill ISA/GS with NPI/tax ID + SDS. */
function resolve837EnvelopeIds(edi: Edi270Settings, billing: X12_837P_Billing) {
  const taxId = billing.billTaxId.replace(/\D/g, '').slice(0, 9);
  const npi = billing.billNpi.trim() || edi.providerNpi.trim();
  const senderId = clean(edi.senderId || taxId || npi || 'CONNECTIONS', 15);
  const receiverId = clean(edi.receiverId || 'SDS', 15);
  return {
    senderId,
    receiverId,
    gsSenderId: clean(edi.gsSenderId || senderId, 15),
    gsReceiverId: clean(edi.gsReceiverId || receiverId, 15),
  };
}

/**
 * Build an 837P interchange. Claims are grouped by Kaiser payer ID and split into
 * transactions of at most `maxPerTransaction` claims.
 */
export function build837P(
  claims: X12_837P_ClaimInput[],
  edi: Edi270Settings,
  billing: X12_837P_Billing,
  now = new Date()
): string {
  const yyyymmdd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const hhmm = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const control = String(Math.floor(now.getTime() / 1000) % 1_000_000_000).padStart(9, '0');
  const npi = billing.billNpi.trim() || edi.providerNpi.trim();
  const taxId = billing.billTaxId.replace(/\D/g, '').slice(0, 9);
  const envelope = resolve837EnvelopeIds(edi, billing);
  const terminator = edi.segmentPerLine ? '~\r\n' : '~';
  const out: string[] = [];

  out.push(
    [
      'ISA',
      '00',
      pad('', 10),
      '00',
      pad('', 10),
      pad(edi.senderQualifier || 'ZZ', 2),
      pad(envelope.senderId, 15),
      pad(edi.receiverQualifier || 'ZZ', 2),
      pad(envelope.receiverId, 15),
      yyyymmdd.slice(2),
      hhmm,
      '^',
      '00501',
      control,
      '0',
      edi.usage === 'T' ? 'T' : 'P',
      ':',
    ].join('*')
  );
  out.push(
    [
      'GS',
      'HC',
      envelope.gsSenderId,
      envelope.gsReceiverId,
      yyyymmdd,
      hhmm,
      '1',
      'X',
      '005010X222A1',
    ].join('*')
  );

  const byPayer = new Map<string, X12_837P_ClaimInput[]>();
  for (const claim of claims) {
    const payerId =
      clean(claim.payerId || '', 80) || payerIdForMember({ region: claim.region }, edi);
    byPayer.set(payerId, [...(byPayer.get(payerId) || []), claim]);
  }

  const max = Math.max(1, Math.min(9999, Number(edi.maxPerTransaction) || 99));
  let stCount = 0;
  const billName = clean(billing.billName || edi.providerName, 60);
  const billAddress = clean(billing.billAddress, 55);
  const billCity = clean(billing.billCity, 30);
  const billState = clean(billing.billState, 2);
  const billZip = sdsBillingZip(billing.billZip);
  const taxonomy = clean(billing.billTaxonomy, 50);
  const renderLast = clean(billing.renderLastName || DEFAULT_837P_RENDERING_LAST_NAME, 60);
  const renderFirst = clean(billing.renderFirstName || DEFAULT_837P_RENDERING_FIRST_NAME, 35);
  const facilityName = clean(billing.facilityName || billing.billName || edi.providerName, 60);
  const facilityNpi = String(billing.facilityNpi || npi).replace(/\D/g, '').slice(0, 10) || npi;
  const seenControlNumbers = new Set<string>();

  // Final safety net: never emit a batch with an incomplete or incorrect claim.
  const batchProblems = claims.flatMap((claim) =>
    validate837ClaimInput(claim).map(
      (problem) => `${claim.lastName || ''}, ${claim.firstName || ''} (${claim.patientControlNumber || 'no id'}): ${problem}`
    )
  );
  if (batchProblems.length) {
    throw new Error(`837P batch not created — fix these first:\n${batchProblems.join('\n')}`);
  }

  for (const [payerId, payerClaims] of byPayer) {
    for (let start = 0; start < payerClaims.length; start += max) {
      stCount++;
      const stControl = String(stCount).padStart(4, '0');
      const batchId = clean(`${control}${stControl}`, 30);
      const chunk = payerClaims.slice(start, start + max);
      const seg: string[] = [];
      seg.push(`ST*837*${stControl}*005010X222A1`);
      seg.push(`BHT*0019*00*${batchId}*${yyyymmdd}*${hhmm}*CH`);
      // Loop 1000A — Submitter Name + required Submitter EDI Contact Information (PER).
      seg.push(`NM1*41*2*${billName}*****46*${clean(envelope.senderId, 80)}`);
      seg.push(buildSubmitterPerSegment(billing));
      seg.push(
        `NM1*40*2*${clean(edi.payerName || 'SMART DATA SOLUTIONS', 60)}*****46*${clean(envelope.receiverId, 80)}`
      );
      seg.push('HL*1**20*1');
      seg.push(`PRV*BI*PXC*${taxonomy}`);
      seg.push(`NM1*85*2*${billName}*****XX*${npi}`);
      seg.push(`N3*${billAddress}`);
      seg.push(`N4*${billCity}*${billState}*${billZip}`);
      seg.push(`REF*EI*${taxId}`);

      let hl = 1;
      for (const claim of chunk) {
        hl++;
        const charge = Number(claim.charge);
        const chargeStr = Number.isFinite(charge) && charge > 0 ? charge.toFixed(2) : clean(claim.charge, 18);
        const pos = clean(claim.placeOfService || '13', 2);
        const diag = clean(normalizeDiagnosisCode(claim.diagnosis), 30);
        const sex = claim.sex === 'M' || claim.sex === 'F' ? claim.sex : '';
        const patZip = claim.zip.replace(/\D/g, '').slice(0, 9);
        const proc = clean(claim.procedureCode || 'T2038', 48);
        const mod1 = clean(claim.mod1 || '', 2);
        const procComposite = mod1 ? `HC:${proc}:${mod1}` : `HC:${proc}`;
        const dos = clean(claim.serviceDateYyyymmdd, 8);
        const controlNumber = clean(claim.patientControlNumber, 38);
        if (!controlNumber || seenControlNumbers.has(controlNumber)) {
          throw new Error(
            `837P CLM01 must be unique in the file (duplicate or blank patient control number).`
          );
        }
        seenControlNumbers.add(controlNumber);
        seg.push(`HL*${hl}*1*22*0`);
        // Box 1 Other (SBR09 11). Omit Loop 2320 so box 11d is No.
        seg.push(`SBR*P*18*******${SDS_837P_CLAIM_FILING_INDICATOR}`);
        seg.push(
          `NM1*IL*1*${clean(claim.lastName, 60)}*${clean(claim.firstName, 35)}****MI*${clean(claim.memberId, 80)}`
        );
        if (claim.address.trim()) {
          seg.push(`N3*${clean(claim.address, 55)}`);
          seg.push(`N4*${clean(claim.city, 30)}*${clean(claim.state || 'CA', 2)}*${patZip}`);
        }
        seg.push(`DMG*D8*${clean(claim.birthDateYyyymmdd, 8)}${sex ? `*${sex}` : ''}`);
        seg.push(`NM1*PR*2*${clean(edi.payerName, 60)}*****PI*${clean(payerId, 80)}`);
        // CLM06 N — no physician signature on the CMS-1500.
        seg.push(
          `CLM*${controlNumber}*${chargeStr}***${pos}:B:1*N*A*Y*Y`
        );
        if (claim.priorAuth.trim()) {
          seg.push(`REF*G1*${clean(claim.priorAuth, 50)}`);
        }
        seg.push(`HI*ABK:${diag}`);
        // Box 31 / 24I ZZ / 24J taxonomy — rendering provider + taxonomy.
        seg.push(`NM1*82*1*${renderLast}*${renderFirst}****XX*${npi}`);
        seg.push(`PRV*PE*PXC*${taxonomy}`);
        // Box 32 / 32A — service facility same as billing provider.
        seg.push(`NM1*77*2*${facilityName}*****XX*${facilityNpi}`);
        seg.push(`N3*${billAddress}`);
        seg.push(`N4*${billCity}*${billState}*${billZip}`);
        seg.push('LX*1');
        // SV1 without SV111 so CMS-1500 box 24H stays blank (not N).
        seg.push(`SV1*${procComposite}*${chargeStr}*UN*${clean(claim.units || '1', 15)}***1`);
        // Box 24A From and To are the same date of service.
        seg.push(`DTP*472*RD8*${dos}-${dos}`);
      }

      seg.push(`SE*${seg.length + 1}*${stControl}`);
      out.push(...seg);
    }
  }

  out.push(`GE*${stCount}*1`);
  out.push(`IEA*1*${control}`);
  return out.join(terminator) + terminator;
}
