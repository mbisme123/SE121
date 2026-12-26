import type { PasswordHasher, UserRepository } from "./backend-contracts.ts";
import type { PasswordResetMailer } from "./mail.ts";
import type { PasswordResetRepository } from "./password-reset-repository.ts";
import {
  PASSWORD_RESET_TTL_MINUTES,
  PASSWORD_RESET_TTL_MS,
  buildPasswordResetUrl,
  createPasswordResetToken,
  hashPasswordResetToken,
  isEligibleForPasswordReset,
} from "./password-reset.ts";

export type RequestResetResult =
  | { ok: true }
  | { ok: false; reason: "UNAVAILABLE" }
  | { ok: false; reason: "RATE_LIMITED"; retryAfter: number };

export type ConfirmResetResult =
  | { ok: true }
  | { ok: false; reason: "INVALID_OR_EXPIRED" };

export type BackgroundDispatcher = (task: () => Promise<void>) => void;

export function createBackgroundTracker() {
  const pending = new Set<Promise<void>>();
  const dispatch: BackgroundDispatcher = (task) => {
    const promise = Promise.resolve()
      .then(task)
      .catch(() => {})
      .finally(() => {
        pending.delete(promise);
      });
    pending.add(promise);
  };
  async function flush() {
    while (pending.size > 0) {
      await Promise.all([...pending]);
    }
  }
  return { dispatch, flush };
}

export function createPasswordResetService({
  users,
  resets,
  passwords,
  mailer,
  baseUrl,
  now = () => Date.now(),
  dispatchBackground,
}: {
  users: Pick<UserRepository, "findCredentials">;
  resets: PasswordResetRepository;
  passwords: Pick<PasswordHasher, "hash">;
  mailer: PasswordResetMailer;
  baseUrl: () => string | null;
  now?: () => number;
  dispatchBackground?: BackgroundDispatcher;
}) {
  const tracker = createBackgroundTracker();
  const enqueue = dispatchBackground ?? tracker.dispatch;

  return {
    async requestReset(input: { email: string; ipKey: string }): Promise<RequestResetResult> {
      let trustedBaseUrl: string | null = null;
      try {
        trustedBaseUrl = baseUrl();
      } catch {
        return { ok: false, reason: "UNAVAILABLE" };
      }
      if (!trustedBaseUrl || !mailer.isConfigured()) {
        return { ok: false, reason: "UNAVAILABLE" };
      }

      const currentTime = now();
      const quota = await resets.reserveQuota({
        email: input.email,
        ipKey: input.ipKey,
        now: currentTime,
      });
      if (!quota.allowed) {
        return { ok: false, reason: "RATE_LIMITED", retryAfter: quota.retryAfter };
      }

      const user = await users.findCredentials(input.email);
      const rawToken = createPasswordResetToken();
      const tokenHash = hashPasswordResetToken(rawToken);

      if (!isEligibleForPasswordReset(user) || !user) {
        return { ok: true };
      }

      const expiresAt = currentTime + PASSWORD_RESET_TTL_MS;
      await resets.issueToken({
        userId: user.id,
        tokenHash,
        expiresAt,
        now: currentTime,
      });

      const resetUrl = buildPasswordResetUrl(trustedBaseUrl, rawToken);
      enqueue(async () => {
        try {
          await mailer.sendPasswordReset({
            to: user.email,
            fullName: user.fullName,
            resetUrl,
            expiresMinutes: PASSWORD_RESET_TTL_MINUTES,
          });
        } catch {
          await resets.revokeToken(tokenHash).catch(() => {});
        }
      });

      return { ok: true };
    },

    async confirmReset(input: { token: string; password: string }): Promise<ConfirmResetResult> {
      const tokenHash = hashPasswordResetToken(input.token);
      const newPasswordHash = await passwords.hash(input.password);
      const currentTime = now();

      const consumed = await resets.consumeToken({
        tokenHash,
        newPasswordHash,
        now: currentTime,
      });
      if (!consumed.ok) {
        return { ok: false, reason: "INVALID_OR_EXPIRED" };
      }

      if (mailer.isConfigured()) {
        enqueue(async () => {
          try {
            await mailer.sendPasswordChanged({
              to: consumed.user.email,
              fullName: consumed.user.fullName,
            });
          } catch {
            // Best-effort post-reset confirmation email; never expose internal details.
          }
        });
      }

      return { ok: true };
    },

    flushPendingDeliveries: tracker.flush,
  };
}
