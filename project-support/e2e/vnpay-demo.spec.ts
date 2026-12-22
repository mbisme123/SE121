import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';

const demoOrigin = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3100';
const CUSTOMER_1_ID = '00000000-0000-4000-8000-000000000002';
const CART_KEY_1 = `forme-cart:user:${CUSTOMER_1_ID}`;

test.use({ baseURL: demoOrigin });

let testDbPool: Pool | null = null;
function getTestDb(): Pool {
  if (testDbPool) return testDbPool;
  const uri = process.env.TEST_DATABASE_URL;
  if (!uri) throw new Error('TEST_DATABASE_URL is required for VNPay demo E2E tests');
  const testUrl = new URL(uri);
  const developmentUrl = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
  if (!testUrl.pathname.endsWith('_test') || testUrl.pathname === developmentUrl?.pathname) {
    throw new Error('VNPay demo E2E tests require a dedicated _test database');
  }
  testDbPool = createPool({ uri, supportBigNumbers: true, bigNumberStrings: true });
  return testDbPool;
}

test.afterAll(async () => {
  if (testDbPool) {
    await testDbPool.end();
    testDbPool = null;
  }
});

async function variantStock(productId: string, color: string, size: string): Promise<number> {
  const [rows] = await getTestDb().execute<(RowDataPacket & { quantity: number })[]>(
    `SELECT s.quantity
     FROM inventory_color_sizes s
     JOIN inventory_colors c ON c.id = s.color_id
     WHERE c.inventory_id = ? AND c.name = ? AND s.size = ?`,
    [productId, color, size],
  );
  return Number(rows[0]?.quantity ?? 0);
}

async function loginAs(page: Page, email: string, password = '12345678') {
  const res = await page.request.post('/api/auth/login', {
    headers: { Origin: demoOrigin },
    data: { email, password },
  });
  expect(res.ok()).toBeTruthy();
}

async function fetchCatalogProduct(page: Page, productId: string) {
  const catalog = await (await page.request.get('/api/catalog')).json();
  const product = catalog.data.products.find((entry: { id: string }) => entry.id === productId);
  expect(product).toBeTruthy();
  return product as {
    id: string;
    price: number;
    colors: string[];
    sizes: string[];
    colorSizeQuantities?: Record<string, Record<string, number>>;
  };
}

async function startSimulatedCheckout(
  page: Page,
  items: { productId: string; color: string; size: string; quantity: number }[],
) {
  await page.goto('/cart');
  await page.evaluate(
    ({ key, value }) => {
      localStorage.setItem(key, JSON.stringify(value));
      sessionStorage.clear();
    },
    { key: CART_KEY_1, value: items },
  );
  await page.reload();
  await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen');
  await page.locator('input[name="phone"]').fill('0901234567');
  await page.locator('input[name="address"]').fill('123 Test Street');
  await page.getByRole('radio', { name: /Chuyển khoản/ }).check();
  await page.getByRole('button', { name: /Tạo mã QR/ }).click();
  await page.waitForURL(url => url.pathname === '/payment/vnpay/demo' && Boolean(url.searchParams.get('txnRef')));
  const txnRef = new URL(page.url()).searchParams.get('txnRef')!;
  expect(txnRef).toMatch(/^[A-Za-z0-9]{1,100}$/);
  return txnRef;
}

