import { strict as assert } from 'node:assert';
import {
  buildEqualsClause,
  buildMemberDataFromMapping,
  canonicalizeApplicationData,
  extractMediCalNumberFromApplication,
  normalizePushableCalAimStatusForApi,
  parseDuplicateOrBlankField,
  toCaspioDate,
  toCaspioDiagnosticCodeIcd1,
  toCaspioLegalRepChoice,
  toCaspioSexValue,
} from './cs-summary-caspio-mapping';

const run = () => {
  // Dates: calendar dates never shift, MM/DD/YYYY is zero-padded.
  assert.equal(toCaspioDate('1948-03-05'), '03/05/1948');
  assert.equal(toCaspioDate('3/5/1948'), '03/05/1948');
  assert.equal(toCaspioDate(''), '');
  assert.equal(toCaspioDate('not a date'), '');

  // Sex / legal rep / ICD coercions match Caspio list values.
  assert.equal(toCaspioSexValue('Female'), 'F');
  assert.equal(toCaspioSexValue('m'), 'M');
  assert.equal(toCaspioSexValue('other'), '');
  assert.equal(toCaspioLegalRepChoice('same_as_primary'), 'Yes');
  assert.equal(toCaspioLegalRepChoice('notApplicable'), 'No');
  assert.equal(toCaspioLegalRepChoice('no_capacity_has_rep', { repFirstName: 'Ann' }), 'Yes');
  assert.equal(toCaspioLegalRepChoice('no_capacity_has_rep', {}), 'No');
  assert.equal(toCaspioDiagnosticCodeIcd1('00'), 'R69');
  assert.equal(toCaspioDiagnosticCodeIcd1(''), 'R69');
  assert.equal(toCaspioDiagnosticCodeIcd1('F03.90'), 'F03.90');

  // Inactive CalAIM statuses are pushable; anything else is dropped.
  assert.equal(normalizePushableCalAimStatusForApi('authorized'), 'Authorized');
  assert.equal(normalizePushableCalAimStatusForApi('deceased'), 'Member Died');
  assert.equal(normalizePushableCalAimStatusForApi('non_active'), 'Non-Active');
  assert.equal(normalizePushableCalAimStatusForApi('Member no longer interested'), 'Not Interested');
  assert.equal(normalizePushableCalAimStatusForApi('In review'), '');

  // Caspio WHERE clauses keep leading-zero IDs quoted and escape quotes.
  assert.equal(buildEqualsClause('PK_ID', '123'), 'PK_ID=123');
  assert.equal(buildEqualsClause('MC', '0123456'), "MC='0123456'");
  assert.equal(buildEqualsClause('Senior_Last', "O'Neil"), "Senior_Last='O''Neil'");
  assert.equal(buildEqualsClause('PK_ID', ''), '');
  assert.equal(
    parseDuplicateOrBlankField("Duplicate or blank values are not allowed in field 'Client_ID2'"),
    'Client_ID2'
  );

  // Medi-Cal lookup prefers explicit Medi-Cal fields; with none on file it currently falls back to MRN.
  assert.equal(extractMediCalNumberFromApplication({ memberMrn: '000111', memberMediCalNum: '9XYZ' }), '9XYZ');
  assert.equal(extractMediCalNumberFromApplication({ memberMrn: '000111' }), '');
  assert.equal(extractMediCalNumberFromApplication({ Medical_Record_Number: '000111' }), '');
  assert.equal(extractMediCalNumberFromApplication({ Medical_Number: '91234567A' }), '91234567A');

  // Canonicalize fills Normal_Housing from MIF residential aliases and strips MRN separators.
  const canonical = canonicalizeApplicationData({
    memberMrn: '000-123-456',
    memberResidentialAddress: '917 Thornton #109A',
    memberResidentialCity: 'San Jose',
    memberResidentialZip: '95128',
    memberState: 'CA',
  });
  assert.equal(canonical.memberMrn, '000123456');
  assert.equal(canonical.Normal_Housing_Street, '917 Thornton #109A');
  assert.equal(canonical.Normal_Housing_City, 'San Jose');
  assert.equal(canonical.Normal_Housing_Zip, '95128');
  assert.equal(canonical.Normal_Housing_State, 'CA');

  // Staff-saved Normal_Housing is never overwritten by fallbacks.
  const kept = canonicalizeApplicationData({
    normalHousingStreet: '1 Saved St',
    memberResidentialAddress: '3 Residential Rd',
  });
  assert.equal(kept.normalHousingStreet, '1 Saved St');
  assert.equal(kept.Normal_Housing_Street, '1 Saved St');

  // Mapping applies per-field coercions and skips blanks.
  const memberData = buildMemberDataFromMapping(
    { memberSex: 'female', hasLegalRep: 'different', diagnosticCode: '00', memberCounty: ' Alameda ', blank: '' },
    {
      memberSex: 'Member_Sex',
      hasLegalRep: 'Has_Legal_Representative',
      diagnosticCode: 'Diagnostic_Code_ICD_1',
      memberCounty: 'Member_County',
      blank: 'Unused_Field',
    }
  );
  assert.deepEqual(memberData, {
    Member_Sex: 'F',
    Has_Legal_Representative: 'Yes',
    Diagnostic_Code_ICD_1: 'R69',
    Member_County: 'Alameda',
  });
  assert.deepEqual(buildMemberDataFromMapping({ a: 1 }, null), {});
};

run();
console.log('cs-summary-caspio-mapping tests passed');
