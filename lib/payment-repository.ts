import type { RowDataPacket } from "mysql2/promise";
import { getPool, withTransaction } from "./database.ts";
import { enqueueOrderEmail } from "./order-email-outbox.ts";
import { restoreOrderStock } from "./order-stock.ts";
import type { OrderStatus } from "./order-lifecycle.ts";
import { orderInteger } from "./orders.ts";
import {
  DEMO_RESPONSE_CODES,
  failureReasonFromResponseCode,
  type DemoPaymentCommand,
  type DemoPaymentConfirmation,
  type DemoPaymentResolution,
  type PaymentMethod,
  type PaymentStatus,
  type PaymentStatusView,
} from "./payment.ts";

const demoPaymentUrlPattern = "/payment/vnpay/demo?%";

type LookupRow = RowDataPacket & {
  attemptId: string;
  orderId: string;
  userId: string;
  paymentMethod: PaymentMethod;
};

type LockedOrderRow = RowDataPacket & {
  id: string;
  userId: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
};

type LockedLifecycleRow = RowDataPacket & {
  status: OrderStatus;
  note: string | null;
};

type LockedAttemptRow = RowDataPacket & {
  id: string;
  orderId: string;
  txnRef: string;
  amount: string;
  status: PaymentStatus;
  expiresAt: string;
  paidAt: string | null;
  responseCode: string | null;
};

type OwnedStatusRow = RowDataPacket & {
  txnRef: string;
  orderId: string;
  amount: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  expiresAt: string;
  paidAt: string | null;
  responseCode: string | null;
};

type DemoAttemptRow = RowDataPacket & {
  orderId: string;
  txnRef: string;
  amount: string;
  status: PaymentStatus;
  orderStatus: OrderStatus;
  expiresAt: string;
  paidAt: string | null;
  responseCode: string | null;
};

function buildStatusView(input: {
  txnRef: string;
  orderId: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  expiresAt: number;
  paidAt: number | null;
  responseCode: string | null;
  serverTime: number;
}): PaymentStatusView {
  return {
    txnRef: input.txnRef,
    orderId: input.orderId,
    amount: input.amount,
    paymentMethod: input.paymentMethod,
    paymentStatus: input.paymentStatus,
    orderStatus: input.orderStatus,
    expiresAt: input.expiresAt,
    paidAt: input.paidAt,
    serverTime: input.serverTime,
    failureReason: failureReasonFromResponseCode(input.paymentStatus, input.responseCode),
  };
}

