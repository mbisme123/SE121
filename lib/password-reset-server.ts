import { hashPassword } from "./auth.ts";
import { userRepository } from "./auth-repository.ts";
import { createSmtpMailSender } from "./mail.ts";
import { resolveTrustedAppBaseUrl } from "./password-reset.ts";
import { passwordResetRepository } from "./password-reset-repository.ts";
import { createPasswordResetService } from "./password-reset-service.ts";

export const smtpMailSender = createSmtpMailSender(() => process.env);

export const passwordResetService = createPasswordResetService({
  users: userRepository,
  resets: passwordResetRepository,
  passwords: { hash: hashPassword },
  mailer: smtpMailSender,
  baseUrl: () => resolveTrustedAppBaseUrl(process.env),
});
