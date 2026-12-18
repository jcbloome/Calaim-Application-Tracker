import { strict as assert } from 'node:assert';
import type { NextRequest } from 'next/server';
import { internalServiceAuthHeaders, isInternalServiceRequest } from './admin-api-auth';

const requestWith = (authorization?: string) =>
  ({ headers: new Headers(authorization ? { authorization } : {}) }) as unknown as NextRequest;

const run = () => {
  const original = process.env.CRON_SECRET;
  try {
    delete process.env.CRON_SECRET;
    assert.equal(isInternalServiceRequest(requestWith('Bearer anything')), false);
    assert.equal(isInternalServiceRequest(requestWith('Bearer ')), false);
    assert.deepEqual(internalServiceAuthHeaders(), {});

    process.env.CRON_SECRET = 's3cret-value';
    assert.equal(isInternalServiceRequest(requestWith('Bearer s3cret-value')), true);
    assert.equal(isInternalServiceRequest(requestWith('bearer s3cret-value')), true);
    assert.equal(isInternalServiceRequest(requestWith('Bearer s3cret-valuX')), false);
    assert.equal(isInternalServiceRequest(requestWith('Bearer s3cret')), false);
    assert.equal(isInternalServiceRequest(requestWith()), false);
    assert.deepEqual(internalServiceAuthHeaders(), { Authorization: 'Bearer s3cret-value' });
    assert.equal(isInternalServiceRequest(requestWith(internalServiceAuthHeaders().Authorization)), true);
  } finally {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  }
  console.log('admin-api-auth internal service tests passed');
};

run();
