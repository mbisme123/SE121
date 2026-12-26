import { expect, test, type Locator, type Page } from '@playwright/test';
import { join } from 'node:path';
import { FakeLlmClient, OpenAiCompatibleLlmClient } from '../self-healing/llm-client.ts';
import { healLocator } from '../self-healing/heal-locator.ts';
import { loadSelfHealingConfig } from '../self-healing/config.ts';
import { JsonHealingReporter } from '../self-healing/reporter.ts';
import { runHealingAssertion } from '../self-healing/lifecycle.ts';
import { applyEventMutation, type EventMutation } from '../self-healing/event-mutations.ts';
import type { HealingReportRecord, HealingRequest } from '../self-healing/types.ts';
import { requireOkResponse, runWithCleanup } from '../self-healing/event-fixture-cleanup.ts';

const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3100';
const admin = { email: 'test.admin@gmail.com', password: '12345678' };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const runId = Date.now().toString();

test.skip(({ browserName }) => browserName !== 'chromium', 'Event fixture uses one shared Admin account.');
// The config uses one worker, so tests still run one at a time; a failed test must not skip the ones after it.
test.describe.configure({ mode: 'default' });

const reporter = new JsonHealingReporter(join('project-support', 'self-healing-results', runId));

async function withEvent(page: import('@playwright/test').Page, run: (details: { product: { price: number; name: string }; title: string }) => Promise<void>) {
  const login = await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } });
  expect(login.ok()).toBeTruthy();
  const inventory = await (await page.request.get(`${baseUrl}/api/admin/inventory?page=1`)).json();
  const product = inventory.data.items.find((item: { id?: string; price?: number }) => item.id && Number.isSafeInteger(item.price) && (item.price ?? 0) > 1);
  expect(product).toBeTruthy();
  const title = `Self-healing Event ${Date.now()}`;
  const created = await page.request.post(`${baseUrl}/api/admin/events`, {
    headers: { Origin: baseUrl },
    multipart: { data: JSON.stringify({ title, startsAt: Date.now() - 60_000, endsAt: Date.now() + 3_600_000, enabled: true, products: [{ productId: product.id, discountPercent: 25 }] }), banner: { name: 'banner.png', mimeType: 'image/png', buffer: png } },
  });
  expect(created.status()).toBe(201);
  const event = (await created.json()).data.event;
  await runWithCleanup(async () => {
    await page.context().clearCookies();
    await page.goto(`${baseUrl}/?sale=1&eventId=${event.id}#collection`);
    await expect(page.locator('.product-card .price del')).toBeVisible();
    await run({ product, title });
  }, async () => {
    await page.context().clearCookies();
    requireOkResponse(await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } }), 'Event cleanup login');
    requireOkResponse(await page.request.delete(`${baseUrl}/api/admin/events/${event.id}`, { headers: { Origin: baseUrl } }), 'Event cleanup delete');
  });
}

test('discounted price self-heals after wrapping its text', async ({ page }) => {
  await withEvent(page, async ({ product }) => {
    const price = new Intl.NumberFormat('vi-VN').format(Math.round(product.price * 0.75));
    await page.locator('.product-card .price').evaluate(element => {
      element.classList.replace('price', 'event-pricing');
      const text = [...element.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())!;
      const span = document.createElement('span'); span.className = 'sale-price'; span.textContent = text.textContent; text.replaceWith(span);
    });
    const llm = new FakeLlmClient(request => ({ candidateId: request.candidates.find(c => c.attributes.class === 'sale-price')?.id ?? null, confidence: 0.95, reason: 'Discounted price' }));
    const outcome = await healLocator(page, { testId: 'SH-EVT-discount', intent: 'Giá giảm sản phẩm Event', action: 'locate', originalLocator: '.product-card .price', expectedText: price, scopeLocator: '.product-card' }, { mode: 'heal', llm });
    await runHealingAssertion({ testId: 'SH-EVT-discount', originalLocator: '.product-card .price', mutation: 'nested-layout', outcome, reporter, assertion: async locator => { await expect(locator).toContainText(price); expect(llm.calls).toBe(1); } });
  });
});

