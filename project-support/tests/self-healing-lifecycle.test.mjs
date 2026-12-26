import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runHealingAssertion } from '../self-healing/lifecycle.ts';

test('records healed only after business assertion succeeds', async () => {
  const records = [];
  let released = 0;
  const outcome = { status: 'HEALED', locator: {}, decision: { candidateId: 'x', confidence: 0.9, reason: 'match' }, timings: {}, release: async () => released++ };
  await runHealingAssertion({ testId: 'case', originalLocator: '.old-price', outcome, model: 'test-model', reporter: { record: async record => records.push(record) }, assertion: async () => {} });
  assert.equal(records[0].status, 'HEALED');
  assert.equal(records[0].businessAssertion, 'PASS');
  assert.equal(records[0].model, 'test-model');
  assert.equal(records[0].originalLocator, '.old-price');
  assert.equal(records[0].reason, 'match');
  assert.equal(records[0].validation, 'PASS');
  assert.equal(released, 1);
});

test('retains the business assertion failure even if reporting fails', async () => {
  const failure = new Error('wrong price');
  let released = 0;
  const outcome = { status: 'HEALED', locator: {}, timings: {}, release: async () => released++ };
  await assert.rejects(runHealingAssertion({ testId: 'case', outcome, reporter: { record: async record => { assert.equal(record.status, 'BUSINESS_FAIL'); throw new Error('disk'); } }, assertion: async () => { throw failure; } }), error => error === failure && error.reportError?.code === 'REPORT_WRITE_ERROR');
  assert.equal(released, 1);
});
