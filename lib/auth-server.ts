import { cookies } from "next/headers.js";
import { findUserBySession } from "./auth-repository.ts";
import { SESSION_COOKIE } from "./session-config.ts";

export { SESSION_COOKIE, SESSION_SECONDS } from "./session-config.ts";
export { getDatabase, migrateInventoryColorStock } from "./database.ts";
export { createUser, createManagedUser, findUserWithPassword, toPublicUser, createSession, deleteSession, findUserBySession, loginRetryAfter, recordLoginFailure, clearLoginFailures } from "./auth-repository.ts";

export async function getCurrentUser() {
  return findUserBySession((await cookies()).get(SESSION_COOKIE)?.value);
}
