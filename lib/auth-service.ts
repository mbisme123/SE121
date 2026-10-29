import type { PublicUser } from "./auth.ts";
import type { UserRepository, SessionRepository, LoginAttemptRepository, PasswordHasher, RegistrationInput, ManagedUserInput, LoginInput } from "./backend-contracts.ts";

type LoginResult =
  | { ok: true; user: PublicUser; token: string }
  | { ok: false; reason: "INVALID_CREDENTIALS" }
  | { ok: false; reason: "TOO_MANY_ATTEMPTS"; retryAfter: number };

export function createAuthService({ users, sessions, attempts, passwords, transaction }: {
  users: UserRepository; sessions: SessionRepository; attempts: LoginAttemptRepository; passwords: PasswordHasher;
  transaction: <T>(work: () => T) => T;
}) {
  return {
    async register(input: RegistrationInput) {
      const passwordHash = await passwords.hash(input.password);
      return transaction(() => {
        const user = users.createCustomer({ fullName: input.fullName, email: input.email, passwordHash });
        return { user, token: sessions.create(user.id) };
      });
    },
    async createManagedUser(actor: PublicUser, input: ManagedUserInput) {
      if (actor.role !== "ADMIN") return null;
      const { password, ...profile } = input;
      return users.createManaged({ ...profile, passwordHash: await passwords.hash(password) });
    },
    async login(input: LoginInput, previousToken?: string): Promise<LoginResult> {
      const retryAfter = attempts.reserve(input.email);
      if (retryAfter) return { ok: false, reason: "TOO_MANY_ATTEMPTS", retryAfter };
      const user = users.findCredentials(input.email);
      let valid = false;
      if (user) valid = await passwords.verify(input.password, user.passwordHash);
      else await passwords.hash(input.password);
      if (!user || !valid) {
        return { ok: false, reason: "INVALID_CREDENTIALS" };
      }
      const publicUser: PublicUser = { id: user.id, fullName: user.fullName, email: user.email, role: user.role };
      return transaction(() => {
        attempts.clear(input.email);
        sessions.delete(previousToken);
        return { ok: true as const, user: publicUser, token: sessions.create(user.id) };
      });
    },
    logout(token: string | undefined) { sessions.delete(token); },
    session(token: string | undefined) { return sessions.find(token); },
  };
}