test('Event banner self-heals after its class changes', async ({ page }) => {
  await withEvent(page, async ({ title }) => {
    const banner = page.locator('.sale-event-banner').filter({ hasText: title });
    await applyEventMutation(page, 'banner-structure');
    const llm = new FakeLlmClient(request => ({ candidateId: request.candidates.find(c => c.attributes.class === 'event-hero')?.id ?? null, confidence: 0.95, reason: 'Event banner' }));
    const outcome = await healLocator(page, { testId: 'SH-EVT-banner', intent: 'Banner sự kiện', action: 'locate', originalLocator: '.sale-event-banner', expectedText: title }, { mode: 'heal', llm });
    await runHealingAssertion({ testId: 'SH-EVT-banner', originalLocator: '.sale-event-banner', mutation: 'banner-structure', outcome, reporter, assertion: async locator => { await expect(locator.getByRole('img', { name: `Banner ${title}` })).toBeVisible(); expect(llm.calls).toBe(1); } });
  });
});

test('product button self-heals and opens the correct product', async ({ page }) => {
  await withEvent(page, async ({ product }) => {
    const button = page.locator('.product-card h3 button');
    await applyEventMutation(page, 'product-button-label');
    const llm = new FakeLlmClient(request => ({ candidateId: request.candidates.find(c => c.tag === 'button' && c.text === 'Xem chi tiết sản phẩm')?.id ?? null, confidence: 0.95, reason: 'Product button' }));
    const outcome = await healLocator(page, { testId: 'SH-EVT-product', intent: 'Mở sản phẩm Event', action: 'click', originalLocator: `.product-card h3 button:has-text(${JSON.stringify(product.name)})`, expectedText: 'Xem chi tiết sản phẩm', scopeLocator: '.product-card' }, { mode: 'heal', llm });
    await runHealingAssertion({ testId: 'SH-EVT-product', originalLocator: '.product-card h3 button', mutation: 'product-button-label', outcome, reporter, assertion: async locator => { await locator.click(); await expect(page.getByRole('dialog', { name: `Chi tiết ${product.name}` })).toBeVisible(); expect(llm.calls).toBe(1); } });
  });
});

test('Event fixture exposes banner, filter and both prices before mutation', async ({ page }) => {
  await withEvent(page, async ({ product, title }) => {
    await expect(page).toHaveURL(/eventId=/);
    await expect(page.locator('.product-card .price del')).toContainText(new Intl.NumberFormat('vi-VN').format(product.price));
    await expect(page.locator('.product-card .price')).toContainText(new Intl.NumberFormat('vi-VN').format(Math.round(product.price * 0.75)));
    await page.goto(baseUrl);
    await expect(page.getByRole('article').filter({ hasText: title }).getByRole('img', { name: `Banner ${title}` })).toBeVisible();
  });
});

for (const mutation of ['tag-and-class', 'class-only', 'nested-layout'] as const) {
  test(`Event price self-heals after ${mutation}`, async ({ page }) => {
    const testId = `SH-EVT-${mutation}`;
    await withEvent(page, async ({ product }) => {
      const originalPrice = new Intl.NumberFormat('vi-VN').format(product.price);
      await applyEventMutation(page, mutation);
      await expect(page.locator('.product-card .price del')).toHaveCount(0);
      const client = new FakeLlmClient(request => ({ candidateId: request.candidates.find(candidate => candidate.attributes.class?.includes('previous-price'))?.id ?? null, confidence: 0.95, reason: 'Original Event price' }));
      const outcome = await healLocator(page, { testId, intent: 'Giá gốc của sản phẩm Event', action: 'locate', originalLocator: '.product-card .price del', expectedText: originalPrice, scopeLocator: '.discount-product' }, { mode: 'heal', llm: client });
      await runHealingAssertion({ testId, originalLocator: '.product-card .price del', mutation, outcome, reporter, assertion: async locator => {
        await expect(locator).toContainText(originalPrice);
        await expect(page.locator('.discount-product .event-pricing')).toContainText(new Intl.NumberFormat('vi-VN').format(Math.round(product.price * 0.75)));
        expect(client.calls).toBe(1);
      } });
    });
  });
}

