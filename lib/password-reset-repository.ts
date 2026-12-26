import { createHash } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getPool, withTransaction } from "./database.ts";
import type { PublicUser, Role } from "./auth.ts";
import {
  PASSWORD_RESET_EMAIL_COOLDOWN_MS,
  PASSWORD_RESET_EMAIL_MAX_ATTEMPTS,
  PASSWORD_RESET_EMAIL_WINDOW_MS,
  PASSWORD_RESET_IP_MAX_ATTEMPTS,
  PASSWORD_RESET_IP_WINDOW_MS,
} from "./password-reset.ts";

export type QuotaResult =
  | { allowed: true }
  | { allowed: false; retryAfter: number };

export type ConsumeTokenResult =
  | { ok: true; user: PublicUser }
  | { ok: false; reason: "INVALID_OR_EXPIRED" };

export interface PasswordResetRepository {
  reserveQuota(input: { email: string; ipKey: string; now: number }): Promise<QuotaResult>;
  issueToken(input: { userId: string; tokenHash: string; expiresAt: number; now: number }): Promise<void>;
  revokeToken(tokenHash: string): Promise<void>;
  consumeToken(input: { tokenHash: string; newPasswordHash: string; now: number }): Promise<ConsumeTokenResult>;
}

type AttemptRow = RowDataPacket & {
  scope_key: string;
  attempts: number | string;
  window_started_at: string;
  last_attempt_at: string;
  blocked_until: string;
};

type TokenRow = RowDataPacket & {
  token_hash: string;
  user_id: string;
  expires_at: string;
  used_at: string | null;
};

type LockedUserRow = RowDataPacket & {
  id: string;
  full_name: string;
  email: string;
  role: Role;
  password_login_enabled: number | string;
};

const ATTEMPT_PRUNE_AGE_MS = 24 * 60 * 60 * 1000;

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

async function upsertAndLockAttempt(
  connection: PoolConnection,
  scopeKey: string,
  now: number,
): Promise<AttemptRow> {
  await connection.execute(
    `INSERT INTO password_reset_attempts (scope_key, attempts, window_started_at, last_attempt_at, blocked_until)
     VALUES (?, 0, ?, 0, 0)
     ON DUPLICATE KEY UPDATE scope_key = VALUES(scope_key)`,
    [scopeKey, now],
  );
  const [rows] = await connection.execute<AttemptRow[]>(
    `SELECT scope_key, attempts, window_started_at, last_attempt_at, blocked_until
     FROM password_reset_attempts
     WHERE scope_key = ?
     FOR UPDATE`,
    [scopeKey],
  );
  return rows[0];
}

export async function reservePasswordResetQuota({
  email,
  ipKey,
  now = Date.now(),
}: {
  email: string;
  ipKey: string;
  now?: number;
}): Promise<QuotaResult> {
  const emailScope = `email:${sha256(email)}`;
  const ipScope = `ip:${sha256(ipKey)}`;
  const orderedScopes = [emailScope, ipScope].sort();

  const connection = await getPool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      "DELETE FROM password_reset_attempts WHERE window_started_at <= ? AND blocked_until <= ?",
      [now - ATTEMPT_PRUNE_AGE_MS, now],
    );

    const locked = new Map<string, AttemptRow>();
    for (const scope of orderedScopes) {
      locked.set(scope, await upsertAndLockAttempt(connection, scope, now));
    }

    const emailRow = locked.get(emailScope)!;
    const ipRow = locked.get(ipScope)!;

    const ipState = evaluateWindow(ipRow, now, PASSWORD_RESET_IP_WINDOW_MS, PASSWORD_RESET_IP_MAX_ATTEMPTS, 0);
    if (!ipState.allowed) {
      await connection.rollback();
      return { allowed: false, retryAfter: ipState.retryAfter };
    }

    const emailState = evaluateWindow(
      emailRow,
      now,
      PASSWORD_RESET_EMAIL_WINDOW_MS,
      PASSWORD_RESET_EMAIL_MAX_ATTEMPTS,
      PASSWORD_RESET_EMAIL_COOLDOWN_MS,
    );
    if (!emailState.allowed) {
      await connection.rollback();
      return { allowed: false, retryAfter: emailState.retryAfter };
    }

    await connection.execute(
      `UPDATE password_reset_attempts
       SET attempts = ?, window_started_at = ?, last_attempt_at = ?, blocked_until = ?
       WHERE scope_key = ?`,
      [ipState.nextAttempts, ipState.windowStartedAt, now, ipState.blockedUntil, ipScope],
    );
    await connection.execute(
      `UPDATE password_reset_attempts
       SET attempts = ?, window_started_at = ?, last_attempt_at = ?, blocked_until = ?
       WHERE scope_key = ?`,
      [emailState.nextAttempts, emailState.windowStartedAt, now, emailState.blockedUntil, emailScope],
    );

    await connection.commit();
    return { allowed: true };
  } catch (cause) {
    await connection.rollback();
    throw cause;
  } finally {
    connection.release();
  }
}