test('localhost confirm: preserves cart while pending, keeps deadline on reload, deducts once on PAID, and redirects to home after 5s', async ({ page }) => {
  const config = await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo, 'Requires npm run demo:vnpay');

  await loginAs(page, 'test.customer1@gmail.com');
  const productA = await fetchCatalogProduct(page, 'test-product-01');
  const productB = await fetchCatalogProduct(page, 'test-product-02');
  const colorA = productA.colors[0];
  const colorB = productB.colors[0];
  const sizeA = 'S';
  const sizeB = 'S';
  const stockBefore = await variantStock(productA.id, colorA, sizeA);
  expect(stockBefore).toBeGreaterThanOrEqual(2);

  const itemA = { productId: productA.id, color: colorA, size: sizeA, quantity: 2 };
  const txnRef = await startSimulatedCheckout(page, [itemA]);

  // Cart is NOT cleared on redirect to QR page.
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), CART_KEY_1)).toEqual([itemA]);

  // QR screen shows amount, local SVG QR, countdown <= 05:00, and primary Confirm + Cancel buttons.
  await expect(page.getByRole('heading', { name: 'Chuyển khoản', exact: true })).toBeVisible();
  await expect(page.getByTestId('payment-amount')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Mã QR chuyển khoản' })).toBeVisible();
  const countdownText = (await page.getByTestId('payment-countdown').textContent())?.trim() ?? '';
  expect(countdownText).toMatch(/^0[0-5]:[0-5]\d$/);
  await expect(page.getByRole('button', { name: 'Xác nhận thanh toán' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hủy' })).toBeVisible();

  // Reloading keeps the exact server-stored deadline instead of resetting to 05:00.
  const statusBeforeReload = (await (await page.request.get(`/api/payments/vnpay/status?txnRef=${txnRef}`)).json()).data;
  await page.waitForTimeout(1100);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Chuyển khoản', exact: true })).toBeVisible();
  const statusAfterReload = (await (await page.request.get(`/api/payments/vnpay/status?txnRef=${txnRef}`)).json()).data;
  expect(statusAfterReload.expiresAt).toBe(statusBeforeReload.expiresAt);
  const afterReloadTimer = (await page.getByTestId('payment-countdown').textContent())?.trim() ?? '';
  expect(afterReloadTimer).not.toBe('05:00');

  // Simulate adding 1 extra unit of itemA and 1 unit of itemB while awaiting payment.
  const expandedCart = [
    { ...itemA, quantity: 3 },
    { productId: productB.id, color: colorB, size: sizeB, quantity: 1 },
  ];
  await page.evaluate(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: CART_KEY_1, value: expandedCart });

  // Confirm payment before deadline.
  await page.getByRole('button', { name: 'Xác nhận thanh toán' }).click();
  await expect(page.getByRole('heading', { name: 'Thanh toán thành công' })).toBeVisible();
  await expect(page.getByTestId('redirect-notice')).toBeVisible();

  // Still on result screen before the 5-second mark.
  await page.waitForTimeout(2000);
  expect(new URL(page.url()).pathname).toBe('/payment/vnpay/demo');

  // Auto-navigates to / after 5 seconds.
  await expect(page).toHaveURL(url => url.pathname === '/', { timeout: 6000 });

  // Purchased quantity (2) deducted ONCE; extra unit (1) + newly added product (1) preserved.
  const expectedRemaining = [
    { ...itemA, quantity: 1 },
    { productId: productB.id, color: colorB, size: sizeB, quantity: 1 },
  ];
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), CART_KEY_1)).toEqual(expectedRemaining);
  expect(await variantStock(productA.id, colorA, sizeA)).toBe(stockBefore - 2);

  // Revisiting the result page must keep Thanh toán thành công and must NOT deduct a second time.
  await page.goto(`/payment/vnpay/demo?txnRef=${txnRef}`);
  await expect(page.getByRole('heading', { name: 'Thanh toán thành công' })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), CART_KEY_1)).toEqual(expectedRemaining);
});

test('localhost cancel: restores sold-out variant stock once, preserves cart across catalog loads, and redirects to home after 5s', async ({ page, context }) => {
  const config = await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo, 'Requires npm run demo:vnpay');

  await loginAs(page, 'test.customer1@gmail.com');
  const product = await fetchCatalogProduct(page, 'test-product-01');
  const color = product.colors[0];
  const size = 'L';
  const stockBefore = await variantStock(product.id, color, size);
  expect(stockBefore).toBeGreaterThanOrEqual(1);

  const item = { productId: product.id, color, size, quantity: stockBefore };
  const txnRef = await startSimulatedCheckout(page, [item]);

  // All remaining stock for size L is now held (0 in DB).
  expect(await variantStock(product.id, color, size)).toBe(0);

  // Opening /cart in another tab while live stock is 0 must still preserve the customer's reserved cart items.
  const cartTab = await context.newPage();
  await cartTab.goto('/cart');
  await expect(cartTab.locator('.cart-item')).toHaveCount(1);
  expect(await cartTab.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), CART_KEY_1)).toEqual([item]);
  await cartTab.close();

  // Cancel payment on the QR screen.
  await page.getByRole('button', { name: 'Hủy' }).click();
  await expect(page.getByRole('heading', { name: 'Thanh toán thất bại' })).toBeVisible();
  expect(await variantStock(product.id, color, size)).toBe(stockBefore);

  // Status persists as cancelled after server confirmation.
  const status = (await (await page.request.get(`/api/payments/vnpay/status?txnRef=${txnRef}`)).json()).data;
  expect(status.paymentStatus).toBe('EXPIRED');
  expect(status.orderStatus).toBe('CANCELLED');
  expect(status.failureReason).toBe('cancelled');

  // Remains on result screen before 5s, then redirects to /.
  await page.waitForTimeout(2000);
  expect(new URL(page.url()).pathname).toBe('/payment/vnpay/demo');
  await expect(page).toHaveURL(url => url.pathname === '/', { timeout: 6000 });

  // Cart still retains the exact cancelled item & quantity on home.
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), CART_KEY_1)).toEqual([item]);
});

