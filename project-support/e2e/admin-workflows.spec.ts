import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3100";
const customer = { email: "test.customer1@gmail.com", password: "12345678" };
const cancellationCustomer = { email: "test.customer2@gmail.com", password: "12345678" };
const admin = { email: "test.admin@gmail.com", password: "12345678" };

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "Các ca thay đổi fixture dùng chung chỉ chạy trên Chromium.");
});

async function login(page: Page, account: typeof customer) {
  await page.goto(`${baseUrl}/account`);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(account.password);
  const loginResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/auth/login");
  await page.locator("form.auth-form").getByRole("button", { name: "Đăng nhập" }).click();
  const response = await loginResponse;
  expect(response.ok(), `Đăng nhập trả HTTP ${response.status()}`).toBe(true);
  await page.waitForURL(url => url.pathname !== "/account");
}

test("TC-243, TC-244: ADMIN thêm, tìm, sửa và xóa hàng theo màu/size", async ({ page }) => {
  const name = `Áo nghiệm thu ${Date.now()}`;
  await login(page, admin);
  await page.goto(`${baseUrl}/admin/inventory`);
  await page.getByRole("button", { name: /Thêm hàng/ }).click();

  const editor = page.getByRole("dialog", { name: "Thêm hàng mới" });
  await editor.getByLabel("Tên hàng").fill(name);
  await editor.getByLabel("Loại hàng").selectOption({ label: "Áo thun" });
  await editor.getByLabel("Giới tính").selectOption({ label: "Unisex" });
  await editor.getByLabel("Giá hàng (VNĐ)").fill("249000");
  await editor.getByLabel("Thông tin vải may").fill("100% cotton nghiệm thu");
  await editor.getByLabel("Lưu ý sử dụng").fill("Giặt nhẹ dưới 30°C");
  await editor.getByRole("button", { name: "+ Thêm màu" }).click();
  await editor.getByLabel("Ảnh màu 1").setInputFiles(path.resolve("assets/catalog/01-1.webp"));
  await editor.getByLabel("Số lượng size M màu Đen").fill("7");
  await editor.getByLabel("Ngưỡng cảnh báo size M màu Đen").fill("2");
  await editor.getByRole("button", { name: "Lưu hàng" }).click();

  await expect(page.getByText(`Đã thêm ${name}.`, { exact: true })).toBeVisible();
  await page.getByLabel("Tìm kiếm hàng").fill("ao nghiem thu");
  await page.getByRole("button", { name: "Tìm kiếm" }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const image = page.getByRole("img", { name: `${name} — Đen` });
  const originalImageUrl = await image.getAttribute("src");
  expect(originalImageUrl).toMatch(/^\/api\/admin\/inventory\/images\//);

  await page.getByRole("button", { name: `Chỉnh sửa ${name}` }).click();
  const editDialog = page.getByRole("dialog", { name: "Chỉnh sửa hàng" });
  await editDialog.getByLabel("Giá hàng (VNĐ)").fill("259000");
  const failOnce = (url: URL) => /^\/api\/admin\/inventory\/[^/]+$/.test(url.pathname);
  await page.route(failOnce, route => route.fulfill({
    status: 503,
    json: { error: { message: "Tạm thời không thể lưu hàng." } },
  }), { times: 1 });
  await editDialog.getByRole("button", { name: "Lưu hàng" }).click();
  await expect(editDialog.getByRole("alert")).toHaveText("Tạm thời không thể lưu hàng.");
  await expect(editDialog.getByLabel("Giá hàng (VNĐ)")).toHaveValue("259000");
  await expect(editDialog.getByRole("img", { name: "Ảnh xem trước màu Đen" })).toHaveAttribute("src", originalImageUrl!);
  await editDialog.getByRole("button", { name: "Lưu hàng" }).click();
  await expect(page.getByText(`Đã cập nhật ${name}.`, { exact: true })).toBeVisible();
  await expect(page.getByText("259.000 ₫")).toBeVisible();
  await expect(image).toHaveAttribute("src", originalImageUrl!);

  await page.getByRole("button", { name: `Xóa ${name}` }).click();
  const deleteDialog = page.getByRole("dialog", { name: "Xóa hàng khỏi kho?" });
  await deleteDialog.getByRole("button", { name: "Xác nhận xóa" }).click();
  await expect(page.getByText(`Đã xóa ${name}.`, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: `Chỉnh sửa ${name}` })).toHaveCount(0);
});

test("Kết quả tìm kiếm đặt lại trang và yêu cầu đã hủy không thay thế danh sách", async ({ page }) => {
  await login(page, admin);
  const oldSearchStarted = Promise.withResolvers<void>();
  const releaseOldSearch = Promise.withResolvers<void>();
  const oldSearchHandled = Promise.withResolvers<void>();
  await page.route(url => url.pathname === "/api/admin/inventory" && url.searchParams.has("page"), async route => {
    const query = new URL(route.request().url()).searchParams;
    const search = query.get("q");
    const pageNumber = Number(query.get("page"));
    const product = (name: string) => ({
      id: name, name, category: "Áo thun", quantity: 1, price: 249000, colors: [], fabric: "Cotton", care: "Giặt nhẹ",
    });
    if (search === "cũ") {
      oldSearchStarted.resolve();
      await releaseOldSearch.promise;
      try {
        await route.fulfill({ json: { data: { items: [product("Kết quả cũ")], total: 1, totalPages: 1, page: 1 } } });
      } finally { oldSearchHandled.resolve(); }
      return;
    }
    const data = search === "mới"
      ? { items: [product("Kết quả mới")], total: 1, totalPages: 1, page: pageNumber }
      : { items: [product(`Hàng trang ${pageNumber}`)], total: 21, totalPages: 2, page: pageNumber };
    await route.fulfill({ json: { data } });
  });

  await page.goto(`${baseUrl}/admin/inventory`);
  await expect(page.getByText("Trang 1 / 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Trang trước" })).toBeDisabled();
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect(page.getByText("Hàng trang 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Trang sau" })).toBeDisabled();

  const input = page.getByLabel("Tìm kiếm hàng");
  const submit = page.getByRole("button", { name: "Tìm kiếm" });
  try {
    await input.fill("cũ");
    await submit.click();
    await oldSearchStarted.promise;
    const cancelled = page.waitForEvent("requestfailed", request => new URL(request.url()).searchParams.get("q") === "cũ");
    const fresh = page.waitForRequest(request => new URL(request.url()).searchParams.get("q") === "mới");
    await input.fill("  mới  ");
    await submit.click();
    expect(new URL((await fresh).url()).searchParams.get("page")).toBe("1");
    await cancelled;
    await expect(page.getByText("Kết quả mới")).toBeVisible();
  } finally {
    releaseOldSearch.resolve();
  }
  await oldSearchHandled.promise;
  await expect(page.getByText("Kết quả mới")).toBeVisible();
  await expect(page.getByText("Kết quả cũ")).toHaveCount(0);
});

