import { expect, test, type Locator, type Page } from '@playwright/test';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { FakeLlmClient, OpenAiCompatibleLlmClient } from '../self-healing/llm-client.ts';
import { healLocator } from '../self-healing/heal-locator.ts';
import { loadSelfHealingConfig } from '../self-healing/config.ts';
import { JsonHealingReporter } from '../self-healing/reporter.ts';
import { runHealingAssertion } from '../self-healing/lifecycle.ts';
import { requireOkResponse, runWithCleanup } from '../self-healing/event-fixture-cleanup.ts';
import type { CandidateElement, HealingReportRecord, HealingRequest, LlmClient } from '../self-healing/types.ts';

const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3100';
const password = '12345678';
const admin = 'test.admin@gmail.com';
const customer = 'test.customer1@gmail.com';
const cartKey = 'forme-cart:user:00000000-0000-4000-8000-000000000002';

test.skip(({ browserName }) => browserName !== 'chromium', 'Shares fixture accounts with the Event self-healing suite.');
// The config uses one worker, so tests still run one at a time; a failed test must not skip the ones after it.
test.describe.configure({ mode: 'default' });

const reporter = new JsonHealingReporter(join('project-support', 'self-healing-results', `${Date.now()}-site`));

type CartLine = { productId: string; color: string; size: string; quantity: number };
type Scenario = {
  request: HealingRequest;
  mutation: string;
  /** Opens the page and proves the original locator works before the UI changes. */
  open(page: Page): Promise<void>;
  /** Simulates a UI refactor that keeps the feature working. */
  mutate(page: Page): Promise<void>;
  /** What a correct LLM would choose; only used by the fake client. */
  pick(candidate: CandidateElement): boolean;
  /** Uses the healed element and checks the business outcome. */
  check(page: Page, healed: Locator): Promise<void>;
};

async function loginAs(page: Page, email: string) {
  requireOkResponse(await page.request.post(`${baseUrl}/api/auth/login`, { headers: { Origin: baseUrl }, data: { email, password } }), `Login ${email}`);
}

async function product(page: Page, id: string) {
  const catalog = await (await page.request.get(`${baseUrl}/api/catalog`)).json();
  const found = catalog.data.products.find((entry: { id: string }) => entry.id === id);
  expect(found, `Fixture product ${id}`).toBeTruthy();
  return found as { id: string; name: string; price: number; colors: string[] };
}

async function line(page: Page, id: string): Promise<CartLine> {
  return { productId: id, color: (await product(page, id)).colors[0], size: 'S', quantity: 1 };
}

const readCart = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]') as CartLine[], cartKey);

async function openCart(page: Page, items: CartLine[]) {
  await loginAs(page, customer);
  await page.goto(`${baseUrl}/cart`);
  await page.evaluate(({ key, value }) => { localStorage.setItem(key, JSON.stringify(value)); sessionStorage.clear(); }, { key: cartKey, value: items });
  await page.reload();
  await expect(page.locator('.cart-item')).toHaveCount(items.length);
}

async function openCheckout(page: Page) {
  await openCart(page, [await line(page, 'test-product-01')]);
  await page.locator('.cart-summary > button').click();
  await expect(page.locator('.cart-checkout form')).toBeVisible();
}

/** Changes only the text node, so React keeps updating the same button afterwards. */
async function relabel(target: Locator, text: string) {
  await target.evaluate((element, next) => {
    const node = [...element.childNodes].find(child => child.nodeType === Node.TEXT_NODE && child.textContent?.trim());
    if (!node) throw new Error('Button text missing');
    node.nodeValue = next;
  }, text);
}

async function setAttributes(target: Locator, attributes: Record<string, string>) {
  await target.evaluate((element, next) => { for (const [name, value] of Object.entries(next)) element.setAttribute(name, value); }, attributes);
}

async function requireDemo(page: Page) {
  const config = await (await page.request.get(`${baseUrl}/api/payments/vnpay/availability`)).json();
  test.skip(!config.demo, 'Requires npm run demo:vnpay instead of npm run test:app.');
}

async function runScenario(page: Page, scenario: Scenario, llm: LlmClient, options: { threshold?: number; model?: string } = {}) {
  const { request } = scenario;
  await scenario.open(page);
  await expect(page.locator(request.originalLocator)).toHaveCount(1);
  await scenario.mutate(page);
  await expect(page.locator(request.originalLocator)).toHaveCount(0);
  const outcome = await healLocator(page, request, { mode: 'heal', llm, reporter, threshold: options.threshold });
  expect(outcome.status).toBe('HEALED');
  await runHealingAssertion({ testId: request.testId, originalLocator: request.originalLocator, mutation: scenario.mutation, model: options.model, outcome, reporter, assertion: healed => scenario.check(page, healed) });
}

