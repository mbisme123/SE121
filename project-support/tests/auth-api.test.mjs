import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required for MySQL auth tests");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { createLoginHandler, createUserAsAdmin, login, logout, register, session } = await import("../../lib/auth-api.ts");
const { createManagedUser, loginRetryAfter, recordLoginFailure } = await import("../../lib/auth-server.ts");
const { getPool } = await import("../../lib/database.ts");
const { hashPassword } = await import("../../lib/auth.ts");

const pool = getPool();
after(() => pool.end());
await pool.execute("DELETE FROM login_attempts WHERE email_hash = ?", [createHash("sha256").update("blocked@gmail.com").digest("hex")]);
await pool.execute("DELETE FROM users WHERE email IN (?, ?, ?, ?, ?, ?)", ["an@gmail.com", "cookie.test@gmail.com", "customer.guard@gmail.com", "root.admin@gmail.com", "new.admin@gmail.com", "managed.customer@gmail.com"]);

const origin = "http://local.test";
const password = "12345678";

function request(path, body, cookie = "", requestOrigin = origin) {
  return new Request(`${origin}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: requestOrigin,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("auth lifecycle creates only customers and uses an opaque HttpOnly session", async () => {
  let response = await register(
    request("/api/auth/register", {
      fullName: "Nguyễn Minh An",
      email: "AN@gmail.com",
      password,
      passwordConfirmation: password,
      role: "ADMIN",
    }),
  );
  assert.equal(response.status, 201);
  assert.equal((await response.clone().json()).data.user.role, "CUSTOMER");
  const setCookie = response.headers.get("set-cookie");
  assert.match(setCookie, /^forme_session=[A-Za-z0-9_-]+;/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  const cookie = setCookie.split(";")[0];

  response = await session(new Request(`${origin}/api/auth/session`, { headers: { Cookie: cookie } }));
  assert.equal((await response.json()).data.user.email, "an@gmail.com");

  const tokenHash = createHash("sha256").update(cookie.slice("forme_session=".length)).digest("hex");
  await pool.execute("UPDATE sessions SET expires_at = ? WHERE token_hash = ?", [Date.now() - 1, tokenHash]);
  response = await session(new Request(`${origin}/api/auth/session`, { headers: { Cookie: cookie } }));
  assert.equal((await response.json()).data.user, null);

  response = await logout(request("/api/auth/logout", {}, cookie));
  assert.equal(response.status, 200);
  response = await session(new Request(`${origin}/api/auth/session`, { headers: { Cookie: cookie } }));
  assert.equal((await response.json()).data.user, null);

  response = await login(request("/api/auth/login", { email: "AN@gmail.com", password }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.user.role, "CUSTOMER");
});

test("production cookies stay secure except on the dedicated localhost test database", async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.NODE_ENV = "production";
  try {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const local = await register(new Request("http://localhost:3100/api/auth/register", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: "http://localhost:3100" },
      body: JSON.stringify({ fullName: "Cookie Test", email: "cookie.test@gmail.com", password, passwordConfirmation: password }),
    }));
    assert.doesNotMatch(local.headers.get("set-cookie"), /;\s*Secure/i);

    const https = await login(new Request("https://shop.example/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: "https://shop.example" },
      body: JSON.stringify({ email: "cookie.test@gmail.com", password }),
    }));
    assert.match(https.headers.get("set-cookie"), /;\s*Secure/i);
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  }
});

test("explicit VNPay demo permits an HTTP session only on its declared private LAN origin", async () => {
  const previous={node:process.env.NODE_ENV,database:process.env.DATABASE_URL,demo:process.env.VNPAY_DEMO,tmn:process.env.VNPAY_TMN_CODE,secret:process.env.VNPAY_HASH_SECRET,scan:process.env.VNPAY_DEMO_SCAN_SECRET,origin:process.env.VNPAY_DEMO_PUBLIC_ORIGIN};
  Object.assign(process.env,{NODE_ENV:'production',DATABASE_URL:process.env.TEST_DATABASE_URL,VNPAY_DEMO:'1',VNPAY_TMN_CODE:'TEST1234',VNPAY_HASH_SECRET:'test-only-secret',VNPAY_DEMO_SCAN_SECRET:'a'.repeat(43),VNPAY_DEMO_PUBLIC_ORIGIN:'http://192.168.1.20:3100'});
  try {
    const lan=await login(new Request('http://192.168.1.20:3100/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://192.168.1.20:3100'},body:JSON.stringify({email:'cookie.test@gmail.com',password})}));
    assert.doesNotMatch(lan.headers.get('set-cookie'),/;\s*Secure/i);
    const other=await login(new Request('http://192.168.1.21:3100/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://192.168.1.21:3100'},body:JSON.stringify({email:'cookie.test@gmail.com',password})}));
    assert.match(other.headers.get('set-cookie'),/;\s*Secure/i);
    process.env.VNPAY_DEMO_PUBLIC_ORIGIN='http://8.8.8.8:3100';
    const publicHttp=await login(new Request('http://8.8.8.8:3100/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://8.8.8.8:3100'},body:JSON.stringify({email:'cookie.test@gmail.com',password})}));
    assert.match(publicHttp.headers.get('set-cookie'),/;\s*Secure/i);
  } finally {
    for(const [key,value] of Object.entries(previous)){const envKey={node:'NODE_ENV',database:'DATABASE_URL',demo:'VNPAY_DEMO',tmn:'VNPAY_TMN_CODE',secret:'VNPAY_HASH_SECRET',scan:'VNPAY_DEMO_SCAN_SECRET',origin:'VNPAY_DEMO_PUBLIC_ORIGIN'}[key];if(value===undefined)delete process.env[envKey];else process.env[envKey]=value;}
  }
});

test("auth rejects cross-origin and duplicate registration without leaking internals", async () => {
  let response = await login(
    request("/api/auth/login", { email: "an@gmail.com", password }, "", "https://evil.test"),
  );
  assert.equal(response.status, 403);

  response = await register(
    request("/api/auth/register", {
      fullName: "Nguyễn Minh An",
      email: "an@gmail.com",
      password,
      passwordConfirmation: password,
    }),
  );
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    ok: false,
    error: {
      code: "REGISTER_FAILED",
      message: "Không thể tạo tài khoản với thông tin này.",
    },
  });
});

test("login storage failures return a generic no-store error", async () => {
  const privateMessage = "private mysql storage detail";
  const failingLogin = createLoginHandler({ login: async () => { throw new Error(privateMessage); } });
  const response = await failingLogin(request("/api/auth/login", { email: "missing@gmail.com", password }));
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.clone().json()).error.code, "LOGIN_FAILED");
  assert.equal((await response.text()).includes(privateMessage), false);
});

test("login throttling blocks the eleventh failure for an account", async () => {
  const email = "blocked@gmail.com";
  for (let attempt = 0; attempt < 10; attempt += 1) await recordLoginFailure(email);
  assert.ok((await loginRetryAfter(email)) > 0);
});

test("only an admin can create a managed account, and admin details remain private", async () => {
  const newAdmin = {
    fullName: "Admin Mới",
    email: "new.admin@gmail.com",
    password,
    passwordConfirmation: password,
    role: "ADMIN",
    birthDate: "1994-04-19",
    phone: "090 123 4567",
    address: "12 Nguyễn Huệ, Quận 1",
  };
  let response = await createUserAsAdmin(request("/api/admin/users", newAdmin));
  assert.equal(response.status, 401);

  const customer = await register(request("/api/auth/register", {
    fullName: "Khách Hàng",
    email: "customer.guard@gmail.com",
    password,
    passwordConfirmation: password,
  }));
  const customerCookie = customer.headers.get("set-cookie").split(";")[0];
  response = await createUserAsAdmin(request("/api/admin/users", newAdmin, customerCookie));
  assert.equal(response.status, 403);

  await createManagedUser({
    fullName: "Admin Gốc",
    email: "root.admin@gmail.com",
    passwordHash: await hashPassword(password),
    role: "ADMIN",
    birthDate: "1990-01-01",
    phone: "0900000000",
    address: "1 Nguyễn Huệ, Quận 1",
  });
  const adminLogin = await login(request("/api/auth/login", { email: "root.admin@gmail.com", password }));
  const adminCookie = adminLogin.headers.get("set-cookie").split(";")[0];

  response = await createUserAsAdmin(request("/api/admin/users", newAdmin, adminCookie, "https://evil.test"));
  assert.equal(response.status, 403);
  response = await createUserAsAdmin(request("/api/admin/users", { ...newAdmin, birthDate: "2026-02-30" }, adminCookie));
  assert.equal(response.status, 422);

  response = await createUserAsAdmin(request("/api/admin/users", newAdmin, adminCookie));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.data.user.role, "ADMIN");
  assert.equal(body.data.user.passwordHash, undefined);
  assert.equal(body.data.user.address, undefined);
  const [[profile]] = await pool.execute("SELECT birth_date, phone, address FROM admin_profiles WHERE user_id = ?", [body.data.user.id]);
  assert.deepEqual({ ...profile }, { birth_date: "1994-04-19", phone: "0901234567", address: newAdmin.address });
  response = await login(request("/api/auth/login", { email: newAdmin.email, password }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.user.role, "ADMIN");

  response = await createUserAsAdmin(request("/api/admin/users", newAdmin, adminCookie));
  assert.equal(response.status, 409);

  response = await createUserAsAdmin(request("/api/admin/users", { ...newAdmin, email: "managed.customer@gmail.com", role: "CUSTOMER", birthDate: "", phone: "", address: "" }, adminCookie));
  assert.equal(response.status, 201);
  assert.equal((await response.json()).data.user.role, "CUSTOMER");
});
