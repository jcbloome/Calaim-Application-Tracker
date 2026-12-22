import { strict as assert } from 'node:assert';
import { getMissingAlftRequiredFields, isAlftConditionallyRequiredField } from './alft-form-rules';

const ids = (answers: Record<string, unknown>) => getMissingAlftRequiredFields(answers).map((m) => m.id);

// Q24 fall risk
assert.ok(!ids({ p4_fall_risk: 'no' }).includes('p4_fall_risk_reason'));
assert.ok(ids({ p4_fall_risk: 'yes' }).includes('p4_fall_risk_reason'));
assert.ok(ids({ p4_fall_risk: 'yes', p4_fall_risk_reason: '   ' }).includes('p4_fall_risk_reason'));
assert.ok(!ids({ p4_fall_risk: 'yes', p4_fall_risk_reason: 'Unsteady gait' }).includes('p4_fall_risk_reason'));

// Q28 dementia / judgement severity
assert.ok(!ids({ p7_conditions: ['diabetes'] }).includes('p7_dementia_severity'));
assert.ok(ids({ p7_conditions: ['alzheimers_dementia'] }).includes('p7_dementia_severity'));
assert.ok(!ids({ p7_conditions: ['alzheimers_dementia'], p7_dementia_severity: 'mild' }).includes('p7_dementia_severity'));
assert.ok(ids({ p7_conditions: ['judgement_impairment'] }).includes('p7_judgement_severity'));
assert.ok(!ids({ p7_conditions: ['judgement_impairment'], p7_judgement_severity: 'severe' }).includes('p7_judgement_severity'));
assert.ok(!ids({ p7_conditions: ['alzheimers_dementia'] }).includes('p7_judgement_severity'));

// UI helper
assert.equal(isAlftConditionallyRequiredField('p4_fall_risk_reason', { p4_fall_risk: 'yes' }), true);
assert.equal(isAlftConditionallyRequiredField('p4_fall_risk_reason', { p4_fall_risk: 'no' }), false);

console.log('alft-form-rules tests passed');