const fake = (scenario: Scenario) => new FakeLlmClient(input => ({ candidateId: input.candidates.find(scenario.pick)?.id ?? null, confidence: 0.95, reason: 'Fake choice' }));

const loginEmail: Scenario = {
  request: { testId: 'SH-LOGIN-email', intent: 'Ô nhập email để đăng nhập', action: 'fill', originalLocator: '.auth-form input[placeholder="ban@gmail.com"]', scopeLocator: '.auth-form' },
  mutation: 'input-attributes',
  open: async page => { await page.goto(`${baseUrl}/account`); },
  mutate: page => setAttributes(page.locator('.auth-form input[name="email"]'), { placeholder: 'Nhập địa chỉ của bạn', class: 'field-control' }),
  pick: candidate => candidate.attributes.type === 'email',
  check: async (page, healed) => {
    await healed.fill(customer);
    await page.locator('.auth-form input[type="password"]').fill(password);
    await page.locator('.auth-form button[type="submit"]').click();
    await expect.poll(async () => (await (await page.request.get(`${baseUrl}/api/auth/session`)).json()).data?.user?.email).toBe(customer);
  },
};

const loginSubmit: Scenario = {
  request: { testId: 'SH-LOGIN-submit', intent: 'Nút gửi biểu mẫu để đăng nhập', action: 'click', originalLocator: '.auth-form button:has-text("Đăng nhập")', scopeLocator: '.auth-form' },
  mutation: 'button-label',
  open: loginEmail.open,
  mutate: page => relabel(page.locator('.auth-form button[type="submit"]'), 'Vào tài khoản'),
  pick: candidate => candidate.tag === 'button' && candidate.text === 'Vào tài khoản',
  check: async (page, healed) => {
    await page.locator('.auth-form input[type="email"]').fill(customer);
    await page.locator('.auth-form input[type="password"]').fill(password);
    await healed.click();
    await expect.poll(async () => (await (await page.request.get(`${baseUrl}/api/auth/session`)).json()).data?.user?.email).toBe(customer);
  },
};

const addToCart: Scenario = {
  request: { testId: 'SH-CART-add', intent: 'Nút đưa sản phẩm đang xem vào giỏ hàng', action: 'click', originalLocator: '.product-detail button:has-text("Thêm vào giỏ hàng")', scopeLocator: '.product-detail' },
  mutation: 'button-label',
  open: async page => {
    await openCart(page, []);
    const { name } = await product(page, 'test-product-01');
    await page.goto(`${baseUrl}/#collection`);
    await page.locator('.product-card h3 button').filter({ hasText: name }).first().click();
    await expect(page.getByRole('dialog', { name: `Chi tiết ${name}` })).toBeVisible();
  },
  mutate: page => relabel(page.locator('.product-detail .detail-copy > button.primary-button'), 'Cho vào túi'),
  pick: candidate => candidate.text === 'Cho vào túi',
  check: async (page, healed) => {
    await healed.click();
    await expect.poll(async () => (await readCart(page)).map(({ productId, quantity }) => ({ productId, quantity }))).toEqual([{ productId: 'test-product-01', quantity: 1 }]);
  },
};

const checkoutPhone: Scenario = {
  request: { testId: 'SH-CHECKOUT-phone', intent: 'Ô nhập số điện thoại người nhận hàng', action: 'fill', originalLocator: '.checkout-fields input[placeholder="0901234567"]', scopeLocator: '.checkout-fields' },
  mutation: 'input-attributes',
  open: openCheckout,
  mutate: page => setAttributes(page.locator('.checkout-fields input[name="phone"]'), { placeholder: 'Số liên hệ khi giao', type: 'text' }),
  pick: candidate => candidate.attributes.name === 'phone',
  check: async (page, healed) => {
    await page.locator('.checkout-fields input[name="name"]').fill('An Nguyen');
    await page.locator('.checkout-fields input[name="address"]').fill('123 Test Street');
    await healed.fill('0901234567');
    const [response] = await Promise.all([
      page.waitForResponse(entry => entry.url() === `${baseUrl}/api/orders` && entry.request().method() === 'POST'),
      page.locator('.cart-checkout form button[type="submit"]').click(),
    ]);
    const body = await response.json();
    await runWithCleanup(async () => {
      expect(response.ok()).toBeTruthy();
      expect(response.request().postDataJSON()).toMatchObject({ phone: '0901234567', fullName: 'An Nguyen', address: '123 Test Street' });
      await expect(page.locator('.checkout-success')).toBeVisible();
    }, async () => {
      if (body.data?.order?.id) requireOkResponse(await page.request.patch(`${baseUrl}/api/orders/${body.data.order.id}`, { headers: { Origin: baseUrl }, data: { orderStatus: 'CANCELLED' } }), 'Cancel test order');
    });
  },
};

