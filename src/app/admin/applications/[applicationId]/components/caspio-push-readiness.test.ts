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
}

assert.ok(missingKeys({ ...readyKaiser, memberMediCalNum: '' }).includes('memberMediCalNum'));

console.log('caspio push readiness ok');
