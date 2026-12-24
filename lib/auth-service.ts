import { randomBytes } from "node:crypto";
import type { PublicUser } from "./auth.ts";
import { DuplicateEmailError, type AuthUnitOfWork, type UserRepository, type SessionRepository, type LoginAttemptRepository, type PasswordHasher, type RegistrationInput, type ManagedUserInput, type LoginInput, type GoogleIdentityInput } from "./backend-contracts.ts";

type LoginResult =
  | { ok: true; user: PublicUser; token: string }
  | { ok: false; reason: "INVALID_CREDENTIALS" }
  | { ok: false; reason: "TOO_MANY_ATTEMPTS"; retryAfter: number };

export function createAuthService({ users, sessions, attempts, passwords, unitOfWork }: {
  users: Pick<UserRepository, "findCredentials">;
  sessions: Pick<SessionRepository, "delete" | "find">;
  attempts: Pick<LoginAttemptRepository, "reserve">;
  passwords: PasswordHasher;
  unitOfWork: AuthUnitOfWork;
}) {
  return {
    async register(input: RegistrationInput) {
      const passwordHash = await passwords.hash(input.password);
      return unitOfWork.run(async ({ users, sessions }) => {
        const user = await users.createCustomer({ fullName: input.fullName, email: input.email, passwordHash });
        return { user, token: await sessions.create(user.id) };
      });
    },
    async createManagedUser(actor: PublicUser, input: ManagedUserInput) {
      if (actor.role !== "ADMIN") return null;
      const { password, ...profile } = input;
      const passwordHash = await passwords.hash(password);
      return unitOfWork.run(({ users }) => users.createManaged({ ...profile, passwordHash }));
    },
    async login(input: LoginInput, previousToken?: string): Promise<LoginResult> {
      const retryAfter = await attempts.reserve(input.email);
      if (retryAfter) return { ok: false, reason: "TOO_MANY_ATTEMPTS", retryAfter };
      const user = await users.findCredentials(input.email);
      let valid = false;
      if (user && user.passwordLoginEnabled !== false) valid = await passwords.verify(input.password, user.passwordHash);
      else await passwords.hash(input.password);
      if (!user || user.passwordLoginEnabled === false || !valid) {
        return { ok: false, reason: "INVALID_CREDENTIALS" };
      }
      const publicUser: PublicUser = { id: user.id, fullName: user.fullName, email: user.email, role: user.role };
      return unitOfWork.run(async ({ users: txUsers, attempts, sessions }) => {
        if (txUsers?.findCredentialsForUpdate) {
          const current = await txUsers.findCredentialsForUpdate(input.email);
          if (!current || current.passwordLoginEnabled === false || current.passwordHash !== user.passwordHash) {
            return { ok: false as const, reason: "INVALID_CREDENTIALS" as const };
          }
        }
        await attempts.clear(input.email);
        await sessions.delete(previousToken);
        return { ok: true as const, user: publicUser, token: await sessions.create(user.id) };
      });
    },
    async loginWithGoogle(input: GoogleIdentityInput, previousToken?: string): Promise<{ user: PublicUser; token: string }> {
      const existing = await users.findCredentials(input.email);
      const generatedHash = existing ? null : await passwords.hash(randomBytes(32).toString("base64url"));
      return unitOfWork.run(async ({ users, sessions, attempts }) => {
        const current = await users.findCredentials(input.email);
        let user: PublicUser;
        if (current) {
          user = { id: current.id, fullName: current.fullName, email: current.email, role: current.role };
        } else {
          try {
            user = await users.createCustomer({
              fullName: input.fullName,
              email: input.email,
              passwordHash: generatedHash ?? await passwords.hash(randomBytes(32).toString("base64url")),
              passwordLoginEnabled: false,
            });
          } catch (cause) {
            if (!(cause instanceof DuplicateEmailError)) throw cause;
            const raced = await users.findCredentials(input.email);
            if (!raced) throw cause;
            user = { id: raced.id, fullName: raced.fullName, email: raced.email, role: raced.role };
          }
        }
        await attempts.clear(input.email);
        await sessions.delete(previousToken);
        return { user, token: await sessions.create(user.id) };
      });
    },
    async logout(token: string | undefined) { await sessions.delete(token); },
    session(token: string | undefined) { return sessions.find(token); },
  };
}
