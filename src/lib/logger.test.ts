import { strict as assert } from 'node:assert';
import { maskEmail, maskId, maskName, maskPhone, redact } from './logger';

const run = () => {
  assert.equal(maskEmail('jane.doe@example.com'), 'j***@example.com');
  assert.equal(maskEmail(''), '');
  assert.equal(maskEmail('not-an-email'), '***');

  assert.equal(maskPhone('(310) 555-1234'), '***-***-1234');
  assert.equal(maskId('91234567A'), '***567A');
  assert.equal(maskId('12'), '****');

  assert.equal(maskName('Jane Q Doe'), 'J. D.');
  assert.equal(maskName('jane', 'doe'), 'J. D.');
  assert.equal(maskName(''), '');

  const record = {
    applicationId: 'app_123',
    status: 'In Progress',
    memberFirstName: 'Jane',
    memberLastName: 'Doe',
    memberMrn: '000123456',
    memberMediCalNum: '91234567A',
    memberDob: '1950-01-02',
    Normal_Housing_Address: '1 Main St',
    Current_Address_Zip: '90001',
    referrerEmail: 'case.worker@plan.org',
    referrerPhone: '3105551234',
    password: 'hunter2',
    hasMrn: true,
    Note_Content: 'Member reports new diagnosis',
    Member_Name: 'Doe, Jane',
    nested: { contacts: [{ name: 'John Smith', email: 'john@x.com' }] },
  };
  const masked = redact(record) as Record<string, any>;

  assert.equal(masked.applicationId, 'app_123');
  assert.equal(masked.status, 'In Progress');
  assert.equal(masked.memberFirstName, 'J.');
  assert.equal(masked.memberLastName, 'D.');
  assert.equal(masked.memberMrn, '***3456');
  assert.equal(masked.memberMediCalNum, '***567A');
  assert.equal(masked.memberDob, '[redacted]');
  assert.equal(masked.Normal_Housing_Address, '[redacted]');
  assert.equal(masked.Current_Address_Zip, '[redacted]');
  assert.equal(masked.referrerEmail, 'c***@plan.org');
  assert.equal(masked.referrerPhone, '***-***-1234');
  assert.equal(masked.password, '[redacted]');
  assert.equal(masked.hasMrn, true);
  assert.equal(masked.Note_Content, '[redacted]');
  assert.equal(masked.Member_Name, 'D. J.');
  assert.deepEqual(masked.nested.contacts[0], { name: 'J. S.', email: 'j***@x.com' });

  // Input is not mutated.
  assert.equal(record.memberFirstName, 'Jane');

  assert.equal(redact('plain string'), 'plain string');
  assert.equal(redact(42), 42);
  const err = redact(new Error('boom')) as { message: string };
  assert.equal(err.message, 'boom');

  console.log('logger redaction tests passed');
};

run();
