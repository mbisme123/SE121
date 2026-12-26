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
    await expect(banner.getByRole("link", { name: "Xem sản phẩm giảm giá" })).toBeVisible();
    await expect(banner.getByText(/\d+:\d{2}:\d{2}/)).toBeVisible();
    await banner.getByRole("link", { name: "Xem sản phẩm giảm giá" }).click();
    await expect(page).toHaveURL(new RegExp(`eventId=${event.id}`));
    await expect(page.locator(".product-card")).toHaveCount(1);
    await expect(page.locator(".product-card .price del")).toBeVisible();

    await page.getByRole("link", { name: "Giảm giá", exact: true }).first().click();
    await expect(page).toHaveURL(`${baseUrl}/?sale=1#collection`);
    await expect(page.locator(".product-card")).toHaveCount(1);
    await page.goto(`${baseUrl}/?sale=1&query=khong-co-san-pham#collection`);
    await expect(page.getByText("Hiện chưa có sản phẩm giảm giá")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/sale=1/);
    await expect(page.locator(".product-card")).toHaveCount(1);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`eventId=${event.id}`));
    await expect(page.locator(".product-card")).toHaveCount(1);
    await page.goForward();
    await expect(page).toHaveURL(/sale=1/);
    await expect(page.locator(".product-card")).toHaveCount(1);
    await page.goForward();
    await expect(page.getByText("Hiện chưa có sản phẩm giảm giá")).toBeVisible();

    await page.goto(`${baseUrl}/?eventId=khong-ton-tai#collection`);
    await expect(page.getByText("Hiện chưa có sản phẩm giảm giá")).toBeVisible();
    await expect(page.locator(".empty-state").getByRole("link", { name: "Xem mọi ưu đãi" })).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    await page.getByRole("button", { name: "Mở menu khách hàng" }).click();
    await expect(page.getByRole("navigation", { name: "Điều hướng khách hàng" }).getByRole("link", { name: "Giảm giá" })).toBeVisible();
    expect(await page.locator("body").evaluate(body => body.scrollWidth)).toBe(320);
    for (const width of [768, 1024, 1440]) { await page.setViewportSize({ width, height: 900 }); expect(await page.locator("body").evaluate(body => body.scrollWidth)).toBe(width); }
    for (const path of ["/cart", "/account"]) {
      await page.goto(`${baseUrl}${path}`);
      await expect(page.getByRole("link", { name: "Giảm giá", exact: true }).first()).toBeVisible();
    }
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
  const expectedPrices: number[] = [];
  const refreshedPrice = product.price + 1_000;
  let catalogRequests = 0;
  let serveRefreshedCatalog = false;
  let attempts = 0;
  await page.addInitScript(({ key, item }) => localStorage.setItem(key, JSON.stringify([item])), {
    key: `forme-cart:user:${encodeURIComponent(user.id)}`,
    item: { productId: product.id, color, size, quantity: 1 },
  });
  await page.route("**/api/catalog", async route => {
    catalogRequests += 1;
    if (catalogRequests === 1) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: catalog }) });
    } else if (!serveRefreshedCatalog) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: { message: "Catalog tạm thời lỗi" } }) });
    } else {
      const products = catalog.products.map((entry: { id: string }) => entry.id === product.id ? { ...entry, price: refreshedPrice, original: undefined, saleEvent: undefined } : entry);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { ...catalog, products, serverTime: Date.now(), nextChangeAt: null } }) });
    }
  });
  await page.route("**/api/orders", async route => {
    const input = route.request().postDataJSON();
    keys.push(input.idempotencyKey);
    expectedPrices.push(input.items[0].expectedUnitPrice);
    attempts += 1;
    if (attempts === 1) await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "PRICE_CHANGED", message: "Giá đã đổi" } }) });
    else await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ok: true, data: { order: { id: "event-price-retry", total: refreshedPrice + 30000 } } }) });
  });
  await page.goto(`${baseUrl}/cart`);
  await page.getByRole("button", { name: "Tiếp tục đặt hàng" }).click();
  await page.getByLabel("Họ và tên").fill("Nguyễn Event");
  await page.getByLabel("Số điện thoại").fill("0901234567");
  await page.getByLabel("Địa chỉ giao hàng").fill("123 Đường kiểm thử");
  await page.getByRole("button", { name: /Xác nhận đặt hàng/ }).click();
  await expect(page.locator(".cart-checkout .form-error")).toContainText("Giá sản phẩm đã thay đổi");
  await expect(page.getByRole("alert").filter({ hasText: "Catalog tạm thời lỗi" })).toBeVisible();
  await expect(page.getByLabel("Họ và tên")).toHaveValue("Nguyễn Event");
  await expect(page.getByRole("button", { name: /Xác nhận đặt hàng/ })).toBeDisabled();
  serveRefreshedCatalog = true;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Catalog tạm thời lỗi" })).toHaveCount(0);
  await expect(page.getByLabel("Họ và tên")).toHaveValue("Nguyễn Event");
  await expect(page.locator(".cart-item").getByText(new Intl.NumberFormat("vi-VN").format(refreshedPrice), { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: /Xác nhận đặt hàng/ })).toBeEnabled();
  await page.getByRole("button", { name: /Xác nhận đặt hàng/ }).click();
  await expect(page.getByText("Đặt hàng thành công!")).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[1]).not.toBe(keys[0]);
  expect(expectedPrices).toEqual([product.price, refreshedPrice]);
});

