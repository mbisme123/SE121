import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { healLocator } from '../self-healing/heal-locator.ts';
import { FakeLlmClient } from '../self-healing/llm-client.ts';

test('original path avoids the LLM, while observe refuses and heal returns a validated locator', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<main><button>Buy</button></main>');
    const client = new FakeLlmClient(request => ({ candidateId: request.candidates.find(c => c.tag === 'button')?.id ?? null, confidence: 0.9, reason: 'match' }));
    const request = { testId: 'x', intent: 'buy', action: 'click', originalLocator: 'button' };
    assert.equal((await healLocator(page, request, { mode: 'heal', llm: client })).status, 'PASS');
    assert.equal(client.calls, 0);
    request.originalLocator = '.missing';
    await assert.rejects(healLocator(page, request, { mode: 'off', llm: client }), { code: 'LOCATOR_MISSING' });
    const reports = [];
    await assert.rejects(healLocator(page, request, { mode: 'observe', llm: client, reporter: { record: async record => reports.push(record) } }), { code: 'LOCATOR_MISSING' });
    assert.equal(reports.length, 1);
    assert.equal(reports[0].status, 'FAIL');
    assert.equal(reports[0].candidateId, client.lastRequest.candidates[0].id);
    assert.equal(reports[0].validation, 'PASS');
    assert.equal(await page.locator('[data-self-heal-candidate]').count(), 0);
    const result = await healLocator(page, request, { mode: 'heal', llm: client });
    assert.equal(result.status, 'HEALED');
    assert.equal(await result.locator.innerText(), 'Buy');
    assert.equal(client.calls, 2);
    for (const value of Object.values(result.timings)) assert.ok(Number.isFinite(value) && value >= 0);
    await result.release();
    assert.equal(await page.locator('[data-self-heal-candidate]').count(), 0);
  } finally { await browser.close(); }
});

test('reporting failure does not replace original observe failure', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<button>Buy</button>');
    const llm = new FakeLlmClient(request => ({ candidateId: request.candidates[0].id, confidence: 1, reason: 'match' }));
    await assert.rejects(healLocator(page, { testId: 'x', intent: 'buy', action: 'click', originalLocator: '.missing' }, { mode: 'observe', llm, reporter: { record: async () => { throw new Error('disk'); } } }), error => error.code === 'LOCATOR_MISSING' && error.reportError?.code === 'REPORT_WRITE_ERROR');
    assert.equal(await page.locator('[data-self-heal-candidate]').count(), 0);
  } finally { await browser.close(); }
});

test('a rejected candidate records FALSE_HEALING and retains its error code', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<button>Buy</button>');
    const reports = [];
    const llm = new FakeLlmClient(request => ({ candidateId: request.candidates[0].id, confidence: 0.1, reason: 'uncertain' }));
    await assert.rejects(healLocator(page, { testId: 'x', intent: 'buy', action: 'click', originalLocator: '.missing' }, { mode: 'heal', llm, reporter: { record: async record => reports.push(record) } }), { code: 'LOW_CONFIDENCE' });
    assert.equal(reports.length, 1);
    assert.equal(reports[0].status, 'FALSE_HEALING');
    assert.equal(reports[0].errorCode, 'LOW_CONFIDENCE');
    assert.equal(await page.locator('[data-self-heal-candidate]').count(), 0);
  } finally { await browser.close(); }
});

test('a null LLM choice is a recorded refusal rather than false healing', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<button>Buy</button>');
    const reports = [];
    const llm = new FakeLlmClient(() => ({ candidateId: null, confidence: 0, reason: 'No safe match' }));
    await assert.rejects(healLocator(page, { testId: 'refusal', intent: 'missing item', action: 'click', originalLocator: '.missing', refusalExpected: true }, { mode: 'heal', llm, reporter: { record: async record => reports.push(record) } }), { code: 'LLM_REFUSED' });
    assert.equal(reports[0].status, 'FAIL');
    assert.equal(reports[0].refused, true);
    assert.equal(reports[0].refusalExpected, true);
    assert.equal(llm.calls, 1);
  } finally { await browser.close(); }
});
