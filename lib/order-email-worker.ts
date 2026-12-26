import { randomUUID } from "node:crypto";
import {
  extractSmtpFromDomain,
  loadSmtpConfig,
  sendSmtpMessage,
  type SmtpMessage,
} from "./mail.ts";
import { resolveTrustedAppBaseUrl } from "./password-reset.ts";
import {
  ORDER_EMAIL_LEASE_MS,
  buildOrderHistoryUrl,
  buildOrderTransactionalEmail,
  sanitizeOutboxError,
} from "./order-email.ts";
import {
  orderEmailOutboxRepository,
  type OrderEmailOutboxRepository,
} from "./order-email-outbox.ts";

export interface OrderEmailTransport {
  send(message: SmtpMessage): Promise<void>;
  domain(): string;
}

export type OrderEmailSweepResult = {
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  lostLease: number;
};

export function createSmtpOrderEmailTransport(
  envProvider: () => NodeJS.ProcessEnv = () => process.env,
): OrderEmailTransport {
  return {
    async send(message) {
      await sendSmtpMessage(message, envProvider());
    },
    domain() {
      try {
        const config = loadSmtpConfig(envProvider());
        return config ? extractSmtpFromDomain(config.from) : "forme.local";
      } catch {
        return "forme.local";
      }
    },
  };
}

export function createOrderEmailWorker({
  outbox = orderEmailOutboxRepository,
  transport = createSmtpOrderEmailTransport(),
  baseUrl = () => resolveTrustedAppBaseUrl(process.env),
  now = () => Date.now(),
  workerId = `order-email-worker-${process.pid}-${randomUUID().slice(0, 8)}`,
  leaseMs = ORDER_EMAIL_LEASE_MS,
  batchSize = 10,
}: {
  outbox?: OrderEmailOutboxRepository;
  transport?: OrderEmailTransport;
  baseUrl?: () => string | null;
  now?: () => number;
  workerId?: string;
  leaseMs?: number;
  batchSize?: number;
} = {}) {
  return {
    workerId,
    async processOnce(limit = batchSize): Promise<OrderEmailSweepResult> {
      const claimed = await outbox.claimBatch({
        workerId,
        limit,
        now: now(),
        leaseMs,
      });

      const summary: OrderEmailSweepResult = {
        claimed: claimed.length,
        sent: 0,
        retried: 0,
        failed: 0,
        lostLease: 0,
      };

      for (const item of claimed) {
        try {
          const trustedBaseUrl = baseUrl();
          if (!trustedBaseUrl) {
            throw new Error("APP_BASE_URL is not configured");
          }
          const snapshot = await outbox.loadSnapshot(item.orderId);
          if (!snapshot) {
            throw new Error("Order snapshot not found");
          }
          const message = buildOrderTransactionalEmail({
            snapshot,
            eventType: item.eventType,
            ordersUrl: buildOrderHistoryUrl(trustedBaseUrl),
            messageIdDomain: transport.domain(),
          });
          // Send outside any SQL transaction so SMTP latency never holds DB locks.
          await transport.send(message);

          const marked = await outbox.markSent({
            id: item.id,
            workerId,
            now: now(),
          });
          if (marked) summary.sent += 1;
          else summary.lostLease += 1;
        } catch (cause) {
          const outcome = await outbox.markFailure({
            id: item.id,
            workerId,
            previousAttempts: item.attempts,
            errorSummary: sanitizeOutboxError(cause),
            now: now(),
          });
          if (outcome === "RETRY_SCHEDULED") summary.retried += 1;
          else if (outcome === "FAILED") summary.failed += 1;
          else summary.lostLease += 1;
        }
      }

      return summary;
    },
  };
}
