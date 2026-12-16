import { strict as assert } from 'node:assert';
import { DEFAULT_T2038_CLAIM_SETTINGS } from './t2038-claims';
import { buildKaiserSdsCms1500Sample } from './kaiser-sds-cms1500';
import type { KaiserSdsClaimRow } from './kaiser-sds-t2038-claims';

const row: KaiserSdsClaimRow = {
  id: '7896',
  plan: 'Kaiser',
  memberName: 'Test, Member',
  memberFirstName: 'Member',
  memberLastName: 'Test',
  dateOfBirth: '01/02/1950',
  gender: 'F',
  memberId: '123456789012',
  clientId2: '7896',
  address: '1 Main St',
  city: 'Palm Springs',
  state: 'CA',
  zip: '92262',
  authorizationNumber: 'AUTH123',
  authorizationStart: '01/01/2026',
  authorizationEnd: '12/31/2026',
  authorizationStartIso: '20260101',
  authorizationEndIso: '20261231',
  daysUntilEnd: 15,
  window: 'in_window',
  calaimStatus: 'Authorized',
  diagnosisCode: '',
  lastClaimDate: '',
  daysSinceLastClaim: null,
  claimDue: true,
  batchBlockers: [],
  region: 'Kaiser South',
  rcfeName: 'Sample RCFE',
  isPlaced: true,
};

const sample = buildKaiserSdsCms1500Sample(
  row,
  DEFAULT_T2038_CLAIM_SETTINGS,
  new Date(2026, 8, 15)
);

assert.equal(sample.box1InsuranceType, 'OTHER');
assert.equal(sample.box11dOtherPlan, 'NO');
assert.equal(sample.box24aFrom, '09 15 26');
assert.equal(sample.box24aTo, '09 15 26');
assert.equal(sample.box24hEpsdt, '');
assert.equal(sample.box24iQualifier, 'ZZ');
assert.equal(sample.box24jTaxonomy, '251B00000X');
assert.equal(sample.box26PatientAccount, '7896');
assert.equal(sample.box29AmountPaid, '');
assert.equal(sample.box31Signature, '');
assert.equal(sample.box31Date, '');
assert.equal(sample.box32FacilityName, 'Connections Care Home Consultants');
assert.equal(sample.box33BillingName, sample.box32FacilityName);
assert.equal(sample.box32aNpi, '1508537325');
assert.equal(sample.box33bTaxonomy, 'ZZ251B00000X');
assert.equal(sample.box21Diagnosis, 'R69');

console.log('kaiser SDS CMS-1500 sample fields ok');