test("TC-247, TC-250: ADMIN chuyển đơn tuần tự và xác nhận thu COD", async ({ page }) => {
  await login(page, admin);
  await page.goto(`${baseUrl}/admin/orders`);
  await page.getByLabel("Từ ngày").fill("2026-10-14");
  await page.getByLabel("Đến ngày").fill("2026-10-14");
  await page.getByRole("button", { name: "Lọc đơn hàng" }).click();
  await page.getByRole("button", { name: "Xem chi tiết đơn test-order-001" }).click();

  const dialog = page.getByRole("dialog", { name: "Chi tiết đơn hàng" });
  const statuses = dialog.locator(".order-detail-statuses");
  await dialog.getByRole("button", { name: "Xác nhận đơn" }).click();
  await expect(statuses.getByText("Đã xác nhận", { exact: true })).toBeVisible();
  await expect(statuses.getByText("COD · Chờ thu tiền", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Bắt đầu giao" }).click();
  await expect(statuses.getByText("Đang vận chuyển", { exact: true })).toBeVisible();
  await expect(statuses.getByText("COD · Chờ thu tiền", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Xác nhận đã giao" }).click();
  await expect(statuses.getByText("Đã giao", { exact: true })).toBeVisible();
  await expect(statuses.getByText("COD · Chờ thu tiền", { exact: true })).toBeVisible();
  page.once("dialog", confirmation => confirmation.accept());
  await dialog.getByRole("button", { name: "Xác nhận đã thu tiền" }).click();
  await expect(statuses.getByText("Đã giao", { exact: true })).toBeVisible();
  await expect(statuses.getByText("COD · Đã thu tiền", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Đã thu tiền lúc/)).toBeVisible();
});

test("TC-248: CUSTOMER hủy đơn đang chờ và nhận trạng thái không thu tiền", async ({ page }) => {
  await login(page, cancellationCustomer);
  const catalog = await (await page.request.get(`${baseUrl}/api/catalog`)).json();
  const product = catalog.data.products.find((entry: { id: string }) => entry.id === "test-product-01");
  const color = Object.keys(product.colorSizeQuantities).find(key => product.colorSizeQuantities[key].S > 0)!;
  const create = await page.request.post(`${baseUrl}/api/orders`, {
    headers: { Origin: baseUrl },
    data: {
      idempotencyKey: crypto.randomUUID(), paymentMethod: "CASH",
      fullName: "Khách nghiệm thu", phone: "0901234567", address: "12 Nguyễn Trãi, TP.HCM",
      items: [{ productId: product.id, color, size: "S", quantity: 1, expectedUnitPrice: product.price }],
    },
  });
  await expect(create).toBeOK();
  const orderId = (await create.json()).data.order.id;

  await page.goto(`${baseUrl}/account/orders`);
  await page.getByRole("button", { name: `Xem chi tiết đơn ${orderId}` }).click();
  page.once("dialog", confirmation => confirmation.accept());
  const cancelDialog = page.getByRole("dialog", { name: "Chi tiết đơn hàng" });
  await cancelDialog.getByRole("button", { name: "Hủy đơn" }).click();
  await expect(cancelDialog.locator(".order-detail-statuses").getByText("Đã hủy", { exact: true })).toBeVisible();
  await expect(cancelDialog.locator(".order-detail-statuses").getByText("COD · Không thu tiền", { exact: true })).toBeVisible();
});

test("TC-251, TC-253: báo cáo UI khớp fixture và xuất PDF tổng hợp", async ({ page }) => {
  await login(page, admin);
  await page.goto(`${baseUrl}/admin`);
  await page.getByRole("textbox", { name: "Ngày", exact: true }).fill("2026-10-14");
  await page.getByRole("button", { name: "Xem báo cáo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã áp dụng: 2026-10-14" })).toBeVisible();

  const metrics = page.getByRole("region", { name: "Tổng số liệu" });
  await expect(metrics).toContainText("Số đơn2");
  await expect(metrics).toContainText("Doanh thu hàng hóa550.000 ₫");
  await expect(page.locator(".report-reconciliation")).toContainText("Phí giao hàng 60.000 ₫");
  await expect(page.getByRole("heading", { name: "Doanh thu theo thời gian" })).toBeVisible();

  await page.getByRole("button", { name: "Lợi nhuận" }).click();
  await expect(page.getByRole("img", { name: /Lợi nhuận ước tính/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Tổng số liệu" })).toContainText("220.000 ₫");

  await page.getByRole("button", { name: "Sản phẩm" }).click();
  await expect(page.getByRole("region", { name: "Tổng số liệu" })).toContainText("Số sản phẩm bán3");
  await expect(page.getByRole("heading", { name: "Top sản phẩm bán chạy" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Sản phẩm đã bán" })).toBeVisible();
  await page.getByRole("button", { name: "Cảnh báo tồn kho" }).click();
  await expect(page.getByRole("heading", { name: "Sản phẩm ở tình trạng cảnh báo" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Mở kho hàng/ })).toBeVisible();

  await page.getByRole("button", { name: "Doanh thu" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Xuất PDF tổng hợp" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("forme-sales-2026-10-14-2026-10-14-day.pdf");
  const pdfPath = await download.path();
  expect(pdfPath).toBeTruthy();
  expect((await readFile(pdfPath!)).subarray(0, 4).toString()).toBe("%PDF");
});