test("timer và focus bỏ giá stale, khóa checkout rồi phục hồi sau retry", async ({ page }) => {
  const customer = { email: "test.customer1@gmail.com", password: "12345678" };
  const login = await page.request.post(`${baseUrl}/api/auth/login`, { data: customer, headers: { Origin: baseUrl } });
  const user = (await login.json()).data.user;
  const catalog = (await (await page.request.get(`${baseUrl}/api/catalog`)).json()).data;
  const product = catalog.products.find((entry: { quantity: number }) => entry.quantity > 0);
  const color = product.colors.find((entry: string) => product.colorQuantities[entry] > 0);
  const size = product.sizes.find((entry: string) => product.colorSizeQuantities[color][entry] > 0);
  const salePrice = Math.max(1, product.price - 1_000);
  let catalogRequests = 0;
  let recover = false;
  await page.addInitScript(({ key, item }) => localStorage.setItem(key, JSON.stringify([item])), {
    key: `forme-cart:user:${encodeURIComponent(user.id)}`,
    item: { productId: product.id, color, size, quantity: 1 },
  });
  await page.route("**/api/catalog", async route => {
    catalogRequests += 1;
    if (catalogRequests === 1) {
      const now = Date.now();
      const products = catalog.products.map((entry: { id: string }) => entry.id === product.id ? {
        ...entry, price: salePrice, original: product.price,
        saleEvent: { id: "timer-event", title: "Timer Event", discountPercent: 1, endsAt: now + 500 },
      } : entry);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { ...catalog, products, events: [], serverTime: now, nextChangeAt: now + 500 } }) });
    } else if (!recover) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: { message: "Không thể làm mới giá" } }) });
    } else {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { ...catalog, serverTime: Date.now(), nextChangeAt: null } }) });
    }
  });

  await page.goto(`${baseUrl}/cart`);
  await expect(page.locator(".cart-item del")).toContainText(new Intl.NumberFormat("vi-VN").format(product.price));
  await expect(page.getByRole("alert").filter({ hasText: "Không thể làm mới giá" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tiếp tục đặt hàng" })).toBeDisabled();
  await expect(page.locator(".cart-item del")).toHaveCount(0);

  recover = true;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("button", { name: "Tiếp tục đặt hàng" })).toBeEnabled();
  const beforeFocus = catalogRequests;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => catalogRequests).toBeGreaterThan(beforeFocus);
});

