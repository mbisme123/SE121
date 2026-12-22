import { randomBytes, timingSafeEqual } from "node:crypto";
import { parseGoogleIdentityInput } from "./auth.ts";
import type { GoogleIdentityInput } from "./backend-contracts.ts";

export const GOOGLE_STATE_COOKIE = "forme_google_oauth_state";
const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

export type GoogleOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export function loadGoogleOAuthConfig(env: NodeJS.ProcessEnv, requestUrl?: string): GoogleOAuthConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId && !clientSecret) return null;
  if (!clientId || !clientSecret) throw new Error("Invalid Google OAuth configuration");
  const configuredRedirect = env.GOOGLE_REDIRECT_URI?.trim();
  const redirectUri = configuredRedirect || (requestUrl ? `${new URL(requestUrl).origin}/api/auth/google/callback` : "");
  if (!redirectUri) throw new Error("Missing Google OAuth redirect URI");
  const parsed = new URL(redirectUri);
  if ((parsed.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) || parsed.username || parsed.password) {
    throw new Error("Invalid Google OAuth redirect URI");
  }
  return { clientId, clientSecret, redirectUri };
}

export function createGoogleOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function buildGoogleAuthUrl(config: GoogleOAuthConfig, state: string): string {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(state)) throw new Error("Invalid OAuth state");
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

export function verifyGoogleOAuthState(cookieHeader: string | null, stateParam: string | null): boolean {
  if (!cookieHeader || !stateParam || !/^[A-Za-z0-9_-]{32,128}$/.test(stateParam)) return false;
  const prefix = `${GOOGLE_STATE_COOKIE}=`;
  const stored = cookieHeader
    .split(";")
    .map(part => part.trim())
    .find(part => part.startsWith(prefix))
    ?.slice(prefix.length);
  if (!stored || stored.length !== stateParam.length || !/^[A-Za-z0-9_-]{32,128}$/.test(stored)) return false;
  return timingSafeEqual(Buffer.from(stored, "utf8"), Buffer.from(stateParam, "utf8"));
}

export async function exchangeGoogleCode(
  config: GoogleOAuthConfig,
  code: string,
  fetcher: typeof fetch = fetch,
): Promise<GoogleIdentityInput> {
  if (!code || code.length > 2048) throw new Error("Invalid authorization code");
  const tokenResponse = await fetcher(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }).toString(),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!tokenResponse.ok) throw new Error("Google token exchange failed");
  const tokenBody = (await tokenResponse.json()) as { access_token?: unknown };
  if (typeof tokenBody.access_token !== "string" || !tokenBody.access_token) {
    throw new Error("Missing Google access token");
  }
  const profileResponse = await fetcher(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${tokenBody.access_token}` },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!profileResponse.ok) throw new Error("Google userinfo request failed");
  const profile = (await profileResponse.json()) as { email?: unknown; email_verified?: unknown; name?: unknown };
  if (profile.email_verified !== true || typeof profile.email !== "string") {
    throw new Error("Google email is not verified");
  }
  const identity = parseGoogleIdentityInput({
    email: profile.email,
    fullName: typeof profile.name === "string" ? profile.name : undefined,
  });
  if (!identity) throw new Error("Google account must use a valid @gmail.com address");
  return identity;
}
