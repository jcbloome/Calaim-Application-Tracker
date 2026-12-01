import { strict as assert } from 'node:assert';
import {
  countyMatchKey,
  deriveInAlwCountyFromAlwCounties,
  findKaiserCoverCountyOption,
  isMemberNotInAlwCountyValue,
  normalizeCountyDisplay,
} from './caspio-county';
import { collectAlwCountyQuality } from './alw-county-quality';

const run = () => {
  // Display normalization
  assert.equal(normalizeCountyDisplay('  Orange County '), 'Orange');
  assert.equal(normalizeCountyDisplay(''), '');

  // Typo + phrasing collapse to the same keys
  assert.equal(countyMatchKey('San Juaquin'), countyMatchKey('San Joaquin'));
  assert.equal(
    countyMatchKey('Member Does Not Live in ALW County'),
    countyMatchKey('Member does not live in an ALW county')
  );
  assert.equal(isMemberNotInAlwCountyValue('Member Does Not Live in ALW County'), true);
  assert.equal(isMemberNotInAlwCountyValue('Los Angeles'), false);

  // In ALW County fallback
  assert.equal(deriveInAlwCountyFromAlwCounties(''), '');
  assert.equal(deriveInAlwCountyFromAlwCounties('Member Does Not Live in ALW County'), 'No');
  assert.equal(deriveInAlwCountyFromAlwCounties('Los Angeles'), 'Yes');

  // Cover-sheet option lookup never returns the placeholder
  assert.equal(findKaiserCoverCountyOption('San Juaquin'), 'San Joaquin');
  assert.equal(findKaiserCoverCountyOption('Select from drop down'), null);
  assert.equal(findKaiserCoverCountyOption(''), null);
  assert.ok(findKaiserCoverCountyOption('Member Does Not Live in ALW County'));

  // Quality report counts
  const summary = collectAlwCountyQuality([
    { ALW_Counties: 'Los Angeles', In_ALW_County: 'Yes' },
    { ALW_Counties: 'Los Angeles County', In_ALW_County: '' },
    { ALW_Counties: 'San Juaquin', In_ALW_County: 'Yes' },
    { ALW_Counties: 'Member Does Not Live in ALW County', In_ALW_County: 'No' },
    { ALW_Counties: 'Sacramento Co', In_ALW_County: 'Yes' },
    { ALW_Counties: '', In_ALW_County: '' },
  ]);
  assert.equal(summary.totalMembers, 6);
  assert.equal(summary.blankAlwCounties, 1);
  assert.equal(summary.notInAlwCounty, 1);
  assert.equal(summary.matchedCounties, 3);
  assert.equal(summary.blankInAlwCountyWithCounty, 1);
  assert.deepEqual(summary.unmatchedValues, [{ value: 'Sacramento Co', count: 1 }]);
  assert.deepEqual(
    summary.countyCounts.find((row) => row.value === 'Los Angeles'),
    { value: 'Los Angeles', count: 2 }
  );
};

run();
console.log('caspio-county tests passed');
