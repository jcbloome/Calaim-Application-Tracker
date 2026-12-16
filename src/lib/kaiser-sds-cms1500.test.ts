import { strict as assert } from 'node:assert';
import { DEFAULT_T2038_CLAIM_SETTINGS } from './t2038-claims';
import {
  buildKaiserSdsCms1500Sample,
  buildKaiserSdsCms1500SampleFromRawMember,
} from './kaiser-sds-cms1500';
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

assert.equal(sample.box1InsuranceType, 'MEDICAID');
assert.equal(sample.box11dOtherPlan, 'NO');
assert.equal(sample.box24aFrom, '09 15 26');
assert.equal(sample.box24aTo, '09 15 26');
assert.equal(sample.box24hEpsdt, '');
assert.equal(sample.box24iQualifier, 'ZZ');
assert.equal(sample.box24jTaxonomy, '251B00000X');
assert.equal(sample.box26PatientAccount, 'T2038-7896-20260915');
assert.equal(sample.box29AmountPaid, '');
assert.equal(sample.box31Signature, 'SIGNATURE ON FILE');
assert.equal(sample.box32FacilityName, 'Connections Care Home Consultants');
assert.equal(sample.box33BillingName, sample.box32FacilityName);
assert.equal(sample.box32aNpi, '1508537325');
assert.equal(sample.box33bTaxonomy, 'ZZ251B00000X');
assert.equal(sample.box21Diagnosis, 'R69');

const rawSample = buildKaiserSdsCms1500SampleFromRawMember(
  {
    Senior_First: 'Member',
    Senior_Last: 'Test',
    Birth_Date: '1950-01-02',
    Sex: 'Female',
    Kaiser_MRN: '123456789012',
    Client_ID2: '7896',
    Normal_Housing_Street: '1 Main St',
    Normal_Housing_City: 'Palm Springs',
    Normal_Housing_State: 'CA',
    Normal_Housing_Zip: '92262',
    Authorization_Number_T2038: 'AUTH123',
    CalAIM_Status: 'Authorization Ended',
  },
  '7896',
  DEFAULT_T2038_CLAIM_SETTINGS,
  new Date(2026, 8, 15)
);
assert.equal(rawSample.box2PatientName, 'Test, Member');
assert.equal(rawSample.box3Sex, 'F');
assert.equal(rawSample.box23PriorAuth, 'AUTH123');
assert.equal(rawSample.box26PatientAccount, 'T2038-7896-20260915');
assert.equal(rawSample.box24aFrom, '09 15 26');

console.log('kaiser SDS CMS-1500 sample fields ok');