test('localhost timeout: expires automatically, rejects late confirm, restores stock, keeps cart, and redirects after 5s', async ({ page }) => {
  const realTime = process.env.VNPAY_DEMO_REAL_TIMEOUT === '1';
  if (realTime) test.setTimeout(350_000);
  const config = await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo, 'Requires npm run demo:vnpay');

  await loginAs(page, 'test.customer1@gmail.com');
  const product = await fetchCatalogProduct(page, 'test-product-01');
  const color = product.colors[0];
  const size = 'XL';
  const stockBefore = await variantStock(product.id, color, size);
  expect(stockBefore).toBeGreaterThanOrEqual(1);

  const item = { productId: product.id, color, size, quantity: 1 };
  const txnRef = await startSimulatedCheckout(page, [item]);
  expect(await variantStock(product.id, color, size)).toBe(stockBefore - 1);

  let deadline: number | undefined;
  if (realTime) {
    const [rows] = await getTestDb().execute<RowDataPacket[]>(
      'SELECT created_at, expires_at FROM payment_attempts WHERE txn_ref = ?', [txnRef],
    );
    deadline = Number(rows[0].expires_at);
    expect(deadline - Number(rows[0].created_at)).toBe(300_000);
  } else {
    await getTestDb().execute('UPDATE payment_attempts SET expires_at = ? WHERE txn_ref = ?', [Date.now() + 1500, txnRef]);
  }
  await page.reload();
  if (deadline !== undefined) {
    await expect(page.getByTestId('payment-countdown')).toHaveAttribute('datetime', new Date(deadline).toISOString());
  }

  // At expiry, UI automatically finalizes via POST and displays both required failure strings.
  await expect(page.getByRole('heading', { name: 'Thanh toán thất bại' })).toBeVisible({ timeout: realTime ? 310_000 : 6000 });
  if (deadline !== undefined) expect(Date.now()).toBeGreaterThanOrEqual(deadline);
  await expect(page.getByText(/Đã hết thời gian thanh toán/)).toBeVisible();
  expect(await variantStock(product.id, color, size)).toBe(stockBefore);

  // Late confirm request is rejected by the server.
  const lateConfirm = await page.request.post('/api/payments/vnpay/demo', {
    headers: { Origin: demoOrigin },
    data: { txnRef, action: 'confirm' },
  });
  expect(lateConfirm.status()).toBe(409);
  expect((await lateConfirm.json()).error.code).toBe('PAYMENT_EXPIRED');

  // Auto-redirects to / after 5s and cart remains intact.
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe('/payment/vnpay/demo');
  await expect(page).toHaveURL(url => url.pathname === '/', { timeout: 6500 });
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), CART_KEY_1)).toEqual([item]);
});