test('Event link self-heals after label change', async ({ page }) => {
  await withEvent(page, async ({ title }) => {
    const banner = page.locator('.sale-event-banner').filter({ hasText: title });
    await applyEventMutation(page, 'semantic-label');
    const client = new FakeLlmClient(request => ({ candidateId: request.candidates.find(candidate => candidate.tag === 'a' && candidate.text === 'Khám phá ưu đãi')?.id ?? null, confidence: 0.95, reason: 'Event offer link' }));
    const outcome = await healLocator(page, { testId: 'SH-EVT-link', intent: 'Liên kết xem ưu đãi Event', action: 'click', originalLocator: '.sale-event-banner a:has-text("Xem sản phẩm giảm giá")', expectedText: 'Khám phá ưu đãi', scopeLocator: '.sale-event-banner' }, { mode: 'heal', llm: client });
    await runHealingAssertion({ testId: 'SH-EVT-link', originalLocator: '.sale-event-banner a:has-text("Xem sản phẩm giảm giá")', mutation: 'semantic-label', outcome, reporter, assertion: async locator => {
      await locator.click();
      await expect(page).toHaveURL(/eventId=/);
    } });
  });
});

test('candidate moved outside Event product during LLM decision is rejected', async ({ page }) => {
  await withEvent(page, async ({ product }) => {
    const originalPrice = new Intl.NumberFormat('vi-VN').format(product.price);
    await applyEventMutation(page, 'class-only');
    const client = { decide: async (request: Parameters<FakeLlmClient['decide']>[0]) => {
      const selected = request.candidates.find(candidate => candidate.attributes.class?.includes('previous-price'))!;
      await page.locator(`[data-self-heal-candidate="${selected.id}"]`).evaluate(element => document.body.append(element));
      return { candidateId: selected.id, confidence: 0.99, reason: 'Matching text' };
    } };
    let code = '';
    try {
      await healLocator(page, { testId: 'SH-EVT-distractor', intent: 'Event original price', action: 'locate', originalLocator: '.product-card .price del', expectedText: originalPrice, scopeLocator: '.discount-product' }, { mode: 'heal', llm: client });
    } catch (error) { code = (error as { code?: string }).code ?? ''; }
    expect(code).toBe('SCOPE_MISMATCH');
    await reporter.record({ testId: 'SH-EVT-distractor', mutation: 'distractor', status: 'FALSE_HEALING', validation: code, businessAssertion: 'NOT_RUN' });
  });
});

test('equal price outside Event product is rejected while in-scope price heals', async ({ page }) => {
  await withEvent(page, async ({ product }) => {
    const expected = new Intl.NumberFormat('vi-VN').format(product.price);
    await applyEventMutation(page, 'distractor', { originalPrice: expected });
    const request = { testId: 'SH-EVT-equal-price', intent: 'Giá gốc sản phẩm Event', action: 'locate' as const, originalLocator: '.product-card .price del', expectedText: expected, scopeLocator: '.discount-product' };
    let outsideCalls = 0;
    const outside = { decide: async (input: Parameters<FakeLlmClient['decide']>[0]) => {
      outsideCalls++;
      expect(input.candidates.some(candidate => candidate.attributes.class?.includes('distractor'))).toBe(false);
      const selected = input.candidates.find(candidate => candidate.attributes.class?.includes('previous-price'))!;
      await page.locator(`[data-self-heal-candidate="${selected.id}"]`).evaluate(element => document.body.append(element));
      return { candidateId: selected.id, confidence: 0.95, reason: 'Same text outside scope' };
    } };
    await expect(healLocator(page, request, { mode: 'heal', llm: outside, reporter })).rejects.toMatchObject({ code: 'SCOPE_MISMATCH' });
    expect(outsideCalls).toBe(1);
    await page.locator('.discount-product .event-pricing').evaluate(element => element.prepend(document.querySelector('.previous-price')!));
    const inside = new FakeLlmClient(input => ({ candidateId: input.candidates.find(candidate => candidate.attributes.class?.includes('previous-price'))?.id ?? null, confidence: 0.95, reason: 'Within product' }));
    const outcome = await healLocator(page, request, { mode: 'heal', llm: inside });
    await runHealingAssertion({ testId: request.testId, originalLocator: request.originalLocator, mutation: 'distractor', outcome, reporter, assertion: async locator => { await expect(locator).toContainText(expected); expect(inside.calls).toBe(1); } });
  });
});

