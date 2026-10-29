import { cookies } from "next/headers.js";
import { hashPassword, verifyPassword } from "./auth.ts";
import { findUserBySession, userRepository, sessionRepository, loginAttemptRepository } from "./auth-repository.ts";
import { createAuthService } from "./auth-service.ts";
import { withTransaction } from "./database.ts";
import { SESSION_COOKIE } from "./session-config.ts";

export { SESSION_COOKIE, SESSION_SECONDS } from "./session-config.ts";
export { createUser, createManagedUser, findUserWithPassword, toPublicUser, createSession, deleteSession, findUserBySession, loginRetryAfter, recordLoginFailure, clearLoginFailures } from "./auth-repository.ts";

export const authService = createAuthService({
  users: userRepository,
  sessions: sessionRepository,
  attempts: loginAttemptRepository,
  passwords: { hash: hashPassword, verify: verifyPassword },
  transaction: withTransaction,
});

export async function getCurrentUser() {
  return await findUserBySession((await cookies()).get(SESSION_COOKIE)?.value);
}
