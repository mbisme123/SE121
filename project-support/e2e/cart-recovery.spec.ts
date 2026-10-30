import { expect, test, type Page } from "@playwright/test";

test.use({ baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3100" });
const item = { productId: "recovery-sku", color: "Blue", size: "S", quantity: 1 };
const product = { id: item.productId, name: "Recovery shirt", category: "Áo", gender: "Nam", price: 100000, image: "/favicon.ico", colors: ["Blue"], sizes: ["S"], quantity: 3 };
const customer = (id: string) => ({ id, role: "CUSTOMER", fullName: "Customer", email: "customer@gmail.com" });

async function mockCatalog(page: Page, state: { user: ReturnType<typeof customer> | null; soldOut?: boolean }) {
  await page.route("**/api/auth/session", route => route.fulfill({ json: { data: { user: state.user } } }));
  await page.route("**/api/catalog", route => route.fulfill({ json: { data: { products: [{ ...product, quantity: state.soldOut ? 0 : 3 }] } } }));
}
async function seedGuest(page: Page) {
  await page.goto("/cart");
  await page.evaluate(value => localStorage.setItem("forme-cart:guest", JSON.stringify([value])), item);
  await page.reload();
  await expect(page.locator(".cart-item")).toHaveCount(1);
}
async function submitNew(page: Page) {
  await page.locator(".cart-summary > button").click();
  await page.locator('input[name="name"]').fill("An Nguyen");
  await page.locator('input[name="phone"]').fill("0901234567");
  await page.locator('input[name="address"]').fill("123 Recovery Street");
  await page.locator('form button[type="submit"]').click();
}

test("cart accounts remain isolated and guest items merge only once", async ({ page }) => {
  const state = { user: null as ReturnType<typeof customer> | null };
  await mockCatalog(page, state);
  await seedGuest(page);
  state.user = customer("A");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => page.evaluate(() => localStorage.getItem("forme-cart:guest"))).toBe("[]");
  await expect(page.locator(".cart-item")).toHaveCount(1);
  state.user = customer("B");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".cart-item")).toHaveCount(0);
  state.user = customer("A");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".cart-item")).toHaveCount(1);
  await expect(page.locator(".quantity-control > span")).toHaveText("1");
});

test("lost checkout response survives reload, sold-out reconciliation and expired authentication with same exact request", async ({ page }) => {
  const state = { user: customer("A") as ReturnType<typeof customer> | null, soldOut: false };
  await mockCatalog(page, state);
  const requests: { body: unknown; customerId: string | undefined }[] = [];
  let succeed = false;
  await page.route("**/api/orders", async route => {
    requests.push({ body: route.request().postDataJSON(), customerId: route.request().headers()["x-checkout-customer-id"] });
    if (!succeed) { await route.abort("failed"); return; }
    await route.fulfill({ json: { data: { order: { id: "recovered-order", subtotal: 100000, shipping: 30000, total: 130000, paymentMethod: "CASH", paymentStatus: "PENDING" } } } });
  });
  await seedGuest(page);
  await submitNew(page);
  await expect(page.locator('form button[type="submit"]')).toHaveText(/Thử lại/);
  expect(requests).toHaveLength(1);
  const original = requests[0];
  expect(original.customerId).toBe("A");
  state.soldOut = true;
  await page.reload();
  await expect(page.locator(".cart-item")).toHaveCount(0);
  const retry = page.locator('form button[type="submit"]');
  await expect(retry).toBeVisible();
  await expect(retry).toHaveText(/Thử lại/);
  state.user = null;
  await retry.click();
  await expect(page.locator(".form-error")).toContainText("đúng tài khoản");
  expect(requests).toHaveLength(1);
  expect(await page.evaluate(() => sessionStorage.getItem("forme-checkout:A"))).not.toBeNull();
  state.user = customer("A");
  succeed = true;
  await retry.click();
  await expect(page.locator(".checkout-success")).toContainText("recovered-order");
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(original);
  expect(await page.evaluate(() => sessionStorage.getItem("forme-checkout:A"))).toBeNull();
});

test("foreign pending payload cannot be sent by the current user and corruption blocks a new order", async ({ page }) => {
  await mockCatalog(page, { user: customer("B") });
  let posts = 0;
  await page.route("**/api/orders", route => { posts++; return route.abort(); });
  await page.goto("/cart");
  await page.evaluate(() => {
    sessionStorage.setItem("forme-checkout:B", JSON.stringify({ userId: "A", input: { idempotencyKey: "12345678-1234-1234-1234-123456789abc" } }));
  });
  await page.reload();
  await expect(page.locator(".form-error")).toContainText("Không thể xác minh thông tin đơn");
  await expect(page.locator('form button[type="submit"]')).toBeDisabled();
  expect(posts).toBe(0);
});

test("idempotency conflict preserves recovery and prevents issuing a replacement key", async ({ page }) => {
  await mockCatalog(page, { user: customer("A") });
  let posts = 0;
  await page.route("**/api/orders", route => {
    posts++;
    return route.fulfill({ status: 409, json: { error: { code: "IDEMPOTENCY_CONFLICT", message: "Existing key has another payload" } } });
  });
  await seedGuest(page);
  await submitNew(page);
  await expect(page.getByRole("alert").first()).toContainText("xác minh");
  await expect(page.locator('form button[type="submit"]')).toBeDisabled();
  expect(posts).toBe(1);
  expect(await page.evaluate(() => sessionStorage.getItem("forme-checkout:A"))).not.toBeNull();
});

test("an old account response cannot clear the newly selected account cart", async ({ page }) => {
  const state = { user: customer("A") as ReturnType<typeof customer> | null };
  await mockCatalog(page, state);
  let release: (() => void) | undefined;
  let requested = false;
  const responseGate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/orders", async route => {
    requested = true;
    await responseGate;
    await route.fulfill({ json: { data: { order: { id: "order-for-A", subtotal: 100000, shipping: 30000, total: 130000, paymentMethod: "CASH", paymentStatus: "PENDING" } } } });
  });
  await seedGuest(page);
  await page.evaluate(value => localStorage.setItem("forme-cart:user:B", JSON.stringify([{ ...value, quantity: 2 }])), item);
  await submitNew(page);
  await expect.poll(() => requested).toBe(true);
  state.user = customer("B");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".quantity-control > span")).toHaveText("2");
  const oldResponse = page.waitForResponse(response => response.url().endsWith("/api/orders"));
  release!();
  await oldResponse;
  await expect(page.locator(".quantity-control > span")).toHaveText("2");
  await expect(page.locator(".checkout-success")).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("forme-checkout:A"))).not.toBeNull();
});