test('wrong Event price is reported as a business failure', async ({ page }) => {
  await withEvent(page, async ({ product }) => {
    const originalPrice = new Intl.NumberFormat('vi-VN').format(product.price);
    await applyEventMutation(page, 'business-defect');
    const outcome = await healLocator(page, { testId: 'SH-EVT-business', intent: 'Event original price', action: 'locate', originalLocator: '.product-card .price del', scopeLocator: '.discount-product' }, { mode: 'heal', llm: new FakeLlmClient(request => ({ candidateId: request.candidates.find(candidate => candidate.attributes.class?.includes('previous-price'))?.id ?? null, confidence: 0.95, reason: 'Price position' })) });
    await expect(runHealingAssertion({ testId: 'SH-EVT-business', originalLocator: '.product-card .price del', mutation: 'business-defect', outcome, reporter, assertion: async locator => { await expect(locator).toContainText(originalPrice, { timeout: 1000 }); } })).rejects.toThrow();
  });
});

async function withOverlappingEvents(
  page: import('@playwright/test').Page,
  run: (details: {
    exclusiveProduct: { id: string; price: number; name: string };
    sharedProduct: { id: string; price: number; name: string };
    eventA: { id: string; title: string };
    eventB: { id: string; title: string };
  }) => Promise<void>,
) {
  const login = await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } });
  expect(login.ok()).toBeTruthy();
  const inventory = await (await page.request.get(`${baseUrl}/api/admin/inventory?page=1`)).json();
  const eligible = inventory.data.items.filter((item: { id?: string; price?: number; colors?: unknown[] }) => item.id && Number.isSafeInteger(item.price) && (item.price ?? 0) >= 1000);
  expect(eligible.length).toBeGreaterThanOrEqual(2);
  const [exclusiveProduct, sharedProduct] = eligible;
  const now = Date.now();
  const titleA = `Self-healing Overlap A ${now}`;
  const titleB = `Self-healing Overlap B ${now}`;

  const createdA = await page.request.post(`${baseUrl}/api/admin/events`, {
    headers: { Origin: baseUrl },
    multipart: {
      data: JSON.stringify({
        title: titleA,
        description: 'Ưu đãi cơ bản 20%',
        startsAt: now - 120_000,
        endsAt: now + 3_600_000,
        enabled: true,
        products: [
          { productId: exclusiveProduct.id, discountPercent: 20 },
          { productId: sharedProduct.id, discountPercent: 20 },
        ],
      }),
      banner: { name: 'banner.png', mimeType: 'image/png', buffer: png },
    },
  });
  expect(createdA.status()).toBe(201);
  const eventA = (await createdA.json()).data.event;

  const createdB = await page.request.post(`${baseUrl}/api/admin/events`, {
    headers: { Origin: baseUrl },
    multipart: {
      data: JSON.stringify({
        title: titleB,
        description: 'Ưu đãi cao hơn 30%',
        startsAt: now - 60_000,
        endsAt: now + 1_800_000,
        enabled: true,
        products: [{ productId: sharedProduct.id, discountPercent: 30 }],
      }),
      banner: { name: 'banner.png', mimeType: 'image/png', buffer: png },
    },
  });
  expect(createdB.status()).toBe(201);
  const eventB = (await createdB.json()).data.event;

  await runWithCleanup(async () => {
    await page.context().clearCookies();
    await run({ exclusiveProduct, sharedProduct, eventA: { id: eventA.id, title: titleA }, eventB: { id: eventB.id, title: titleB } });
  }, async () => {
    await page.context().clearCookies();
    requireOkResponse(await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } }), 'Overlap cleanup login');
    requireOkResponse(await page.request.delete(`${baseUrl}/api/admin/events/${eventB.id}`, { headers: { Origin: baseUrl } }), 'Overlap cleanup delete B');
    requireOkResponse(await page.request.delete(`${baseUrl}/api/admin/events/${eventA.id}`, { headers: { Origin: baseUrl } }), 'Overlap cleanup delete A');
  });
}

