import { strict as assert } from 'node:assert';
import { DEFAULT_EDI_270_SETTINGS } from './x12-270';
import { billingFromT2038Settings } from './kaiser-sds-t2038-claims';
import { DEFAULT_T2038_CLAIM_SETTINGS } from './t2038-claims';
import {
  build837P,
  isValidIcd10Code,
  normalizeDiagnosisCode,
  validate837ClaimInput,
  type X12_837P_ClaimInput,
} from './x12-837p';

const claim: X12_837P_ClaimInput = {
  patientControlNumber: '7896',
  lastName: 'TEST',
  firstName: 'MEMBER',
  birthDateYyyymmdd: '19500102',
  sex: 'F',
  memberId: '123456789012',
  address: '1 MAIN ST',
  city: 'PALM SPRINGS',
  state: 'CA',
  zip: '92262',
  region: 'Kaiser South',
  priorAuth: 'AUTH123',
  diagnosis: 'R69',
  serviceDateYyyymmdd: '20260915',
  charge: '432.00',
  units: '1',
  placeOfService: '13',
  procedureCode: 'T2038',
  mod1: 'U4',
  payerId: '81397',
};

const edi = build837P(
  [claim],
  { ...DEFAULT_EDI_270_SETTINGS, providerName: 'CONNECTIONS CARE HOME CONSULTANTS' },
  billingFromT2038Settings(DEFAULT_T2038_CLAIM_SETTINGS),
  new Date('2026-12-16T12:00:00')
);

assert.ok(edi.includes('SBR*P*18*******11'), 'Kaiser CalAIM files as Other');
assert.ok(!edi.includes('SBR*P*18*******CI'), 'does not file as commercial Group');
assert.ok(!edi.includes('SBR*P*18*******MC'), 'does not file as Medicaid');
assert.ok(!edi.includes('SBR*S*') && !edi.includes('OI*'), 'no other insurance loop, so box 11d is No');
assert.ok(edi.includes('CLM*7896*432.00***13:B:1*N*A*Y*Y'), 'CLM01 is Client_ID2 and CLM06 is N');
assert.ok(edi.includes('DTP*472*RD8*20260915-20260915'), '24A From and To use the same DOS');
assert.ok(!edi.includes('DTP*472*D8*'), 'does not send a single D8 date');
const sv1 = edi.split('~').find((segment) => segment.startsWith('SV1*')) || '';
assert.equal(sv1, 'SV1*HC:T2038:U4*432.00*UN*1***1', '24H EPSDT omitted (not N)');
assert.ok(edi.includes('NM1*82*1*BLOOME*JASON****XX*1508537325'), 'rendering provider Jason Bloome');
assert.ok(edi.includes('PRV*PE*PXC*251B00000X'), '24I ZZ / 24J taxonomy');
assert.ok(edi.includes('NM1*77*2*CONNECTIONS CARE HOME CONSULTANTS*****XX*1508537325'), 'box 32 facility');
assert.ok(edi.includes('PRV*BI*PXC*251B00000X'), 'box 33B billing taxonomy');
assert.ok(edi.includes('PER*IC*'), 'submitter PER remains required');

// Diagnosis: blank defaults to R69, dots stripped, malformed codes are caught before the batch.
assert.equal(normalizeDiagnosisCode(''), 'R69');
assert.equal(normalizeDiagnosisCode(undefined), 'R69');
assert.equal(normalizeDiagnosisCode(' f03.90 '), 'F0390');
assert.equal(isValidIcd10Code(''), true, 'blank uses R69');
assert.equal(isValidIcd10Code('F03.90'), true);
assert.equal(isValidIcd10Code('Alzheimers'), false);
assert.deepEqual(validate837ClaimInput(claim), []);
assert.ok(validate837ClaimInput({ ...claim, diagnosis: 'Dementia' }).some((p) => p.includes('ICD-10')));
assert.ok(validate837ClaimInput({ ...claim, priorAuth: '' }).some((p) => p.includes('prior authorization')));
assert.ok(validate837ClaimInput({ ...claim, birthDateYyyymmdd: '' }).some((p) => p.includes('date of birth')));
const blankDiagEdi = build837P(
  [{ ...claim, diagnosis: '' }],
  { ...DEFAULT_EDI_270_SETTINGS, providerName: 'CONNECTIONS CARE HOME CONSULTANTS' },
  billingFromT2038Settings(DEFAULT_T2038_CLAIM_SETTINGS),
  new Date('2026-12-16T12:00:00')
);
assert.ok(blankDiagEdi.includes('HI*ABK:R69'), 'blank diagnosis defaults to R69 in the 837');
assert.throws(
  () =>
    build837P(
      [{ ...claim, diagnosis: 'Dementia' }],
      { ...DEFAULT_EDI_270_SETTINGS, providerName: 'X' },
      billingFromT2038Settings(DEFAULT_T2038_CLAIM_SETTINGS)
    ),
  /not created/
);

console.log('x12-837p SDS CMS-1500 mapping ok');