test('closed-tab overdue order is expired by local sweeper, foreign/cross-origin demo calls are blocked, and COD checkout works', async ({ page }) => {
  const config = await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo, 'Requires npm run demo:vnpay');

  await loginAs(page, 'test.customer1@gmail.com');
  const product = await fetchCatalogProduct(page, 'test-product-02');
  const color = product.colors[0];
  const size = 'M';
  const stockBefore = await variantStock(product.id, color, size);
  expect(stockBefore).toBeGreaterThanOrEqual(2);

  // Create pending VNPAY order via API (no QR tab opened) and check security guards.
  const checkout = await page.request.post('/api/orders', {
    headers: { Origin: demoOrigin },
    data: {
      idempotencyKey: randomUUID(),
      paymentMethod: 'VNPAY',
      fullName: 'Test User',
      phone: '0900000000',
      address: '123 Test Street',
      items: [{ productId: product.id, color, size, quantity: 1 }],
    },
  });
  expect(checkout.status()).toBe(201);
  const txnRef = (await checkout.json()).data.payment.txnRef as string;
  expect(await variantStock(product.id, color, size)).toBe(stockBefore - 1);

  expect((await page.request.post('/api/payments/vnpay/demo', { headers: { Origin: 'http://example.test' }, data: { txnRef, action: 'confirm' } })).status()).toBe(403);
  await loginAs(page, 'test.customer2@gmail.com');
  expect((await page.request.post('/api/payments/vnpay/demo', { headers: { Origin: demoOrigin }, data: { txnRef, action: 'confirm' } })).status()).toBe(404);
  await loginAs(page, 'test.customer1@gmail.com');

  // Backdate expires_at into the past with NO QR page open; the demo server's local sweeper expires it and restores stock.
  await getTestDb().execute('UPDATE payment_attempts SET expires_at = ? WHERE txn_ref = ?', [Date.now() - 2000, txnRef]);
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`/api/payments/vnpay/status?txnRef=${txnRef}`);
        return (await res.json()).data.paymentStatus;
      },
      { timeout: 10_000, intervals: [500, 1000] },
    )
    .toBe('EXPIRED');
  expect(await variantStock(product.id, color, size)).toBe(stockBefore);

  // Verify COD checkout still works end-to-end and clears cart.
  await page.goto('/cart');
  await page.evaluate(
    ({ key, value }) => {
      localStorage.setItem(key, JSON.stringify(value));
      sessionStorage.clear();
    },
    { key: CART_KEY_1, value: [{ productId: product.id, color, size, quantity: 1 }] },
  );
  await page.reload();
  await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('COD Buyer');
  await page.locator('input[name="phone"]').fill('0901234567');
  await page.locator('input[name="address"]').fill('456 COD Street');
  await expect(page.getByRole('radio', { name: /COD/ })).toBeChecked();
  await page.getByRole('button', { name: /Xác nhận đặt hàng/ }).click();
  await expect(page.getByRole('heading', { name: 'Đặt hàng thành công!' })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), CART_KEY_1)).toEqual([]);
  expect(await variantStock(product.id, color, size)).toBe(stockBefore - 1);
});

