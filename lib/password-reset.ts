import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  normalizeEmail,
  validateRegistration,
} from "./auth.ts";

export const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000;
export const PASSWORD_RESET_TTL_MINUTES = 15;
export const PASSWORD_RESET_EMAIL_WINDOW_MS = 15 * 60 * 1000;
export const PASSWORD_RESET_EMAIL_MAX_ATTEMPTS = 3;
export const PASSWORD_RESET_EMAIL_COOLDOWN_MS = 60 * 1000;
export const PASSWORD_RESET_IP_WINDOW_MS = 15 * 60 * 1000;
export const PASSWORD_RESET_IP_MAX_ATTEMPTS = 10;

export const GENERIC_FORGOT_PASSWORD_MESSAGE =
  "Nếu email đã được đăng ký bằng mật khẩu cho tài khoản khách hàng, chúng tôi đã gửi liên kết đặt lại mật khẩu. Vui lòng kiểm tra hộp thư.";
export const INVALID_OR_EXPIRED_TOKEN_MESSAGE =
  "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu liên kết mới.";
export const PASSWORD_RESET_SUCCESS_MESSAGE =
  "Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.";

const RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export type ForgotPasswordInput = { email: string };
export type ResetPasswordInput = { token: string; password: string };

export function createPasswordResetToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashPasswordResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isValidResetTokenFormat(value: unknown): value is string {
  return typeof value === "string" && RESET_TOKEN_PATTERN.test(value);
}

export function parseForgotPasswordInput(value: unknown): ForgotPasswordInput | null {
  if (!isRecord(value)) return null;
  const email = normalizeEmail(value.email);
  return email ? { email } : null;
}

export function parseResetPasswordInput(value: unknown): ResetPasswordInput | null {
  if (!isRecord(value)) return null;
  const token = typeof value.token === "string" ? value.token.trim() : "";
  const password = typeof value.password === "string" ? value.password : "";
  const confirmation =
    typeof value.passwordConfirmation === "string" ? value.passwordConfirmation : "";
  if (
    !isValidResetTokenFormat(token) ||
    password.length < PASSWORD_MIN_LENGTH ||
    password.length > PASSWORD_MAX_LENGTH ||
    validateRegistration(password, confirmation) !== ""
  ) {
    return null;
  }
  return { token, password };
}

export function isEligibleForPasswordReset(
  user: { role: string; passwordLoginEnabled?: boolean } | undefined,
): boolean {
  return Boolean(user && user.role === "CUSTOMER" && user.passwordLoginEnabled !== false);
}

export function resolveTrustedAppBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.APP_BASE_URL?.trim() ?? "";
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("APP_BASE_URL must be a valid absolute URL");
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    (parsed.pathname !== "" && parsed.pathname !== "/")
  ) {
    throw new Error("APP_BASE_URL must contain only scheme, host, and optional port");
  }
  const loopback = LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  const allowLocalHttp = loopback && (env.NODE_ENV !== "production" || isDedicatedTestDatabase(env));
  if (parsed.protocol === "https:") return parsed.origin;
  if (parsed.protocol === "http:" && allowLocalHttp) return parsed.origin;
  throw new Error("APP_BASE_URL must use HTTPS in production");
}

export function buildPasswordResetUrl(baseUrl: string, token: string): string {
  if (!isValidResetTokenFormat(token)) throw new Error("Invalid password reset token format");
  const normalizedBase = baseUrl.replace(/\/+$/, "");
  return `${normalizedBase}/account/reset-password?token=${encodeURIComponent(token)}`;
}

export function extractTrustedClientIp(
  request: Request,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const trustProxy = env.TRUST_PROXY === "1" || env.TRUST_PROXY?.toLowerCase() === "true";
  if (!trustProxy) return "direct";

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded && forwarded.length <= 512) {
    const hops = forwarded.split(",").map((hop) => hop.trim()).filter(Boolean);
    const proxyAppended = hops.length > 0 && hops.length <= 10 ? hops[hops.length - 1] : "";
    if (isIP(proxyAppended)) return proxyAppended;
  }
  const realIp = request.headers.get("x-real-ip")?.trim() ?? "";
  if (isIP(realIp)) return realIp;
  return "direct";
}

function isDedicatedTestDatabase(env: NodeJS.ProcessEnv): boolean {
  try {
    const databaseUrl = new URL(env.DATABASE_URL || "");
    const testDatabaseUrl = new URL(env.TEST_DATABASE_URL || "");
    return databaseUrl.href === testDatabaseUrl.href && databaseUrl.pathname.endsWith("_test");
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