export const paymentRepository = {
  async demoAttempt(txnRef: string, ownerId?: string) {
    const [rows] = await getPool().execute<DemoAttemptRow[]>(
      `SELECT p.order_id AS orderId, p.txn_ref AS txnRef, p.amount, p.status,
              COALESCE(l.status, 'PENDING') AS orderStatus, p.expires_at AS expiresAt,
              p.paid_at AS paidAt, p.response_code AS responseCode
       FROM payment_attempts p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN order_lifecycle l ON l.order_id = o.id
       WHERE p.txn_ref = ? AND o.payment_method = 'VNPAY' AND p.payment_url LIKE ?${ownerId !== undefined ? " AND o.user_id = ?" : ""}`,
      ownerId !== undefined ? [txnRef, demoPaymentUrlPattern, ownerId] : [txnRef, demoPaymentUrlPattern],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      orderId: row.orderId,
      txnRef: row.txnRef,
      amount: orderInteger(row.amount),
      status: row.status,
      orderStatus: row.orderStatus,
      expiresAt: orderInteger(row.expiresAt),
      paidAt: row.paidAt === null ? null : orderInteger(row.paidAt),
      responseCode: row.responseCode,
      failureReason: failureReasonFromResponseCode(row.status, row.responseCode),
    };
  },

  async resolveDemo(input: DemoPaymentCommand, clock: () => number): Promise<DemoPaymentResolution> {
    return withTransaction(async db => {
      const [foundRows] = await db.execute<LookupRow[]>(
        `SELECT p.id AS attemptId, p.order_id AS orderId, o.user_id AS userId, o.payment_method AS paymentMethod
         FROM payment_attempts p JOIN orders o ON o.id = p.order_id
         WHERE p.txn_ref = ? AND p.payment_url LIKE ?`,
        [input.txnRef, demoPaymentUrlPattern],
      );
      const found = foundRows[0];
      if (!found || found.paymentMethod !== "VNPAY" || (input.ownerId !== undefined && found.userId !== input.ownerId)) {
        return { kind: "missing" };
      }

      // Lock order matches checkout and order-lifecycle:
      // users (FOR SHARE when USER actor) -> orders -> order_lifecycle -> payment_attempts -> inventory (via restoreOrderStock).
      if (input.action === "cancel" && input.ownerId !== undefined) {
        await db.execute("SELECT id FROM users WHERE id = ? FOR SHARE", [input.ownerId]);
      }

      const [orderRows] = await db.execute<LockedOrderRow[]>(
        `SELECT id, user_id AS userId, payment_method AS paymentMethod, payment_status AS paymentStatus, paid_at AS paidAt
         FROM orders WHERE id = ? FOR UPDATE`,
        [found.orderId],
      );
      const order = orderRows[0];
      if (!order || order.paymentMethod !== "VNPAY" || (input.ownerId !== undefined && order.userId !== input.ownerId)) {
        return { kind: "missing" };
      }

      const [existingLifecycle] = await db.execute<LockedLifecycleRow[]>(
        "SELECT status, cancellation_note AS note FROM order_lifecycle WHERE order_id = ?",
        [order.id],
      );
      let lifecycle = existingLifecycle[0];
      if (lifecycle) {
        const [lockedLifecycle] = await db.execute<LockedLifecycleRow[]>(
          "SELECT status, cancellation_note AS note FROM order_lifecycle WHERE order_id = ? FOR UPDATE",
          [order.id],
        );
        lifecycle = lockedLifecycle[0];
      }

      const [attemptRows] = await db.execute<LockedAttemptRow[]>(
        `SELECT id, order_id AS orderId, txn_ref AS txnRef, amount, status, expires_at AS expiresAt,
                paid_at AS paidAt, response_code AS responseCode
         FROM payment_attempts WHERE order_id = ? AND payment_url LIKE ? FOR UPDATE`,
        [order.id, demoPaymentUrlPattern],
      );
      const attempt = attemptRows[0];
      if (!attempt || attempt.txnRef !== input.txnRef) return { kind: "missing" };

      const now = clock();
      const amount = orderInteger(attempt.amount);
      const expiresAt = orderInteger(attempt.expiresAt);
      const orderStatus: OrderStatus = lifecycle?.status ?? "PENDING";
      const currentPaidAt = order.paidAt === null ? null : orderInteger(order.paidAt);

      const statusView = (paymentStatus: PaymentStatus, state = orderStatus, paidAt = currentPaidAt, responseCode = attempt.responseCode) =>
        buildStatusView({
          txnRef: attempt.txnRef,
          orderId: order.id,
          amount,
          paymentMethod: order.paymentMethod,
          paymentStatus,
          orderStatus: state,
          expiresAt,
          paidAt,
          responseCode,
          serverTime: now,
        });

      const isPending = attempt.status === "PENDING" && order.paymentStatus === "PENDING" && orderStatus !== "CANCELLED";
      if (!isPending) {
        const effectiveStatus = order.paymentStatus !== "PENDING" ? order.paymentStatus : attempt.status;
        return { kind: "completed", changed: false, status: statusView(effectiveStatus) };
      }

      const expired = now >= expiresAt;
      if (!expired && input.action === "expire") {
        return { kind: "not_expired", changed: false, status: statusView("PENDING") };
      }

      if (!expired && input.action === "confirm") {
        await db.execute(
          "UPDATE payment_attempts SET status = 'PAID', paid_at = ?, updated_at = ?, response_code = ? WHERE id = ?",
          [now, now, DEMO_RESPONSE_CODES.PAID, attempt.id],
        );
        await db.execute("UPDATE orders SET payment_status = 'PAID', paid_at = ? WHERE id = ?", [now, order.id]);
        await enqueueOrderEmail(db, { orderId: order.id, eventType: "ORDER_PAID_TRANSFER", now });
        return { kind: "completed", changed: true, status: statusView("PAID", orderStatus, now, DEMO_RESPONSE_CODES.PAID) };
      }

      const responseCode = expired ? DEMO_RESPONSE_CODES.EXPIRED : DEMO_RESPONSE_CODES.CANCELLED;
      const updatedBy = expired ? null : input.ownerId ?? null;
      const updatedSource = updatedBy === null ? "SYSTEM" : "USER";
      const restored = await restoreOrderStock(db, order.id);
      const note = restored.note ?? (expired
        ? "Đã hết thời gian thanh toán chuyển khoản giả lập."
        : "Khách hàng đã hủy thanh toán chuyển khoản giả lập.");
      await db.execute(
        "UPDATE payment_attempts SET status = 'EXPIRED', updated_at = ?, response_code = ? WHERE id = ?",
        [now, responseCode, attempt.id],
      );
      await db.execute("UPDATE orders SET payment_status = 'EXPIRED' WHERE id = ?", [order.id]);
      await db.execute(
        "INSERT INTO order_lifecycle (order_id, status, updated_at, updated_by, updated_source, cancellation_note) " +
        "VALUES (?, 'CANCELLED', ?, ?, ?, ?) ON DUPLICATE KEY UPDATE " +
        "status = VALUES(status), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by), " +
        "updated_source = VALUES(updated_source), cancellation_note = VALUES(cancellation_note)",
        [order.id, now, updatedBy, updatedSource, note],
      );
      return { kind: "completed", changed: true, status: statusView("EXPIRED", "CANCELLED", null, responseCode) };
    });
  },

  async confirmDemo(input: DemoPaymentConfirmation, clock: () => number): Promise<"missing" | "conflict" | "completed"> {
    const action = input.outcome === "success" ? "confirm" : "cancel";
    const resolved = await paymentRepository.resolveDemo({ txnRef: input.txnRef, action, ownerId: input.ownerId }, clock);
    if (resolved.kind === "missing") return "missing";
    if (resolved.kind === "not_expired") return "conflict";
    if (!resolved.changed) return "conflict";
    if (action === "confirm" && resolved.status.paymentStatus !== "PAID") return "conflict";
    return "completed";
  },

  async dueDemoRefs(now: number, limit: number, excludeTxnRefs: string[] = []): Promise<string[]> {
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
    const values: (number | string)[] = [now, demoPaymentUrlPattern];
    let excludeClause = "";
    if (excludeTxnRefs.length > 0) {
      excludeClause = ` AND p.txn_ref NOT IN (${excludeTxnRefs.map(() => "?").join(", ")})`;
      values.push(...excludeTxnRefs);
    }
    values.push(safeLimit);
    const [rows] = await getPool().query<(RowDataPacket & { txnRef: string })[]>(
      `SELECT p.txn_ref AS txnRef
       FROM payment_attempts p
       JOIN orders o ON o.id = p.order_id
       WHERE p.provider = 'VNPAY'
         AND p.status = 'PENDING'
         AND p.expires_at <= ?
         AND p.payment_url LIKE ?
         AND o.payment_method = 'VNPAY'${excludeClause}
       ORDER BY p.expires_at ASC, p.id ASC
       LIMIT ?`,
      values,
    );
    return rows.map(row => row.txnRef);
  },

  async ownedStatus(customerId: string, txnRef: string, clock: () => number = Date.now): Promise<PaymentStatusView | null> {
    const [rows] = await getPool().execute<OwnedStatusRow[]>(
      `SELECT p.txn_ref AS txnRef, o.id AS orderId, p.amount, o.payment_method AS paymentMethod,
              o.payment_status AS paymentStatus, COALESCE(l.status, 'PENDING') AS orderStatus,
              p.expires_at AS expiresAt, o.paid_at AS paidAt, p.response_code AS responseCode
       FROM payment_attempts p
       JOIN orders o ON o.id = p.order_id
       LEFT JOIN order_lifecycle l ON l.order_id = o.id
       WHERE p.txn_ref = ? AND o.user_id = ?`,
      [txnRef, customerId],
    );
    const row = rows[0];
    if (!row) return null;
    return buildStatusView({
      txnRef: row.txnRef,
      orderId: row.orderId,
      amount: orderInteger(row.amount),
      paymentMethod: row.paymentMethod,
      paymentStatus: row.paymentStatus,
      orderStatus: row.orderStatus,
      expiresAt: orderInteger(row.expiresAt),
      paidAt: row.paidAt === null ? null : orderInteger(row.paidAt),
      responseCode: row.responseCode,
      serverTime: clock(),
    });
  },
};
