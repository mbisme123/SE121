import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { extractCandidates, clearCandidateMarkers } from '../self-healing/candidate-extractor.ts';

test('extracts bounded visible data without sensitive attributes and cleans only its own markers', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<main><a class="price" href="/offer?token=secret">200</a><input type="password" value="secret"><button style="display:none">hidden</button><button data-self-heal-candidate="preexisting">other</button></main>');
    const request = { testId: 'x', intent: 'price', action: 'locate', originalLocator: '.missing', expectedText: '200', scopeLocator: '.missing-scope' };
    const result = await extractCandidates(page, request);
    assert.equal(result.scopeFallback, true);
    assert.equal(result.candidates[0].text, '200');
    assert.ok(result.candidates.length <= 30);
    assert.ok(!JSON.stringify(result).includes('secret'));
    assert.ok(!JSON.stringify(result).includes('hidden'));
    await clearCandidateMarkers(page, result);
    assert.equal(await page.locator('[data-self-heal-candidate="preexisting"]').count(), 1);
    assert.equal(await page.locator('[data-self-heal-candidate]').count(), 1);
  } finally { await browser.close(); }
});

test('keeps equal-price distractors outside the requested scope out of the LLM payload', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<article class="product"><del>200.000 ₫</del></article><span class="price distractor">200.000 ₫</span>');
    const extraction = await extractCandidates(page, { testId: 'scope', intent: 'original price', action: 'locate', originalLocator: '.missing', expectedText: '200.000', scopeLocator: '.product' });
    assert.ok(extraction.candidates.some(item => item.text.includes('200.000')));
    assert.ok(extraction.candidates.every(item => !item.attributes.class?.includes('distractor')));
    assert.equal(extraction.scopeFallback, false);
    await clearCandidateMarkers(page, extraction);
  } finally { await browser.close(); }
});

test('limits expected-text requests to a compact candidate set', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent(`<main><a href="/offer">Khám phá ưu đãi</a>${Array.from({ length: 40 }, (_, i) => `<button>Other ${i}</button>`).join('')}</main>`);
    const extraction = await extractCandidates(page, { testId: 'compact', intent: 'offer', action: 'click', originalLocator: '.missing', expectedText: 'Khám phá ưu đãi' });
    assert.ok(extraction.candidates.length <= 12);
    assert.ok(extraction.candidates.some(item => item.text === 'Khám phá ưu đãi'));
    assert.ok(extraction.candidates.every(item => item.text.includes('Khám phá ưu đãi')));
    await clearCandidateMarkers(page, extraction);
  } finally { await browser.close(); }
});
