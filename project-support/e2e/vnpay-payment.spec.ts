import { expect, test } from '@playwright/test';

test.use({ baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3100' });

test('invalid VNPay return never reveals an order', async ({ page }) => {
  await page.goto('/payment/vnpay/return?vnp_TxnRef=invalid');
  await expect(page.getByRole('heading', { name: 'Không thể xác minh giao dịch' })).toBeVisible();
  await expect(page.getByText('Mã đơn')).toHaveCount(0);
});

test('checkout offers only COD when simulation is unavailable', async ({ page }) => {
  const product = { id: 'vnpay-test-sku', name: 'Áo thử', category: 'Áo', gender: 'Nam', price: 100000, image: '/favicon.ico', colors: ['Blue'], sizes: ['S'], quantity: 3 };
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products: [product], events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER', fullName: 'Khách', email: 'test@example.com' } } } }));
  await page.route('**/api/payments/vnpay/availability', route => route.fulfill({ json: { available: false } }));
  await page.goto('/cart');
  await page.evaluate(() => localStorage.setItem('forme-cart:user:A', JSON.stringify([{ productId: 'vnpay-test-sku', color: 'Blue', size: 'S', quantity: 1 }])));
  await page.reload();
  await page.locator('.cart-summary > button').click();
  await expect(page.getByRole('radio', { name: /COD/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /Chuyển khoản/ })).toHaveCount(0);
});

test('simulated checkout preserves the cart, saves payment snapshot, and navigates locally even with a legacy URL', async ({ page }) => {
  const product = { id: 'vnpay-test-sku', name: 'Áo thử', category: 'Áo', gender: 'Nam', price: 100000, image: '/favicon.ico', colors: ['Blue'], sizes: ['S'], quantity: 3 };
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products: [product], events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER', fullName: 'Khách', email: 'test@example.com' } } } }));
  await page.route('**/api/payments/vnpay/availability', route => route.fulfill({ json: { available: true } }));
  let method = '';
  await page.route('**/api/orders', route => {
    method = route.request().postDataJSON().paymentMethod;
    return route.fulfill({
      json: {
        data: {
          order: { id: 'online-order', total: 130000, paymentMethod: 'VNPAY', paymentStatus: 'PENDING' },
          payment: { provider: 'VNPAY', txnRef: '20261122abcdef', paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?sample=1', expiresAt: Date.now() + 300_000 },
        },
      },
    });
  });
  await page.route('**/payment/vnpay/demo?txnRef=*', route => route.fulfill({ contentType: 'text/html', body: 'QR checkout' }));
  await page.goto('/cart');
  const initialCart = [{ productId: 'vnpay-test-sku', color: 'Blue', size: 'S', quantity: 1 }];
  await page.evaluate(cart => localStorage.setItem('forme-cart:user:A', JSON.stringify(cart)), initialCart);
  await page.reload();
  await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen');
  await page.locator('input[name="phone"]').fill('0901234567');
  await page.locator('input[name="address"]').fill('123 Test Street');
  const transfer = page.getByRole('radio', { name: 'Chuyển khoản', exact: true });
  await expect(transfer).toHaveAccessibleDescription(/không chuyển tiền thật/);
  await transfer.check();
  await page.getByRole('button', { name: /Tạo mã QR/ }).click();
  await expect(page).toHaveURL(url => url.pathname === '/payment/vnpay/demo' && url.searchParams.get('txnRef') === '20261122abcdef');
  expect(method).toBe('VNPAY');
  await page.goBack();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('forme-cart:user:A') || '[]'))).toEqual(initialCart);
  expect(await page.evaluate(() => sessionStorage.getItem('forme-vnpay:A'))).toBe('20261122abcdef');
  const snapshots = await page.evaluate(() => JSON.parse(localStorage.getItem('forme-vnpay-snapshots:user:A') || '{}'));
  expect(snapshots.pending?.[0]?.txnRef).toBe('20261122abcdef');
  expect(snapshots.pending?.[0]?.items).toEqual(initialCart);
});

