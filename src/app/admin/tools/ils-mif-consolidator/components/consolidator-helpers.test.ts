import { strict as assert } from 'node:assert';
import type { IlsMifMasterRow } from '@/lib/ils-mif-parse';
import {
  collectPossibleDeclinedDocIds,
  declinedDocIdForRow,
  enrichMasterRowsWithMifDates,
  isCaspioTokenError,
  isFirebaseCredentialError,
  isServiceDeliveryEligibleRow,
  sanitizeIlsMifDocId,
  stubMasterRowFromDeclinedIdentity,
} from './consolidator-helpers';

const row = (patch: Partial<IlsMifMasterRow> = {}): IlsMifMasterRow =>
  ({ ...stubMasterRowFromDeclinedIdentity({ memberFirstName: 'Jane', memberLastName: 'Doe', rowId: 'r1' }), ...patch }) as IlsMifMasterRow;

const run = () => {
  // Firestore doc ids may not contain / # ? [ ] and are capped at 700 chars.
  assert.equal(sanitizeIlsMifDocId('a/b#c?d[e]f'), 'a_b_c_d_e_f');
  assert.equal(sanitizeIlsMifDocId('x'.repeat(900)).length, 700);
  assert.equal(sanitizeIlsMifDocId(''), '');

  // Every spelling of a declined member's id is collected once (raw + sanitized + dedupe key).
  const ids = collectPossibleDeclinedDocIds({ id: 'raw/id', dedupeKey: 'mrn:123', memberMrn: '123' });
  assert.ok(ids.includes('raw/id'));
  assert.ok(ids.includes('raw_id'));
  assert.ok(ids.includes('mrn:123'));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(collectPossibleDeclinedDocIds({}).filter((id) => id === ''), []);

  // Doc id for a row is the sanitized dedupe key, falling back to the row id.
  assert.equal(typeof declinedDocIdForRow(row({ memberMrn: '555', memberLastName: 'Doe' })), 'string');
  assert.equal(declinedDocIdForRow(row({ memberMrn: '555' })), declinedDocIdForRow(row({ memberMrn: '555', rowId: 'other' })));

  // Service Delivery excludes batch duplicates and incomplete rows only.
  assert.equal(isServiceDeliveryEligibleRow(row({ mergeStatus: 'unique' })), true);
  assert.equal(isServiceDeliveryEligibleRow(row({ mergeStatus: 'duplicate_in_batch' })), false);
  assert.equal(isServiceDeliveryEligibleRow(row({ mergeStatus: 'incomplete' })), false);

  // Error classifiers drive the friendly Caspio / Firebase credential messages.
  assert.equal(isCaspioTokenError(new Error('Failed to get Caspio token (401)')), true);
  assert.equal(isCaspioTokenError('invalid_client'), true);
  assert.equal(isCaspioTokenError(new Error('network down')), false);
  assert.equal(isFirebaseCredentialError(new Error('Could not load the default credentials')), true);
  assert.equal(isFirebaseCredentialError(new Error('The default Firebase app does not exist')), true);
  assert.equal(isFirebaseCredentialError(null), false);

  // Resend stub rows are trimmed, id-stable when given one, and never marked as Caspio matches.
  const stub = stubMasterRowFromDeclinedIdentity({ memberFirstName: ' Ann ', memberLastName: ' Lee ', memberMrn: ' 9 ', rowId: 'keep' });
  assert.equal(stub.rowId, 'keep');
  assert.equal(stub.memberFirstName, 'Ann');
  assert.equal(stub.memberMrn, '9');
  assert.equal(stub.caspioExists, false);
  assert.equal(stub.sourceFileName, 'resend');
  assert.match(stubMasterRowFromDeclinedIdentity({ memberMrn: '77' }).rowId, /^resend_77_\d+$/);

  // Rows with no MIF date inherit it from the upload-history hint for the same file name.
  const enriched = enrichMasterRowsWithMifDates(
    [row({ sourceFileName: 'Upload One.xlsx', mifDateKey: '', mifDateLabel: '' })],
    [{ fileName: 'upload one.XLSX', mifDateKey: '2026-03-02', mifDateLabel: '3/2/2026' }]
  );
  assert.equal(enriched.length, 1);
  assert.equal(enriched[0].mifDateKey, '2026-03-02');
  assert.equal(enriched[0].mifDateLabel, '03/02/2026');
  // No hint for the file: the row is returned without inventing a date.
  const unhinted = enrichMasterRowsWithMifDates([row({ sourceFileName: 'Other.xlsx', mifDateKey: '', mifDateLabel: '' })], []);
  assert.equal(unhinted[0].mifDateKey || '', '');

  console.log('ils-mif consolidator helpers tests passed');
};

run();