test('two similar Event banners: picking B heals while picking A is rejected as SCOPE_MISMATCH', async ({ page }) => {
  await withOverlappingEvents(page, async ({ eventA, eventB }) => {
    await page.goto(baseUrl);
    const scopeA = `.sale-event-banner[data-event-id="${eventA.id}"]`;
    const scopeB = `.sale-event-banner[data-event-id="${eventB.id}"]`;
    await expect(page.locator(scopeA)).toBeVisible();
    await expect(page.locator(scopeB)).toBeVisible();

    await page.evaluate(({ selectorA, selectorB }) => {
      for (const selector of [selectorA, selectorB]) {
        const link = document.querySelector(`${selector} a`);
        if (!link) throw new Error(`Missing link in ${selector}`);
        link.textContent = 'Khám phá ưu đãi';
      }
    }, { selectorA: scopeA, selectorB: scopeB });

    const request = {
      testId: 'SH-EVT-overlap-banner',
      intent: `Liên kết xem ưu đãi trong banner ${eventB.title}`,
      action: 'click' as const,
      originalLocator: `${scopeB} a:has-text("Xem sản phẩm giảm giá")`,
      expectedText: 'Khám phá ưu đãi',
      scopeLocator: scopeB,
    };

    // Choosing Event A's button instead of Event B's button must be rejected with SCOPE_MISMATCH (FALSE_HEALING)
    const wrongBannerLlm = {
      decide: async (input: Parameters<FakeLlmClient['decide']>[0]) => {
        const chosen = input.candidates.find(candidate => candidate.tag === 'a' && candidate.text === 'Khám phá ưu đãi')!;
        await page.evaluate(({ candidateId, selectorA }) => {
          const current = document.querySelector(`[data-self-heal-candidate="${candidateId}"]`);
          const linkA = document.querySelector(`${selectorA} a`);
          if (!current || !linkA) throw new Error('Unable to redirect candidate marker to banner A');
          current.removeAttribute('data-self-heal-candidate');
          linkA.setAttribute('data-self-heal-candidate', candidateId);
        }, { candidateId: chosen.id, selectorA: scopeA });
        return { candidateId: chosen.id, confidence: 0.96, reason: 'Matched similar button in banner A' };
      },
    };
    await expect(healLocator(page, request, { mode: 'heal', llm: wrongBannerLlm, reporter })).rejects.toMatchObject({ code: 'SCOPE_MISMATCH' });

    // Choosing Event B's button heals and navigates to Event B's product list
    const correctBannerLlm = new FakeLlmClient(input => ({
      candidateId: input.candidates.find(candidate => candidate.tag === 'a' && candidate.text === 'Khám phá ưu đãi')?.id ?? null,
      confidence: 0.96,
      reason: 'Matched offer button inside banner B',
    }));
    const outcome = await healLocator(page, request, { mode: 'heal', llm: correctBannerLlm });
    await runHealingAssertion({
      testId: request.testId,
      originalLocator: request.originalLocator,
      mutation: 'overlapping-banners-label',
      outcome,
      reporter,
      assertion: async locator => {
        await locator.click();
        await expect(page).toHaveURL(new RegExp(`eventId=${eventB.id}`));
        expect(correctBannerLlm.calls).toBe(1);
      },
    });
  });
});

