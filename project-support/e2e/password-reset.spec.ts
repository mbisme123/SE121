import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const baseUrl = process.env.BASE_URL || "http://localhost:3100";
const captureFile = process.env.PASSWORD_RESET_CAPTURE_FILE || "";

async function waitForCapturedEmail(recipient: string, afterCount: number, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const content = await readFile(captureFile, "utf8");
      const entries = content
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      const matching = entries.slice(afterCount).find((entry) => entry.to?.includes(recipient));
      if (matching) return { entry: matching, total: entries.length };
    } catch {
      // File may not exist yet until first captured message.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for captured email to ${recipient}`);
}

test.describe("Quên mật khẩu", () => {
  test("mở luồng quên mật khẩu từ trang đăng nhập và áp dụng Referrer-Policy: no-referrer", async ({ page }) => {
    await page.goto(`${baseUrl}/account`, { waitUntil: "networkidle" });
    const forgotLink = page.getByRole("link", { name: "Quên mật khẩu?" });
    await expect(forgotLink).toBeVisible();
    await forgotLink.click();

    await expect(page).toHaveURL(/\/account\/forgot-password$/);
    await expect(page.getByRole("heading", { name: "Quên mật khẩu" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Gửi liên kết đặt lại mật khẩu/ })).toBeVisible();

    const resetResponse = await page.goto(`${baseUrl}/account/reset-password`, { waitUntil: "networkidle" });
    expect(resetResponse?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(resetResponse?.headers()["cache-control"]).toContain("no-store");
    await expect(page.getByRole("heading", { name: /Liên kết không hợp lệ hoặc đã hết hạn/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Yêu cầu liên kết mới/ })).toBeVisible();
  });

  test("hành trình đầy đủ: yêu cầu email -> mở nút xác nhận (GET không consume) -> đổi mật khẩu -> đăng nhập lại -> chặn dùng lại token", async ({ page }) => {
    test.skip(!captureFile, "Cần PASSWORD_RESET_CAPTURE_FILE (SMTP capture cục bộ) để chạy E2E nhận email.");

    const email = process.env.E2E_RESET_EMAIL || "test.customer2@gmail.com";
    const oldPassword = process.env.E2E_RESET_OLD_PASSWORD || "12345678";
    const newPassword = process.env.E2E_RESET_NEW_PASSWORD || "ResetPass2026!";

    let initialCount = 0;
    try {
      const existing = await readFile(captureFile, "utf8");
      initialCount = existing.split(/\r?\n/).filter(Boolean).length;
    } catch {
      initialCount = 0;
    }

    await page.goto(`${baseUrl}/account`, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
    await expect(page).toHaveURL(/\/account\/forgot-password$/);

    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: /Gửi liên kết đặt lại mật khẩu/ }).click();

    await expect(page.getByRole("heading", { name: "Kiểm tra hộp thư của bạn" })).toBeVisible();

    const { entry: resetEmail, total: countAfterReset } = await waitForCapturedEmail(email, initialCount);
    expect(resetEmail.decoded).toContain("Xác nhận đặt lại mật khẩu");
    const linkMatch = resetEmail.decoded.match(/https?:\/\/[^\s"'<>]+\/account\/reset-password\?token=([A-Za-z0-9_-]+)/);
    expect(linkMatch).not.toBeNull();
    const resetUrl = linkMatch![0];

    // GET #1 (simulates email link scanner / prefetch) must NOT consume the token.
    const prefetchRes = await page.request.get(resetUrl);
    expect(prefetchRes.status()).toBe(200);
    expect(prefetchRes.headers()["referrer-policy"]).toBe("no-referrer");

    // GET #2 in real browser opens the Vietnamese reset form and strips token from URL bar.
    const openRes = await page.goto(resetUrl, { waitUntil: "networkidle" });
    expect(openRes?.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(page).toHaveURL(/\/account\/reset-password$/);
    await expect(page.getByRole("heading", { name: "Đặt lại mật khẩu" })).toBeVisible();

    await page.getByLabel("Mật khẩu mới", { exact: true }).fill(newPassword);
    await page.getByLabel("Xác nhận mật khẩu mới").fill("KhongKhop123");
    await page.getByRole("button", { name: /Xác nhận đặt lại mật khẩu/ }).click();
    await expect(page.locator("#reset-password-error")).toContainText("Mật khẩu xác nhận chưa trùng khớp.");

    await page.getByLabel("Xác nhận mật khẩu mới").fill(newPassword);
    await page.getByRole("button", { name: /Xác nhận đặt lại mật khẩu/ }).click();

    await expect(page).toHaveURL(/\/account\?reset=success$/, { timeout: 10_000 });
    await expect(page.getByRole("status")).toContainText("Đặt lại mật khẩu thành công");

    // Post-reset notification email captured without leaking password.
    const { entry: changedEmail } = await waitForCapturedEmail(email, countAfterReset);
    expect(changedEmail.decoded).not.toContain(newPassword);

    // Old password rejected, new password succeeds.
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Mật khẩu").fill(oldPassword);
    await page.locator("form").getByRole("button", { name: "Đăng nhập" }).click();
    await expect(page.locator("#auth-error")).toContainText("Email hoặc mật khẩu không đúng.");

    await page.getByLabel("Mật khẩu").fill(newPassword);
    await page.locator("form").getByRole("button", { name: "Đăng nhập" }).click();
    await expect(page).toHaveURL(/\/#collection$/);

    // Reusing the same reset URL is rejected cleanly.
    await page.goto(resetUrl, { waitUntil: "networkidle" });
    await page.getByLabel("Mật khẩu mới", { exact: true }).fill("AnotherPass999");
    await page.getByLabel("Xác nhận mật khẩu mới").fill("AnotherPass999");
    await page.getByRole("button", { name: /Xác nhận đặt lại mật khẩu/ }).click();
    await expect(page.getByRole("heading", { name: /Liên kết không hợp lệ hoặc đã hết hạn/ })).toBeVisible();
  });
});
