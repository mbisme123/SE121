import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { applyEventMutation } from '../self-healing/event-mutations.ts';

test('controlled price mutations break the original locator but preserve displayed prices', async () => {
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' });
  try {
    for (const mutation of ['class-only', 'tag-and-class', 'nested-layout']) {
      const page = await browser.newPage();
      await page.setContent('<article class="product-card"><p class="price">150.000 ₫<del>200.000 ₫</del></p></article>');
      await applyEventMutation(page, mutation);
      assert.equal(await page.locator('.product-card .price del').count(), 0);
      assert.match(await page.locator('[data-self-heal-mutation]').innerText(), /150.000.*200.000/s);
      assert.equal(await page.locator('[data-self-heal-mutation]').getAttribute('data-self-heal-mutation'), mutation);
      await page.close();
    }
  } finally { await browser.close(); }
});
