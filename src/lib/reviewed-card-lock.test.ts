import {
  isCsSummaryRequirementName,
  isRequirementCardReviewed,
  isWaiverRequirementName,
} from './reviewed-card-lock';

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

assert(isCsSummaryRequirementName('CS Member Summary'), 'CS Member Summary should match');
assert(isCsSummaryRequirementName('CS Summary'), 'CS Summary should match');
assert(!isCsSummaryRequirementName('Waivers & Authorizations'), 'waivers should not match CS');
assert(isWaiverRequirementName('Waivers & Authorizations'), 'waivers title should match');
assert(isWaiverRequirementName('Waivers'), 'legacy waivers title should match');

assert(
  isRequirementCardReviewed({ applicationChecked: true, forms: [] }, 'CS Member Summary'),
  'CS summary should be reviewed when applicationChecked'
);
assert(
  !isRequirementCardReviewed({ applicationChecked: false, forms: [{ name: 'CS Member Summary', acknowledged: true }] }, 'CS Summary'),
  'CS summary review uses applicationChecked, not form.acknowledged'
);
assert(
  isRequirementCardReviewed(
    { forms: [{ name: 'Proof of Income', acknowledged: true }] },
    'Proof of Income'
  ),
  'upload cards should lock when acknowledged'
);
assert(
  !isRequirementCardReviewed(
    { forms: [{ name: 'Proof of Income', acknowledged: false }] },
    'Proof of Income'
  ),
  'unreviewed upload cards stay editable'
);
assert(
  isRequirementCardReviewed(
    { forms: [{ name: 'Waivers', acknowledged: true }] },
    'Waivers & Authorizations'
  ),
  'legacy waivers name should lock the waivers card'
);

console.log('reviewed-card-lock tests passed');