test('malformed VNPay success retains the original pending checkout', async ({ page }) => {
  const product = { id: 'vnpay-test-sku', name: 'Áo thử', category: 'Áo', gender: 'Nam', price: 100000, image: '/favicon.ico', colors: ['Blue'], sizes: ['S'], quantity: 3 };
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products: [product], events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER', fullName: 'Khách', email: 'test@example.com' } } } }));
  await page.route('**/api/payments/vnpay/availability', route => route.fulfill({ json: { available: true } }));
  await page.route('**/api/orders', route => route.fulfill({ json: { data: { order: { id: 'incomplete-order', total: 130000 } } } }));
  await page.goto('/cart');
  await page.evaluate(() => localStorage.setItem('forme-cart:user:A', JSON.stringify([{ productId: 'vnpay-test-sku', color: 'Blue', size: 'S', quantity: 1 }])));
  await page.reload();
  await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen');
  await page.locator('input[name="phone"]').fill('0901234567');
  await page.locator('input[name="address"]').fill('123 Test Street');
  await page.getByRole('radio', { name: /Chuyển khoản/ }).check();
  await page.getByRole('button', { name: /Tạo mã QR/ }).click();
  await expect(page.getByRole('button', { name: /Thử lại xác nhận đơn/ })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('forme-checkout:A'))).not.toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('forme-cart:user:A'))).not.toBe('[]');
});

test('an unavailable first VNPay request lets the customer return to COD without losing cart', async ({ page }) => {
  const product = { id: 'vnpay-test-sku', name: 'Áo thử', category: 'Áo', gender: 'Nam', price: 100000, image: '/favicon.ico', colors: ['Blue'], sizes: ['S'], quantity: 3 };
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products: [product], events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER' } } } }));
  await page.route('**/api/payments/vnpay/availability', route => route.fulfill({ json: { available: true } }));
  await page.route('**/api/orders', route => route.fulfill({ status: 503, json: { ok: false, error: { code: 'PAYMENT_UNAVAILABLE', message: 'Chuyển khoản hiện chưa khả dụng.' } } }));
  await page.goto('/cart');
  await page.evaluate(() => localStorage.setItem('forme-cart:user:A', JSON.stringify([{ productId: 'vnpay-test-sku', color: 'Blue', size: 'S', quantity: 1 }])));
  await page.reload();
  await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen');
  await page.locator('input[name="phone"]').fill('0901234567');
  await page.locator('input[name="address"]').fill('123 Test Street');
  await page.getByRole('radio', { name: /Chuyển khoản/ }).check();
  await page.getByRole('button', { name: /Tạo mã QR/ }).click();
  await expect(page.getByRole('radio', { name: /COD/ })).toBeChecked();
  await expect(page.getByText('Chuyển khoản hiện chưa khả dụng.').first()).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('forme-checkout:A'))).toBeNull();
  expect(await page.locator('.cart-item').count()).toBe(1);
});

test('an unavailable VNPay retry keeps an uncertain checkout for the same account', async ({ page }) => {
  const product = { id: 'vnpay-test-sku', name: 'Áo thử', category: 'Áo', gender: 'Nam', price: 100000, image: '/favicon.ico', colors: ['Blue'], sizes: ['S'], quantity: 3 };
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products: [product], events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER' } } } }));
  await page.route('**/api/payments/vnpay/availability', route => route.fulfill({ json: { available: false } }));
  await page.route('**/api/orders', route => route.fulfill({ status: 503, json: { ok: false, error: { code: 'PAYMENT_UNAVAILABLE' } } }));
  await page.addInitScript(() => sessionStorage.setItem('forme-checkout:A', JSON.stringify({ userId: 'A', input: { idempotencyKey: '12345678-1234-1234-1234-123456789abc', paymentMethod: 'VNPAY', fullName: 'Test User', phone: '0900000000', address: '123 Test Street', items: [{ productId: 'vnpay-test-sku', color: 'Blue', size: 'S', quantity: 1 }] } })));
  await page.goto('/cart');
  await page.getByRole('button', { name: /Thử lại xác nhận đơn/ }).click();
  await expect(page.getByRole('button', { name: /Thử lại xác nhận đơn/ })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('forme-checkout:A'))).not.toBeNull();
});

test('the retired callback endpoint returns 404', async ({ request }) => {
  expect((await request.get('/api/payments/vnpay/ipn')).status()).toBe(404);
});

