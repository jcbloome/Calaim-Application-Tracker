import { strict as assert } from 'node:assert';
import {
  applyStep3CaspioEnrichment,
  parseIsaControlNumber,
  sanitizeKaiserSdsEdiClaims,
  toKaiserSdsEdiFileLogEntry,
} from './kaiser-sds-edi-file-log';

const edi =
  'ISA*00*          *00*          *ZZ*872746305      *ZZ*SDS            *261216*1617*^*00501*797455860*0*P*:~GS*HC*872746305*SDS*20261216*1617*1*X*005010X222A1~';

assert.equal(parseIsaControlNumber(edi), '797455860');
assert.equal(parseIsaControlNumber('not-edi'), '');

const claims = sanitizeKaiserSdsEdiClaims([
  {
    clientId2: ' 11591 ',
    memberName: 'Sample, Member',
    dateOfService: '12/01/2026',
    caspioClaimPkId: '24249',
    monthKey: '2026-12',
    patientControlNumber: 'T2038-11591-20261201',
  },
]);
assert.equal(claims[0]?.clientId2, '11591');
assert.equal(claims[0]?.patientControlNumber, 'T2038-11591-20261201');

const listed = toKaiserSdsEdiFileLogEntry('abc', {
  source: 'claim_audit',
  action: 'edi_unsubmitted',
  fileName: 'kaiser-t2038-sds-unsubmitted-2026-12-16.edi',
  createdAtIso: '2026-12-16T21:17:57.000Z',
  createdByName: 'Jason',
  claimCount: 1,
  edi,
  claims,
});
assert.equal(listed.hasEdi, true);
assert.equal(listed.isaControl, '797455860');
assert.equal(listed.edi, undefined);
assert.equal(listed.step3CompletedAt, '');

const step3Done = toKaiserSdsEdiFileLogEntry('done', {
  ...listed,
  step3CompletedAt: '2026-12-17T21:00:00.000Z',
  step3CompletedByName: 'Jason Bloome',
});
assert.equal(step3Done.step3CompletedAt, '2026-12-17T21:00:00.000Z');
assert.equal(step3Done.step3CompletedByName, 'Jason Bloome');

const inferred = applyStep3CaspioEnrichment(listed, new Set(['24249']));
assert.equal(inferred.step3Complete, true);
assert.equal(inferred.step3AlreadyMarkedCount, 1);
assert.equal(inferred.step3PkCount, 1);
const notDone = applyStep3CaspioEnrichment(listed, new Set());
assert.equal(notDone.step3Complete, false);

const downloaded = toKaiserSdsEdiFileLogEntry(
  'abc',
  { edi, fileName: 'batch.edi', source: 'sds_claims' },
  { includeEdi: true }
);
assert.equal(downloaded.edi, edi);

const older = toKaiserSdsEdiFileLogEntry('old', {
  kind: '837p_download',
  fileName: 'legacy.edi',
  memberCount: 2,
  clientIds: ['T2038-11591-20261201', 'T2038-8487-20261210'],
  createdAtIso: '2026-12-15T20:00:00.000Z',
});
assert.equal(older.source, 'sds_claims');
assert.equal(older.hasEdi, false);
assert.equal(older.claimCount, 2);
assert.equal(older.claims.length, 2);
assert.equal(older.claims[0]?.patientControlNumber, 'T2038-11591-20261201');

console.log('kaiser SDS EDI file log helpers ok');
