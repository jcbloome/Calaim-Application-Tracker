import { strict as assert } from 'node:assert';
import {
  buildKaiserReferralFamilyNotice,
  kaiserReferralNoticeSkippedReason,
  looksLikeNoticeEmail,
  resolveKaiserReferralNoticeRecipients,
} from './kaiser-referral-family-notice';

assert.equal(looksLikeNoticeEmail('N/A'), false);
assert.equal(looksLikeNoticeEmail('ryan@placementhelpers.com'), true);

const both = resolveKaiserReferralNoticeRecipients({
  referrerEmail: 'ryan@placementhelpers.com',
  referrerFirstName: 'Ryan',
  referrerLastName: 'Colunga',
  bestContactEmail: 'tanya@example.com',
  bestContactFirstName: 'Tanya',
  bestContactLastName: 'Frye',
});
assert.deepEqual(both.recipients, ['ryan@placementhelpers.com', 'tanya@example.com']);
assert.equal(both.referrerName, 'Ryan Colunga');
assert.equal(both.primaryName, 'Tanya Frye');

const missingPrimary = resolveKaiserReferralNoticeRecipients({
  referrerEmail: 'ryan@placementhelpers.com',
  bestContactEmail: 'N/A',
});
assert.deepEqual(missingPrimary.recipients, ['ryan@placementhelpers.com']);

const sameMailbox = resolveKaiserReferralNoticeRecipients({
  referrerEmail: 'Ryan@PlacementHelpers.com',
  bestContactEmail: 'ryan@placementhelpers.com',
});
assert.deepEqual(sameMailbox.recipients, ['Ryan@PlacementHelpers.com']);

const noticeApp = {
  referrerEmail: 'ryan@placementhelpers.com',
  bestContactEmail: 'tanya@example.com',
};
const referrerOnly = resolveKaiserReferralNoticeRecipients(noticeApp, {
  notifyReferrer: true,
  notifyPrimaryContact: false,
});
assert.deepEqual(referrerOnly.recipients, ['ryan@placementhelpers.com']);

const primaryOnly = resolveKaiserReferralNoticeRecipients(noticeApp, {
  notifyReferrer: false,
  notifyPrimaryContact: true,
});
assert.deepEqual(primaryOnly.recipients, ['tanya@example.com']);

const neither = resolveKaiserReferralNoticeRecipients(noticeApp, {
  notifyReferrer: false,
  notifyPrimaryContact: false,
});
assert.deepEqual(neither.recipients, []);
assert.equal(
  kaiserReferralNoticeSkippedReason(neither, { notifyReferrer: false, notifyPrimaryContact: false }),
  'Referrer and primary contact were unchecked, so no notice was sent.'
);

const sharedMailboxPrimaryOnly = resolveKaiserReferralNoticeRecipients(
  {
    referrerEmail: 'Ryan@PlacementHelpers.com',
    bestContactEmail: 'ryan@placementhelpers.com',
  },
  { notifyReferrer: false, notifyPrimaryContact: true }
);
assert.deepEqual(sharedMailboxPrimaryOnly.recipients, ['ryan@placementhelpers.com']);

const notice = buildKaiserReferralFamilyNotice({ memberName: 'Jean Barron', memberMrn: '000003920167' });
assert.match(notice.subject, /Jean Barron/);
assert.match(notice.text, /Connections Care Home Consultants requested a CalAIM Assisted Living Facility Transitions authorization from Kaiser/);
assert.match(notice.text, /We'll notify you when the member is authorized and send instructions for next steps/);
assert.match(notice.html, /Jean Barron \(MRN 000003920167\)/);

console.log('kaiser-referral-family-notice tests passed');
