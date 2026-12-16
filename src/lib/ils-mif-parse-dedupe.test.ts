import { strict as assert } from 'node:assert';
import {
  dedupeIlsMifMasterRows,
  filterIlsMifNonDuplicateRows,
  type IlsMifMasterRow,
} from './ils-mif-parse';

const baseRow = (overrides: Partial<IlsMifMasterRow>): IlsMifMasterRow => ({
  rowId: 'row',
  sourceFileName: 'ILS_CS_MIF_20260727.xlsx',
  memberFirstName: 'Robert',
  memberLastName: 'Edwards',
  memberMrn: '000009005291',
  memberMediCalNum: '93298544C',
  memberSex: '',
  clientId2: '',
  memberAddress: '',
  memberCity: '',
  memberZip: '',
  memberState: '',
  memberCounty: 'Los Angeles',
  memberDob: '',
  memberPhone: '',
  memberEmail: '',
  contactPhone: '',
  contactEmail: '',
  referringOrganization: '',
  emergencyContactName: '',
  emergencyContactRelationship: '',
  emergencyContactPhone: '',
  emergencyContactEmail: '',
  careManagerName: '',
  careManagerPhone: '',
  careManagerEmail: '',
  authorizationNumberT2038: '6379020250910',
  authorizationStartT2038: '09/19/2025',
  authorizationEndT2038: '07/31/2026',
  dateReceivedRequestForAuthorization: '',
  dateOfReferralAuthorizationDecision: '',
  extraAdminNotes: '',
  caspioExists: false,
  caspioMatchLabel: '',
  caspioMatchedClientId2: '',
  caspioMatchedBy: '',
  batchDuplicate: false,
  mergeStatus: 'unique',
  statusNote: '',
  ...overrides,
});

const run = () => {
  const staleDuplicate = baseRow({
    rowId: 'stale-padded',
    memberMrn: '000009005291',
    mergeStatus: 'duplicate_in_batch',
    batchDuplicate: true,
    caspioExists: false,
  });
  const realMember = baseRow({
    rowId: 'real-member',
    memberMrn: '9005291',
    caspioExists: true,
    caspioMatchedClientId2: '9016',
    caspioCalAIMStatus: 'Authorized',
    caspioKaiserStatus: 'T2038 received, doc collection',
    mergeStatus: 'already_in_caspio',
    mifOriginalColumns: { 'Member First Name': 'Robert', 'Member Last Name': 'Edwards' },
  });

  const unique = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows([staleDuplicate, realMember]));
  assert.equal(unique.length, 1);
  assert.equal(unique[0].memberLastName, 'Edwards');
  assert.equal(unique[0].memberFirstName, 'Robert');
  assert.equal(unique[0].caspioExists, true);
  assert.equal(unique[0].caspioMatchedClientId2, '9016');
  assert.equal(unique[0].mergeStatus, 'already_in_caspio');
  assert.equal(unique[0].batchDuplicate, false);

  const onlyStale = filterIlsMifNonDuplicateRows(dedupeIlsMifMasterRows([staleDuplicate]));
  assert.equal(onlyStale.length, 1);
  assert.notEqual(onlyStale[0].mergeStatus, 'duplicate_in_batch');

  const batch = dedupeIlsMifMasterRows([
    baseRow({ rowId: 'line-a', memberMrn: '9005291', caspioExists: true, caspioCalAIMStatus: 'Authorized' }),
    baseRow({ rowId: 'line-b', memberMrn: '000009005291', caspioExists: true, caspioCalAIMStatus: 'Authorized' }),
  ]);
  assert.equal(filterIlsMifNonDuplicateRows(batch).length, 1);
  assert.equal(batch.filter((row) => row.mergeStatus === 'duplicate_in_batch').length, 1);
};

run();
console.log('ils-mif-parse dedupe tests passed');
