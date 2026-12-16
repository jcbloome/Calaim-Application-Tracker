import { strict as assert } from 'node:assert';
import { DEFAULT_EDI_270_SETTINGS } from './x12-270';
import { billingFromT2038Settings } from './kaiser-sds-t2038-claims';
import { DEFAULT_T2038_CLAIM_SETTINGS } from './t2038-claims';
import { build837P, type X12_837P_ClaimInput } from './x12-837p';

const claim: X12_837P_ClaimInput = {
  patientControlNumber: 'T2038-7896-20260915',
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

assert.ok(edi.includes('SBR*P*18*******MC'), 'Kaiser CalAIM files as Medicaid');
assert.ok(!edi.includes('SBR*P*18*******CI'), 'does not file as Other/commercial');
assert.ok(edi.includes('CLM*T2038-7896-20260915*432.00***13:B:1*Y*A*Y*Y'), 'CLM01 is unique Client_ID2 + DOS');
assert.ok(edi.includes('DTP*472*D8*20260915'), 'single DOS uses D8');
assert.ok(!edi.includes('DTP*472*RD8*'), 'does not send a same-day RD8 range');
const sv1 = edi.split('~').find((segment) => segment.startsWith('SV1*')) || '';
assert.equal(sv1, 'SV1*HC:T2038:U4*432.00*UN*1***1', '24H EPSDT omitted (not N)');
assert.ok(!edi.includes('NM1*82*'), 'SDS-accepted file omits rendering loop');
assert.ok(!edi.includes('NM1*77*'), 'SDS-accepted file omits facility loop');
assert.ok(edi.includes('PRV*BI*PXC*251B00000X'), 'box 33B billing taxonomy');
assert.ok(edi.includes('PER*IC*'), 'submitter PER remains required');
assert.equal((edi.match(/PER\*/g) || []).length, 1, 'only Loop 1000A submitter PER');

const second = build837P(
  [
    claim,
    { ...claim, patientControlNumber: 'T2038-7896-20261015', serviceDateYyyymmdd: '20261015' },
  ],
  { ...DEFAULT_EDI_270_SETTINGS, providerName: 'CONNECTIONS CARE HOME CONSULTANTS' },
  billingFromT2038Settings(DEFAULT_T2038_CLAIM_SETTINGS),
  new Date('2026-12-16T12:00:00')
);
assert.ok(second.includes('CLM*T2038-7896-20260915*'), 'first DOS keeps unique CLM01');
assert.ok(second.includes('CLM*T2038-7896-20261015*'), 'second DOS for same member stays unique');

console.log('x12-837p SDS-accepted 837P mapping ok');
