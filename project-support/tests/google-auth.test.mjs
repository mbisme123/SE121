import test, { after } from "node:test";
import assert from "node:assert/strict";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { parseGoogleIdentityInput, hashPassword } = await import("../../lib/auth.ts");
const {
  GOOGLE_STATE_COOKIE,
  buildGoogleAuthUrl,
  createGoogleOAuthState,
  exchangeGoogleCode,
  loadGoogleOAuthConfig,
  verifyGoogleOAuthState,
} = await import("../../lib/google-auth.ts");
const {
  createGoogleCallbackHandler,
  googleAuthGET,
  session,
} = await import("../../lib/auth-api.ts");
const { createManagedUser, recordLoginFailure, loginRetryAfter } = await import("../../lib/auth-server.ts");
const { getPool } = await import("../../lib/database.ts");

const pool = getPool();
const testEmails = [
  "google.new.user@gmail.com",
  "google.existing.admin@gmail.com",
];

async function clean() {
  await pool.execute("DELETE FROM users WHERE email IN (?, ?)", testEmails);
}
await clean();
after(async () => {
  await clean();
  await pool.end();
});

test("parseGoogleIdentityInput requires @gmail.com and derives fallback display name", () => {
  assert.deepEqual(
    parseGoogleIdentityInput({ email: "  An.Nguyen@gmail.com ", fullName: " Nguyễn Minh An " }),
    { email: "an.nguyen@gmail.com", fullName: "Nguyễn Minh An" },
  );
  assert.deepEqual(
    parseGoogleIdentityInput({ email: "tran.thu.ha@gmail.com" }),
    { email: "tran.thu.ha@gmail.com", fullName: "tran thu ha" },
  );
  assert.deepEqual(
    parseGoogleIdentityInput({ email: "a@gmail.com" }),
    { email: "a@gmail.com", fullName: "a Google" },
  );
  assert.equal(parseGoogleIdentityInput({ email: "user@yahoo.com", fullName: "User" }), null);
  assert.equal(parseGoogleIdentityInput({ email: "valid@gmail.com", fullName: "A" }), null);
});

test("Google OAuth config, state cookie, and code exchange validate inputs strictly", async () => {
  assert.equal(loadGoogleOAuthConfig({}), null);
  assert.throws(() => loadGoogleOAuthConfig({ GOOGLE_CLIENT_ID: "only-id" }));

  const config = loadGoogleOAuthConfig(
    { GOOGLE_CLIENT_ID: "cid-123", GOOGLE_CLIENT_SECRET: "csecret-456" },
    "https://forme.example/api/auth/google",
  );
  assert.deepEqual(config, {
    clientId: "cid-123",
    clientSecret: "csecret-456",
    redirectUri: "https://forme.example/api/auth/google/callback",
  });

  const state = createGoogleOAuthState();
  const authUrl = new URL(buildGoogleAuthUrl(config, state));
  assert.equal(authUrl.origin, "https://accounts.google.com");
  assert.equal(authUrl.searchParams.get("client_id"), "cid-123");
  assert.equal(authUrl.searchParams.get("state"), state);

  assert.equal(verifyGoogleOAuthState(`${GOOGLE_STATE_COOKIE}=${state}`, state), true);
  assert.equal(verifyGoogleOAuthState(`${GOOGLE_STATE_COOKIE}=${state}`, "wrong"), false);

  const identity = await exchangeGoogleCode(config, "auth-code-xyz", async (url) => {
    if (String(url).includes("oauth2.googleapis.com/token")) {
      return Response.json({ access_token: "token-abc" });
    }
    return Response.json({ email: "Google.User@gmail.com", email_verified: true, name: "Google User" });
  });
  assert.deepEqual(identity, { email: "google.user@gmail.com", fullName: "Google User" });

  await assert.rejects(
    exchangeGoogleCode(config, "code", async (url) =>
      String(url).includes("token")
        ? Response.json({ access_token: "token-abc" })
        : Response.json({ email: "unverified@gmail.com", email_verified: false, name: "Unverified" }),
    ),
    /not verified/,
  );
});