test('overlapping product price cell heals after HTML restructure and asserts highest discount', async ({ page }) => {
  await withOverlappingEvents(page, async ({ sharedProduct, eventB }) => {
    const highestPrice = new Intl.NumberFormat('vi-VN').format(Math.round(sharedProduct.price * 0.7));
    const lowerPrice = new Intl.NumberFormat('vi-VN').format(Math.round(sharedProduct.price * 0.8));

    await page.goto(`${baseUrl}/?sale=1&eventId=${eventB.id}#collection`);
    await expect(page.locator('.product-card .price')).toContainText(highestPrice);

    await page.locator('.product-card .price').evaluate(element => {
      element.classList.replace('price', 'event-pricing');
      const textNode = [...element.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())!;
      const box = document.createElement('div');
      box.className = 'price-box';
      const span = document.createElement('span');
      span.className = 'sale-price-value';
      span.textContent = textNode.textContent;
      box.append(span);
      textNode.replaceWith(box);
    });

    const llm = new FakeLlmClient(input => ({
      candidateId: input.candidates.find(candidate => candidate.attributes.class === 'sale-price-value')?.id ?? null,
      confidence: 0.95,
      reason: 'Highest-discount price cell inside product card',
    }));
    const outcome = await healLocator(
      page,
      { testId: 'SH-EVT-overlap-price-max', intent: 'Ô giá giảm cao nhất của sản phẩm trùng Event', action: 'locate', originalLocator: '.product-card .price', scopeLocator: '.product-card' },
      { mode: 'heal', llm },
    );
    await runHealingAssertion({
      testId: 'SH-EVT-overlap-price-max',
      originalLocator: '.product-card .price',
      mutation: 'nested-layout',
      outcome,
      reporter,
      assertion: async locator => {
        await expect(locator).toContainText(highestPrice);
        await expect(locator).not.toContainText(lowerPrice);
        expect(llm.calls).toBe(1);
      },
    });
  });
});

test('overlapping product showing lower discount heals locator but records BUSINESS_FAIL', async ({ page }) => {
  await withOverlappingEvents(page, async ({ sharedProduct, eventB }) => {
    const highestPrice = new Intl.NumberFormat('vi-VN').format(Math.round(sharedProduct.price * 0.7));
    const lowerPrice = new Intl.NumberFormat('vi-VN').format(Math.round(sharedProduct.price * 0.8));

    await page.goto(`${baseUrl}/?sale=1&eventId=${eventB.id}#collection`);
    await expect(page.locator('.product-card .price')).toContainText(highestPrice);

    // Simulate HTML change + business defect rendering the lower 20% discount instead of the winning 30% discount
    await page.locator('.product-card .price').evaluate((element, wrongDiscountText) => {
      element.classList.replace('price', 'event-pricing');
      const textNode = [...element.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())!;
      const span = document.createElement('span');
      span.className = 'sale-price-value';
      span.textContent = `${wrongDiscountText} ₫`;
      textNode.replaceWith(span);
    }, lowerPrice);

    const llm = new FakeLlmClient(input => ({
      candidateId: input.candidates.find(candidate => candidate.attributes.class === 'sale-price-value')?.id ?? null,
      confidence: 0.95,
      reason: 'Located price element without judging business correctness',
    }));
    const outcome = await healLocator(
      page,
      { testId: 'SH-EVT-overlap-price-defect', intent: 'Ô giá sau giảm của sản phẩm trùng Event', action: 'locate', originalLocator: '.product-card .price', scopeLocator: '.product-card' },
      { mode: 'heal', llm },
    );
    expect(outcome.status).toBe('HEALED');
    const statuses: string[] = [];
    await expect(
      runHealingAssertion({
        testId: 'SH-EVT-overlap-price-defect',
        originalLocator: '.product-card .price',
        mutation: 'business-defect',
        outcome,
        reporter: {
          async record(record) {
            await reporter.record(record);
            statuses.push(record.status);
          },
        },
        assertion: async locator => {
          await expect(locator).toContainText(highestPrice, { timeout: 1000 });
        },
      }),
    ).rejects.toThrow();
    expect(statuses).toEqual(['BUSINESS_FAIL']);
  });
});

// Real LLM: the intent states the purpose only and no expectedText is passed, because it would filter the candidates down to the answer.
const money = (value: number) => new Intl.NumberFormat('vi-VN').format(value);
const originalPriceIntent = 'Giá gốc trước khi giảm của sản phẩm';
const salePriceIntent = 'Giá bán sau khi giảm của sản phẩm';
const offerLinkIntent = 'Liên kết mở danh sách sản phẩm giảm giá của Event';

