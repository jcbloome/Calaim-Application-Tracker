import { strict as assert } from 'node:assert';
import {
  formatKaiserT2038RequestedDate,
  isKaiserReferralSubmitted,
  kaiserT2038RequestedDateFromApplication,
  needsCaspioPushAfterKaiserReferralSend,
} from './kaiser-t2038-requested-date';

assert.equal(formatKaiserT2038RequestedDate('2026-12-29T03:30:00.000Z'), '12/28/2026');
assert.equal(isKaiserReferralSubmitted({}), false);
assert.equal(
  isKaiserReferralSubmitted({
    kaiserReferralSubmission: { submitted: true, submittedAtIso: '2026-12-28T20:00:00.000Z' },
  }),
  true
);
assert.equal(
  kaiserT2038RequestedDateFromApplication({
    kaiserReferralSubmission: { submittedAtIso: '2026-12-29T03:30:00.000Z' },
  }),
  '12/28/2026'
);

const sentNotPushed = {
  healthPlan: 'Kaiser Permanente',
  kaiserReferralFormGeneratedAt: '2026-12-28T20:00:00.000Z',
  kaiserReferralSubmission: { submitted: true, submittedAtIso: '2026-12-28T20:05:00.000Z' },
};
assert.equal(needsCaspioPushAfterKaiserReferralSend(sentNotPushed), true);
assert.equal(needsCaspioPushAfterKaiserReferralSend({ ...sentNotPushed, caspioSent: true }), false);
assert.equal(
  needsCaspioPushAfterKaiserReferralSend({ ...sentNotPushed, kaiserReferralSubmission: null }),
  false
);
assert.equal(
  needsCaspioPushAfterKaiserReferralSend({ ...sentNotPushed, kaiserReferralFormGeneratedAt: '' }),
  false
);
assert.equal(
  needsCaspioPushAfterKaiserReferralSend({ ...sentNotPushed, healthPlan: 'Health Net' }),
  false
);

console.log('kaiser-t2038-requested-date tests passed');
