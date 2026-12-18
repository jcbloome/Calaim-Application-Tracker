import { strict as assert } from 'node:assert';
import { mcpMemberAddressToNormalHousingFields, resolveMcpMemberAddress } from './mcp-member-address';

const run = () => {
  // Nothing on file: not complete, nothing to show, no default state.
  const empty = resolveMcpMemberAddress({});
  assert.equal(empty.isComplete, false);
  assert.equal(empty.hasAny, false);
  assert.equal(empty.state, '');
  assert.equal(empty.source, 'none');
  assert.equal(resolveMcpMemberAddress(null).isComplete, false);

  // MIF residential snapshot (Yong Kim style) resolves and defaults state to CA.
  const mif = resolveMcpMemberAddress({
    memberResidentialAddress: '917 Thornton #109A',
    memberResidentialCity: 'San Jose',
    memberResidentialZip: '95128',
  });
  assert.equal(mif.street, '917 Thornton #109A');
  assert.equal(mif.city, 'San Jose');
  assert.equal(mif.state, 'CA');
  assert.equal(mif.zip, '95128');
  assert.equal(mif.isComplete, true);
  assert.equal(mif.source, 'residential');
  assert.ok(mif.line.includes('San Jose'));

  // Staff-saved Normal_Housing wins over MIF / customary values.
  const saved = resolveMcpMemberAddress({
    normalHousingStreet: '1 Saved St',
    normalHousingCity: 'Oakland',
    normalHousingState: 'CA',
    normalHousingZip: '94601',
    memberCustomaryAddress: '2 Customary Ave',
    memberResidentialAddress: '3 Residential Rd',
  });
  assert.equal(saved.street, '1 Saved St');
  assert.equal(saved.source, 'normal_housing');

  // Missing ZIP means staff must still complete it before Kaiser push / eligibility.
  const partial = resolveMcpMemberAddress({ customaryAddress: '10 Main St', customaryCity: 'Fresno' });
  assert.equal(partial.isComplete, false);
  assert.equal(partial.hasAny, true);
  assert.equal(partial.source, 'customary');

  // ILS spreadsheet notes are the last fallback.
  const fromNotes = resolveMcpMemberAddress({
    adminNotes: [
      'ILS Spreadsheet Details',
      'Member Residential Address: 55 Notes Ln',
      'Member Residential City: Sacramento',
      'Member Residential Zip Code: 95814',
    ].join('\n'),
  });
  assert.equal(fromNotes.street, '55 Notes Ln');
  assert.equal(fromNotes.city, 'Sacramento');
  assert.equal(fromNotes.zip, '95814');
  assert.equal(fromNotes.isComplete, true);

  // Normal_Housing payload keeps CA default when only a street is known.
  assert.deepEqual(
    mcpMemberAddressToNormalHousingFields({ ...empty, street: '9 Only St' }),
    {
      normalHousingName: '',
      normalHousingStreet: '9 Only St',
      normalHousingCity: '',
      normalHousingState: 'CA',
      normalHousingZip: '',
    }
  );
};

run();
console.log('mcp-member-address tests passed');