async function healWithRealLlm(page: Page, request: HealingRequest, mutation: string, check: (healed: Locator) => Promise<void>, onRecord?: (record: HealingReportRecord) => void) {
  const config = loadSelfHealingConfig(process.env);
  await expect(page.locator(request.originalLocator)).toHaveCount(0);
  const llm = new OpenAiCompatibleLlmClient({ baseUrl: config.baseUrl!, apiKey: config.apiKey!, model: config.model!, timeoutMs: config.timeoutMs });
  const outcome = await healLocator(page, request, { mode: 'heal', threshold: config.confidence, reporter, llm });
  expect(outcome.status).toBe('HEALED');
  await runHealingAssertion({ testId: request.testId, originalLocator: request.originalLocator, mutation, model: config.model, outcome, reporter: { async record(record) { await reporter.record(record); onRecord?.(record); } }, assertion: check });
}

/** The right element was found but shows a wrong value: only the business assertion may fail. */
async function expectBusinessFail(page: Page, request: HealingRequest, isTarget: (healed: Locator) => Promise<void>, correctText: string) {
  const statuses: string[] = [];
  let foundTarget = false;
  const error = await healWithRealLlm(page, request, 'business-defect', async healed => {
    await isTarget(healed);
    foundTarget = true;
    await expect(healed).toContainText(correctText, { timeout: 1000 });
  }, record => statuses.push(record.status)).then(() => undefined, (cause: unknown) => cause);
  // Timeouts, HTTP errors and wrong picks keep their own message.
  if (error && !foundTarget) throw error;
  expect(statuses).toEqual(['BUSINESS_FAIL']);
}

/** Same markup change for both sale-price cases; `text` replaces the shown price to simulate a defect. */
async function wrapSalePrice(page: Page, className: string, text?: string) {
  await page.locator('.product-card .price').evaluate((element, next) => {
    element.classList.replace('price', 'event-pricing');
    const node = [...element.childNodes].find(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())!;
    const span = document.createElement('span');
    span.className = next.className;
    span.textContent = next.text ?? node.textContent;
    node.replaceWith(span);
  }, { className, text });
}

