import { strict as assert } from 'node:assert';
import {
  buildKaiserReferralFamilyNotice,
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

const notice = buildKaiserReferralFamilyNotice({ memberName: 'Jean Barron', memberMrn: '000003920167' });
assert.match(notice.subject, /Jean Barron/);
assert.match(notice.text, /Connections Care Home Consultants requested a CalAIM Assisted Living Facility Transitions authorization from Kaiser/);
assert.match(notice.text, /We'll notify you when the member is authorized and send instructions for next steps/);
assert.match(notice.html, /Jean Barron \(MRN 000003920167\)/);

console.log('kaiser-referral-family-notice tests passed');
