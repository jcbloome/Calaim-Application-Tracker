import { strict as assert } from 'node:assert';
import {
  getKaiserReferralGeneratorGate,
  kaiserReferralAlreadySubmitted,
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

const alreadyAuthorized = getKaiserReferralGeneratorGate({
  calaimStatus: 'Authorized',
  kaiserStatus: 'T2038 Received, doc collection',
});
assert.equal(alreadyAuthorized.ready, false);
assert.equal(alreadyAuthorized.authorizationAlreadyReceived, true);
assert.equal(
  kaiserReferralGeneratorBlockedReason(alreadyAuthorized.missing, true),
  'Authorization is already received. Use the Kaiser Referral Generator for a later authorization or extension request.'
);

const receivedStatus = getKaiserReferralGeneratorGate({
  calaimStatus: 'Pending',
  kaiserStatus: 'T2038 Received, Need First Contact',
});
assert.equal(receivedStatus.ready, false);
assert.equal(receivedStatus.authorizationAlreadyReceived, true);

const intakeAuthorized = getKaiserReferralGeneratorGate({
  calaimStatus: 'Pending',
  kaiserStatus: 'T2038 Requested',
  authorizationReceivedAtIntake: true,
});
assert.equal(intakeAuthorized.ready, false);
assert.equal(intakeAuthorized.authorizationAlreadyReceived, true);

const stillNeeded = getKaiserReferralGeneratorGate({
  calaimStatus: 'Pending',
  kaiserStatus: 'T2038 Requested',
});
assert.equal(stillNeeded.ready, true);
assert.equal(stillNeeded.authorizationAlreadyReceived, false);

assert.equal(kaiserReferralAlreadySubmitted({}), false);
assert.equal(
  kaiserReferralAlreadySubmitted({ submittedAtIso: '2026-12-31T19:56:03.833Z' }),
  true
);
assert.equal(kaiserReferralAlreadySubmitted({ step5Acknowledged: true }), true);

console.log('kaiser-referral-generator-ready tests passed');
