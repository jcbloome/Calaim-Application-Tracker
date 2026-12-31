import {
  isApplicationScopedPortalActivity,
  isMemberPortalVisitAction,
  memberPortalVisitSessionKey,
  shouldRecordMemberPortalVisit,
} from './member-portal-activity';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

assert(isMemberPortalVisitAction('application_open'), 'visit action should match');
assert(!isMemberPortalVisitAction('login'), 'general login is not an application visit');

assert(
  isApplicationScopedPortalActivity(
    { applicationId: 'admin_app_1', action: 'application_open' },
    'admin_app_1'
  ),
  'visit for this application should match'
);
assert(
  !isApplicationScopedPortalActivity(
    { applicationId: 'admin_app_2', action: 'application_open' },
    'admin_app_1'
  ),
  'visit for another member should not match'
);
assert(
  !isApplicationScopedPortalActivity({ action: 'login' }, 'admin_app_1'),
  'unscoped login should not match this application'
);

assert(shouldRecordMemberPortalVisit(0, 1_000), 'first visit should record');
assert(
  !shouldRecordMemberPortalVisit(1_000, 1_000 + 5 * 60 * 1000),
  'reopen within 20 minutes should not create another visit'
);
assert(
  shouldRecordMemberPortalVisit(1_000, 1_000 + 20 * 60 * 1000),
  'reopen after 20 minutes should record a later visit'
);

assert(
  memberPortalVisitSessionKey('admin_app_1') === 'member-portal-visit:admin_app_1',
  'session key should include the application id'
);
