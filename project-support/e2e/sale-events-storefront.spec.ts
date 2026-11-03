import { expect, test } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3100";
const admin = { email: "test.admin@gmail.com", password: "12345678" };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

test.skip(({ browserName }) => browserName !== "chromium", "Fixture dùng một tài khoản ADMIN; chạy Chromium tuần tự để phiên không cạnh tranh.");
test.describe.configure({ mode: "serial" });

test("Event hiển thị banner, giá giảm và bộ lọc URL phục hồi bằng Back/Forward", async ({ page }) => {
  const login = await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } });
  expect(login.ok()).toBeTruthy();
  const inventory = await (await page.request.get(`${baseUrl}/api/admin/inventory?page=1`)).json();
  const product = inventory.data.items[0];
  const title = `Ưu đãi cửa hàng ${Date.now()}`;
  const created = await page.request.post(`${baseUrl}/api/admin/events`, {
    headers: { Origin: baseUrl },
    multipart: {
      data: JSON.stringify({ title, description: "Giảm giá dành riêng cho kiểm thử storefront.", startsAt: Date.now() - 60_000, endsAt: Date.now() + 3_600_000, enabled: true, products: [{ productId: product.id, discountPercent: 25 }] }),
      banner: { name: "banner.png", mimeType: "image/png", buffer: png },
    },
  });
  expect(created.status()).toBe(201);
  const event = (await created.json()).data.event;
  await page.context().clearCookies();

  try {
    await page.goto(baseUrl);
    const banner = page.getByRole("article").filter({ hasText: title });
    await expect(banner.getByRole("img", { name: `Banner ${title}` })).toBeVisible();
    await expect(banner.getByRole("link", { name: "Xem ưu đãi" })).toBeVisible();
    await expect(banner.getByText(/\d+:\d{2}:\d{2}/)).toBeVisible();
    await banner.getByRole("link", { name: "Xem ưu đãi" }).click();
    await expect(page).toHaveURL(new RegExp(`eventId=${event.id}`));
    await expect(page.locator(".product-card")).toHaveCount(1);
    await expect(page.locator(".product-card .price del")).toBeVisible();

    await page.getByRole("link", { name: "Giảm giá", exact: true }).first().click();
    await expect(page).toHaveURL(`${baseUrl}/?sale=1#collection`);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`eventId=${event.id}`));
    await page.goForward();
    await expect(page).toHaveURL(/sale=1/);

    await page.goto(`${baseUrl}/?eventId=khong-ton-tai#collection`);
    await expect(page.getByText("Hiện chưa có sản phẩm giảm giá")).toBeVisible();
    await expect(page.locator(".empty-state").getByRole("link", { name: "Xem mọi ưu đãi" })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    await page.getByRole("button", { name: "Mở menu khách hàng" }).click();
    await expect(page.getByRole("navigation", { name: "Điều hướng khách hàng" }).getByRole("link", { name: "Giảm giá" })).toBeVisible();
    expect(await page.locator("body").evaluate(body => body.scrollWidth)).toBe(320);
    for (const width of [768, 1024, 1440]) { await page.setViewportSize({ width, height: 900 }); expect(await page.locator("body").evaluate(body => body.scrollWidth)).toBe(width); }
  } finally {
    await page.context().clearCookies();
    await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } });
    await page.request.delete(`${baseUrl}/api/admin/events/${event.id}`, { headers: { Origin: baseUrl } });
  }
});

test("PRICE_CHANGED giữ form, gửi expectedUnitPrice và dùng mã mới sau refresh", async ({ page }) => {
  const customer = { email: "test.customer1@gmail.com", password: "12345678" };
  const login = await page.request.post(`${baseUrl}/api/auth/login`, { data: customer, headers: { Origin: baseUrl } });
  const user = (await login.json()).data.user;
  const catalog = (await (await page.request.get(`${baseUrl}/api/catalog`)).json()).data;
  const product = catalog.products.find((entry: { quantity: number }) => entry.quantity > 0);
  const color = product.colors.find((entry: string) => product.colorQuantities[entry] > 0);
  const size = product.sizes.find((entry: string) => product.colorSizeQuantities[color][entry] > 0);
  const keys: string[] = [];
  let attempts = 0;
  await page.route("**/api/orders", async route => {
    const input = route.request().postDataJSON();
    keys.push(input.idempotencyKey);
    expect(input.items[0].expectedUnitPrice).toBe(product.price);
    attempts += 1;
    if (attempts === 1) await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "PRICE_CHANGED", message: "Giá đã đổi" } }) });
    else await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ok: true, data: { order: { id: "event-price-retry", total: product.price + 30000 } } }) });
  });
  await page.goto(`${baseUrl}/cart`);
  await page.evaluate(({ key, item }) => localStorage.setItem(key, JSON.stringify([item])), { key: `forme-cart:user:${encodeURIComponent(user.id)}`, item: { productId: product.id, color, size, quantity: 1 } });
  await page.reload();
  await page.getByRole("button", { name: "Tiếp tục đặt hàng" }).click();
  await page.getByLabel("Họ và tên").fill("Nguyễn Event");
  await page.getByLabel("Số điện thoại").fill("0901234567");
  await page.getByLabel("Địa chỉ giao hàng").fill("123 Đường kiểm thử");
  await page.getByRole("button", { name: /Xác nhận đặt hàng/ }).click();
  await expect(page.locator(".cart-checkout .form-error")).toContainText("Giá sản phẩm đã thay đổi");
  await expect(page.getByLabel("Họ và tên")).toHaveValue("Nguyễn Event");
  await expect(page.getByRole("button", { name: /Xác nhận đặt hàng/ })).toBeEnabled();
  await page.getByRole("button", { name: /Xác nhận đặt hàng/ }).click();
  await expect(page.getByText("Đặt hàng thành công!")).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[1]).not.toBe(keys[0]);
});
