import nodemailer from "nodemailer";
import { PASSWORD_RESET_TTL_MINUTES } from "./password-reset.ts";

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  from: string;
  auth?: { user: string; pass: string };
};

export type SmtpMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  messageId?: string;
};

export type PasswordResetEmailInput = {
  to: string;
  fullName: string;
  resetUrl: string;
  expiresMinutes?: number;
};

export type PasswordChangedEmailInput = {
  to: string;
  fullName: string;
};

export interface PasswordResetMailer {
  isConfigured(): boolean;
  sendPasswordReset(input: PasswordResetEmailInput): Promise<void>;
  sendPasswordChanged(input: PasswordChangedEmailInput): Promise<void>;
}

const CONTROL_CHARS = /[\r\n\0]/;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLoopbackSmtpHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

function isTestOrDemoSmtpEnv(env: NodeJS.ProcessEnv): boolean {
  if (env.NODE_ENV === "test" || env.VNPAY_DEMO === "1") return true;
  if (!env.DATABASE_URL) return false;
  try {
    const dbName = decodeURIComponent(new URL(env.DATABASE_URL).pathname.slice(1));
    return dbName.endsWith("_test");
  } catch {
    return false;
  }
}

export function assertSafeSmtpDeliveryTarget(
  config: SmtpConfig,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (isTestOrDemoSmtpEnv(env) && !isLoopbackSmtpHost(config.host)) {
    throw new Error("External SMTP delivery is blocked in test or demo environments");
  }
}

export function loadSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const rawHost = env.SMTP_HOST ?? "";
  const rawFrom = env.SMTP_FROM ?? "";
  const rawUser = env.SMTP_USER ?? "";
  const pass = env.SMTP_PASS ?? "";
  const rawPort = env.SMTP_PORT?.trim() ?? "";
  const rawSecure = env.SMTP_SECURE?.trim().toLowerCase() ?? "";
  const rawRequireTls = env.SMTP_REQUIRE_TLS?.trim().toLowerCase() ?? "";

  if (!rawHost.trim() && !rawFrom.trim() && !rawUser.trim() && !pass) return null;
  if (CONTROL_CHARS.test(rawHost) || !rawHost.trim() || /\s/.test(rawHost.trim())) {
    throw new Error("Invalid SMTP_HOST configuration");
  }
  if (CONTROL_CHARS.test(rawFrom) || !rawFrom.trim() || !rawFrom.trim().includes("@")) {
    throw new Error("Invalid SMTP_FROM configuration");
  }
  if (CONTROL_CHARS.test(rawUser)) {
    throw new Error("Invalid SMTP_USER configuration");
  }
  const host = rawHost.trim();
  const from = rawFrom.trim();
  const user = rawUser.trim();
  const port = rawPort ? Number(rawPort) : 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid SMTP_PORT configuration");
  }
  if ((user && !pass) || (!user && pass)) {
    throw new Error("SMTP_USER and SMTP_PASS must both be configured together");
  }

  let secure = port === 465;
  if (rawSecure === "true" || rawSecure === "1") secure = true;
  else if (rawSecure === "false" || rawSecure === "0") secure = false;
  else if (rawSecure) throw new Error("Invalid SMTP_SECURE configuration");

  const loopback = isLoopbackSmtpHost(host);
  let requireTLS = !secure && !loopback;
  if (rawRequireTls === "true" || rawRequireTls === "1") requireTLS = true;
  else if (rawRequireTls === "false" || rawRequireTls === "0") requireTLS = false;
  else if (rawRequireTls) {
    throw new Error("Invalid SMTP_REQUIRE_TLS configuration");
  }

  return {
    host,
    port,
    secure,
    requireTLS,
    from,
    ...(user ? { auth: { user, pass } } : {}),
  };
}

export function isSmtpConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  try {
    const config = loadSmtpConfig(env);
    if (!config) return false;
    assertSafeSmtpDeliveryTarget(config, env);
    return true;
  } catch {
    return false;
  }
}

export function extractSmtpFromDomain(from: string): string {
  const match = from.match(/@([A-Za-z0-9.-]+)/);
  return match?.[1]?.toLowerCase() || "forme.local";
}

export async function sendSmtpMessage(
  message: SmtpMessage,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  assertSafeHeaderValue(message.to, "recipient");
  assertSafeHeaderValue(message.subject, "subject");
  if (message.messageId) assertSafeHeaderValue(message.messageId, "messageId");

  const config = loadSmtpConfig(env);
  if (!config) throw new Error("SMTP is not configured");
  assertSafeSmtpDeliveryTarget(config, env);

  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTLS,
    ...(config.auth ? { auth: config.auth } : {}),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({
      from: config.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      ...(message.messageId ? { messageId: message.messageId } : {}),
    });
  } finally {
    transport.close();
  }
}

