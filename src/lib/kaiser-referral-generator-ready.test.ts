import { strict as assert } from 'node:assert';
import {
  getKaiserReferralGeneratorGate,
  kaiserReferralGeneratorBlockedReason,
} from './kaiser-referral-generator-ready';

const ready = getKaiserReferralGeneratorGate({
  assignedStaffName: 'Nick Jaksic',
  calaimStatus: 'Pending',
  kaiserStatus: 'T2038 Requested',
  caspioPushed: true,
});
assert.equal(ready.ready, true);
assert.deepEqual(ready.missing, []);

const unassigned = getKaiserReferralGeneratorGate({
  assignedStaffName: 'Unassigned',
  calaimStatus: 'Pending',
  kaiserStatus: 'T2038 Requested',
  caspioPushed: true,
});
assert.equal(unassigned.ready, true);
assert.deepEqual(unassigned.missing, []);

const incomplete = getKaiserReferralGeneratorGate({
  assignedStaffName: '',
  calaimStatus: '',
  kaiserStatus: 'T2038 Requested',
  caspioPushed: false,
});
assert.equal(incomplete.ready, false);
assert.deepEqual(incomplete.missing, ['CalAIM Status', 'pushed to Caspio']);
assert.equal(
  kaiserReferralGeneratorBlockedReason(incomplete.missing),
  'Available after CalAIM Status, and pushed to Caspio.'
);

console.log('kaiser-referral-generator-ready tests passed');
