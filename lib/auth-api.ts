import { error, noStore, sameOrigin, cookieValue, readJson } from "./http.ts";
export { error, sameOrigin, cookieValue, readJson } from "./http.ts";
import { NextResponse } from "next/server.js";
import {
  parseLoginInput,
  parseManagedUserInput,
  parseRegistrationInput,
} from "./auth.ts";
import { SESSION_COOKIE, SESSION_SECONDS } from "./session-config.ts";
import { authService } from "./auth-server.ts";
import { DuplicateEmailError } from "./backend-contracts.ts";
import { isDemoLanOrigin, isVnpayDemo } from "./vnpay-demo.ts";

export async function register(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const input = parseRegistrationInput(await readJson(request));
  if (!input)
    return error("VALIDATION_ERROR", "Vui lòng kiểm tra lại thông tin đăng ký. Email phải có đuôi @gmail.com và mật khẩu tối thiểu 8 ký tự.", 422);

  try {
    const { user, token } = await authService.register(input);
    return authenticated(user, token, request, 201);
  } catch {
    return error("REGISTER_FAILED", "Không thể tạo tài khoản với thông tin này.", 409);
  }
}

export async function createUserAsAdmin(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const actor = await authService.session(cookieValue(request));
  if (!actor) return error("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
  if (actor.role !== "ADMIN") return error("FORBIDDEN", "Bạn không có quyền tạo tài khoản.", 403);
  const input = parseManagedUserInput(await readJson(request));
  if (!input) return error("VALIDATION_ERROR", "Vui lòng kiểm tra lại thông tin tài khoản. Email phải có đuôi @gmail.com và mật khẩu tối thiểu 8 ký tự.", 422);

  try {
    const user = await authService.createManagedUser(actor, input);
    return NextResponse.json({ ok: true, data: { user } }, { status: 201, headers: noStore() });
  } catch (cause) {
    if (cause instanceof DuplicateEmailError)
      return error("CREATE_FAILED", "Email này đã được sử dụng.", 409);
    return error("CREATE_FAILED", "Không thể tạo tài khoản lúc này.", 500);
  }
}

export function createLoginHandler(service: Pick<typeof authService, "login">) {
  return async function login(request: Request) {
    if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
    const input = parseLoginInput(await readJson(request));
    if (!input) return invalidCredentials();

    try {
      const result = await service.login(input, cookieValue(request));
      if (!result.ok && result.reason === "TOO_MANY_ATTEMPTS") {
        const response = error(
          "TOO_MANY_ATTEMPTS",
          "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
          429,
        );
        response.headers.set("Retry-After", String(result.retryAfter));
        return response;
      }

      if (!result.ok) return invalidCredentials();
      return authenticated(result.user, result.token, request);
    } catch {
      return error("LOGIN_FAILED", "Chưa thể đăng nhập lúc này. Vui lòng thử lại.", 500);
    }
  };
}

export const login = createLoginHandler(authService);

export async function logout(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  await authService.logout(cookieValue(request));
  const response = NextResponse.json({ ok: true }, { headers: noStore() });
  response.cookies.set(SESSION_COOKIE, "", cookieOptions(request, 0));
  return response;
}

export async function session(request: Request) {
  const user = await authService.session(cookieValue(request));
  return NextResponse.json(
    { ok: true, data: { user } },
    { headers: { "Cache-Control": "no-store" } },
  );
}

function authenticated(user: unknown, token: string, request: Request, status = 200) {
  const response = NextResponse.json({ ok: true, data: { user } }, { status });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(SESSION_COOKIE, token, cookieOptions(request, SESSION_SECONDS));
  return response;
}

function cookieOptions(request: Request, maxAge: number) {
  const requestUrl = new URL(request.url);
  const localTestHost = ["localhost", "127.0.0.1", "[::1]"].includes(requestUrl.hostname);
  let declaredDemoOrigin = false;
  try { declaredDemoOrigin = isVnpayDemo(process.env) && isDemoLanOrigin(process.env.VNPAY_DEMO_PUBLIC_ORIGIN) && process.env.VNPAY_DEMO_PUBLIC_ORIGIN === requestUrl.origin; }
  catch { /* Invalid demo origin keeps Secure enabled. */ }
  let dedicatedTestDatabase = false;
  try {
    const databaseUrl = new URL(process.env.DATABASE_URL || "");
    const testDatabaseUrl = new URL(process.env.TEST_DATABASE_URL || "");
    dedicatedTestDatabase = databaseUrl.href === testDatabaseUrl.href && databaseUrl.pathname.endsWith("_test");
  } catch { /* Missing or invalid database configuration must keep Secure enabled. */ }
  return {
    httpOnly: true,
    secure: !(requestUrl.protocol === "http:" && (localTestHost || declaredDemoOrigin) && dedicatedTestDatabase)
      && (process.env.NODE_ENV === "production" || requestUrl.protocol === "https:"),
    sameSite: "lax" as const,
    path: "/",
    maxAge,
    priority: "high" as const,
  };
}

function invalidCredentials() {
  return error("INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.", 401);
}
