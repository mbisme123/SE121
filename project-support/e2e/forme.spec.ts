import { expect, test, type Page } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3100";
const customer = { email: "test.customer1@gmail.com", password: "12345678" };
const admin = { email: "test.admin@gmail.com", password: "12345678" };

async function login(page: Page, account: typeof customer) {
  await page.goto(`${baseUrl}/account`);
  await expect(page.getByRole("heading", { name: "Chào bạn trở lại." })).toBeVisible();
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(account.password);
  await page.locator("form.auth-form").getByRole("button", { name: "Đăng nhập" }).click();
  await page.waitForURL(url => url.pathname !== "/account");
}

test("TC-TK-014: biểu mẫu chặn mật khẩu xác nhận không trùng trước khi gửi", async ({ page }) => {
  let registerRequests = 0;
  page.on("request", request => { if (request.url().endsWith("/api/auth/register")) registerRequests += 1; });
  await page.goto(`${baseUrl}/account`);
  await page.getByRole("button", { name: "Đăng ký" }).click();
  await page.getByLabel("Họ và tên").fill("Nguyễn QA");
  await page.getByLabel("Email").fill("qa.mismatch@gmail.com");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("12345678");
  await page.getByLabel("Xác nhận mật khẩu").fill("87654321");
  await page.locator("form.auth-form").getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(page.locator("#auth-error")).toHaveText("Mật khẩu xác nhận chưa trùng khớp.");
  expect(registerRequests).toBe(0);
});

test("TC-TK-017, TC-LS-001, TC-LS-032: CUSTOMER đăng nhập và xem lịch sử của mình", async ({ page }) => {
  await login(page, customer);
  await expect(page).toHaveURL(/\/#collection$/);
  await page.getByRole("button", { name: "Mở menu khách hàng" }).click();
  await page.getByRole("link", { name: "Lịch sử mua hàng" }).click();
  await expect(page).toHaveURL(/\/account\/orders$/);
  await expect(page.getByRole("heading", { name: "Lịch sử mua hàng" })).toBeVisible();
  await page.getByLabel("Từ ngày").fill("2026-10-15");
  await page.getByLabel("Đến ngày").fill("2026-10-15");
  await page.getByRole("button", { name: "Lọc đơn hàng" }).click();
  const detailButton = page.getByRole("button", { name: "Xem chi tiết đơn test-order-010" });
  const card = page.getByRole("listitem").filter({ has: detailButton });
  await expect(card.getByText("Chờ xác nhận", { exact: true })).toBeVisible();
  await expect(card.getByText("COD · Chờ thu tiền", { exact: true })).toBeVisible();
  await detailButton.click();
  await expect(page.getByRole("heading", { name: "Chi tiết đơn hàng" })).toBeVisible();
  await expect(page.getByText("Thông tin nhận hàng")).toBeVisible();
});

test("TC-TK-018, TC-PQ-009: ADMIN đăng nhập và mở điều hướng quản trị", async ({ page }) => {
  await login(page, admin);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Báo cáo bán hàng" })).toBeVisible();
  await page.getByRole("button", { name: "Mở menu quản trị" }).click();
  await expect(page.getByRole("link", { name: "Kho hàng" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Lịch sử mua hàng" })).toBeVisible();
});

test("TC-CH-012, TC-UI-012: tìm kiếm đặt focus và có trạng thái rỗng", async ({ page }) => {
  await page.goto(baseUrl);
  await page.getByRole("button", { name: "Tìm kiếm" }).click();
  const search = page.getByRole("searchbox", { name: "Tìm sản phẩm" });
  await expect(search).toBeFocused();
  await search.fill("không-có-sản-phẩm-này");
  await expect(page.getByRole("heading", { name: "Chưa tìm thấy món đồ phù hợp" })).toBeVisible();
});

test("TC-CH-013, TC-GH-001, TC-GH-016: thêm biến thể và giỏ phục hồi", async ({ page }) => {
  await page.goto(baseUrl);
  const product = page.locator(".product-card").first();
  await expect(product).toBeVisible();
  const name = await product.getByRole("heading").innerText();
  await product.getByRole("button", { name, exact: true }).click();
  await expect(page.getByRole("dialog", { name: new RegExp(`Chi tiết ${name}`) })).toBeVisible();
  await expect(page.getByText("Vải may:")).toBeVisible();
  await expect(page.getByText("Lưu ý sử dụng:")).toBeVisible();
  await page.getByRole("button", { name: "Thêm vào giỏ hàng" }).click();
  await expect(page.getByRole("status")).toContainText("Đã thêm");
  await product.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Thêm vào giỏ hàng" }).click();
  await page.getByRole("link", { name: /Xem giỏ hàng, 2 sản phẩm/ }).click();
  await expect(page.getByRole("heading", { name: /Giỏ hàng \(2\)/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /Giỏ hàng \(2\)/ })).toBeVisible();
});

test("TC-PQ-009: lịch sử chuyển hướng theo phiên", async ({ page }) => {
  await page.goto(`${baseUrl}/account/orders`);
  await expect(page).toHaveURL(/\/account$/);
  await login(page, admin);
  await page.goto(`${baseUrl}/account/orders`);
  await expect(page).toHaveURL(/\/admin\/orders$/);
});

test("TC-GH-015: giỏ rỗng không hiển thị nút đặt hàng", async ({ page }) => {
  await page.goto(`${baseUrl}/cart`);
  await expect(page.getByRole("heading", { name: "Giỏ hàng đang chờ bạn" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tiếp tục đặt hàng" })).toHaveCount(0);
});

test("TC-LS-030: khách chưa mua thấy trạng thái lịch sử rỗng", async ({ page }) => {
  await login(page, { email: "test.empty@gmail.com", password: "12345678" });
  await page.goto(`${baseUrl}/account/orders`);
  await expect(page.getByText(/Chưa có đơn hàng/)).toBeVisible();
});

test("TC-UI-006: Escape đóng menu khách", async ({ page }) => {
  await page.goto(baseUrl);
  await page.getByRole("button", { name: "Mở menu khách hàng" }).click();
  await expect(page.getByRole("dialog", { name: "Menu khách hàng" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Menu khách hàng" })).toHaveCount(0);
});

test("TC-CH-001, TC-PQ-003, TC-PQ-007: API công khai và API riêng áp dụng quyền", async ({ request }) => {
  const catalog = await request.get(`${baseUrl}/api/catalog`);
  await expect(catalog).toBeOK();
  const catalogBody = await catalog.json();
  expect(catalogBody.data.products.length).toBeGreaterThan(0);
  expect(JSON.stringify(catalogBody.data.products)).not.toContain("warningQuantity");
  expect((await request.get(`${baseUrl}/api/admin/inventory`)).status()).toBe(401);
  expect((await request.get(`${baseUrl}/api/orders`)).status()).toBe(401);
});
