import { NextResponse } from "next/server.js";
import { noStore, readJson, sameOrigin } from "./http.ts";
import {
  GENERIC_FORGOT_PASSWORD_MESSAGE,
  INVALID_OR_EXPIRED_TOKEN_MESSAGE,
  PASSWORD_RESET_SUCCESS_MESSAGE,
  extractTrustedClientIp,
  parseForgotPasswordInput,
  parseResetPasswordInput,
} from "./password-reset.ts";
import { passwordResetService } from "./password-reset-server.ts";

function resetSecurityHeaders() {
  return {
    ...noStore(),
    "Referrer-Policy": "no-referrer",
  };
}

function resetError(code: string, message: string, status: number, extraHeaders?: Record<string, string>) {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers: { ...resetSecurityHeaders(), ...extraHeaders } },
  );
}

export function createForgotPasswordHandler(
  service: Pick<typeof passwordResetService, "requestReset"> = passwordResetService,
  envProvider: () => NodeJS.ProcessEnv = () => process.env,
) {
  return async function forgotPassword(request: Request) {
    if (!sameOrigin(request)) {
      return resetError("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
    }
    const input = parseForgotPasswordInput(await readJson(request));
    if (!input) {
      return resetError(
        "VALIDATION_ERROR",
        "Vui lòng nhập email @gmail.com hợp lệ.",
        422,
      );
    }

    try {
      const ipKey = extractTrustedClientIp(request, envProvider());
      const result = await service.requestReset({ email: input.email, ipKey });
      if (!result.ok && result.reason === "UNAVAILABLE") {
        return resetError(
          "EMAIL_UNAVAILABLE",
          "Tính năng đặt lại mật khẩu qua email chưa được cấu hình.",
          503,
        );
      }
      if (!result.ok && result.reason === "RATE_LIMITED") {
        return resetError(
          "TOO_MANY_REQUESTS",
          "Bạn đã gửi quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau ít phút.",
          429,
          { "Retry-After": String(result.retryAfter) },
        );
      }
      return NextResponse.json(
        { ok: true, data: { message: GENERIC_FORGOT_PASSWORD_MESSAGE } },
        { status: 202, headers: resetSecurityHeaders() },
      );
    } catch {
      return resetError(
        "FORGOT_PASSWORD_FAILED",
        "Chưa thể xử lý yêu cầu lúc này. Vui lòng thử lại sau.",
        500,
      );
    }
  };
}

export function createResetPasswordHandler(
  service: Pick<typeof passwordResetService, "confirmReset"> = passwordResetService,
) {
  return async function resetPassword(request: Request) {
    if (!sameOrigin(request)) {
      return resetError("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
    }
    const input = parseResetPasswordInput(await readJson(request));
    if (!input) {
      return resetError(
        "VALIDATION_ERROR",
        "Vui lòng kiểm tra mật khẩu mới (8–128 ký tự), mật khẩu xác nhận và liên kết đặt lại.",
        422,
      );
    }

    try {
      const result = await service.confirmReset(input);
      if (!result.ok) {
        return resetError("INVALID_OR_EXPIRED_TOKEN", INVALID_OR_EXPIRED_TOKEN_MESSAGE, 400);
      }
      return NextResponse.json(
        { ok: true, data: { message: PASSWORD_RESET_SUCCESS_MESSAGE } },
        { status: 200, headers: resetSecurityHeaders() },
      );
    } catch {
      return resetError(
        "RESET_PASSWORD_FAILED",
        "Chưa thể đặt lại mật khẩu lúc này. Vui lòng thử lại sau.",
        500,
      );
    }
  };
}

export const forgotPassword = createForgotPasswordHandler();
export const resetPassword = createResetPasswordHandler();
