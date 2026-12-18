import { strict as assert } from 'node:assert';
import {
  buildDistinctMemberFileDownloadName,
  buildMemberLabeledDownloadName,
  buildStandardFileName,
  getFileExtension,
  getMemberFileIdentityParts,
  sanitizeMemberFileName,
} from './member-file-names';

const member = { memberFirstName: 'Yong', memberLastName: 'Kim', memberMrn: '000123456' };

const run = () => {
  assert.equal(getFileExtension('scan.PDF'), '.pdf');
  assert.equal(getFileExtension('.hidden'), '');
  assert.equal(getFileExtension('noext'), '');

  assert.deepEqual(getMemberFileIdentityParts({}), {
    lastName: 'UnknownLast',
    firstName: 'UnknownFirst',
    mrn: 'UnknownMRN',
    memberName: 'UnknownLast, UnknownFirst',
  });
  assert.equal(sanitizeMemberFileName('a:b/c?.pdf'), 'a_b_c_.pdf');
  assert.equal(sanitizeMemberFileName('   ', 'fallback'), 'fallback');

  // Storage names use document labels and member identity.
  assert.equal(buildStandardFileName(member, 'Medicine List', 'IMG_1234.jpg'), 'Kim, Yong - 000123456 - Med List.jpg');
  assert.equal(
    buildStandardFileName(member, 'SNF Facesheet', 'face.pdf', { sequence: 2 }),
    'Kim, Yong - 000123456 - SNF Facesheet 2.pdf'
  );

  // Download names are prefixed once, never twice.
  assert.equal(buildMemberLabeledDownloadName(member, 'Waivers.pdf'), 'Kim, Yong - 000123456 - Waivers.pdf');
  assert.equal(
    buildMemberLabeledDownloadName(member, 'Kim, Yong - 000123456 - Waivers.pdf'),
    'Kim, Yong - 000123456 - Waivers.pdf'
  );

  // Same-document uploads get stable 1/2 numbering.
  const entries = [
    { id: 'a', documentName: 'Medicine List', fileName: 'IMG_1.jpg', category: 'Pathway upload' },
    { id: 'b', documentName: 'Medicine List', fileName: 'IMG_2.jpg', category: 'Pathway upload' },
    { id: 'c', documentName: 'SNF Facesheet', fileName: 'facesheet.pdf', category: 'Pathway upload' },
  ];
  assert.equal(buildDistinctMemberFileDownloadName(member, entries[0], entries), 'Kim, Yong - 000123456 - Med List 1.jpg');
  assert.equal(buildDistinctMemberFileDownloadName(member, entries[1], entries), 'Kim, Yong - 000123456 - Med List 2.jpg');
  assert.equal(
    buildDistinctMemberFileDownloadName(member, entries[2], entries),
    'Kim, Yong - 000123456 - SNF Facesheet - facesheet.pdf'
  );
};

run();
console.log('member-file-names tests passed');
