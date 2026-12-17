/**
 * One claim per calendar month (replaces 30-day DOS gap).
 * Run: npx tsx src/lib/kaiser-t2038-one-claim-per-month.test.ts
 */
import assert from 'node:assert/strict';
import {
  findDuplicateClaimMonths,
  isBlankStatusQueueDos,
  isMonthOpenForNewClaim,
  isSoleBlankClaimInMonth,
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

// Blank Dec after Nov submitted → allowed by DOS window (no 30-day gap).
assert.equal(isBlankStatusQueueDos('12/03/2026', today, new Date(2026, 10, 14)), true);
assert.equal(isBlankStatusQueueDos('2026-12-03', today), true);

// Future DOS still blocked.
assert.equal(isBlankStatusQueueDos('12/18/2026', today), false);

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
assert.equal(isSoleBlankClaimInMonth(decBlank, [decBlank]), true);
assert.equal(isSoleBlankClaimInMonth(decBlank, [novSubmitted, decBlank]), false);
assert.equal(isMonthOpenForNewClaim('2026-12', [novSubmitted]), true);
assert.equal(isMonthOpenForNewClaim('2026-11', [novSubmitted]), false);

// Two claims same month → duplicate error; blank not sole.
const decPaid = claim({
  dateOfService: '12/01/2026',
  dateOfServiceIso: '2026-12-01',
  monthKey: '2026-12',
  submitted: true,
  raw: { PK_ID: '4', Claim_Status: 'Payment Received' },
});
const duplicates = findDuplicateClaimMonths([decPaid, decBlank]);
assert.equal(duplicates.length, 1);
assert.equal(duplicates[0].monthKey, '2026-12');
assert.equal(duplicates[0].count, 2);
assert.equal(isSoleBlankClaimInMonth(decBlank, [decPaid, decBlank]), false);

// Push validation: occupied month blocked; open month ok (not future).
const occupiedBlockers = validateConnectionsClaimDateOfService({
  dateOfService: '12/01/2026',
  occupiedMonthKeys: ['2026-12'],
  today,
});
assert.ok(occupiedBlockers.some((msg) => /one claim per calendar month/i.test(msg)));

const openMonth = dateOfServiceForClaimMonth(
  '2026-12',
  '01/05/2026',
  '12/03/2026',
  '11/14/2026',
  new Set(['2026-11'])
);
assert.equal(openMonth.blockers.length, 0);
assert.ok(openMonth.date);

const blockedMonth = dateOfServiceForClaimMonth(
  '2026-11',
  '01/05/2026',
  '12/03/2026',
  null,
  new Set(['2026-11'])
);
assert.ok(blockedMonth.blockers.some((msg) => /one claim per calendar month/i.test(msg)));

console.log('kaiser T2038 one claim per month helpers ok');
