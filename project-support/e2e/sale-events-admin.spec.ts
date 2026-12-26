import { expect, test, type Page } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3100";
const admin = { email: "test.admin@gmail.com", password: "12345678" };
const customer = { email: "test.customer1@gmail.com", password: "12345678" };

test.skip(({ browserName }) => browserName !== "chromium", "Cơ sở dữ liệu fixture có một ADMIN và phiên mới thu hồi phiên cũ; suite chạy Chromium để tránh các project cạnh tranh phiên.");
test.describe.configure({ mode: "serial" });

async function login(page: Page, account: typeof admin) {
  const response = await page.request.post(`${baseUrl}/api/auth/login`, { data: account, headers: { Origin: baseUrl } });
  expect(response.ok()).toBeTruthy();
}

test("CUSTOMER không thể mở màn hình Event", async ({ page }) => {
  await login(page, customer);
  await page.goto(`${baseUrl}/admin/events`);
  await expect(page).toHaveURL(`${baseUrl}/`);
});

test("ADMIN thấy điều hướng, trạng thái tải, lỗi/thử lại và danh sách rỗng", async ({ page }) => {
  await login(page, admin);
  let attempts = 0;
  await page.route("**/api/admin/events?page=1", async route => {
    attempts += 1;
    if (attempts === 1) {
      await new Promise(resolve => setTimeout(resolve, 250));
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: { message: "Lỗi thử nghiệm" } }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: { events: [], total: 0, page: 1, totalPages: 1, serverTime: Date.now() } }) });
  });
  await page.goto(`${baseUrl}/admin/events`);
  await expect(page.getByRole("status")).toContainText("Đang tải");
  await expect(page.locator(".event-load-error")).toContainText("Lỗi thử nghiệm");
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Chưa có Event giảm giá" )).toBeVisible();
  await page.getByRole("button", { name: "Mở menu quản trị" }).click();
  await expect(page.getByRole("navigation", { name: "Điều hướng quản trị" }).getByRole("link", { name: "Event giảm giá" })).toHaveAttribute("aria-current", "page");
});

