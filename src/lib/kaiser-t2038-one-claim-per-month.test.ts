/**
 * Kaiser T2038 DOS spacing: ≥30 days after last claimed DOS + one claim per calendar month,
 * with Auth_End short-gap exception for an extra open month.
 * Run: npx tsx src/lib/kaiser-t2038-one-claim-per-month.test.ts
 */
import assert from 'node:assert/strict';
import {
  evaluateAuthEndShortGapException,
  findDuplicateClaimMonths,
  isBlankStatusQueueDos,
  isMonthOpenForNewClaim,
  isSoleBlankClaimInMonth,
  normalizeUnsubmittedClaimCounts,
  type SubmittedClaimRow,
} from './kaiser-t2038-claim-audit';
import {
  dateOfServiceForClaimMonth,
  validateConnectionsClaimDateOfService,
} from './kaiser-t2038-connections-claim-submit';

const today = new Date(2026, 11, 17); // Dec 17, 2026

function claim(
  partial: Partial<SubmittedClaimRow> & {
    dateOfService: string;
    dateOfServiceIso: string;
    monthKey: string;
    submitted?: boolean;
  }
): SubmittedClaimRow {
  return {
    clientId2: '9039',
    clientFirst: 'Ismael',
    clientLast: 'Andrade',
    raw: {
      PK_ID: partial.raw?.PK_ID || '1',
      Claim_Status: partial.submitted === false ? '' : 'Claim Submitted',
    },
    ...partial,
    submitted: partial.submitted,
  };
}

const novSubmitted = claim({
  dateOfService: '11/14/2026',
  dateOfServiceIso: '2026-11-14',
  monthKey: '2026-11',
  submitted: true,
  raw: { PK_ID: '2', Claim_Status: 'Claim Submitted' },
});
const decBlank = claim({
  dateOfService: '12/03/2026',
  dateOfServiceIso: '2026-12-03',
  monthKey: '2026-12',
  submitted: false,
  raw: { PK_ID: '3', Claim_Status: '' },
});

// Dec 3 is only 19 days after Nov 14 — blocked without Auth_End exception.
assert.equal(isBlankStatusQueueDos('12/03/2026', today, new Date(2026, 10, 14)), false);
// Same gap allowed when Auth_End still covers Dec and month is open.
assert.equal(
  isBlankStatusQueueDos('12/03/2026', today, new Date(2026, 10, 14), '12/03/2026', ['2026-11']),
  true
);
const andradeFlag = evaluateAuthEndShortGapException({
  dateOfService: '12/03/2026',
  lastClaimedDos: '11/14/2026',
  authEnd: '12/03/2026',
  occupiedMonthKeys: ['2026-11'],
});
assert.ok(andradeFlag);
assert.equal(andradeFlag!.daysAfterLast, 19);
assert.equal(andradeFlag!.monthKey, '2026-12');

// Same month as last claimed → no short-gap exception.
assert.equal(
  evaluateAuthEndShortGapException({
    dateOfService: '11/20/2026',
    lastClaimedDos: '11/14/2026',
    authEnd: '12/03/2026',
  }),
  null
);

// Dec 14 is exactly 30 days after Nov 14 — allowed without exception.
assert.equal(isBlankStatusQueueDos('12/14/2026', today, new Date(2026, 10, 14)), true);
assert.equal(isBlankStatusQueueDos('2026-12-03', today), true);
assert.equal(isBlankStatusQueueDos('12/18/2026', today), false);

assert.equal(isSoleBlankClaimInMonth(decBlank, [decBlank]), true);
assert.equal(isMonthOpenForNewClaim('2026-12', [novSubmitted]), true);

const tooSoon = validateConnectionsClaimDateOfService({
  dateOfService: '12/03/2026',
  lastDateOfService: '11/14/2026',
  today,
});
assert.ok(tooSoon.blockers.some((msg) => /≥30 days after last claimed/i.test(msg)));
assert.equal(tooSoon.shortGapAuthEndException, null);

// Same-day submission is allowed when the new DOS is already ≥30 days after the last claimed DOS.
// Do not also wait until "today" is 30 days after the previous claim was pushed.
const sameDayOk = validateConnectionsClaimDateOfService({
  dateOfService: '12/14/2026',
  lastDateOfService: '11/14/2026',
  today: new Date(2026, 11, 14),
});
assert.equal(sameDayOk.blockers.length, 0);
assert.equal(
  sameDayOk.blockers.some((msg) => /since last claimed/i.test(msg)),
  false
);

