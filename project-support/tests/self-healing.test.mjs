import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { healLocator, FakeLlmClient, OpenAiCompatibleLlmClient, loadSelfHealingConfig } from '../self-healing/index.ts';
import { parseHealingDecision } from '../self-healing/prompt.ts';

const launchOptions = existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' };

test('a changed Event price locator heals to the correct visible price', async () => {
  const browser = await chromium.launch(launchOptions);
  try {
    const page = await browser.newPage();
    await page.setContent('<article class="discount-product"><p class="event-pricing"><span class="previous-price">200.000 ₫</span><strong>150.000 ₫</strong></p></article><span class="previous-price">200.000 ₫</span>');
    const llm = new FakeLlmClient(request => ({ candidateId: request.candidates.find(candidate => candidate.text.includes('200.000') && candidate.ancestors.some(value => value.includes('discount-product')))?.id ?? null, confidence: 0.96, reason: 'Original price in Event product' }));
    const outcome = await healLocator(page, { testId: 'SH-EVT-001', intent: 'Giá gốc của sản phẩm Event', action: 'locate', originalLocator: '.product-card .price del', expectedText: '200.000', textMatch: 'contains', scopeLocator: '.discount-product' }, { mode: 'heal', llm });
    try {
      assert.equal(outcome.status, 'HEALED');
      assert.equal(await outcome.locator.count(), 1);
      assert.match(await outcome.locator.innerText(), /200\.000/);
      assert.equal(llm.calls, 1);
    } finally { await outcome.release(); }
    assert.equal(await page.locator('[data-self-heal-candidate]').count(), 0);
  } finally { await browser.close(); }
});

test('rejects an LLM choice outside the product scope', async () => {
  const browser = await chromium.launch(launchOptions);
  try {
    const page = await browser.newPage();
    await page.setContent('<article class="discount-product"><span class="previous-price">200.000 ₫</span></article><span class="previous-price">200.000 ₫</span>');
    const llm = { decide: async request => { const id = request.candidates[0].id; await page.locator(`[data-self-heal-candidate="${id}"]`).evaluate(element => document.body.append(element)); return { candidateId: id, confidence: 0.99, reason: 'Same price' }; } };
    await assert.rejects(healLocator(page, { testId: 'SH-EVT-002', intent: 'Event price', action: 'locate', originalLocator: 'del', scopeLocator: '.discount-product', expectedText: '200.000' }, { mode: 'heal', llm }), { code: 'SCOPE_MISMATCH' });
    assert.equal(await page.locator('[data-self-heal-candidate]').count(), 0);
  } finally { await browser.close(); }
});

test('rejects malformed or invented LLM decisions', () => {
  assert.throws(() => parseHealingDecision('{"candidateId":"invented","confidence":0.9,"reason":"x"}', ['sh-1']), { code: 'LLM_INVALID_RESPONSE' });
  assert.throws(() => parseHealingDecision('```json\n{}\n```', ['sh-1']), { code: 'LLM_INVALID_RESPONSE' });
});

test('configuration requires credentials only when healing is enabled', () => {
  assert.equal(loadSelfHealingConfig({}).mode, 'off');
  assert.throws(() => loadSelfHealingConfig({ SELF_HEALING_MODE: 'heal' }), /SELF_HEALING_LLM/);
  assert.throws(() => loadSelfHealingConfig({ SELF_HEALING_CONFIDENCE: '1.5' }), /SELF_HEALING_CONFIDENCE/);
});

test('HTTP client sends a bounded decision request and validates the answer', async () => {
  let calls = 0;
  const client = new OpenAiCompatibleLlmClient({ baseUrl: 'https://example.test/openai', apiKey: 'secret', model: 'test-model' }, async (url, init) => {
    calls++;
    assert.equal(url, 'https://example.test/openai/chat/completions');
    assert.equal(init.headers.Authorization, 'Bearer secret');
    assert.equal(JSON.parse(init.body).model, 'test-model');
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"candidateId":"sh-1","confidence":0.9,"reason":"match"}' } }] }), { status: 200 });
  });
  assert.equal((await client.decide({ intent: 'price', action: 'locate', candidates: [{ id: 'sh-1', tag: 'span', text: '200', role: '', label: '', classes: '', ancestors: [] }] })).candidateId, 'sh-1');
  assert.equal(calls, 1);
});