test('LAN opt-in mode: phone scan confirms and cancels with real-time desktop updates and stock restoration', async ({ page, browser }) => {
  const config = await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo || config.mode !== 'lan', 'Requires npm run demo:vnpay -- --lan');

  await loginAs(page, 'test.customer1@gmail.com');
  const product = await fetchCatalogProduct(page, 'test-product-01');
  const color = product.colors[0];
  const size = 'S';
  const stockBefore = await variantStock(product.id, color, size);

  // Branch A: Phone confirms payment
  const checkout1 = await page.request.post('/api/orders', {
    headers: { Origin: demoOrigin },
    data: {
      idempotencyKey: randomUUID(),
      paymentMethod: 'VNPAY',
      fullName: 'LAN User',
      phone: '0900000000',
      address: '123 LAN Street',
      items: [{ productId: product.id, color, size, quantity: 1 }],
    },
  });
  expect(checkout1.status()).toBe(201);
  const ref1 = (await checkout1.json()).data.payment.txnRef as string;
  await page.goto(`/payment/vnpay/demo?txnRef=${ref1}`);
  await expect(page.getByRole('img', { name: 'Mã QR chuyển khoản' })).toBeVisible();

  const qr1 = (await (await page.request.get(`/api/payments/vnpay/demo/qr?txnRef=${ref1}`)).json()).data;
  expect(qr1.mode).toBe('lan');
  const scanUrl1 = new URL(qr1.scanUrl);
  const token1 = scanUrl1.searchParams.get('token')!;
  const phoneCtx1 = await browser.newContext();
  const phone1 = await phoneCtx1.newPage();
  await phone1.goto(`${demoOrigin}${scanUrl1.pathname}${scanUrl1.search}`);
  await expect(phone1.getByRole('heading', { name: 'Xác nhận chuyển khoản' })).toBeVisible();

  const tampered = `${token1.slice(0, -1)}${token1.endsWith('x') ? 'y' : 'x'}`;
  expect((await phone1.request.post(`${demoOrigin}/api/payments/vnpay/demo/scan`, { headers: { Origin: demoOrigin }, data: { token: tampered, action: 'confirm' } })).status()).toBe(404);

  await phone1.getByRole('button', { name: 'Xác nhận thanh toán' }).click();
  await expect(phone1.getByRole('heading', { name: 'Thanh toán thành công' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Thanh toán thành công' })).toBeVisible({ timeout: 10_000 });
  expect((await phone1.request.post(`${demoOrigin}/api/payments/vnpay/demo/scan`, { headers: { Origin: demoOrigin }, data: { token: token1, action: 'confirm' } })).status()).toBe(409);
  await phoneCtx1.close();
  expect(await variantStock(product.id, color, size)).toBe(stockBefore - 1);

  // Branch B: Phone cancels payment -> order cancelled + stock restored once + desktop shows Thanh toán thất bại
  const checkout2 = await page.request.post('/api/orders', {
    headers: { Origin: demoOrigin },
    data: {
      idempotencyKey: randomUUID(),
      paymentMethod: 'VNPAY',
      fullName: 'LAN User',
      phone: '0900000000',
      address: '123 LAN Street',
      items: [{ productId: product.id, color, size, quantity: 1 }],
    },
  });
  expect(checkout2.status()).toBe(201);
  const ref2 = (await checkout2.json()).data.payment.txnRef as string;
  await page.goto(`/payment/vnpay/demo?txnRef=${ref2}`);
  const qr2 = (await (await page.request.get(`/api/payments/vnpay/demo/qr?txnRef=${ref2}`)).json()).data;
  const scanUrl2 = new URL(qr2.scanUrl);
  const phoneCtx2 = await browser.newContext();
  const phone2 = await phoneCtx2.newPage();
  await phone2.goto(`${demoOrigin}${scanUrl2.pathname}${scanUrl2.search}`);
  await phone2.getByRole('button', { name: 'Hủy' }).click();
  await expect(phone2.getByRole('heading', { name: 'Thanh toán thất bại' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Thanh toán thất bại' })).toBeVisible({ timeout: 10_000 });
  await phoneCtx2.close();
  const status2 = (await (await page.request.get(`/api/payments/vnpay/status?txnRef=${ref2}`)).json()).data;
  expect(status2.paymentStatus).toBe('EXPIRED');
  expect(status2.orderStatus).toBe('CANCELLED');
  expect(status2.failureReason).toBe('cancelled');
  expect(await variantStock(product.id, color, size)).toBe(stockBefore - 1);
});

test('paid transfer stays PENDING until admin confirms shipping, supports legacy CONFIRMED, and blocks customer or unpaid orders', async ({ page, browser }) => {
  const config = await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo, 'Requires npm run demo:vnpay');

  const product = await fetchCatalogProduct(page, 'test-product-01');
  const color = product.colors[0];
  const size = 'S';
  const stockBefore = await variantStock(product.id, color, size);
  expect(stockBefore).toBeGreaterThanOrEqual(3);

  const createdOrderIds: string[] = [];
  const adminContext = await browser.newContext();
  try {
    await loginAs(page, 'test.customer1@gmail.com');
    const item = { productId: product.id, color, size, quantity: 1 };
    const createTransferOrder = async (): Promise<{ id: string; txnRef: string }> => {
      const res = await page.request.post('/api/orders', {
        headers: { Origin: demoOrigin },
        data: {
          idempotencyKey: randomUUID(),
          paymentMethod: 'VNPAY',
          fullName: 'Transfer Buyer',
          phone: '0901234567',
          address: '123 Transfer Street',
          items: [item],
        },
      });
      expect(res.status()).toBe(201);
      const { order: { id }, payment: { txnRef } } = (await res.json()).data;
      createdOrderIds.push(id);
      return { id, txnRef };
    };

    const { id: paidOrderId, txnRef: paidTxnRef } = await createTransferOrder();
    expect(await variantStock(product.id, color, size)).toBe(stockBefore - 1);
    await page.goto(`/payment/vnpay/demo?txnRef=${paidTxnRef}`);
    await page.getByRole('button', { name: 'Xác nhận thanh toán' }).click();
    await expect(page.getByRole('heading', { name: 'Thanh toán thành công' })).toBeVisible();

    const paidStatus = (await (await page.request.get(`/api/payments/vnpay/status?txnRef=${paidTxnRef}`)).json()).data;
    expect(paidStatus.paymentStatus).toBe('PAID');
    expect(paidStatus.orderStatus).toBe('PENDING');

    await page.goto('/account/orders');
    await page.getByRole('button', { name: `Xem chi tiết đơn ${paidOrderId}` }).click();
    const customerDialog = page.getByRole('dialog', { name: 'Chi tiết đơn hàng' });
    const customerStatuses = customerDialog.locator('.order-detail-statuses');
    await expect(customerStatuses.getByText('Chờ xác nhận', { exact: true })).toBeVisible();
    await expect(customerStatuses.getByText('Chuyển khoản · Đã thanh toán', { exact: true })).toBeVisible();
    await expect(customerDialog.getByRole('button', { name: 'Xác nhận vận chuyển' })).toHaveCount(0);
    expect((await page.request.patch(`/api/orders/${paidOrderId}`, { headers: { Origin: demoOrigin }, data: { orderStatus: 'SHIPPING' } })).status()).toBe(403);
    expect((await page.request.patch(`/api/admin/orders/${paidOrderId}`, { headers: { Origin: demoOrigin }, data: { orderStatus: 'SHIPPING' } })).status()).toBe(403);

    const { id: unpaidOrderId } = await createTransferOrder();
    const { id: legacyOrderId } = await createTransferOrder();
    const now = Date.now();
    await getTestDb().execute("UPDATE orders SET payment_status = 'PAID', paid_at = ? WHERE id = ?", [now, legacyOrderId]);
    await getTestDb().execute(
      "UPDATE payment_attempts SET status = 'PAID', paid_at = ?, updated_at = ?, response_code = 'DEMO_PAID' WHERE order_id = ?",
      [now, now, legacyOrderId],
    );
    await getTestDb().execute(
      "UPDATE order_lifecycle SET status = 'CONFIRMED', updated_at = ? WHERE order_id = ?",
      [now, legacyOrderId],
    );

    const adminPage = await adminContext.newPage();
    await loginAs(adminPage, 'test.admin@gmail.com');
    await adminPage.goto('/admin/orders');

    await adminPage.getByRole('button', { name: `Xem chi tiết đơn ${unpaidOrderId}` }).click();
    const adminDialog = adminPage.getByRole('dialog', { name: 'Chi tiết đơn hàng' });
    const adminStatuses = adminDialog.locator('.order-detail-statuses');
    await expect(adminStatuses.getByText('Chờ xác nhận', { exact: true })).toBeVisible();
    await expect(adminStatuses.getByText('Chuyển khoản · Chờ thanh toán', { exact: true })).toBeVisible();
    await expect(adminDialog.getByRole('button', { name: 'Xác nhận vận chuyển' })).toHaveCount(0);
    expect((await adminPage.request.patch(`/api/admin/orders/${unpaidOrderId}`, { headers: { Origin: demoOrigin }, data: { orderStatus: 'SHIPPING' } })).status()).toBe(409);
    await adminDialog.getByRole('button', { name: 'Đóng chi tiết đơn hàng' }).click();

    await adminPage.getByRole('button', { name: `Xem chi tiết đơn ${paidOrderId}` }).click();
    const pendingBadge = adminStatuses.getByText('Chờ xác nhận', { exact: true });
    await expect(pendingBadge).toBeVisible();
    await expect(adminStatuses.getByText('Chuyển khoản · Đã thanh toán', { exact: true })).toBeVisible();
    const pendingBg = await pendingBadge.evaluate(el => getComputedStyle(el).backgroundColor);
    await adminDialog.getByRole('button', { name: 'Xác nhận vận chuyển' }).click();
    const shippingBadge = adminStatuses.getByText('Đang vận chuyển', { exact: true });
    await expect(shippingBadge).toBeVisible();
    await expect(adminStatuses.getByText('Chuyển khoản · Đã thanh toán', { exact: true })).toBeVisible();
    const shippingBg = await shippingBadge.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(shippingBg).not.toBe(pendingBg);
    await expect(adminDialog.getByRole('button', { name: 'Xác nhận đã giao' })).toBeVisible();
    expect((await adminPage.request.patch(`/api/admin/orders/${paidOrderId}`, { headers: { Origin: demoOrigin }, data: { orderStatus: 'SHIPPING' } })).status()).toBe(200);
    expect((await adminPage.request.patch(`/api/admin/orders/${paidOrderId}`, { headers: { Origin: demoOrigin }, data: { orderStatus: 'CONFIRMED' } })).status()).toBe(409);
    expect(await variantStock(product.id, color, size)).toBe(stockBefore - 3);
    await adminDialog.getByRole('button', { name: 'Đóng chi tiết đơn hàng' }).click();
    const paidCard = adminPage.locator('.history-card', { hasText: paidOrderId });
    await expect(paidCard.getByText('Đang vận chuyển', { exact: true })).toBeVisible();
    await expect(paidCard.getByText('Chuyển khoản · Đã thanh toán', { exact: true })).toBeVisible();

    await adminPage.getByRole('button', { name: `Xem chi tiết đơn ${legacyOrderId}` }).click();
    await expect(adminStatuses.getByText('Đã xác nhận', { exact: true })).toBeVisible();
    await expect(adminStatuses.getByText('Chuyển khoản · Đã thanh toán', { exact: true })).toBeVisible();
    await adminDialog.getByRole('button', { name: 'Xác nhận vận chuyển' }).click();
    await expect(adminStatuses.getByText('Đang vận chuyển', { exact: true })).toBeVisible();
    await expect(adminStatuses.getByText('Chuyển khoản · Đã thanh toán', { exact: true })).toBeVisible();

    await page.goto('/account/orders');
    await page.reload();
    await page.getByRole('button', { name: `Xem chi tiết đơn ${paidOrderId}` }).click();
    await expect(customerStatuses.getByText('Đang vận chuyển', { exact: true })).toBeVisible();
    await expect(customerStatuses.getByText('Chuyển khoản · Đã thanh toán', { exact: true })).toBeVisible();
    await expect(customerDialog.getByRole('button', { name: 'Xác nhận vận chuyển' })).toHaveCount(0);
  } finally {
    await adminContext.close();
    if (createdOrderIds.length > 0) {
      const db = await getTestDb().getConnection();
      const placeholders = createdOrderIds.map(() => '?').join(', ');
      try {
        await db.beginTransaction();
        // Serialize with the demo expiry worker before inspecting or restoring stock.
        await db.execute(`SELECT id FROM orders WHERE id IN (${placeholders}) ORDER BY id FOR UPDATE`, createdOrderIds);
        const [qtyRows] = await db.execute<(RowDataPacket & { quantity: number })[]>(
          `SELECT COALESCE(SUM(oi.quantity), 0) AS quantity
           FROM order_items oi
           LEFT JOIN order_lifecycle l ON l.order_id = oi.order_id
           WHERE oi.order_id IN (${placeholders}) AND COALESCE(l.status, 'PENDING') <> 'CANCELLED'`,
          createdOrderIds,
        );
        const restoreQty = Number(qtyRows[0]?.quantity ?? 0);
        if (restoreQty > 0) {
          await db.execute('UPDATE inventory SET quantity = quantity + ? WHERE id = ?', [restoreQty, product.id]);
          await db.execute('UPDATE inventory_colors SET quantity = quantity + ? WHERE inventory_id = ? AND name = ?', [restoreQty, product.id, color]);
          await db.execute(
            `UPDATE inventory_color_sizes s JOIN inventory_colors c ON c.id = s.color_id
             SET s.quantity = s.quantity + ? WHERE c.inventory_id = ? AND c.name = ? AND s.size = ?`,
            [restoreQty, product.id, color, size],
          );
        }
        await db.execute(`DELETE FROM payment_attempts WHERE order_id IN (${placeholders})`, createdOrderIds);
        await db.execute(`DELETE FROM order_items WHERE order_id IN (${placeholders})`, createdOrderIds);
        await db.execute(`DELETE FROM orders WHERE id IN (${placeholders})`, createdOrderIds);
        await db.commit();
      } catch (cause) {
        await db.rollback();
        throw cause;
      } finally {
        db.release();
      }
    }
  }
});
