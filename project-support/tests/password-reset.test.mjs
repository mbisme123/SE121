import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:net";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required for password reset tests");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { hashPassword, verifyPassword } = await import("../../lib/auth.ts");
const {
  GENERIC_FORGOT_PASSWORD_MESSAGE,
  PASSWORD_RESET_TTL_MS,
  buildPasswordResetUrl,
  createPasswordResetToken,
  extractTrustedClientIp,
  hashPasswordResetToken,
  isValidResetTokenFormat,
  parseForgotPasswordInput,
  parseResetPasswordInput,
  resolveTrustedAppBaseUrl,
} = await import("../../lib/password-reset.ts");
const {
  buildPasswordChangedNotificationEmail,
  buildPasswordResetEmail,
  createSmtpMailSender,
  loadSmtpConfig,
} = await import("../../lib/mail.ts");
const { passwordResetRepository } = await import("../../lib/password-reset-repository.ts");
const { createPasswordResetService } = await import("../../lib/password-reset-service.ts");
const { createForgotPasswordHandler, createResetPasswordHandler } = await import("../../lib/password-reset-api.ts");
const { authUnitOfWork, loginAttemptRepository, sessionRepository, userRepository } = await import("../../lib/auth-repository.ts");
const { createAuthService } = await import("../../lib/auth-service.ts");
const { createManagedUser, authService } = await import("../../lib/auth-server.ts");
const { login, register, session } = await import("../../lib/auth-api.ts");
const { getPool } = await import("../../lib/database.ts");

const pool = getPool();
const ORIGIN = "http://localhost:3100";
const PASSWORD_OLD = "OldPass1234";
const PASSWORD_NEW = "NewPass5678";

const testEmails = [
  "pr.customer@gmail.com",
  "pr.unknown@gmail.com",
  "pr.admin@gmail.com",
  "pr.google.only@gmail.com",
  "pr.linked.google@gmail.com",
  "pr.legacy@gmail.com",
  "pr.resend@gmail.com",
  "pr.expired@gmail.com",
  "pr.concurrent@gmail.com",
  "pr.login.race@gmail.com",
  "pr.smtp.fail@gmail.com",
  "pr.rate.email@gmail.com",
  ...Array.from({ length: 12 }, (_, idx) => `pr.rate.ip.${idx}@gmail.com`),
];

async function cleanFixtures() {
  const placeholders = testEmails.map(() => "?").join(", ");
  await pool.execute(`DELETE FROM users WHERE email IN (${placeholders})`, testEmails);
  const scopes = [
    ...testEmails.map((email) => `email:${createHash("sha256").update(email).digest("hex")}`),
    `ip:${createHash("sha256").update("direct").digest("hex")}`,
    `ip:${createHash("sha256").update("203.0.113.10").digest("hex")}`,
    `ip:${createHash("sha256").update("203.0.113.55").digest("hex")}`,
    `ip:${createHash("sha256").update("203.0.113.77").digest("hex")}`,
    `ip:${createHash("sha256").update("203.0.113.88").digest("hex")}`,
    `ip:${createHash("sha256").update("203.0.113.99").digest("hex")}`,
  ];
  const scopePlaceholders = scopes.map(() => "?").join(", ");
  await pool.execute(`DELETE FROM password_reset_attempts WHERE scope_key IN (${scopePlaceholders})`, scopes);
  const emailHashes = testEmails.map((email) => createHash("sha256").update(email).digest("hex"));
  const hashPlaceholders = emailHashes.map(() => "?").join(", ");
  await pool.execute(`DELETE FROM login_attempts WHERE email_hash IN (${hashPlaceholders})`, emailHashes);
}

/**
 * Local-only in-process SMTP capture server on 127.0.0.1:0.
 * Never connects externally or sends real email.
 */
