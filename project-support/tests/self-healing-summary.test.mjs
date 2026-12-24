import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateHealingMetrics } from '../../scripts/summarize-self-healing.mjs';

test('summarizes outcomes without counting baseline PASS as a broken locator', () => {
  const metrics = calculateHealingMetrics([
    { status: 'PASS', timings: { totalMs: 1 } },
    { status: 'HEALED', timings: { totalMs: 10 }, tokens: 100 },
    { status: 'BUSINESS_FAIL', timings: { totalMs: 20 } },
    { status: 'FALSE_HEALING', timings: { totalMs: 30 }, accepted: true },
    { status: 'FAIL', timings: { totalMs: 40 }, refusalExpected: true, refused: true },
  ]);
  assert.equal(metrics.brokenLocators, 4);
  assert.equal(metrics.healingSuccessRate, 0.25);
  assert.equal(metrics.falseHealingRate, 1 / 3);
  assert.equal(metrics.refusalAccuracy, 1);
  assert.equal(metrics.medianLatencyMs, 25);
  assert.equal(metrics.p95LatencyMs, 40);
  assert.equal(metrics.averageTokens, 100);
});

test('returns null for unavailable denominators and token usage', () => {
  const metrics = calculateHealingMetrics([{ status: 'PASS' }]);
  assert.equal(metrics.healingSuccessRate, null);
  assert.equal(metrics.falseHealingRate, null);
  assert.equal(metrics.refusalAccuracy, null);
  assert.equal(metrics.averageTokens, null);
});

test('estimates cost only when a token unit price is supplied', () => {
  const records = [{ status: 'HEALED', tokens: 1000 }];
  assert.equal(calculateHealingMetrics(records).estimatedCostUsd, null);
  assert.equal(calculateHealingMetrics(records, { usdPerMillionTokens: 2 }).estimatedCostUsd, 0.002);
});
