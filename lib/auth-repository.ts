import { createHash, randomBytes, randomUUID } from "node:crypto";
import { getPool, withTransaction } from "./database.ts";
import { SESSION_SECONDS } from "./session-config.ts";
import type { PublicUser, Role } from "./auth.ts";
import { DuplicateEmailError, type AuthUnitOfWork, type UserRepository, type SessionRepository, type LoginAttemptRepository } from "./backend-contracts.ts";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;

type UserRow = RowDataPacket & {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: Role;
  password_login_enabled?: number | string;
};

export async function createUser(input: {
  fullName: string;
  email: string;
  passwordHash: string;
  passwordLoginEnabled?: boolean;
}, connection?: PoolConnection) {
  const user: PublicUser = { id: randomUUID(), fullName: input.fullName, email: input.email, role: "CUSTOMER" };
  const passwordLoginEnabled = input.passwordLoginEnabled === false ? 0 : 1;
  await (connection ?? getPool()).execute(
    "INSERT INTO users (id, full_name, email, password_hash, role, password_login_enabled, created_at) VALUES (?, ?, ?, ?, 'CUSTOMER', ?, ?)",
    [user.id, user.fullName, user.email, input.passwordHash, passwordLoginEnabled, Date.now()],
  );
  return user;
}

export async function createManagedUser(input: {
  fullName: string;
  email: string;
  passwordHash: string;
} & (
  | { role: "CUSTOMER" }
  | { role: "ADMIN"; birthDate: string; phone: string; address: string }
), connection?: PoolConnection): Promise<PublicUser> {
  if (!connection) return withTransaction(target => createManagedUser(input, target));
  const user: PublicUser = { id: randomUUID(), fullName: input.fullName, email: input.email, role: input.role };
  await connection.execute(
    "INSERT INTO users (id, full_name, email, password_hash, role, password_login_enabled, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
    [user.id, user.fullName, user.email, input.passwordHash, user.role, Date.now()],
  );
  if (input.role === "ADMIN") {
    await connection.execute(
      "INSERT INTO admin_profiles (user_id, birth_date, phone, address) VALUES (?, ?, ?, ?)",
      [user.id, input.birthDate, input.phone, input.address],
    );
  }
  return user;
}

export async function findUserWithPassword(email: string, connection?: PoolConnection) {
  const [rows] = await (connection ?? getPool()).execute<UserRow[]>(
    "SELECT id, full_name, email, password_hash, role, password_login_enabled FROM users WHERE email = ?",
    [email],
  );
  return rows[0];
}

export async function findUserWithPasswordForUpdate(email: string, connection: PoolConnection) {
  const [rows] = await connection.execute<UserRow[]>(
    "SELECT id, full_name, email, password_hash, role, password_login_enabled FROM users WHERE email = ? FOR UPDATE",
    [email],
  );
  return rows[0];
}

export function toPublicUser(row: UserRow): PublicUser {
  return { id: row.id, fullName: row.full_name, email: row.email, role: row.role };
}

export async function createSession(userId: string, connection?: PoolConnection) {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const executor: Pool | PoolConnection = connection ?? getPool();
  await executor.execute("DELETE FROM sessions WHERE expires_at <= ?", [now]);
  await executor.execute(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
    [hashToken(token), userId, now + SESSION_SECONDS * 1000, now],
  );
  return token;
}

export async function deleteSession(token: string | undefined, connection?: PoolConnection) {
  if (token) await (connection ?? getPool()).execute("DELETE FROM sessions WHERE token_hash = ?", [hashToken(token)]);
}

