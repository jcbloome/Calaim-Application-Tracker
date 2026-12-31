import { kaiserReferralMemberApplicationHref } from './kaiser-referral-return';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

assert(
  kaiserReferralMemberApplicationHref({
    applicationId: 'admin_app_1',
    userId: 'uid-1',
    returnTo: '/admin/applications/admin_app_1?userId=uid-1',
  }) === '/admin/applications/admin_app_1?userId=uid-1#member-quick-actions',
  'application returnTo should land on Quick actions'
);

assert(
  kaiserReferralMemberApplicationHref({
    applicationId: 'admin_app_1',
    userId: 'uid-1',
  }) === '/admin/applications/admin_app_1?userId=uid-1#member-quick-actions',
  'application id should build the member application return URL'
);

assert(
  kaiserReferralMemberApplicationHref({
    returnTo: '/admin/kaiser-referral-generator',
  }) === '',
  'standalone generator should not invent a member application return'
);

assert(
  kaiserReferralMemberApplicationHref({
    applicationId: 'admin_app_1',
    userId: 'uid-1',
    returnTo: '/admin/kaiser-referral-generator',
  }) === '',
  'standalone generator with an application id should keep its own return path'
);

assert(
  kaiserReferralMemberApplicationHref({
    applicationId: 'admin_app_1',
    userId: 'uid-1',
    returnTo: '/admin/daily-tasks',
  }) === '',
  'daily-task reauth referrals should keep the daily-tasks return path'
);