function evaluateWindow(
  row: AttemptRow,
  now: number,
  windowMs: number,
  maxAttempts: number,
  cooldownMs: number,
):
  | { allowed: true; nextAttempts: number; windowStartedAt: number; blockedUntil: number }
  | { allowed: false; retryAfter: number } {
  const blockedUntil = Number(row.blocked_until);
  if (blockedUntil > now) {
    return { allowed: false, retryAfter: Math.max(1, Math.ceil((blockedUntil - now) / 1000)) };
  }

  const windowStartedAt = Number(row.window_started_at);
  const lastAttemptAt = Number(row.last_attempt_at);
  const currentAttempts = Number(row.attempts);

  if (cooldownMs > 0 && currentAttempts > 0 && lastAttemptAt > 0 && now - lastAttemptAt < cooldownMs) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((cooldownMs - (now - lastAttemptAt)) / 1000)),
    };
  }

  const expired = currentAttempts === 0 || windowStartedAt + windowMs <= now;
  const effectiveWindowStart = expired ? now : windowStartedAt;
  const effectiveAttempts = expired ? 0 : currentAttempts;

  if (effectiveAttempts >= maxAttempts) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((effectiveWindowStart + windowMs - now) / 1000)),
    };
  }

  const nextAttempts = effectiveAttempts + 1;
  return {
    allowed: true,
    nextAttempts,
    windowStartedAt: effectiveWindowStart,
    blockedUntil: 0,
  };
}

export async function issuePasswordResetToken({
  userId,
  tokenHash,
  expiresAt,
  now = Date.now(),
}: {
  userId: string;
  tokenHash: string;
  expiresAt: number;
  now?: number;
}): Promise<void> {
  await withTransaction(async (connection) => {
    await connection.execute("DELETE FROM password_reset_tokens WHERE expires_at <= ?", [now]);
    await connection.execute(
      "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
      [now, userId],
    );
    await connection.execute(
      `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, used_at, created_at)
       VALUES (?, ?, ?, NULL, ?)`,
      [tokenHash, userId, expiresAt, now],
    );
  });
}

export async function revokeIssuedPasswordResetToken(tokenHash: string): Promise<void> {
  await getPool().execute(
    "DELETE FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL",
    [tokenHash],
  );
}

export async function consumePasswordResetToken({
  tokenHash,
  newPasswordHash,
  now = Date.now(),
}: {
  tokenHash: string;
  newPasswordHash: string;
  now?: number;
}): Promise<ConsumeTokenResult> {
  return withTransaction(async (connection) => {
    const [tokenRows] = await connection.execute<TokenRow[]>(
      `SELECT token_hash, user_id, expires_at, used_at
       FROM password_reset_tokens
       WHERE token_hash = ?
       FOR UPDATE`,
      [tokenHash],
    );
    const tokenRow = tokenRows[0];
    if (!tokenRow || tokenRow.used_at !== null || Number(tokenRow.expires_at) <= now) {
      return { ok: false, reason: "INVALID_OR_EXPIRED" };
    }

    const [userRows] = await connection.execute<LockedUserRow[]>(
      `SELECT id, full_name, email, role, password_login_enabled
       FROM users
       WHERE id = ?
       FOR UPDATE`,
      [tokenRow.user_id],
    );
    const userRow = userRows[0];
    if (!userRow || userRow.role !== "CUSTOMER" || Number(userRow.password_login_enabled) !== 1) {
      await connection.execute(
        "UPDATE password_reset_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL",
        [now, tokenHash],
      );
      return { ok: false, reason: "INVALID_OR_EXPIRED" };
    }

    await connection.execute(
      "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
      [now, userRow.id],
    );
    await connection.execute(
      "UPDATE users SET password_hash = ? WHERE id = ?",
      [newPasswordHash, userRow.id],
    );
    await connection.execute(
      "DELETE FROM sessions WHERE user_id = ?",
      [userRow.id],
    );
    await connection.execute(
      "DELETE FROM login_attempts WHERE email_hash = ?",
      [sha256(userRow.email)],
    );

    return {
      ok: true,
      user: {
        id: userRow.id,
        fullName: userRow.full_name,
        email: userRow.email,
        role: userRow.role,
      },
    };
  });
}

export const passwordResetRepository: PasswordResetRepository = {
  reserveQuota: reservePasswordResetQuota,
  issueToken: issuePasswordResetToken,
  revokeToken: revokeIssuedPasswordResetToken,
  consumeToken: consumePasswordResetToken,
};
