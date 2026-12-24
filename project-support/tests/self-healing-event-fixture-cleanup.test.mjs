import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireOkResponse, runWithCleanup } from '../self-healing/event-fixture-cleanup.ts';

test('cleanup response must succeed', () => {
  assert.doesNotThrow(() => requireOkResponse({ ok: () => true, status: () => 204 }, 'delete'));
  assert.throws(() => requireOkResponse({ ok: () => false, status: () => 401 }, 'login'), /login.*401/);
  assert.throws(() => requireOkResponse({ ok: () => false, status: () => 500 }, 'delete'), /delete.*500/);
});

test('cleanup runs after failure and preserves both errors', async () => {
  const primary = new Error('business assertion');
  const cleanup = new Error('delete failed');
  let calls = 0;
  await assert.rejects(runWithCleanup(async () => { throw primary; }, async () => { calls++; throw cleanup; }), error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [primary, cleanup]);
    return true;
  });
  assert.equal(calls, 1);
});

test('cleanup failure alone fails the test', async () => {
  const cleanup = new Error('delete failed');
  await assert.rejects(runWithCleanup(async () => {}, async () => { throw cleanup; }), error => error === cleanup);
});