test("ADMIN tạo, xem giá, sửa trạng thái và xóa Event", async ({ page, browserName }) => {
  await login(page, admin);
  await page.goto(`${baseUrl}/admin/events`);
  await page.getByRole("button", { name: "Tạo Event" }).click();
  const dialog = page.getByRole("dialog", { name: "Tạo Event giảm giá" });
  await expect(dialog.getByLabel("Tên Event")).toBeFocused();
  const day = browserName === "chromium" ? 10 : browserName === "firefox" ? 20 : 25;
  await dialog.getByLabel("Tên Event").fill(`Event Playwright ${browserName} ${Date.now()}`);
  await dialog.getByLabel("Mô tả").fill("Kiểm tra luồng quản trị Event.");
  await dialog.getByLabel("Bắt đầu").fill(`2027-01-${day}T08:00`);
  await dialog.getByLabel("Kết thúc").fill(`2027-01-${day + 1}T22:00`);
  await dialog.getByLabel("Banner Event").setInputFiles({
    name: "banner.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
  });
  const bannerPreview = dialog.getByRole("img", { name: "Xem trước banner Event" });
  await expect(bannerPreview).toBeVisible();
  // A preview blocked by CSP still renders its alt text, so check that the image itself loaded.
  await expect.poll(() => bannerPreview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await dialog.getByLabel("Tìm sản phẩm").fill("Áo");
  await dialog.getByRole("button", { name: "Tìm sản phẩm" }).click();
  const addProduct = dialog.getByRole("button", { name: /^Thêm / }).first();
  await expect(addProduct).toBeVisible();
  await addProduct.click();
  await expect(dialog.getByRole("button", { name: "Đã thêm" }).first()).toBeDisabled();
  await dialog.getByLabel(/Giảm giá cho/).fill("100");
  await expect(dialog.getByText("Giá sau giảm: —")).toBeVisible();
  await dialog.getByLabel(/Giảm giá cho/).fill("25");
  await expect(dialog.getByText(/Giá sau giảm:/)).toBeVisible();
  await dialog.getByRole("button", { name: "Lưu Event" }).click();
  await expect(page.locator(".admin-create-success")).toContainText("Đã tạo");

  const card = page.locator(".event-card").filter({ hasText: "Event Playwright" }).first();
  const editButton = card.getByRole("button", { name: "Sửa" });
  await editButton.click();
  const editDialog = page.getByRole("dialog", { name: "Chỉnh sửa Event giảm giá" });
  await editDialog.getByLabel("Mô tả").fill("Nội dung đã chỉnh sửa.");
  await page.keyboard.press("Escape");
  await expect(editButton).toBeFocused();
  await editButton.click();
  await editDialog.getByLabel("Mô tả").fill("Nội dung đã chỉnh sửa.");
  await editDialog.getByRole("button", { name: "Lưu Event" }).click();
  await expect(card).toContainText("Nội dung đã chỉnh sửa.");
  await card.getByRole("button", { name: /Tắt/ }).click();
  await expect(page.locator(".admin-create-success")).toContainText("Đã tắt");
  await card.getByRole("button", { name: /Bật/ }).click();
  await expect(page.locator(".admin-create-success")).toContainText("Đã bật");
  await card.getByRole("button", { name: /Tắt/ }).click();
  await card.getByRole("button", { name: /Xóa/ }).click();
  const confirm = page.getByRole("dialog", { name: "Xóa Event giảm giá?" });
  await expect(confirm).toContainText("Event Playwright");
  await confirm.getByRole("button", { name: "Xác nhận xóa" }).click();
  await expect(page.locator(".admin-create-success")).toContainText("Đã xóa");
});

test("biểu mẫu chặn Event bật rỗng, Escape đóng và trả focus ở các viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await login(page, admin);
  await page.goto(`${baseUrl}/admin/events`);
  const opener = page.getByRole("button", { name: "Tạo Event" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Tạo Event giảm giá" });
  await dialog.getByLabel("Tên Event").fill("Event rỗng");
  await dialog.getByLabel("Bắt đầu").fill("2027-02-01T08:00");
  await dialog.getByLabel("Kết thúc").fill("2027-02-02T08:00");
  await dialog.getByLabel("Banner Event").setInputFiles({
    name: "banner.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"),
  });
  await dialog.getByRole("button", { name: "Lưu Event" }).click();
  await expect(dialog.getByRole("alert")).toContainText("ít nhất một sản phẩm");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
  for (const width of [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
  }
});

test("ADMIN lưu được Event trùng lịch cùng sản phẩm và thấy cảnh báo không chặn lưu", async ({ page }) => {
  await login(page, admin);
  const inventory = await (await page.request.get(`${baseUrl}/api/admin/inventory?page=1`)).json();
  const product = inventory.data.items[0];
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const titleA = `Overlap Admin A ${Date.now()}`;
  const titleB = `Overlap Admin B ${Date.now()}`;
  const startsAt = Date.parse("2027-03-10T08:00:00+07:00");
  const endsAt = Date.parse("2027-03-10T18:00:00+07:00");

  const createdA = await page.request.post(`${baseUrl}/api/admin/events`, {
    headers: { Origin: baseUrl },
    multipart: {
      data: JSON.stringify({ title: titleA, description: null, startsAt, endsAt, enabled: true, products: [{ productId: product.id, discountPercent: 20 }] }),
      banner: { name: "banner.png", mimeType: "image/png", buffer: png },
    },
  });
  expect(createdA.status()).toBe(201);
  const eventA = (await createdA.json()).data.event;
  let eventBId = "";

  try {
    await page.goto(`${baseUrl}/admin/events`);
    await page.getByRole("button", { name: "Tạo Event" }).click();
    const dialog = page.getByRole("dialog", { name: "Tạo Event giảm giá" });
    await dialog.getByLabel("Tên Event").fill(titleB);
    await dialog.getByLabel("Bắt đầu").fill("2027-03-10T10:00");
    await dialog.getByLabel("Kết thúc").fill("2027-03-10T12:00");
    await dialog.getByLabel("Banner Event").setInputFiles({ name: "banner.png", mimeType: "image/png", buffer: png });
    await dialog.getByLabel("Tìm sản phẩm").fill(product.name);
    await dialog.getByRole("button", { name: "Tìm sản phẩm" }).click();
    await dialog.getByRole("button", { name: `Thêm ${product.name}` }).click();
    await dialog.getByLabel(`Giảm giá cho ${product.name} (%)`).fill("30");
    await dialog.getByRole("button", { name: "Lưu Event" }).click();

    await expect(page.locator(".admin-create-success")).toContainText(`Đã tạo ${titleB}`);
    await expect(page.locator(".event-overlap-warning")).toContainText(product.name);
    await expect(page.locator(".event-overlap-warning")).toContainText(titleA);

    const list = await (await page.request.get(`${baseUrl}/api/admin/events?page=1`)).json();
    eventBId = list.data.events.find((entry: { title: string; id: string }) => entry.title === titleB)?.id ?? "";
    expect(eventBId).toBeTruthy();
  } finally {
    await login(page, admin);
    if (eventBId) await page.request.delete(`${baseUrl}/api/admin/events/${eventBId}`, { headers: { Origin: baseUrl } });
    await page.request.delete(`${baseUrl}/api/admin/events/${eventA.id}`, { headers: { Origin: baseUrl } });
  }
});