export function buildPasswordResetEmail({
  to,
  fullName,
  resetUrl,
  expiresMinutes = PASSWORD_RESET_TTL_MINUTES,
}: PasswordResetEmailInput) {
  assertSafeHeaderValue(to, "recipient");
  assertSafeHeaderValue(resetUrl, "resetUrl");

  const safeName = escapeHtml(fullName.trim() || "Quý khách");
  const safeUrl = escapeHtml(resetUrl);
  const subject = "[FORME] Xác nhận đặt lại mật khẩu tài khoản";

  const text = [
    `Xin chào ${fullName.trim() || "Quý khách"},`,
    "",
    "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản FORME của bạn.",
    "Vui lòng mở liên kết sau để xác nhận đặt lại mật khẩu:",
    resetUrl,
    "",
    `Liên kết này có hiệu lực trong ${expiresMinutes} phút và chỉ sử dụng được một lần.`,
    "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — mật khẩu hiện tại của bạn vẫn giữ nguyên.",
    "",
    "Trân trọng,",
    "FORME",
  ].join("\n");

  const html = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f5f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#242720;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e1dfd6;">
      <tr>
        <td style="padding:28px 32px 16px;border-bottom:1px solid #e1dfd6;">
          <strong style="font-size:24px;letter-spacing:-1px;color:#242720;">FORME</strong>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <h1 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#242720;">Xác nhận đặt lại mật khẩu</h1>
          <p style="margin:0 0 14px;font-size:14px;line-height:1.7;">Xin chào ${safeName},</p>
          <p style="margin:0 0 22px;font-size:14px;line-height:1.7;">
            Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản khách hàng FORME của bạn.
            Nhấn nút bên dưới để mở trang tạo mật khẩu mới:
          </p>
          <p style="margin:0 0 24px;">
            <a href="${safeUrl}" rel="noreferrer" target="_blank"
               style="display:inline-block;padding:13px 24px;background:#242720;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">
              Xác nhận đặt lại mật khẩu
            </a>
          </p>
          <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#5a5e54;">
            Liên kết này có hiệu lực trong <strong>${expiresMinutes} phút</strong> và chỉ sử dụng được một lần.
          </p>
          <p style="margin:0 0 12px;font-size:12px;line-height:1.6;color:#5a5e54;word-break:break-all;">
            Nếu nút không hoạt động, bạn có thể sao chép liên kết sau vào trình duyệt:<br />
            <a href="${safeUrl}" rel="noreferrer" style="color:#242720;">${safeUrl}</a>
          </p>
          <p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #eceae2;font-size:12px;line-height:1.6;color:#6c7066;">
            Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này. Mật khẩu hiện tại của bạn sẽ không thay đổi.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { to, subject, text, html };
}

export function buildPasswordChangedNotificationEmail({
  to,
  fullName,
}: PasswordChangedEmailInput) {
  assertSafeHeaderValue(to, "recipient");

  const safeName = escapeHtml(fullName.trim() || "Quý khách");
  const subject = "[FORME] Mật khẩu tài khoản của bạn đã được thay đổi";

  const text = [
    `Xin chào ${fullName.trim() || "Quý khách"},`,
    "",
    "Mật khẩu đăng nhập tài khoản FORME của bạn vừa được đặt lại thành công.",
    "Tất cả các phiên đăng nhập trước đó đã được đăng xuất để đảm bảo an toàn.",
    "",
    "Nếu bạn không thực hiện thay đổi này, vui lòng đặt lại mật khẩu ngay và liên hệ bộ phận hỗ trợ FORME.",
    "",
    "Trân trọng,",
    "FORME",
  ].join("\n");

  const html = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f5f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#242720;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e1dfd6;">
      <tr>
        <td style="padding:28px 32px 16px;border-bottom:1px solid #e1dfd6;">
          <strong style="font-size:24px;letter-spacing:-1px;color:#242720;">FORME</strong>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <h1 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#242720;">Mật khẩu đã được thay đổi</h1>
          <p style="margin:0 0 14px;font-size:14px;line-height:1.7;">Xin chào ${safeName},</p>
          <p style="margin:0 0 14px;font-size:14px;line-height:1.7;">
            Mật khẩu tài khoản FORME của bạn vừa được đặt lại thành công. Toàn bộ các phiên đăng nhập trước đó đã được thu hồi để bảo vệ tài khoản.
          </p>
          <p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #eceae2;font-size:12px;line-height:1.6;color:#6c7066;">
            Nếu bạn không thực hiện thay đổi này, hãy đặt lại mật khẩu ngay lập tức và liên hệ FORME để được hỗ trợ.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { to, subject, text, html };
}

export function createSmtpMailSender(
  envProvider: () => NodeJS.ProcessEnv = () => process.env,
): PasswordResetMailer {
  return {
    isConfigured() {
      return isSmtpConfigured(envProvider());
    },
    async sendPasswordReset(input) {
      await sendSmtpMessage(buildPasswordResetEmail(input), envProvider());
    },
    async sendPasswordChanged(input) {
      await sendSmtpMessage(buildPasswordChangedNotificationEmail(input), envProvider());
    },
  };
}

export function assertSafeHeaderValue(value: string, field: string) {
  if (!value || CONTROL_CHARS.test(value)) {
    throw new Error(`Invalid email ${field}`);
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
