import { strict as assert } from 'node:assert';
import { shouldSetRnVisitComplete } from './kaiser-rn-visit-complete-rules';

// Earlier steps (and blank) move to RN Visit Complete.
for (const status of ['', 'RN Visit Needed', 'RN/MSW Scheduled', 'T2038 received, doc collection', 'RN Visit Complete, Pending Signatures']) {
  assert.equal(shouldSetRnVisitComplete(status).set, true, `should set from "${status}"`);
}

// Already complete: leave alone.
assert.equal(shouldSetRnVisitComplete('RN Visit Complete').set, false);
assert.equal(shouldSetRnVisitComplete('rn visit complete').set, false);

// Further along or inactive: never moved backwards / revived.
for (const status of ['Tier Level Requested', 'Tier Level Received', 'RCFE Needed', 'Final- Member at RCFE', 'Non-active', 'On-Hold', 'Not interested', 'Case Closed']) {
  const decision = shouldSetRnVisitComplete(status);
  assert.equal(decision.set, false, `should not set from "${status}"`);
  assert.ok(decision.reason, 'skip has a reason');
}

// Unknown labels follow the explicit approval.
assert.equal(shouldSetRnVisitComplete('Some New Caspio Label').set, true);

console.log('kaiser-rn-visit-complete rules tests passed');
