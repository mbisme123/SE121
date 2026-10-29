import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getDatabase, inTransaction } from "./database.ts";
import { SESSION_SECONDS } from "./session-config.ts";
import type { PublicUser, Role } from "./auth.ts";
import { DuplicateEmailError, type UserRepository, type SessionRepository, type LoginAttemptRepository } from "./backend-contracts.ts";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;

type UserRow = {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: Role;
};

export function createUser(input: {
  fullName: string;
  email: string;
  passwordHash: string;
}) {
  const user: PublicUser = {
    id: randomUUID(),
    fullName: input.fullName,
    email: input.email,
    role: "CUSTOMER",
  };
  getDatabase()
    .prepare(
      "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'CUSTOMER', ?)",
    )
    .run(user.id, user.fullName, user.email, input.passwordHash, Date.now());
  return user;
}

export function createManagedUser(input: {
  fullName: string;
  email: string;
  passwordHash: string;
} & (
  | { role: "CUSTOMER" }
  | { role: "ADMIN"; birthDate: string; phone: string; address: string }
)) {
  const user: PublicUser = {
    id: randomUUID(),
    fullName: input.fullName,
    email: input.email,
    role: input.role,
  };
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(user.id, user.fullName, user.email, input.passwordHash, user.role, Date.now());
    if (input.role === "ADMIN")
      db.prepare(
        "INSERT INTO admin_profiles (user_id, birth_date, phone, address) VALUES (?, ?, ?, ?)",
      ).run(user.id, input.birthDate, input.phone, input.address);
    db.exec("COMMIT");
    return user;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function findUserWithPassword(email: string) {
  return getDatabase()
    .prepare("SELECT id, full_name, email, password_hash, role FROM users WHERE email = ?")
    .get(email) as UserRow | undefined;
}

export function toPublicUser(row: UserRow): PublicUser {
  return { id: row.id, fullName: row.full_name, email: row.email, role: row.role };
}

export function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const db = getDatabase();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
  ).run(hashToken(token), userId, now + SESSION_SECONDS * 1000, now);
  return token;
}

export function deleteSession(token: string | undefined) {
  if (token) getDatabase().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export function findUserBySession(token: string | undefined) {
  if (!token) return null;
  const row = getDatabase()
    .prepare(
      `SELECT users.id, users.full_name, users.email, users.password_hash, users.role
       FROM sessions JOIN users ON users.id = sessions.user_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
    )
    .get(hashToken(token), Date.now()) as UserRow | undefined;
  return row ? toPublicUser(row) : null;
}

export function loginRetryAfter(email: string) {
  const now = Date.now();
  const key = hashToken(email);
  const row = getDatabase()
    .prepare("SELECT window_started_at, blocked_until FROM login_attempts WHERE email_hash = ?")
    .get(key) as { window_started_at: number; blocked_until: number } | undefined;
  if (!row) return 0;
  if (row.blocked_until > now) return Math.ceil((row.blocked_until - now) / 1000);
  if (row.window_started_at + LOGIN_WINDOW_MS <= now)
    getDatabase().prepare("DELETE FROM login_attempts WHERE email_hash = ?").run(key);
  return 0;
}

export function recordLoginFailure(email: string) {
  const db = getDatabase();
  const now = Date.now();
  const key = hashToken(email);
  const row = db
    .prepare("SELECT failures, window_started_at FROM login_attempts WHERE email_hash = ?")
    .get(key) as { failures: number; window_started_at: number } | undefined;
  const expired = !row || row.window_started_at + LOGIN_WINDOW_MS <= now;
  const failures = expired ? 1 : row.failures + 1;
  const started = expired ? now : row.window_started_at;
  const blockedUntil = failures >= MAX_LOGIN_FAILURES ? now + LOGIN_WINDOW_MS : 0;
  db.prepare(
    `INSERT INTO login_attempts (email_hash, failures, window_started_at, blocked_until)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(email_hash) DO UPDATE SET failures = excluded.failures,
       window_started_at = excluded.window_started_at, blocked_until = excluded.blocked_until`,
  ).run(key, failures, started, blockedUntil);
}

export function clearLoginFailures(email: string) {
  getDatabase().prepare("DELETE FROM login_attempts WHERE email_hash = ?").run(hashToken(email));
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export const userRepository: UserRepository = {
  createCustomer: createUser,
  createManaged(input) {
    try { return createManagedUser(input); }
    catch (cause) {
      if (cause instanceof Error && cause.message.includes("UNIQUE constraint failed: users.email")) throw new DuplicateEmailError();
      throw cause;
    }
  },
  findCredentials(email) {
    const row = findUserWithPassword(email);
    return row ? { ...toPublicUser(row), passwordHash: row.password_hash } : undefined;
  },
};
export const sessionRepository: SessionRepository = { create: createSession, delete: deleteSession, find: findUserBySession };
export const loginAttemptRepository: LoginAttemptRepository = {
  reserve(email) {
    return inTransaction(getDatabase(), () => {
      const retryAfter = loginRetryAfter(email);
      if (retryAfter) return retryAfter;
      // Reserve before password hashing so concurrent requests cannot bypass the limit.
      recordLoginFailure(email);
      return 0;
    });
  },
  clear: clearLoginFailures,
};