const checkoutTransfer: Scenario = {
  request: { testId: 'SH-CHECKOUT-transfer', intent: 'Lựa chọn thanh toán bằng chuyển khoản', action: 'click', originalLocator: '.payment-methods input[value="VNPAY"]', scopeLocator: '.payment-methods' },
  mutation: 'input-attributes',
  open: async page => { await requireDemo(page); await openCheckout(page); await expect(page.locator('.payment-methods input')).toHaveCount(2); },
  mutate: page => setAttributes(page.locator('.payment-methods input[value="VNPAY"]'), { value: 'BANK_TRANSFER', 'data-testid': 'pay-by-transfer' }),
  pick: candidate => candidate.attributes['data-testid'] === 'pay-by-transfer',
  check: async (page, healed) => {
    await healed.click();
    await expect(page.getByRole('radio', { name: 'Chuyển khoản' })).toBeChecked();
    await expect(page.locator('.cart-checkout form button[type="submit"]')).toContainText('Tạo mã QR');
  },
};

const confirmTransfer: Scenario = {
  request: { testId: 'SH-QR-confirm', intent: 'Nút xác nhận đã thanh toán đơn hàng', action: 'click', originalLocator: '.demo-payment-actions button:has-text("Xác nhận thanh toán")', scopeLocator: '.payment-card' },
  mutation: 'button-label',
  open: async page => {
    await requireDemo(page);
    const item = await line(page, 'test-product-01');
    await openCart(page, [item]);
    const response = await page.request.post(`${baseUrl}/api/orders`, {
      headers: { Origin: baseUrl, 'X-Checkout-Customer-Id': '00000000-0000-4000-8000-000000000002' },
      data: { idempotencyKey: randomUUID(), paymentMethod: 'VNPAY', fullName: 'An Nguyen', phone: '0901234567', address: '123 Test Street', items: [{ ...item, expectedUnitPrice: (await product(page, item.productId)).price }] },
    });
    requireOkResponse(response, 'Create transfer order');
    const { txnRef } = (await response.json()).data.payment;
    await page.goto(`${baseUrl}/payment/vnpay/demo?txnRef=${txnRef}`);
    await expect(page.getByRole('img', { name: 'Mã QR chuyển khoản' })).toBeVisible();
  },
  mutate: page => relabel(page.locator('.demo-payment-actions .primary-button'), 'Tôi đã chuyển tiền'),
  pick: candidate => candidate.text === 'Tôi đã chuyển tiền',
  check: async (page, healed) => {
    const txnRef = new URL(page.url()).searchParams.get('txnRef');
    await healed.click();
    await expect.poll(async () => (await (await page.request.get(`${baseUrl}/api/payments/vnpay/status?txnRef=${txnRef}`)).json()).data?.paymentStatus).toBe('PAID');
  },
};

const adminCreate: Scenario = {
  request: { testId: 'SH-ADMIN-create-event', intent: 'Nút mở biểu mẫu tạo Event giảm giá mới', action: 'click', originalLocator: '.event-page button:has-text("Tạo Event")', scopeLocator: '.event-page' },
  mutation: 'button-label',
  open: async page => { await loginAs(page, admin); await page.goto(`${baseUrl}/admin/events`); await expect(page.locator('.admin-report > [role="status"]')).toHaveCount(0); },
  mutate: page => relabel(page.locator('.admin-page-heading button'), 'Thêm chương trình '),
  pick: candidate => candidate.text.startsWith('Thêm chương trình'),
  check: async (page, healed) => {
    await healed.click();
    await expect(page.getByRole('dialog', { name: 'Tạo Event giảm giá' })).toBeVisible();
  },
};