async function startLocalSmtpCapture() {
  const messages = [];
  const server = createServer((socket) => {
    let buffer = "";
    let inData = false;
    let current = { from: "", to: [], raw: "" };

    socket.write("220 localhost ESMTP forme-capture\r\n");

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf("\r\n.\r\n");
          if (endIdx === -1) break;
          current.raw = buffer.slice(0, endIdx).replace(/\r\n\.\./g, "\r\n.");
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          messages.push({ ...current, decoded: decodeMimeBodies(current.raw) });
          current = { from: "", to: [], raw: "" };
          socket.write("250 2.0.0 OK captured\r\n");
          continue;
        }
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO")) {
          socket.write("250-localhost\r\n250 8BITMIME\r\n");
        } else if (upper.startsWith("HELO")) {
          socket.write("250 localhost\r\n");
        } else if (upper.startsWith("MAIL FROM:")) {
          current.from = line.slice(10).trim();
          socket.write("250 OK\r\n");
        } else if (upper.startsWith("RCPT TO:")) {
          current.to.push(line.slice(8).trim().replace(/^<|>$/g, ""));
          socket.write("250 OK\r\n");
        } else if (upper === "DATA") {
          inData = true;
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper === "RSET") {
          current = { from: "", to: [], raw: "" };
          socket.write("250 OK\r\n");
        } else if (upper === "NOOP") {
          socket.write("250 OK\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 Bye\r\n");
          socket.end();
          break;
        } else {
          socket.write("250 OK\r\n");
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    host: "127.0.0.1",
    port: address.port,
    messages,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function decodeQuotedPrintable(input) {
  const unfolded = input.replace(/=\r?\n/g, "");
  const bytes = [];
  for (let i = 0; i < unfolded.length; i += 1) {
    if (unfolded[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function decodeMimeBodies(raw) {
  const boundaryMatch = raw.match(/boundary="?([^"\r\n;]+)"?/i);
  if (!boundaryMatch) return decodeQuotedPrintable(raw);
  const parts = raw.split(`--${boundaryMatch[1]}`).slice(1, -1);
  return parts
    .map((part) => {
      const splitIdx = part.indexOf("\r\n\r\n");
      if (splitIdx === -1) return part;
      const headers = part.slice(0, splitIdx);
      const body = part.slice(splitIdx + 4);
      if (/content-transfer-encoding:\s*base64/i.test(headers)) {
        return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
      }
      if (/content-transfer-encoding:\s*quoted-printable/i.test(headers)) {
        return decodeQuotedPrintable(body);
      }
      return body;
    })
    .join("\n---\n");
}

function jsonRequest(path, body, extraHeaders = {}, originHeader = ORIGIN) {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: originHeader,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

await cleanFixtures();
const smtp = await startLocalSmtpCapture();

after(async () => {
  await cleanFixtures();
  await smtp.close();
  await pool.end();
});

test("pure domain validation, trusted APP_BASE_URL, IP extraction, and SMTP config guards", () => {
  assert.deepEqual(parseForgotPasswordInput({ email: "  User@GMAIL.com " }), { email: "user@gmail.com" });
  assert.equal(parseForgotPasswordInput({ email: "user@yahoo.com" }), null);

  const token = createPasswordResetToken();
  assert.equal(isValidResetTokenFormat(token), true);
  assert.equal(isValidResetTokenFormat("short"), false);
  assert.deepEqual(
    parseResetPasswordInput({ token, password: PASSWORD_NEW, passwordConfirmation: PASSWORD_NEW }),
    { token, password: PASSWORD_NEW },
  );
  assert.equal(
    parseResetPasswordInput({ token, password: PASSWORD_NEW, passwordConfirmation: "Mismatch123" }),
    null,
  );
  assert.equal(
    parseResetPasswordInput({ token, password: "short", passwordConfirmation: "short" }),
    null,
  );

  assert.equal(
    resolveTrustedAppBaseUrl({ APP_BASE_URL: "https://forme.example/", NODE_ENV: "production" }),
    "https://forme.example",
  );
  assert.equal(
    resolveTrustedAppBaseUrl({ APP_BASE_URL: "http://127.0.0.1:3100", NODE_ENV: "development" }),
    "http://127.0.0.1:3100",
  );
  assert.throws(() =>
    resolveTrustedAppBaseUrl({ APP_BASE_URL: "http://forme.example", NODE_ENV: "production" }),
  );
  assert.throws(() =>
    resolveTrustedAppBaseUrl({ APP_BASE_URL: "http://localhost:3100", NODE_ENV: "production", DATABASE_URL: "mysql://u:p@127.0.0.1/forme_prod" }),
  );
  assert.throws(() =>
    resolveTrustedAppBaseUrl({ APP_BASE_URL: "https://forme.example/subpath", NODE_ENV: "production" }),
  );
  assert.throws(() =>
    resolveTrustedAppBaseUrl({ APP_BASE_URL: "https://user:pass@forme.example", NODE_ENV: "production" }),
  );

  const spoofedReq = new Request("http://localhost:3100/api/auth/forgot-password", {
    headers: { "X-Forwarded-For": "203.0.113.10", "X-Real-IP": "198.51.100.2" },
  });
  assert.equal(extractTrustedClientIp(spoofedReq, { TRUST_PROXY: "0" }), "direct");
  assert.equal(extractTrustedClientIp(spoofedReq, { TRUST_PROXY: "1" }), "203.0.113.10");

  const multiHopSpoofed = new Request("http://localhost:3100/api/auth/forgot-password", {
    headers: { "X-Forwarded-For": "198.51.100.99, 203.0.113.10" },
  });
  assert.equal(extractTrustedClientIp(multiHopSpoofed, { TRUST_PROXY: "1" }), "203.0.113.10");
  const junkLeftHop = new Request("http://localhost:3100/api/auth/forgot-password", {
    headers: { "X-Forwarded-For": "not-an-ip, 203.0.113.10" },
  });
  assert.equal(extractTrustedClientIp(junkLeftHop, { TRUST_PROXY: "1" }), "203.0.113.10");

  assert.equal(loadSmtpConfig({}), null);
  assert.equal(
    loadSmtpConfig({ SMTP_HOST: "smtp.gmail.com", SMTP_PORT: "587", SMTP_FROM: "FORME <a@b.com>" })?.requireTLS,
    true,
  );
  assert.equal(
    loadSmtpConfig({ SMTP_HOST: "127.0.0.1", SMTP_PORT: "1025", SMTP_FROM: "FORME <a@b.com>" })?.requireTLS,
    false,
  );
  assert.throws(() => loadSmtpConfig({ SMTP_HOST: "smtp.example\r\n", SMTP_FROM: "a@b.com" }));
  assert.throws(() => loadSmtpConfig({ SMTP_HOST: "smtp.example", SMTP_FROM: "no-at-sign" }));
  assert.throws(() => loadSmtpConfig({ SMTP_HOST: "smtp.example", SMTP_FROM: "a@b.com", SMTP_USER: "only-user" }));

  const resetUrl = buildPasswordResetUrl("https://forme.example", token);
  const resetMail = buildPasswordResetEmail({ to: "a@gmail.com", fullName: "Nguyễn <An>", resetUrl });
  assert.match(resetMail.html, /Xác nhận đặt lại mật khẩu/);
  assert.match(resetMail.html, /rel="noreferrer"/);
  assert.ok(resetMail.html.includes("Nguyễn &lt;An&gt;"));
  assert.ok(resetMail.html.includes("15 phút"));
  assert.ok(resetMail.text.includes(resetUrl));

  const changedMail = buildPasswordChangedNotificationEmail({ to: "a@gmail.com", fullName: "Nguyễn An" });
  assert.equal(changedMail.html.includes(token), false);
  assert.equal(changedMail.text.includes(token), false);
});

test("full customer password reset via local Nodemailer SMTP capture revokes all sessions and blocks token reuse", async () => {
  const env = {
    NODE_ENV: "test",
    APP_BASE_URL: "https://trusted.forme.example",
    SMTP_HOST: smtp.host,
    SMTP_PORT: String(smtp.port),
    SMTP_SECURE: "false",
    SMTP_FROM: "FORME <no-reply@forme.local>",
    TRUST_PROXY: "1",
  };
  let now = Date.now();
  const service = createPasswordResetService({
    users: userRepository,
    resets: passwordResetRepository,
    passwords: { hash: hashPassword },
    mailer: createSmtpMailSender(() => env),
    baseUrl: () => resolveTrustedAppBaseUrl(env),
    now: () => now,
  });
  const forgotHandler = createForgotPasswordHandler(service, () => env);
  const resetHandler = createResetPasswordHandler(service);

  const reg = await register(jsonRequest("/api/auth/register", {
    fullName: "Khách Quên Mật Khẩu",
    email: "pr.customer@gmail.com",
    password: PASSWORD_OLD,
    passwordConfirmation: PASSWORD_OLD,
  }));
  assert.equal(reg.status, 201);
  const cookie1 = reg.headers.get("set-cookie").split(";")[0];

  const secondLogin = await login(jsonRequest("/api/auth/login", {
    email: "pr.customer@gmail.com",
    password: PASSWORD_OLD,
  }));
  assert.equal(secondLogin.status, 200);
  const cookie2 = secondLogin.headers.get("set-cookie").split(";")[0];

  const startCount = smtp.messages.length;
  const forgotRes = await forgotHandler(jsonRequest(
    "/api/auth/forgot-password",
    { email: "PR.CUSTOMER@gmail.com" },
    { "X-Forwarded-For": "203.0.113.55", "X-Forwarded-Host": "evil.attacker.test" },
  ));
  assert.equal(forgotRes.status, 202);
  assert.equal(forgotRes.headers.get("cache-control"), "no-store");
  assert.equal(forgotRes.headers.get("referrer-policy"), "no-referrer");
  assert.deepEqual(await forgotRes.json(), {
    ok: true,
    data: { message: GENERIC_FORGOT_PASSWORD_MESSAGE },
  });

  await service.flushPendingDeliveries();
  assert.equal(smtp.messages.length, startCount + 1);
  const captured = smtp.messages[smtp.messages.length - 1];
  assert.deepEqual(captured.to, ["pr.customer@gmail.com"]);
  assert.match(captured.decoded, /Xác nhận đặt lại mật khẩu/);
  assert.equal(captured.decoded.includes("evil.attacker.test"), false);

  const linkMatch = captured.decoded.match(/https:\/\/trusted\.forme\.example\/account\/reset-password\?token=([A-Za-z0-9_-]+)/);
  assert.ok(linkMatch, "Reset link must use trusted APP_BASE_URL");
  const rawToken = linkMatch[1];

  const [[storedToken]] = await pool.execute(
    "SELECT token_hash, expires_at, used_at, created_at FROM password_reset_tokens WHERE token_hash = ?",
    [hashPasswordResetToken(rawToken)],
  );
  assert.ok(storedToken);
  assert.equal(storedToken.used_at, null);
  assert.equal(Number(storedToken.expires_at) - Number(storedToken.created_at), PASSWORD_RESET_TTL_MS);
  const [[rawLookup]] = await pool.execute(
    "SELECT COUNT(*) AS count FROM password_reset_tokens WHERE token_hash = ?",
    [rawToken],
  );
  assert.equal(Number(rawLookup.count), 0);

  const resetRes = await resetHandler(jsonRequest("/api/auth/reset-password", {
    token: rawToken,
    password: PASSWORD_NEW,
    passwordConfirmation: PASSWORD_NEW,
  }));
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.headers.get("cache-control"), "no-store");
  assert.equal(resetRes.headers.get("referrer-policy"), "no-referrer");
  assert.equal(resetRes.headers.get("set-cookie"), null);

  await service.flushPendingDeliveries();
  assert.equal(smtp.messages.length, startCount + 2);
  const changedNotice = smtp.messages[smtp.messages.length - 1];
  assert.deepEqual(changedNotice.to, ["pr.customer@gmail.com"]);
  assert.equal(changedNotice.decoded.includes(rawToken), false);
  assert.equal(changedNotice.decoded.includes(PASSWORD_NEW), false);

  const s1 = await (await session(new Request(`${ORIGIN}/api/auth/session`, { headers: { Cookie: cookie1 } }))).json();
  const s2 = await (await session(new Request(`${ORIGIN}/api/auth/session`, { headers: { Cookie: cookie2 } }))).json();
  assert.equal(s1.data.user, null);
  assert.equal(s2.data.user, null);

  const oldLogin = await login(jsonRequest("/api/auth/login", { email: "pr.customer@gmail.com", password: PASSWORD_OLD }));
  assert.equal(oldLogin.status, 401);
  const newLogin = await login(jsonRequest("/api/auth/login", { email: "pr.customer@gmail.com", password: PASSWORD_NEW }));
  assert.equal(newLogin.status, 200);

  const replayRes = await resetHandler(jsonRequest("/api/auth/reset-password", {
    token: rawToken,
    password: "AnotherPass999",
    passwordConfirmation: "AnotherPass999",
  }));
  assert.equal(replayRes.status, 400);
  assert.equal((await replayRes.json()).error.code, "INVALID_OR_EXPIRED_TOKEN");
});

test("scope enforcement: unknown, ADMIN, and Google-only accounts receive generic 202 with 0 emails; linked password+Google & legacy accounts stay eligible", async () => {
  const env = {
    NODE_ENV: "test",
    APP_BASE_URL: "https://trusted.forme.example",
    SMTP_HOST: smtp.host,
    SMTP_PORT: String(smtp.port),
    SMTP_SECURE: "false",
    SMTP_FROM: "FORME <no-reply@forme.local>",
    TRUST_PROXY: "1",
  };
  const service = createPasswordResetService({
    users: userRepository,
    resets: passwordResetRepository,
    passwords: { hash: hashPassword },
    mailer: createSmtpMailSender(() => env),
    baseUrl: () => resolveTrustedAppBaseUrl(env),
  });
  const forgotHandler = createForgotPasswordHandler(service, () => env);
  const resetHandler = createResetPasswordHandler(service);

  await createManagedUser({
    fullName: "Admin Không Reset",
    email: "pr.admin@gmail.com",
    passwordHash: await hashPassword(PASSWORD_OLD),
    role: "ADMIN",
    birthDate: "1991-01-01",
    phone: "0901234567",
    address: "12 Nguyễn Huệ, Quận 1",
  });

  await authService.loginWithGoogle({ email: "pr.google.only@gmail.com", fullName: "Khách Google Only" });
  const [[googleOnlyRow]] = await pool.execute(
    "SELECT id, password_login_enabled FROM users WHERE email = ?",
    ["pr.google.only@gmail.com"],
  );
  assert.equal(Number(googleOnlyRow.password_login_enabled), 0);

  await register(jsonRequest("/api/auth/register", {
    fullName: "Khách Liên Kết Google",
    email: "pr.linked.google@gmail.com",
    password: PASSWORD_OLD,
    passwordConfirmation: PASSWORD_OLD,
  }));
  await authService.loginWithGoogle({ email: "pr.linked.google@gmail.com", fullName: "Khách Liên Kết Google" });
  const [[linkedRow]] = await pool.execute(
    "SELECT password_login_enabled FROM users WHERE email = ?",
    ["pr.linked.google@gmail.com"],
  );
  assert.equal(Number(linkedRow.password_login_enabled), 1);

  await pool.execute(
    "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES ('pr-legacy-user', 'Khách Dữ Liệu Cũ', 'pr.legacy@gmail.com', ?, 'CUSTOMER', ?)",
    [await hashPassword(PASSWORD_OLD), Date.now()],
  );
  const [[legacyRow]] = await pool.execute(
    "SELECT password_login_enabled FROM users WHERE email = ?",
    ["pr.legacy@gmail.com"],
  );
  assert.equal(Number(legacyRow.password_login_enabled), 1);

  const countBefore = smtp.messages.length;
  for (const email of ["pr.unknown@gmail.com", "pr.admin@gmail.com", "pr.google.only@gmail.com"]) {
    const res = await forgotHandler(jsonRequest(
      "/api/auth/forgot-password",
      { email },
      { "X-Forwarded-For": "203.0.113.77" },
    ));
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { ok: true, data: { message: GENERIC_FORGOT_PASSWORD_MESSAGE } });
  }
  await service.flushPendingDeliveries();
  assert.equal(smtp.messages.length, countBefore);

  const googleOnlyStillLogsIn = await authService.loginWithGoogle({
    email: "pr.google.only@gmail.com",
    fullName: "Khách Google Only",
  });
  assert.equal(googleOnlyStillLogsIn.user.email, "pr.google.only@gmail.com");

  const googleOnlyPasswordLogin = await login(jsonRequest("/api/auth/login", {
    email: "pr.google.only@gmail.com",
    password: PASSWORD_OLD,
  }));
  assert.equal(googleOnlyPasswordLogin.status, 401);

  const forgedGoogleToken = createPasswordResetToken();
  await passwordResetRepository.issueToken({
    userId: googleOnlyRow.id,
    tokenHash: hashPasswordResetToken(forgedGoogleToken),
    expiresAt: Date.now() + PASSWORD_RESET_TTL_MS,
    now: Date.now(),
  });
  const forgedGoogleRes = await resetHandler(jsonRequest("/api/auth/reset-password", {
    token: forgedGoogleToken,
    password: PASSWORD_NEW,
    passwordConfirmation: PASSWORD_NEW,
  }));
  assert.equal(forgedGoogleRes.status, 400);
  const [[googleOnlyAfter]] = await pool.execute(
    "SELECT password_login_enabled FROM users WHERE id = ?",
    [googleOnlyRow.id],
  );
  assert.equal(Number(googleOnlyAfter.password_login_enabled), 0);

  const [[adminRow]] = await pool.execute("SELECT id FROM users WHERE email = ?", ["pr.admin@gmail.com"]);
  const forgedAdminToken = createPasswordResetToken();
  await passwordResetRepository.issueToken({
    userId: adminRow.id,
    tokenHash: hashPasswordResetToken(forgedAdminToken),
    expiresAt: Date.now() + PASSWORD_RESET_TTL_MS,
    now: Date.now(),
  });
  const forgedRes = await resetHandler(jsonRequest("/api/auth/reset-password", {
    token: forgedAdminToken,
    password: PASSWORD_NEW,
    passwordConfirmation: PASSWORD_NEW,
  }));
  assert.equal(forgedRes.status, 400);

  for (const eligibleEmail of ["pr.linked.google@gmail.com", "pr.legacy@gmail.com"]) {
    const before = smtp.messages.length;
    const res = await forgotHandler(jsonRequest(
      "/api/auth/forgot-password",
      { email: eligibleEmail },
      { "X-Forwarded-For": "203.0.113.77" },
    ));
    assert.equal(res.status, 202);
    await service.flushPendingDeliveries();
    assert.equal(smtp.messages.length, before + 1);
    assert.deepEqual(smtp.messages[smtp.messages.length - 1].to, [eligibleEmail]);
  }
});

test("resend invalidates previous token, expired tokens fail, and SMTP failures roll back undelivered tokens without delaying HTTP 202", async () => {
  await register(jsonRequest("/api/auth/register", {
    fullName: "Khách Gửi Lại",
    email: "pr.resend@gmail.com",
    password: PASSWORD_OLD,
    passwordConfirmation: PASSWORD_OLD,
  }));

  let now = Date.now();
  const capturedLinks = [];
  const slowMailer = {
    isConfigured: () => true,
    async sendPasswordReset(input) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      capturedLinks.push(input.resetUrl);
    },
    async sendPasswordChanged() {},
  };
  const service = createPasswordResetService({
    users: userRepository,
    resets: passwordResetRepository,
    passwords: { hash: hashPassword },
    mailer: slowMailer,
    baseUrl: () => "https://trusted.forme.example",
    now: () => now,
  });

  const startedAt = Date.now();
  const first = await service.requestReset({ email: "pr.resend@gmail.com", ipKey: "203.0.113.88" });
  const elapsed = Date.now() - startedAt;
  assert.equal(first.ok, true);
  assert.ok(elapsed < 120, `HTTP response should not wait for SMTP (took ${elapsed}ms)`);
  await service.flushPendingDeliveries();

  now += 61_000;
  const second = await service.requestReset({ email: "pr.resend@gmail.com", ipKey: "203.0.113.88" });
  assert.equal(second.ok, true);
  await service.flushPendingDeliveries();

  assert.equal(capturedLinks.length, 2);
  const token1 = new URL(capturedLinks[0]).searchParams.get("token");
  const token2 = new URL(capturedLinks[1]).searchParams.get("token");

  const useOld = await service.confirmReset({ token: token1, password: PASSWORD_NEW });
  assert.deepEqual(useOld, { ok: false, reason: "INVALID_OR_EXPIRED" });

  now += PASSWORD_RESET_TTL_MS + 1000;
  const useExpired = await service.confirmReset({ token: token2, password: PASSWORD_NEW });
  assert.deepEqual(useExpired, { ok: false, reason: "INVALID_OR_EXPIRED" });

  await register(jsonRequest("/api/auth/register", {
    fullName: "Khách Lỗi SMTP",
    email: "pr.smtp.fail@gmail.com",
    password: PASSWORD_OLD,
    passwordConfirmation: PASSWORD_OLD,
  }));
  let failedToken = "";
  const failingService = createPasswordResetService({
    users: userRepository,
    resets: passwordResetRepository,
    passwords: { hash: hashPassword },
    mailer: {
      isConfigured: () => true,
      async sendPasswordReset(input) {
        failedToken = new URL(input.resetUrl).searchParams.get("token");
        throw new Error("Simulated SMTP failure");
      },
      async sendPasswordChanged() {},
    },
    baseUrl: () => "https://trusted.forme.example",
    now: () => now,
  });

  const failReq = await failingService.requestReset({ email: "pr.smtp.fail@gmail.com", ipKey: "203.0.113.88" });
  assert.equal(failReq.ok, true);
  await failingService.flushPendingDeliveries();
  assert.ok(failedToken);

  const [[rolledBack]] = await pool.execute(
    "SELECT COUNT(*) AS count FROM password_reset_tokens WHERE token_hash = ?",
    [hashPasswordResetToken(failedToken)],
  );
  assert.equal(Number(rolledBack.count), 0);
});

test("concurrent double-POST reset allows only one winner and blocks in-flight old-password login race", async () => {
  const reg = await register(jsonRequest("/api/auth/register", {
    fullName: "Khách Đồng Thời",
    email: "pr.concurrent@gmail.com",
    password: PASSWORD_OLD,
    passwordConfirmation: PASSWORD_OLD,
  }));
  assert.equal(reg.status, 201);
  const userId = (await reg.json()).data.user.id;

  const rawToken = createPasswordResetToken();
  const now = Date.now();
  await passwordResetRepository.issueToken({
    userId,
    tokenHash: hashPasswordResetToken(rawToken),
    expiresAt: now + PASSWORD_RESET_TTL_MS,
    now,
  });

  const service = createPasswordResetService({
    users: userRepository,
    resets: passwordResetRepository,
    passwords: { hash: hashPassword },
    mailer: { isConfigured: () => false, async sendPasswordReset() {}, async sendPasswordChanged() {} },
    baseUrl: () => "https://trusted.forme.example",
  });

  const [r1, r2] = await Promise.all([
    service.confirmReset({ token: rawToken, password: "WinnerPass111" }),
    service.confirmReset({ token: rawToken, password: "WinnerPass222" }),
  ]);
  const successes = [r1, r2].filter((r) => r.ok);
  const failures = [r1, r2].filter((r) => !r.ok);
  assert.equal(successes.length, 1);
  assert.equal(failures.length, 1);

  const regRace = await register(jsonRequest("/api/auth/register", {
    fullName: "Khách Tranh Chấp Login",
    email: "pr.login.race@gmail.com",
    password: PASSWORD_OLD,
    passwordConfirmation: PASSWORD_OLD,
  }));
  const raceUserId = (await regRace.json()).data.user.id;
  const raceToken = createPasswordResetToken();
  await passwordResetRepository.issueToken({
    userId: raceUserId,
    tokenHash: hashPasswordResetToken(raceToken),
    expiresAt: Date.now() + PASSWORD_RESET_TTL_MS,
    now: Date.now(),
  });

  let releaseVerify;
  let verifyStarted;
  const verifyStartedPromise = new Promise((resolve) => { verifyStarted = resolve; });
  const verifyGate = new Promise((resolve) => { releaseVerify = resolve; });

  const racingAuth = createAuthService({
    users: userRepository,
    sessions: sessionRepository,
    attempts: loginAttemptRepository,
    passwords: {
      hash: hashPassword,
      async verify(password, hash) {
        const result = await verifyPassword(password, hash);
        verifyStarted();
        await verifyGate;
        return result;
      },
    },
    unitOfWork: authUnitOfWork,
  });

  const inFlightLogin = racingAuth.login({ email: "pr.login.race@gmail.com", password: PASSWORD_OLD });
  await verifyStartedPromise;

  const resetDuringLogin = await service.confirmReset({ token: raceToken, password: PASSWORD_NEW });
  assert.equal(resetDuringLogin.ok, true);

  releaseVerify();
  const loginOutcome = await inFlightLogin;
  assert.deepEqual(loginOutcome, { ok: false, reason: "INVALID_CREDENTIALS" });

  const [[sessionCount]] = await pool.execute("SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?", [raceUserId]);
  assert.equal(Number(sessionCount.count), 0);
});

test("rate limits enforce 60s email cooldown, 3/email/15m, 10/IP/15m, never lock login, and reject cross-origin", async () => {
  await register(jsonRequest("/api/auth/register", {
    fullName: "Khách Giới Hạn",
    email: "pr.rate.email@gmail.com",
    password: PASSWORD_OLD,
    passwordConfirmation: PASSWORD_OLD,
  }));

  let now = Date.now();
  const env = { TRUST_PROXY: "1" };
  const service = createPasswordResetService({
    users: userRepository,
    resets: passwordResetRepository,
    passwords: { hash: hashPassword },
    mailer: { isConfigured: () => true, async sendPasswordReset() {}, async sendPasswordChanged() {} },
    baseUrl: () => "https://trusted.forme.example",
    now: () => now,
  });
  const forgotHandler = createForgotPasswordHandler(service, () => env);
  const resetHandler = createResetPasswordHandler(service);

  const crossOriginForgot = await forgotHandler(
    jsonRequest("/api/auth/forgot-password", { email: "pr.rate.email@gmail.com" }, {}, "https://evil.test"),
  );
  assert.equal(crossOriginForgot.status, 403);
  const crossOriginReset = await resetHandler(
    jsonRequest("/api/auth/reset-password", { token: createPasswordResetToken(), password: PASSWORD_NEW, passwordConfirmation: PASSWORD_NEW }, {}, "https://evil.test"),
  );
  assert.equal(crossOriginReset.status, 403);

  const a1 = await forgotHandler(jsonRequest("/api/auth/forgot-password", { email: "pr.rate.email@gmail.com" }, { "X-Forwarded-For": "203.0.113.99" }));
  assert.equal(a1.status, 202);

  now += 20_000;
  const cooldownBlocked = await forgotHandler(jsonRequest("/api/auth/forgot-password", { email: "pr.rate.email@gmail.com" }, { "X-Forwarded-For": "203.0.113.99" }));
  assert.equal(cooldownBlocked.status, 429);
  assert.ok(Number(cooldownBlocked.headers.get("retry-after")) >= 35);

  now += 41_000;
  assert.equal((await forgotHandler(jsonRequest("/api/auth/forgot-password", { email: "pr.rate.email@gmail.com" }, { "X-Forwarded-For": "203.0.113.99" }))).status, 202);
  now += 61_000;
  assert.equal((await forgotHandler(jsonRequest("/api/auth/forgot-password", { email: "pr.rate.email@gmail.com" }, { "X-Forwarded-For": "203.0.113.99" }))).status, 202);
  now += 61_000;
  const fourthEmailBlocked = await forgotHandler(jsonRequest("/api/auth/forgot-password", { email: "pr.rate.email@gmail.com" }, { "X-Forwarded-For": "203.0.113.99" }));
  assert.equal(fourthEmailBlocked.status, 429);
  assert.ok(Number(fourthEmailBlocked.headers.get("retry-after")) > 0);

  const loginStillWorks = await login(jsonRequest("/api/auth/login", { email: "pr.rate.email@gmail.com", password: PASSWORD_OLD }));
  assert.equal(loginStillWorks.status, 200);

  for (let idx = 0; idx < 10; idx += 1) {
    const res = await forgotHandler(jsonRequest(
      "/api/auth/forgot-password",
      { email: `pr.rate.ip.${idx}@gmail.com` },
      { "X-Forwarded-For": "203.0.113.10" },
    ));
    assert.equal(res.status, 202);
  }
  const eleventhIpBlocked = await forgotHandler(jsonRequest(
    "/api/auth/forgot-password",
    { email: "pr.rate.ip.10@gmail.com" },
    { "X-Forwarded-For": "203.0.113.10" },
  ));
  assert.equal(eleventhIpBlocked.status, 429);
  assert.ok(Number(eleventhIpBlocked.headers.get("retry-after")) > 0);

  await service.flushPendingDeliveries();
});