test('legacy expired payment restores eligible products without replacing the new cart', async ({ page }) => {
  const products = [{ id: 'old-sku', name: 'Old item', category: 'Áo', gender: 'Nam', price: 120000, image: '/favicon.ico', colors: ['Blue'], sizes: ['S'], quantity: 2 }, { id: 'new-sku', name: 'New item', category: 'Áo', gender: 'Nam', price: 50000, image: '/favicon.ico', colors: ['Black'], sizes: ['M'], quantity: 3 }];
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER' } } } }));
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products, events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/payments/vnpay/status?**', route => route.fulfill({ json: { data: { txnRef: '20261122abc', orderId: 'expired-test', amount: 150000, paymentMethod: 'VNPAY', paymentStatus: 'EXPIRED', orderStatus: 'CANCELLED', expiresAt: 1, paidAt: null, serverTime: Date.now(), failureReason: null } } }));
  await page.route('**/api/orders/expired-test', route => route.fulfill({ json: { data: { order: { paymentStatus: 'EXPIRED', orderStatus: 'CANCELLED', items: [{ productId: 'old-sku', color: 'Blue', size: 'S', quantity: 1, unitPrice: 100000 }] } } } }));
  await page.addInitScript(() => localStorage.setItem('forme-cart:user:A', JSON.stringify([{ productId: 'new-sku', color: 'Black', size: 'M', quantity: 1 }])));
  await page.goto('/payment/vnpay/return?txnRef=20261122abc');
  await expect(page.getByRole('heading', { name: 'Thanh toán thất bại' })).toBeVisible();
  await expect(page.getByText(/Đã hết thời gian thanh toán/)).toBeVisible();
  await expect(page.getByTestId('redirect-notice')).toHaveCount(0);
  await page.getByRole('button', { name: 'Thêm lại vào giỏ' }).dblclick();
  await expect(page.getByRole('status').filter({ hasText: 'Đã thêm' })).toContainText('Giá hiện tại đã thay đổi');
  const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('forme-cart:user:A') || '[]'));
  expect(cart).toEqual([{ productId: 'new-sku', color: 'Black', size: 'M', quantity: 1 }, { productId: 'old-sku', color: 'Blue', size: 'S', quantity: 1 }]);
});

test('adding back a legacy order from cart recovery immediately updates the visible cart', async ({ page }) => {
  const products = [{ id: 'old-sku', name: 'Old item', category: 'Áo', gender: 'Nam', price: 120000, image: '/favicon.ico', colors: ['Blue'], sizes: ['S'], quantity: 2 }, { id: 'new-sku', name: 'New item', category: 'Áo', gender: 'Nam', price: 50000, image: '/favicon.ico', colors: ['Black'], sizes: ['M'], quantity: 3 }];
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER' } } } }));
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products, events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/payments/vnpay/status?**', route => route.fulfill({ json: { data: { txnRef: '20261122abc', orderId: 'expired-test', amount: 150000, paymentMethod: 'VNPAY', paymentStatus: 'EXPIRED', orderStatus: 'CANCELLED', expiresAt: 1, paidAt: null, serverTime: Date.now(), failureReason: null } } }));
  await page.route('**/api/orders/expired-test', route => route.fulfill({ json: { data: { order: { paymentStatus: 'EXPIRED', orderStatus: 'CANCELLED', items: [{ productId: 'old-sku', color: 'Blue', size: 'S', quantity: 1, unitPrice: 120000 }] } } } }));
  await page.addInitScript(() => {
    localStorage.setItem('forme-cart:user:A', JSON.stringify([{ productId: 'new-sku', color: 'Black', size: 'M', quantity: 1 }]));
    sessionStorage.setItem('forme-vnpay:A', '20261122abc');
  });
  await page.goto('/cart');
  await page.getByRole('button', { name: 'Thêm lại vào giỏ' }).click();
  await expect(page.locator('.cart-item')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'Giỏ hàng' })).toContainText('(2)');
});

test('a cancelled demo payment keeps the existing cart and offers no add-back button', async ({ page }) => {
  const item = { productId: 'demo-shirt', color: 'Blue', size: 'S', quantity: 1 };
  const product = { id: item.productId, name: 'Demo shirt', colors: [item.color], sizes: [item.size], quantity: 3, price: 100000 };
  await page.route('**/api/auth/session', route => route.fulfill({ json: { data: { user: { id: 'A', role: 'CUSTOMER' } } } }));
  await page.route('**/api/catalog', route => route.fulfill({ json: { data: { products: [product], events: [], serverTime: Date.now(), nextChangeAt: null } } }));
  await page.route('**/api/payments/vnpay/status?**', route => route.fulfill({ json: { data: { txnRef: 'demo123', orderId: 'demo-test', amount: 130000, paymentMethod: 'VNPAY', paymentStatus: 'EXPIRED', orderStatus: 'CANCELLED', expiresAt: 1, paidAt: null, serverTime: Date.now(), failureReason: 'cancelled' } } }));
  await page.addInitScript(cartItem => localStorage.setItem('forme-cart:user:A', JSON.stringify([cartItem])), item);
  await page.goto('/payment/vnpay/return?txnRef=demo123');
  await expect(page.getByRole('heading', { name: 'Thanh toán thất bại' })).toBeVisible();
  await expect(page.getByTestId('redirect-notice')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Thêm lại vào giỏ' })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('forme-cart:user:A') ?? '[]'))).toEqual([item]);
});
