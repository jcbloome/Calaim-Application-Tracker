import { strict as assert } from 'node:assert';
import {
  buildT2038AuthDigitCheckRows,
  caspioAuthUpdateFromMif,
  caspioHousingUpdateFromMif,
  classifyCaspioVsMifAuth,
  compareHousingAddresses,
  digitsOnlyAuth,
  extractMifResidentialHousing,
  housingAddressesMatch,
  isAuthDigitSubsequence,
  normalizeStreetForCompare,
  normalizeUsStateCode,
  normalizeZipForCompare,
} from './kaiser-t2038-auth-digit-check';

const run = () => {
  assert.equal(digitsOnlyAuth(' 12-34 56 '), '123456');
  assert.equal(isAuthDigitSubsequence('1234', '912345'), true);
  assert.equal(isAuthDigitSubsequence('12345', '12345'), false);

  const dropped = classifyCaspioVsMifAuth('2233445566778', '12233445566778');
  assert.equal(dropped.missingDigits, true);
  assert.equal(dropped.exact, false);

  const exact = classifyCaspioVsMifAuth('1223344556677', '1223344556677');
  assert.equal(exact.exact, true);
  assert.equal(exact.missingDigits, false);

  assert.equal(normalizeStreetForCompare('123 Main Street.'), '123 main st');
  assert.equal(normalizeUsStateCode('california'), 'CA');
  assert.equal(normalizeZipForCompare('92262-5353'), '92262');

  const mifHousing = extractMifResidentialHousing({
    memberResidentialAddress: '123 Main Street',
    memberResidentialCity: 'Beaumont',
    memberResidentialZip: '92223',
  });
  assert.equal(mifHousing.state, 'CA');
  const matched = compareHousingAddresses(
    { street: '123 Main St', city: 'BEAUMONT', state: 'California', zip: '92223-1111' },
    mifHousing
  );
  assert.equal(matched.issue, 'ok');
  const mismatched = compareHousingAddresses(
    { street: '9 Other Ave', city: 'Beaumont', state: 'CA', zip: '92223' },
    mifHousing
  );
  assert.equal(mismatched.issue, 'mismatch');
  assert.equal(mismatched.diffs[0]?.field, 'street');

  const rows = buildT2038AuthDigitCheckRows({
    caspioMembers: [
      {
        clientId2: '100',
        memberFirstName: 'Ann',
        memberLastName: 'Able',
        mrn: '000011112222',
        cin: 'CIN100',
        dob: '01/02/1950',
        calaimStatus: 'Authorized',
        kaiserStatus: 'Authorized',
        authorizationNumber: '22334455667',
        authorizationStart: '03/20/2026',
        authorizationEnd: '03/19/2027',
        nextAuthNumber: '',
        normalHousingStreet: '9 Other Ave',
        normalHousingCity: 'Beaumont',
        normalHousingState: 'CA',
        normalHousingZip: '92223',
        rcfeName: 'Sunrise Care Home',
        rcfeStreet: '9 Other Avenue',
        rcfeCity: 'Beaumont',
        rcfeState: 'CA',
        rcfeZip: '92223',
      },
    ],
    mifRows: [
      {
        source: 'upload',
        sourceFileName: 'ILS_CS_MIF_20260321.xlsx',
        mifDateKey: '20260321',
        runId: '',
        clientId2: '100',
        memberFirstName: 'Ann',
        memberLastName: 'Able',
        memberMrn: '000011112222',
        memberMediCalNum: 'CIN100',
        memberDob: '01/02/1950',
        authorizationNumberT2038: '12233445566778',
        authorizationStartT2038: '03/20/2026',
        authorizationEndT2038: '03/19/2027',
        memberResidentialAddress: '123 Main Street',
        memberResidentialCity: 'Beaumont',
        memberResidentialZip: '92223',
      },
      {
        source: 'run',
        sourceFileName: 'ILS_CS_MIF_20260101.xlsx',
        mifDateKey: '20260101',
        runId: 'run_1',
        clientId2: '',
        memberFirstName: 'Ann',
        memberLastName: 'Able',
        memberMrn: '11112222',
        memberMediCalNum: '',
        memberDob: '01/02/1950',
        authorizationNumberT2038: '9988776655443',
        authorizationStartT2038: '01/01/2026',
        authorizationEndT2038: '03/19/2026',
      },
    ],
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].issue, 'missing_digits');
  assert.equal(rows[0].mifAppearanceCount, 2);
  assert.equal(rows[0].expectedMifDigitCount, 14);
  assert.equal(rows[0].canUpdateAuthFromMif, true);
  assert.deepEqual(caspioAuthUpdateFromMif(rows[0]), { Authorization_Number_T2038: '12233445566778' });
  assert.equal(rows[0].addressIssue, 'mismatch');
  assert.equal(rows[0].hasRcfeName, true);
  assert.equal(rows[0].caspioAddressIsRcfeAddress, true);
  assert.equal(rows[0].mifAddressIsRcfeAddress, false);
  assert.equal(
    housingAddressesMatch(
      { street: '9 Other Ave', city: 'Beaumont', state: 'CA', zip: '92223' },
      { street: '9 Other Avenue', city: 'Beaumont', state: 'California', zip: '92223-1111' }
    ),
    true
  );
  assert.equal(rows[0].canUpdateAddressFromMif, true);
  assert.deepEqual(caspioHousingUpdateFromMif(rows[0]), {
    Normal_Housing_Street: '123 Main Street',
    Normal_Housing_City: 'Beaumont',
    Normal_Housing_State: 'CA',
    Normal_Housing_Zip: '92223',
  });
};

run();
console.log('kaiser-t2038-auth-digit-check tests passed');