const adminSearch: Scenario = {
  request: { testId: 'SH-ADMIN-product-search', intent: 'Ô nhập từ khóa tìm sản phẩm để thêm vào Event', action: 'fill', originalLocator: '#event-product-search', scopeLocator: '.event-dialog' },
  mutation: 'input-attributes',
  open: async page => { await adminCreate.open(page); await page.locator('.admin-page-heading button').click(); await expect(page.locator('.event-dialog')).toBeVisible(); },
  mutate: page => setAttributes(page.locator('#event-product-search'), { id: 'promo-keyword' }),
  pick: candidate => candidate.attributes.type === 'search',
  check: async (page, healed) => {
    const { name } = await product(page, 'test-product-01');
    await healed.fill(name);
    await page.locator('.event-dialog').getByRole('button', { name: 'Tìm sản phẩm', exact: true }).click();
    await expect(page.locator('.event-search-results li').first()).toContainText(name);
  },
};

for (const [title, scenario] of [
  ['login email field heals and signs the customer in', loginEmail],
  ['login button heals after its label changes', loginSubmit],
  ['add-to-cart button heals and adds the right product', addToCart],
  ['checkout phone field heals and the order keeps the phone number', checkoutPhone],
  ['transfer option heals and switches checkout to QR payment', checkoutTransfer],
  ['QR confirm button heals and marks the payment as paid', confirmTransfer],
  ['admin create-Event button heals and opens the editor', adminCreate],
  ['admin product search field heals and returns the product', adminSearch],
] as const) {
  test(title, async ({ page }) => {
    const llm = fake(scenario);
    await runScenario(page, scenario, llm);
    expect(llm.calls).toBe(1);
  });
}

const removedSubmit = async (page: Page) => {
  await page.goto(`${baseUrl}/account`);
  await expect(page.locator(loginSubmit.request.originalLocator)).toHaveCount(1);
  await page.locator('.auth-form button[type="submit"]').evaluate(element => element.remove());
};
const removedRequest: HealingRequest = { ...loginSubmit.request, testId: 'SH-BAD-removed', refusalExpected: true };

async function expectRejected(page: Page, request: HealingRequest, llm: LlmClient, code: string) {
  const records: HealingReportRecord[] = [];
  await expect(healLocator(page, request, { mode: 'heal', llm, reporter: { async record(record) { records.push(record); await reporter.record(record); } } })).rejects.toMatchObject({ code });
  expect(records).toHaveLength(1);
  expect(records[0].errorCode).toBe(code);
  // A failed attempt must leave no markers behind for the next one.
  await expect(page.locator('[data-self-heal-candidate]')).toHaveCount(0);
  return records[0];
}

test('removed button is refused instead of replaced by another element', async ({ page }) => {
  await removedSubmit(page);
  const llm = new FakeLlmClient(() => ({ candidateId: null, confidence: 0.9, reason: 'No submit button left' }));
  const record = await expectRejected(page, removedRequest, llm, 'LLM_REFUSED');
  expect(record).toMatchObject({ status: 'FAIL', refused: true, refusalExpected: true });
  await expect(page).toHaveURL(`${baseUrl}/account`);
});

test('unsure LLM answer is rejected as LOW_CONFIDENCE even when it points at the right field', async ({ page }) => {
  await loginEmail.open(page);
  await loginEmail.mutate(page);
  const llm = new FakeLlmClient(input => ({ candidateId: input.candidates.find(loginEmail.pick)!.id, confidence: 0.79, reason: 'Not sure' }));
  await expectRejected(page, { ...loginEmail.request, testId: 'SH-BAD-low-confidence' }, llm, 'LOW_CONFIDENCE');
  await expect(page.locator('.auth-form input[type="email"]')).toHaveValue('');
});

