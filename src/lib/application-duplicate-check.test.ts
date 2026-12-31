import { evaluateApplicationDuplicates, type ApplicationDuplicateHit } from './application-duplicate-check';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

const existing: ApplicationDuplicateHit = {
  applicationId: 'admin_app_1',
  path: 'applications/admin_app_1',
  memberFirstName: 'Andrew',
  memberLastName: 'Wang',
  memberMrn: '000006341178',
  status: 'In Progress',
  healthPlan: 'Kaiser',
  isAdminSeed: true,
  matchedBy: 'mrn',
};

const blocked = evaluateApplicationDuplicates({
  hits: [existing],
  incoming: { memberFirstName: 'Andrew', memberLastName: 'Wang' },
  allowLinkAdminSeed: false,
});
assert(blocked.blocked, 'same MRN should block a second application');
assert(blocked.message.includes('second application is not allowed'), 'block message should say a second application is not allowed');

const linkable = evaluateApplicationDuplicates({
  hits: [existing],
  incoming: { memberFirstName: 'Andrew', memberLastName: 'Wang' },
  allowLinkAdminSeed: true,
});
assert(!linkable.blocked, 'authorized portal user may continue the existing staff-started application');
assert(linkable.linkableAdminSeedId === 'admin_app_1', 'linkable seed should be the existing admin application');

const differentName = evaluateApplicationDuplicates({
  hits: [existing],
  incoming: { memberFirstName: 'Other', memberLastName: 'Person' },
  allowLinkAdminSeed: false,
});
assert(differentName.blocked, 'same MRN should still block even if the typed name differs');

const editingSame = evaluateApplicationDuplicates({
  hits: [existing],
  incoming: { memberFirstName: 'Andrew', memberLastName: 'Wang' },
  excludeApplicationId: 'admin_app_1',
  allowLinkAdminSeed: false,
});
assert(!editingSame.blocked, 'editing the existing application should not count as a duplicate');
