import { NextResponse } from "next/server.js";
import {
  hashPassword,
  parseLoginInput,
  parseManagedUserInput,
  parseRegistrationInput,
  verifyPassword,
} from "./auth.ts";
import {
  SESSION_COOKIE,
  SESSION_SECONDS,
  clearLoginFailures,
  createSession,
  createManagedUser,
  createUser,
  deleteSession,
  findUserBySession,
  findUserWithPassword,
  loginRetryAfter,
  recordLoginFailure,
  toPublicUser,
} from "./auth-server.ts";

const MAX_BODY_BYTES = 4_096;

export async function register(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const input = parseRegistrationInput(await readJson(request));
  if (!input)
    return error("VALIDATION_ERROR", "Vui lòng kiểm tra lại thông tin đăng ký. Email phải có đuôi @gmail.com và mật khẩu tối thiểu 8 ký tự.", 422);

  try {
    const user = createUser({ ...input, passwordHash: await hashPassword(input.password) });
    return authenticated(user, createSession(user.id), request, 201);
  } catch {
    return error("REGISTER_FAILED", "Không thể tạo tài khoản với thông tin này.", 409);
  }
}

export async function createUserAsAdmin(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const actor = findUserBySession(cookieValue(request));
  if (!actor) return error("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
  if (actor.role !== "ADMIN") return error("FORBIDDEN", "Bạn không có quyền tạo tài khoản.", 403);
  const input = parseManagedUserInput(await readJson(request));
  if (!input) return error("VALIDATION_ERROR", "Vui lòng kiểm tra lại thông tin tài khoản. Email phải có đuôi @gmail.com và mật khẩu tối thiểu 8 ký tự.", 422);

  try {
    const user = createManagedUser({ ...input, passwordHash: await hashPassword(input.password) });
    return NextResponse.json({ ok: true, data: { user } }, { status: 201, headers: noStore() });
  } catch (cause) {
    if (cause instanceof Error && cause.message.includes("UNIQUE constraint failed: users.email"))
      return error("CREATE_FAILED", "Email này đã được sử dụng.", 409);
    return error("CREATE_FAILED", "Không thể tạo tài khoản lúc này.", 500);
  }
}

export async function login(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const input = parseLoginInput(await readJson(request));
  if (!input) return invalidCredentials();

  const retryAfter = loginRetryAfter(input.email);
  if (retryAfter) {
    const response = error(
      "TOO_MANY_ATTEMPTS",
      "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.",
      429,
    );
    response.headers.set("Retry-After", String(retryAfter));
    return response;
  }

  const row = findUserWithPassword(input.email);
  let valid = false;
  if (row) valid = await verifyPassword(input.password, row.password_hash);
  else await hashPassword(input.password);
  if (!row || !valid) {
    recordLoginFailure(input.email);
    return invalidCredentials();
  }

  clearLoginFailures(input.email);
  deleteSession(cookieValue(request));
  const user = toPublicUser(row);
  return authenticated(user, createSession(user.id), request);
}

export async function logout(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  deleteSession(cookieValue(request));
  const response = NextResponse.json({ ok: true }, { headers: noStore() });
  response.cookies.set(SESSION_COOKIE, "", cookieOptions(request, 0));
  return response;
}

export function session(request: Request) {
  const user = findUserBySession(cookieValue(request));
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
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || new URL(request.url).protocol === "https:",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
    priority: "high" as const,
  };
}

function invalidCredentials() {
  return error("INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng.", 401);
}

export function error(code: string, message: string, status: number) {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers: noStore() },
  );
}

function noStore() {
  return { "Cache-Control": "no-store" };
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return origin === new URL(request.url).origin;
}

export function cookieValue(request: Request) {
  const prefix = `${SESSION_COOKIE}=`;
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

export async function readJson(request: Request, maxBytes = MAX_BODY_BYTES) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))
    return null;
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  }
}
