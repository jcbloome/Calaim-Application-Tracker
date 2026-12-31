import {
  applicationSourceFromPath,
  splitStandaloneMemberName,
  standaloneApplicationKey,
  userIdFromApplicationPath,
} from './standalone-upload';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

const split = splitStandaloneMemberName('Andrew Wang');
assert(split.firstName === 'Andrew', 'first name should be the given name');
assert(split.lastName === 'Wang', 'last name should be the family name');

const oneName = splitStandaloneMemberName('Madonna');
assert(oneName.firstName === 'Madonna' && oneName.lastName === '', 'single token stays as first name');

assert(
  userIdFromApplicationPath('users/YrhKgZT5BMOSWXLVQynnJTBvrdp1/applications/tZFbrS8O9gIp8rR6RBSq') ===
    'YrhKgZT5BMOSWXLVQynnJTBvrdp1',
  'user application path should yield the owner uid'
);
assert(userIdFromApplicationPath('applications/admin_app_1796770417479_1ogjme') === null, 'admin path has no user id');
assert(applicationSourceFromPath('applications/admin_app_1') === 'admin', 'root applications are admin copies');
assert(
  applicationSourceFromPath('users/abc/applications/xyz') === 'user',
  'user subcollection copies are user applications'
);
assert(
  standaloneApplicationKey({ source: 'user', userId: 'abc', applicationId: 'xyz' }) === 'user:abc:xyz',
  'candidate key should include source, user, and application id'
);
