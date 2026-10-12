import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cookies } from "next/headers.js";
import type { PublicUser, Role } from "./auth.ts";

export const SESSION_COOKIE = "forme_session";
export const SESSION_SECONDS = 60 * 60 * 24 * 7;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;

type UserRow = {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: Role;
};

let database: DatabaseSync | undefined;
let databasePath = "";

export function getDatabase() {
  const path = process.env.AUTH_DB_PATH || join(process.cwd(), "data", "forme.db");
  if (database && databasePath === path) return database;
  database?.close();
  mkdirSync(dirname(path), { recursive: true });
  database = new DatabaseSync(path, { timeout: 5_000 });
  databasePath = path;
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL CHECK(length(full_name) BETWEEN 2 AND 100),
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('CUSTOMER', 'ADMIN')) DEFAULT 'CUSTOMER',
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS admin_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      birth_date TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS login_attempts (
      email_hash TEXT PRIMARY KEY,
      failures INTEGER NOT NULL,
      window_started_at INTEGER NOT NULL,
      blocked_until INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inventory (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 0 AND 1000000),
      price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 1000000000),
      fabric TEXT NOT NULL,
      care TEXT NOT NULL,
      search_text TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inventory_colors (
      id TEXT PRIMARY KEY,
      inventory_id TEXT NOT NULL REFERENCES inventory(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      hex TEXT NOT NULL,
      image BLOB NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS inventory_colors_item ON inventory_colors(inventory_id);
  `);
  return database;
}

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

export async function getCurrentUser() {
  return findUserBySession((await cookies()).get(SESSION_COOKIE)?.value);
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
