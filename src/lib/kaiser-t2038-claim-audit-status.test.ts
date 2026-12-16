import { strict as assert } from 'node:assert';
import {
  isClaimAuditActiveCalaimStatus,
  isClaimAuditAuthorizationEndedStatus,
  isClaimAuditSubmitCalaimStatus,
} from './kaiser-t2038-claim-audit';

const run = () => {
  assert.equal(isClaimAuditActiveCalaimStatus('Authorized'), true);
  assert.equal(isClaimAuditActiveCalaimStatus('H2022'), true);
  assert.equal(isClaimAuditActiveCalaimStatus('Authorization Ended'), false);

  assert.equal(isClaimAuditAuthorizationEndedStatus('Authorization Ended'), true);
  assert.equal(isClaimAuditAuthorizationEndedStatus('Authorization_Ended'), true);
  assert.equal(isClaimAuditAuthorizationEndedStatus('Authorized'), false);

  assert.equal(isClaimAuditSubmitCalaimStatus('Authorized'), true);
  assert.equal(isClaimAuditSubmitCalaimStatus('H2022'), true);
  assert.equal(isClaimAuditSubmitCalaimStatus('Authorization Ended'), true);
  assert.equal(isClaimAuditSubmitCalaimStatus('Member Died'), false);
  assert.equal(isClaimAuditSubmitCalaimStatus('Not Interested'), false);
};

run();
console.log('kaiser-t2038-claim-audit status tests passed');
