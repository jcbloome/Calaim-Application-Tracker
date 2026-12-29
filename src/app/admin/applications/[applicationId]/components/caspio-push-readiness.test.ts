import assert from 'node:assert/strict';
import { computeCaspioPushReadiness } from './caspio-push-readiness';

const missingKeys = (app: Record<string, unknown>) =>
  computeCaspioPushReadiness(app).missingRequiredReadiness.map((item) => item.key);

const readyKaiser = {
  id: 'user_app_1',
  status: 'In Progress',
  healthPlan: 'Kaiser Permanente',
  memberFirstName: 'Ana',
  memberLastName: 'Lopez',
  memberMediCalNum: '91234567A',
  memberMrn: '000012345678',
  assignedStaffName: 'Staff One',
  caspioCalAIMStatus: 'authorized',
  kaiserStatus: 'T2038 Requested',
  bestContactFirstName: 'Rosa',
  bestContactEmail: 'rosa@example.com',
  bestContactPhone: '555-0100',
  normalHousingStreet: '1 Main St',
  normalHousingCity: 'Los Angeles',
  normalHousingState: 'CA',
  normalHousingZip: '90001',
  forms: [{ name: 'CS Summary', status: 'Completed' }],
  kaiserReferralSubmission: { submitted: true, submittedAtIso: '2026-12-28T20:00:00.000Z' },
};

{
  const result = computeCaspioPushReadiness(readyKaiser);
  assert.deepEqual(result.missingRequiredReadiness.map((item) => item.key), []);
  assert.equal(result.readinessComplete, true);
  assert.equal(result.derivedCaspioCalAIMStatus, 'Authorized');
}

// Kaiser needs the MCP Address for Member and a 0/1 MRN; Health Net needs neither.
assert.ok(missingKeys({ ...readyKaiser, normalHousingStreet: '' }).includes('mcpNormalHousing'));
assert.ok(missingKeys({ ...readyKaiser, memberMrn: '91234567A' }).includes('memberMrn'));
assert.deepEqual(
  missingKeys({ ...readyKaiser, healthPlan: 'Health Net', normalHousingStreet: '', kaiserStatus: '' }),
  []
);

{
  const result = computeCaspioPushReadiness({ ...readyKaiser, assignedStaffName: '', caspioCalAIMStatus: '' });
  assert.deepEqual(result.pushGateMissing, ['Assigned staff', 'CalAIM Status']);
  assert.equal(result.hardPushGateBlocked, true);
}

// "Unassigned" staff: allowed only when chosen AND CalAIM Pending + Kaiser T2038 Requested.
{
  const base = { ...readyKaiser, assignedStaffName: '', assignedStaffId: '', caspioCalAIMStatus: 'Pending' };
  const ok = computeCaspioPushReadiness({ ...base, kaiserStaffUnassigned: true });
  assert.equal(ok.unassignedPushAllowed, true);
  assert.equal(ok.hardPushGateBlocked, false);
  assert.deepEqual(ok.pushGateMissing, []);
  assert.ok(!ok.missingRequiredReadiness.some((item) => item.key === 'assignedStaff'));

  // Not explicitly chosen → still blocked.
  assert.equal(computeCaspioPushReadiness(base).hardPushGateBlocked, true);
  // Wrong Kaiser status → still blocked.
  const wrongKaiser = computeCaspioPushReadiness({
    ...base,
    kaiserStaffUnassigned: true,
    kaiserStatus: 'T2038 Received, doc collection',
  });
  assert.equal(wrongKaiser.hardPushGateBlocked, true);
  // Authorized → still blocked.
  const authorized = computeCaspioPushReadiness({
    ...base,
    kaiserStaffUnassigned: true,
    caspioCalAIMStatus: 'Authorized',
  });
  assert.equal(authorized.hardPushGateBlocked, true);
  // Health Net never gets the waiver.
  assert.equal(
    computeCaspioPushReadiness({ ...base, kaiserStaffUnassigned: true, healthPlan: 'Health Net' }).hardPushGateBlocked,
    true
  );
}

// Admin-created drafts are skeleton pushes: no family contact or CS Summary required.
{
  const keys = missingKeys({
    ...readyKaiser,
    id: 'admin_app_1',
    status: 'draft',
    bestContactFirstName: '',
    bestContactEmail: '',
    bestContactPhone: '',
    forms: [],
  });
  assert.deepEqual(keys, []);
  const skeletonWithoutReferral = computeCaspioPushReadiness({
    ...readyKaiser,
    id: 'admin_app_1',
    status: 'draft',
    kaiserReferralSubmission: null,
    bestContactFirstName: '',
    bestContactEmail: '',
    bestContactPhone: '',
    forms: [],
  });
  assert.equal(skeletonWithoutReferral.hardPushGateBlocked, false);
}

assert.ok(missingKeys({ ...readyKaiser, memberMediCalNum: '' }).includes('memberMediCalNum'));

// First Kaiser authorization-request push waits until the referral is sent.
{
  const waiting = computeCaspioPushReadiness({ ...readyKaiser, kaiserReferralSubmission: null });
  assert.equal(waiting.hardPushGateBlocked, true);
  assert.ok(waiting.pushGateMissing.includes('Kaiser authorization request sent'));
  const alreadyPushed = computeCaspioPushReadiness({
    ...readyKaiser,
    kaiserReferralSubmission: null,
    caspioSent: true,
  });
  assert.equal(alreadyPushed.hardPushGateBlocked, false);
  const authReceived = computeCaspioPushReadiness({
    ...readyKaiser,
    kaiserReferralSubmission: null,
    kaiserAuthorizationMode: 'authorization_received',
  });
  assert.equal(authReceived.hardPushGateBlocked, false);
}

console.log('caspio push readiness ok');
