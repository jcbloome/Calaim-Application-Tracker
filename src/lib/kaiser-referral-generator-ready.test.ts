import { strict as assert } from 'node:assert';
import {
  getKaiserReferralGeneratorGate,
  kaiserReferralGeneratorBlockedReason,
} from './kaiser-referral-generator-ready';

const ready = getKaiserReferralGeneratorGate({
  assignedStaffName: 'Nick Jaksic',
  calaimStatus: 'Pending',
  kaiserStatus: 'T2038 Requested',
  caspioPushed: false,
});
assert.equal(ready.ready, true);
assert.deepEqual(ready.missing, []);

const unassigned = getKaiserReferralGeneratorGate({
  assignedStaffName: 'Unassigned',
  calaimStatus: 'Pending',
  kaiserStatus: 'T2038 Requested',
  caspioPushed: false,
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
assert.deepEqual(incomplete.missing, ['CalAIM Status']);
assert.equal(kaiserReferralGeneratorBlockedReason(incomplete.missing), 'Available after CalAIM Status.');
assert.equal(
  kaiserReferralGeneratorBlockedReason(['CalAIM Status', 'Kaiser Status']),
  'Available after CalAIM Status, and Kaiser Status.'
);

console.log('kaiser-referral-generator-ready tests passed');
