import { strict as assert } from 'node:assert';
import {
  buildT2038AuthDigitCheckRows,
  classifyCaspioVsMifAuth,
  digitsOnlyAuth,
  isAuthDigitSubsequence,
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
};

run();
console.log('kaiser-t2038-auth-digit-check tests passed');