test("Google OAuth callback creates CUSTOMER on first login and links existing account on repeat login", async () => {
  const savedId = process.env.GOOGLE_CLIENT_ID;
  const savedSecret = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;

  const unconfigured = await googleAuthGET(new Request("http://localhost:3100/api/auth/google"));
  assert.equal(unconfigured.status, 307);
  assert.equal(new URL(unconfigured.headers.get("location")).search, "?error=google_unconfigured");

  process.env.GOOGLE_CLIENT_ID = "client-id";
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  try {
    const start1 = await googleAuthGET(new Request("http://localhost:3100/api/auth/google"));
    assert.equal(start1.status, 307);
    const stateCookie1 = start1.headers.get("set-cookie").split(";")[0];
    const state1 = stateCookie1.slice(`${GOOGLE_STATE_COOKIE}=`.length);

    let profileName = "Khách Google Mới";
    const callbackHandler = createGoogleCallbackHandler(undefined, async (url) => {
      if (String(url).includes("token")) return Response.json({ access_token: "tok-1" });
      return Response.json({ email: "Google.New.User@gmail.com", email_verified: true, name: profileName });
    });

    const first = await callbackHandler(
      new Request(`http://localhost:3100/api/auth/google/callback?code=code-1&state=${state1}`, {
        headers: { Cookie: stateCookie1 },
      }),
    );
    assert.equal(first.status, 307);
    assert.equal(new URL(first.headers.get("location")).hash, "#collection");
    const firstSessionCookie = first.headers.get("set-cookie").split(",").find(c => c.trim().startsWith("forme_session=")).trim().split(";")[0];

    const firstSession = await (await session(new Request("http://localhost:3100/api/auth/session", { headers: { Cookie: firstSessionCookie } }))).json();
    assert.equal(firstSession.data.user.email, "google.new.user@gmail.com");
    assert.equal(firstSession.data.user.fullName, "Khách Google Mới");
    assert.equal(firstSession.data.user.role, "CUSTOMER");

    for (let i = 0; i < 10; i++) await recordLoginFailure("google.new.user@gmail.com");
    assert.ok((await loginRetryAfter("google.new.user@gmail.com")) > 0);

    profileName = "Tên Khác";
    const second = await callbackHandler(
      new Request(`http://localhost:3100/api/auth/google/callback?code=code-2&state=${state1}`, {
        headers: { Cookie: `${stateCookie1}; ${firstSessionCookie}` },
      }),
    );
    assert.equal(second.status, 307);
    assert.equal(await loginRetryAfter("google.new.user@gmail.com"), 0);

    const oldSession = await (await session(new Request("http://localhost:3100/api/auth/session", { headers: { Cookie: firstSessionCookie } }))).json();
    assert.equal(oldSession.data.user, null);
  } finally {
    if (savedId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = savedId;
    if (savedSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = savedSecret;
  }
});

test("Google OAuth callback verifies state and links existing ADMIN account", async () => {
  await createManagedUser({
    fullName: "Admin Google",
    email: "google.existing.admin@gmail.com",
    passwordHash: await hashPassword("12345678"),
    role: "ADMIN",
    birthDate: "1992-05-10",
    phone: "0901234567",
    address: "12 Nguyễn Huệ, Quận 1",
  });

  const savedId = process.env.GOOGLE_CLIENT_ID;
  const savedSecret = process.env.GOOGLE_CLIENT_SECRET;
  process.env.GOOGLE_CLIENT_ID = "client-id";
  process.env.GOOGLE_CLIENT_SECRET = "client-secret";
  try {
    const startResponse = await googleAuthGET(new Request("https://shop.example/api/auth/google"));
    assert.equal(startResponse.status, 307);
    const stateCookie = startResponse.headers.get("set-cookie").split(";")[0];
    const stateValue = stateCookie.slice(`${GOOGLE_STATE_COOKIE}=`.length);

    const callbackHandler = createGoogleCallbackHandler(undefined, async (url) => {
      if (String(url).includes("token")) return Response.json({ access_token: "tok" });
      return Response.json({ email: "google.existing.admin@gmail.com", email_verified: true, name: "Admin Google" });
    });

    const badState = await callbackHandler(
      new Request("https://shop.example/api/auth/google/callback?code=valid-code&state=invalid", {
        headers: { Cookie: stateCookie },
      }),
    );
    assert.equal(new URL(badState.headers.get("location")).search, "?error=google_state_invalid");

    const callbackResponse = await callbackHandler(
      new Request(`https://shop.example/api/auth/google/callback?code=valid-code&state=${stateValue}`, {
        headers: { Cookie: stateCookie },
      }),
    );
    assert.equal(callbackResponse.status, 307);
    assert.equal(new URL(callbackResponse.headers.get("location")).pathname, "/admin");
    assert.match(callbackResponse.headers.get("set-cookie"), /forme_session=/);
  } finally {
    if (savedId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = savedId;
    if (savedSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = savedSecret;
  }
});