export async function findUserBySession(token: string | undefined, connection?: PoolConnection) {
  if (!token) return null;
  const [rows] = await (connection ?? getPool()).execute<UserRow[]>(
    `SELECT users.id, users.full_name, users.email, users.password_hash, users.role
     FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
    [hashToken(token), Date.now()],
  );
  return rows[0] ? toPublicUser(rows[0]) : null;
}

export async function loginRetryAfter(email: string, connection?: PoolConnection) {
  const executor: Pool | PoolConnection = connection ?? getPool();
  const now = Date.now();
  const key = hashToken(email);
  const [rows] = await executor.execute<(RowDataPacket & { window_started_at: string; blocked_until: string })[]>(
    "SELECT window_started_at, blocked_until FROM login_attempts WHERE email_hash = ?",
    [key],
  );
  const row = rows[0];
  if (!row) return 0;
  const blockedUntil = Number(row.blocked_until);
  if (blockedUntil > now) return Math.ceil((blockedUntil - now) / 1000);
  if (Number(row.window_started_at) + LOGIN_WINDOW_MS <= now) {
    await executor.execute("DELETE FROM login_attempts WHERE email_hash = ?", [key]);
  }
  return 0;
}

async function reserveLoginFailure(email: string, connection: PoolConnection) {
  const now = Date.now();
  const key = hashToken(email);
  await connection.execute(
    `INSERT INTO login_attempts (email_hash, failures, window_started_at, blocked_until) VALUES (?, 0, ?, 0)
     ON DUPLICATE KEY UPDATE email_hash = VALUES(email_hash)`,
    [key, now],
  );
  const [rows] = await connection.execute<(RowDataPacket & { failures: number; window_started_at: string; blocked_until: string })[]>(
    "SELECT failures, window_started_at, blocked_until FROM login_attempts WHERE email_hash = ? FOR UPDATE",
    [key],
  );
  const row = rows[0];
  const blockedUntil = Number(row.blocked_until);
  if (blockedUntil > now) return Math.ceil((blockedUntil - now) / 1000);
  const expired = Number(row.window_started_at) + LOGIN_WINDOW_MS <= now;
  const failures = expired ? 1 : row.failures + 1;
  const started = expired ? now : Number(row.window_started_at);
  await connection.execute(
    "UPDATE login_attempts SET failures = ?, window_started_at = ?, blocked_until = ? WHERE email_hash = ?",
    [failures, started, failures >= MAX_LOGIN_FAILURES ? now + LOGIN_WINDOW_MS : 0, key],
  );
  return 0;
}

export async function recordLoginFailure(email: string, connection?: PoolConnection) {
  if (connection) {
    await reserveLoginFailure(email, connection);
    return;
  }
  await withTransaction(async target => { await reserveLoginFailure(email, target); });
}

export async function clearLoginFailures(email: string, connection?: PoolConnection) {
  await (connection ?? getPool()).execute("DELETE FROM login_attempts WHERE email_hash = ?", [hashToken(email)]);
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function duplicateEmail(cause: unknown) {
  return typeof cause === "object" && cause !== null && "code" in cause && cause.code === "ER_DUP_ENTRY";
}

function createUserRepository(connection?: PoolConnection): UserRepository {
  return {
    async createCustomer(input) {
      try { return await createUser(input, connection); }
      catch (cause) {
        if (duplicateEmail(cause)) throw new DuplicateEmailError();
        throw cause;
      }
    },
    async createManaged(input) {
      try { return await createManagedUser(input, connection); }
      catch (cause) {
        if (duplicateEmail(cause)) throw new DuplicateEmailError();
        throw cause;
      }
    },
    async findCredentials(email) {
      const row = await findUserWithPassword(email, connection);
      return row ? {
        ...toPublicUser(row),
        passwordHash: row.password_hash,
        passwordLoginEnabled: row.password_login_enabled === undefined ? true : Number(row.password_login_enabled) === 1,
      } : undefined;
    },
    ...(connection ? {
      async findCredentialsForUpdate(email: string) {
        const row = await findUserWithPasswordForUpdate(email, connection);
        return row ? {
          ...toPublicUser(row),
          passwordHash: row.password_hash,
          passwordLoginEnabled: row.password_login_enabled === undefined ? true : Number(row.password_login_enabled) === 1,
        } : undefined;
      },
    } : {}),
  };
}

export const userRepository = createUserRepository();
export const sessionRepository: SessionRepository = { create: createSession, delete: deleteSession, find: findUserBySession };
export const loginAttemptRepository: LoginAttemptRepository = {
  reserve(email) { return withTransaction(connection => reserveLoginFailure(email, connection)); },
  clear: clearLoginFailures,
};

export const authUnitOfWork: AuthUnitOfWork = {
  run(work) {
    return withTransaction(connection => work({
      users: createUserRepository(connection),
      sessions: {
        create: userId => createSession(userId, connection),
        delete: token => deleteSession(token, connection),
      },
      attempts: { clear: email => clearLoginFailures(email, connection) },
    }));
  },
};