test.describe('real LLM', () => {
  test.beforeEach(() => {
    test.skip(process.env.SELF_HEALING_MODE !== 'heal', 'Configure the LLM in .env.local to run the real demo.');
    test.setTimeout(Math.max(30_000, loadSelfHealingConfig(process.env).timeoutMs + 30_000));
  });

  for (const [testId, mutation] of [['SH-EVT-real', 'tag-and-class'], ['SH-EVT-class-only-real', 'class-only'], ['SH-EVT-nested-layout-real', 'nested-layout']] as [string, EventMutation][]) {
    test(`real LLM heals the original Event price after ${mutation} @real-llm`, async ({ page }) => {
      await withEvent(page, async ({ product }) => {
        await applyEventMutation(page, mutation);
        await healWithRealLlm(page, { testId, intent: originalPriceIntent, action: 'locate', originalLocator: '.product-card .price del', scopeLocator: '.discount-product' }, mutation, async healed => {
          await expect(healed).toHaveClass(/previous-price/);
          await expect(healed).toContainText(money(product.price));
        });
      });
    });
  }

  test('real LLM heals the discounted price @real-llm', async ({ page }) => {
    await withEvent(page, async ({ product }) => {
      await wrapSalePrice(page, 'sale-price');
      await healWithRealLlm(page, { testId: 'SH-EVT-discount-real', intent: salePriceIntent, action: 'locate', originalLocator: '.product-card .price', scopeLocator: '.product-card' }, 'nested-layout', healed => expect(healed).toContainText(money(Math.round(product.price * 0.75))));
    });
  });

  test('real LLM heals the Event banner @real-llm', async ({ page }) => {
    await withEvent(page, async ({ title }) => {
      await applyEventMutation(page, 'banner-structure');
      await healWithRealLlm(page, { testId: 'SH-EVT-banner-real', intent: 'Khối banner giới thiệu chương trình giảm giá', action: 'locate', originalLocator: '.sale-event-banner' }, 'banner-structure', async healed => {
        await expect(healed).toHaveClass(/event-hero/);
        await expect(healed.getByRole('img', { name: `Banner ${title}` })).toBeVisible();
      });
    });
  });

  test('real LLM heals the product button @real-llm', async ({ page }) => {
    await withEvent(page, async ({ product }) => {
      await applyEventMutation(page, 'product-button-label');
      await healWithRealLlm(page, { testId: 'SH-EVT-product-real', intent: 'Nút mở sản phẩm trong thẻ sản phẩm', action: 'click', originalLocator: `.product-card h3 button:has-text(${JSON.stringify(product.name)})`, scopeLocator: '.product-card' }, 'product-button-label', async healed => {
        await healed.click();
        await expect(page.getByRole('dialog', { name: `Chi tiết ${product.name}` })).toBeVisible();
      });
    });
  });

  test('real LLM heals the Event offer link @real-llm', async ({ page }) => {
    await withEvent(page, async () => {
      await applyEventMutation(page, 'semantic-label');
      await healWithRealLlm(page, { testId: 'SH-EVT-real-link', intent: offerLinkIntent, action: 'click', originalLocator: '.sale-event-banner a:has-text("Xem sản phẩm giảm giá")', scopeLocator: '.sale-event-banner' }, 'semantic-label', async healed => {
        await healed.click();
        await expect(page).toHaveURL(/eventId=/);
      });
    });
  });

  test('real LLM finds the original price but a wrong value is a business failure @real-llm', async ({ page }) => {
    await withEvent(page, async ({ product }) => {
      await applyEventMutation(page, 'business-defect');
      await expectBusinessFail(page, { testId: 'SH-EVT-business-real', intent: originalPriceIntent, action: 'locate', originalLocator: '.product-card .price del', scopeLocator: '.discount-product' }, healed => expect(healed).toHaveClass(/previous-price/), money(product.price));
    });
  });

  test('real LLM heals the offer link in the right overlapping Event banner @real-llm', async ({ page }) => {
    await withOverlappingEvents(page, async ({ eventA, eventB }) => {
      await page.goto(baseUrl);
      const scopeB = `.sale-event-banner[data-event-id="${eventB.id}"]`;
      for (const { id } of [eventA, eventB]) await page.locator(`.sale-event-banner[data-event-id="${id}"] a`).evaluate(link => { link.textContent = 'Khám phá ưu đãi'; });
      await healWithRealLlm(page, { testId: 'SH-EVT-overlap-banner-real', intent: offerLinkIntent, action: 'click', originalLocator: `${scopeB} a:has-text("Xem sản phẩm giảm giá")`, scopeLocator: scopeB }, 'overlapping-banners-label', async healed => {
        await healed.click();
        await expect(page).toHaveURL(new RegExp(`eventId=${eventB.id}`));
      });
    });
  });

  test('real LLM heals the highest-discount price of an overlapping product @real-llm', async ({ page }) => {
    await withOverlappingEvents(page, async ({ sharedProduct, eventB }) => {
      const highest = money(Math.round(sharedProduct.price * 0.7));
      await page.goto(`${baseUrl}/?sale=1&eventId=${eventB.id}#collection`);
      await expect(page.locator('.product-card .price')).toContainText(highest);
      await wrapSalePrice(page, 'sale-price-value');
      await healWithRealLlm(page, { testId: 'SH-EVT-overlap-price-max-real', intent: salePriceIntent, action: 'locate', originalLocator: '.product-card .price', scopeLocator: '.product-card' }, 'nested-layout', async healed => {
        await expect(healed).toContainText(highest);
        await expect(healed).not.toContainText(money(Math.round(sharedProduct.price * 0.8)));
      });
    });
  });

  test('real LLM finds the overlapping price but the lower discount is a business failure @real-llm', async ({ page }) => {
    await withOverlappingEvents(page, async ({ sharedProduct, eventB }) => {
      const [highest, lower] = [money(Math.round(sharedProduct.price * 0.7)), money(Math.round(sharedProduct.price * 0.8))];
      await page.goto(`${baseUrl}/?sale=1&eventId=${eventB.id}#collection`);
      await expect(page.locator('.product-card .price')).toContainText(highest);
      await wrapSalePrice(page, 'sale-price-value', `${lower} ₫`);
      await expectBusinessFail(page, { testId: 'SH-EVT-overlap-price-defect-real', intent: salePriceIntent, action: 'locate', originalLocator: '.product-card .price', scopeLocator: '.product-card' }, healed => expect(healed).toContainText(lower), highest);
    });
  });
});
