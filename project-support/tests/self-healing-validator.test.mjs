import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { validateHealingDecision } from '../self-healing/locator-validator.ts';

test('validates current candidate, scope, visibility and uniqueness', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.setContent('<article class="product"><button data-self-heal-candidate="one">Buy</button></article><button data-self-heal-candidate="two">Buy</button>');
    const candidate = id => ({ id, tag: 'button', text: 'Buy', role: '', label: '', attributes: {}, ancestors: [] });
    const extraction = { candidates: [candidate('one'), candidate('two')], markerIds: ['one', 'two'], scopeFallback: false };
    const request = { testId: 'x', intent: 'buy', action: 'click', originalLocator: '.missing', scopeLocator: '.product', expectedText: 'Buy', textMatch: 'exact' };
    const decision = candidateId => ({ candidateId, confidence: 0.9, reason: 'match' });
    assert.equal(await (await validateHealingDecision(page, request, extraction, decision('one'), 0.8)).locator.count(), 1);
    assert.equal(await (await validateHealingDecision(page, { ...request, expectedRole: 'button' }, extraction, decision('one'), 0.8)).locator.count(), 1);
    await assert.rejects(validateHealingDecision(page, { ...request, expectedRole: 'link' }, extraction, decision('one'), 0.8), { code: 'EXPECTED_ROLE_MISMATCH' });
    await assert.rejects(validateHealingDecision(page, request, extraction, decision('two'), 0.8), { code: 'SCOPE_MISMATCH' });
    await page.locator('[data-self-heal-candidate="one"]').evaluate(element => element.setAttribute('style', 'display:none'));
    await assert.rejects(validateHealingDecision(page, request, extraction, decision('one'), 0.8), { code: 'CANDIDATE_HIDDEN' });
    await page.locator('body').evaluate(body => body.insertAdjacentHTML('beforeend', '<button data-self-heal-candidate="one">Buy</button>'));
    await assert.rejects(validateHealingDecision(page, request, extraction, decision('one'), 0.8), { code: 'CANDIDATE_NOT_UNIQUE' });
  } finally { await browser.close(); }
});