const authEndOk = validateConnectionsClaimDateOfService({
  dateOfService: '12/03/2026',
  lastDateOfService: '11/14/2026',
  authEnd: '12/03/2026',
  occupiedMonthKeys: ['2026-11'],
  today,
});
assert.equal(authEndOk.blockers.length, 0);
assert.ok(authEndOk.shortGapAuthEndException);
assert.match(authEndOk.shortGapAuthEndException!.summary, /Auth-end short gap/i);

const occupiedBlockers = validateConnectionsClaimDateOfService({
  dateOfService: '12/14/2026',
  lastDateOfService: '11/14/2026',
  occupiedMonthKeys: ['2026-12'],
  today,
});
assert.ok(occupiedBlockers.blockers.some((msg) => /one claim per calendar month/i.test(msg)));

const openMonth = dateOfServiceForClaimMonth(
  '2026-12',
  '01/05/2026',
  '12/03/2026',
  '11/14/2026',
  new Set(['2026-11']),
  30
);
assert.equal(openMonth.adjustedForLastDos, false);
assert.ok(openMonth.shortGapAuthEndException);
assert.equal(openMonth.blockers.length, 0);
assert.ok(openMonth.date);
assert.equal(
  `${openMonth.date!.getFullYear()}-${String(openMonth.date!.getMonth() + 1).padStart(2, '0')}-${String(openMonth.date!.getDate()).padStart(2, '0')}`,
  '2026-12-01'
);

const shiftedMonth = dateOfServiceForClaimMonth(
  '2026-12',
  '01/05/2026',
  '12/31/2026',
  '11/14/2026',
  new Set(['2026-11']),
  30
);
assert.equal(shiftedMonth.adjustedForLastDos, true);
assert.equal(shiftedMonth.shortGapAuthEndException, null);
assert.equal(
  `${shiftedMonth.date!.getFullYear()}-${String(shiftedMonth.date!.getMonth() + 1).padStart(2, '0')}-${String(shiftedMonth.date!.getDate()).padStart(2, '0')}`,
  '2026-12-14'
);

const blockedMonth = dateOfServiceForClaimMonth(
  '2026-11',
  '01/05/2026',
  '12/03/2026',
  null,
  new Set(['2026-11'])
);
assert.ok(blockedMonth.blockers.some((msg) => /one claim per calendar month/i.test(msg)));

const octPaid = claim({
  dateOfService: '10/13/2026',
  dateOfServiceIso: '2026-10-13',
  monthKey: '2026-10',
  submitted: true,
  raw: { PK_ID: '5', Claim_Status: 'Payment Received', Claim_Date: '2026-11-04' },
});
const novSubmittedSameClaimDate = claim({
  dateOfService: '11/14/2026',
  dateOfServiceIso: '2026-11-14',
  monthKey: '2026-11',
  submitted: true,
  raw: { PK_ID: '6', Claim_Status: 'Claim Submitted', Claim_Date: '2026-11-04' },
});
assert.equal(findDuplicateClaimMonths([octPaid, novSubmittedSameClaimDate]).length, 0);

// Andrade blank Dec 3 after Nov 14 is included when Auth_End covers Dec.
const andradeNormalized = normalizeUnsubmittedClaimCounts(
  {
    id: '9039',
    clientId2: '9039',
    name: 'Andrade, Ismael',
    authorizationEnd: '12/03/2026',
    authorizationEndIso: '20261203',
    submittedClaims: [novSubmitted, decBlank],
    unsubmittedClaimCount: 0,
    unsubmittedClaimDates: [],
    months: [],
  } as any,
  today
);
assert.equal(andradeNormalized.unsubmittedClaimCount, 1);
assert.deepEqual(andradeNormalized.unsubmittedClaimDates, ['12/03/2026']);

// Without Auth_End, same blank stays excluded.
const noAuthEnd = normalizeUnsubmittedClaimCounts(
  {
    id: '9039',
    clientId2: '9039',
    name: 'Andrade, Ismael',
    submittedClaims: [novSubmitted, decBlank],
    unsubmittedClaimCount: 1,
    unsubmittedClaimDates: ['12/03/2026'],
    months: [],
  } as any,
  today
);
assert.equal(noAuthEnd.unsubmittedClaimCount, 0);

console.log('kaiser T2038 30-day DOS + auth-end short gap helpers ok');