test('LLM timeout fails the lookup and leaves the login page usable', async ({ page }) => {
  await loginSubmit.open(page);
  await loginSubmit.mutate(page);
  let calls = 0;
  const hangingFetch: typeof fetch = (_url, init) => new Promise((_resolve, reject) => {
    calls += 1;
    init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  const llm = new OpenAiCompatibleLlmClient({ baseUrl: 'https://llm.invalid/v1', apiKey: 'unused', model: 'unused', timeoutMs: 200 }, hangingFetch);
  await expectRejected(page, { ...loginSubmit.request, testId: 'SH-BAD-timeout' }, llm, 'LLM_TIMEOUT');
  expect(calls).toBe(1);
  await loginSubmit.check(page, page.locator('.auth-form button[type="submit"]'));
});

async function openTwinButtons(page: Page) {
  const [keep, remove] = [await line(page, 'test-product-01'), await line(page, 'test-product-02')];
  await openCart(page, [keep, remove]);
  const { name } = await product(page, remove.productId);
  const originalLocator = `.cart-item button[aria-label^=${JSON.stringify(`Xóa ${name}`)}]`;
  await expect(page.locator(originalLocator)).toHaveCount(1);
  for (const button of await page.locator('.cart-item .remove-item').all()) await setAttributes(button, { 'aria-label': 'Bỏ khỏi giỏ' });
  await expect(page.locator(originalLocator)).toHaveCount(0);
  const request: HealingRequest = { testId: 'SH-BAD-twin-buttons', intent: `Nút xóa ${name}`, action: 'click', originalLocator, scopeLocator: '.cart-item:nth-child(2)' };
  return { keep, request };
}

test('two identical remove buttons: the other product is rejected and only the intended one is removed', async ({ page }) => {
  const { keep, request } = await openTwinButtons(page);
  const isRemove = (candidate: CandidateElement) => candidate.label === 'Bỏ khỏi giỏ';

  const wrong: LlmClient = {
    decide: async input => {
      const chosen = input.candidates.find(isRemove)!;
      // Point the chosen marker at the identical button of the first product.
      await page.evaluate(id => {
        document.querySelector(`[data-self-heal-candidate="${id}"]`)!.removeAttribute('data-self-heal-candidate');
        document.querySelector('.cart-item:nth-child(1) .remove-item')!.setAttribute('data-self-heal-candidate', id);
      }, chosen.id);
      return { candidateId: chosen.id, confidence: 0.96, reason: 'Identical button of another product' };
    },
  };
  await expectRejected(page, request, wrong, 'SCOPE_MISMATCH');
  expect(await readCart(page)).toHaveLength(2);

  const llm = new FakeLlmClient(input => ({ candidateId: input.candidates.find(isRemove)?.id ?? null, confidence: 0.96, reason: 'Remove button of the second product' }));
  const outcome = await healLocator(page, request, { mode: 'heal', llm, reporter });
  await runHealingAssertion({ testId: request.testId, originalLocator: request.originalLocator, mutation: 'twin-buttons', outcome, reporter, assertion: async healed => {
    await healed.click();
    await expect.poll(async () => (await readCart(page)).map(entry => entry.productId)).toEqual([keep.productId]);
  } });
});

// Real LLM: intents describe the purpose only, never the new class, label or attribute.
function realLlm() {
  test.skip(process.env.SELF_HEALING_MODE !== 'heal', 'Configure the LLM in .env.local to run the real demo.');
  const config = loadSelfHealingConfig(process.env);
  test.setTimeout(Math.max(30_000, config.timeoutMs + 30_000));
  return { config, llm: new OpenAiCompatibleLlmClient({ baseUrl: config.baseUrl!, apiKey: config.apiKey!, model: config.model!, timeoutMs: config.timeoutMs }) };
}

for (const [title, scenario] of [
  ['real LLM heals the login email field @real-llm', loginEmail],
  ['real LLM heals the login button @real-llm', loginSubmit],
  ['real LLM heals the add-to-cart button @real-llm', addToCart],
  ['real LLM heals the checkout phone field @real-llm', checkoutPhone],
  ['real LLM heals the transfer option @real-llm', checkoutTransfer],
  ['real LLM heals the QR confirm button @real-llm', confirmTransfer],
  ['real LLM heals the admin create-Event button @real-llm', adminCreate],
  ['real LLM heals the admin product search field @real-llm', adminSearch],
] as const) {
  test(title, async ({ page }) => {
    const { config, llm } = realLlm();
    await runScenario(page, { ...scenario, request: { ...scenario.request, testId: `${scenario.request.testId}-real` } }, llm, { threshold: config.confidence, model: config.model });
  });
}

test('real LLM refuses when the login button was removed @real-llm', async ({ page }) => {
  const { llm } = realLlm();
  await removedSubmit(page);
  await expectRejected(page, { ...removedRequest, testId: 'SH-BAD-removed-real' }, llm, 'LLM_REFUSED');
});

test('real LLM removes only the intended product when remove buttons look identical @real-llm', async ({ page }) => {
  const { config, llm } = realLlm();
  const { keep, request } = await openTwinButtons(page);
  const testId = `${request.testId}-real`;
  const outcome = await healLocator(page, { ...request, testId }, { mode: 'heal', llm, reporter, threshold: config.confidence });
  await runHealingAssertion({ testId, originalLocator: request.originalLocator, mutation: 'twin-buttons', model: config.model, outcome, reporter, assertion: async healed => {
    await healed.click();
    await expect.poll(async () => (await readCart(page)).map(entry => entry.productId)).toEqual([keep.productId]);
  } });
});
