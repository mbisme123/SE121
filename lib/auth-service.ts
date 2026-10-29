import type { PublicUser } from "./auth.ts";
import type { UserRepository, SessionRepository, LoginAttemptRepository, PasswordHasher, RegistrationInput, ManagedUserInput, LoginInput } from "./backend-contracts.ts";
import type { PoolConnection } from "mysql2/promise";

type LoginResult =
  | { ok: true; user: PublicUser; token: string }
  | { ok: false; reason: "INVALID_CREDENTIALS" }
  | { ok: false; reason: "TOO_MANY_ATTEMPTS"; retryAfter: number };

export function createAuthService({ users, sessions, attempts, passwords, transaction }: {
  users: UserRepository; sessions: SessionRepository; attempts: LoginAttemptRepository; passwords: PasswordHasher;
  transaction: <T>(work: (connection?: PoolConnection) => Promise<T>) => Promise<T>;
}) {
  return {
    async register(input: RegistrationInput) {
      const passwordHash = await passwords.hash(input.password);
      return transaction(async connection => {
        const user = await users.createCustomer({ fullName: input.fullName, email: input.email, passwordHash }, connection);
        return { user, token: await sessions.create(user.id, connection) };
      });
    },
    async createManagedUser(actor: PublicUser, input: ManagedUserInput) {
      if (actor.role !== "ADMIN") return null;
      const { password, ...profile } = input;
      const passwordHash = await passwords.hash(password);
      return transaction(connection => users.createManaged({ ...profile, passwordHash }, connection));
    },
    async login(input: LoginInput, previousToken?: string): Promise<LoginResult> {
      const retryAfter = await attempts.reserve(input.email);
      if (retryAfter) return { ok: false, reason: "TOO_MANY_ATTEMPTS", retryAfter };
      const user = await users.findCredentials(input.email);
      let valid = false;
      if (user) valid = await passwords.verify(input.password, user.passwordHash);
      else await passwords.hash(input.password);
      if (!user || !valid) {
        return { ok: false, reason: "INVALID_CREDENTIALS" };
      }
      const publicUser: PublicUser = { id: user.id, fullName: user.fullName, email: user.email, role: user.role };
      return transaction(async connection => {
        await attempts.clear(input.email, connection);
        await sessions.delete(previousToken, connection);
        return { ok: true as const, user: publicUser, token: await sessions.create(user.id, connection) };
      });
    },
    async logout(token: string | undefined) { await sessions.delete(token); },
    session(token: string | undefined) { return sessions.find(token); },
  };
}
