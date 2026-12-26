import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSelfHealingConfig } from '../self-healing/config.ts';

test('defaults to off with confidence 0.8 and timeout 15000', () => {
  const config = loadSelfHealingConfig({});
  assert.equal(config.mode, 'off');
  assert.equal(config.confidence, 0.8);
  assert.equal(config.timeoutMs, 15000);
});

test('enabled modes require complete configuration', () => {
  for (const mode of ['observe', 'heal']) assert.throws(() => loadSelfHealingConfig({ SELF_HEALING_MODE: mode }));
});

test('rejects invalid numeric settings and non-HTTPS URL', () => {
  for (const confidence of ['-0.1', '1.1', 'NaN', '']) assert.throws(() => loadSelfHealingConfig({ SELF_HEALING_CONFIDENCE: confidence }));
  for (const timeout of ['0', '-1', '1.5', '']) assert.throws(() => loadSelfHealingConfig({ SELF_HEALING_LLM_TIMEOUT_MS: timeout }));
  assert.throws(() => loadSelfHealingConfig({ SELF_HEALING_MODE: 'heal', SELF_HEALING_LLM_BASE_URL: 'http://example.com', SELF_HEALING_LLM_MODEL: 'test', SELF_HEALING_LLM_API_KEY: 'secret' }));
});

test('configuration and invalid URL errors do not serialize secrets', () => {
  const secret = 'test-secret-value';
  const env = { SELF_HEALING_MODE: 'heal', SELF_HEALING_LLM_BASE_URL: 'https://example.com', SELF_HEALING_LLM_MODEL: 'test', SELF_HEALING_LLM_API_KEY: secret };
  const config = loadSelfHealingConfig(env);
  assert.equal(config.apiKey, secret);
  assert.ok(!JSON.stringify(config).includes(secret));
  assert.throws(() => loadSelfHealingConfig({ ...env, SELF_HEALING_LLM_BASE_URL: `invalid-${secret}` }), error => !String(error).includes(secret));
});