test("Event trùng sản phẩm lấy mức giảm cao nhất, ẩn banner Event thua và lọc đúng theo eventId", async ({ page }) => {
  const login = await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } });
  expect(login.ok()).toBeTruthy();
  const inventory = await (await page.request.get(`${baseUrl}/api/admin/inventory?page=1`)).json();
  const shared = inventory.data.items.find((item: { id: string; price: number; colors?: unknown[] }) => item.price >= 1000);
  expect(shared).toBeTruthy();
  const now = Date.now();
  const titleA = `Overlap Store A ${now}`;
  const titleB = `Overlap Store B ${now}`;

  const createdA = await page.request.post(`${baseUrl}/api/admin/events`, {
    headers: { Origin: baseUrl },
    multipart: {
      data: JSON.stringify({ title: titleA, description: "Event 20%", startsAt: now - 120_000, endsAt: now + 3_600_000, enabled: true, products: [{ productId: shared.id, discountPercent: 20 }] }),
      banner: { name: "banner.png", mimeType: "image/png", buffer: png },
    },
  });
  expect(createdA.status()).toBe(201);
  const eventA = (await createdA.json()).data.event;

  const createdB = await page.request.post(`${baseUrl}/api/admin/events`, {
    headers: { Origin: baseUrl },
    multipart: {
      data: JSON.stringify({ title: titleB, description: "Event 30%", startsAt: now - 60_000, endsAt: now + 1_800_000, enabled: true, products: [{ productId: shared.id, discountPercent: 30 }] }),
      banner: { name: "banner.png", mimeType: "image/png", buffer: png },
    },
  });
  expect(createdB.status()).toBe(201);
  const eventB = (await createdB.json()).data.event;

  const highPrice = new Intl.NumberFormat("vi-VN").format(Math.round(shared.price * 0.7));
  const lowPrice = new Intl.NumberFormat("vi-VN").format(Math.round(shared.price * 0.8));

  try {
    await page.context().clearCookies();
    await page.goto(baseUrl);
    // Event A wins 0 products while Event B is active -> banner A hidden, banner B visible
    await expect(page.locator(`.sale-event-banner[data-event-id="${eventB.id}"]`)).toBeVisible();
    await expect(page.locator(`.sale-event-banner[data-event-id="${eventA.id}"]`)).toHaveCount(0);

    // Filter by winning Event B shows product at 30% off; filter by losing Event A is empty
    await page.goto(`${baseUrl}/?sale=1&eventId=${eventB.id}#collection`);
    await expect(page.locator(".product-card")).toHaveCount(1);
    await expect(page.locator(".product-card .price")).toContainText(highPrice);

    await page.goto(`${baseUrl}/?sale=1&eventId=${eventA.id}#collection`);
    await expect(page.getByText("Hiện chưa có sản phẩm giảm giá")).toBeVisible();

    // Disable Event B -> automatically reverts to Event A (20% off) and banner A reappears!
    await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } });
    const disableB = await page.request.patch(`${baseUrl}/api/admin/events/${eventB.id}`, {
      headers: { Origin: baseUrl },
      multipart: {
        data: JSON.stringify({ title: titleB, description: "Event 30%", startsAt: now - 60_000, endsAt: now + 1_800_000, enabled: false, products: [{ productId: shared.id, discountPercent: 30 }] }),
      },
    });
    expect(disableB.status()).toBe(200);
    await page.context().clearCookies();

    await page.goto(baseUrl);
    await expect(page.locator(`.sale-event-banner[data-event-id="${eventA.id}"]`)).toBeVisible();
    await expect(page.locator(`.sale-event-banner[data-event-id="${eventB.id}"]`)).toHaveCount(0);
    await page.goto(`${baseUrl}/?sale=1&eventId=${eventA.id}#collection`);
    await expect(page.locator(".product-card")).toHaveCount(1);
    await expect(page.locator(".product-card .price")).toContainText(lowPrice);
  } finally {
    await page.context().clearCookies();
    await page.request.post(`${baseUrl}/api/auth/login`, { data: admin, headers: { Origin: baseUrl } });
    await page.request.delete(`${baseUrl}/api/admin/events/${eventB.id}`, { headers: { Origin: baseUrl } });
    await page.request.delete(`${baseUrl}/api/admin/events/${eventA.id}`, { headers: { Origin: baseUrl } });
  }
});
