import { randomUUID } from "node:crypto";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getPool, withTransaction } from "./database.ts";
import type { OrderStatus } from "./order-lifecycle.ts";
import { orderInteger } from "./orders.ts";
import type { PaymentMethod, PaymentStatus } from "./payment.ts";
import {
  ORDER_EMAIL_LEASE_MS,
  nextOrderEmailRetryDelayMs,
  type OrderEmailEventType,
  type OrderEmailSnapshot,
} from "./order-email.ts";

export type OutboxStatus = "PENDING" | "PROCESSING" | "SENT" | "FAILED";

export type ClaimedOutboxEvent = {
  id: string;
  orderId: string;
  eventType: OrderEmailEventType;
  attempts: number;
};

export type OutboxStats = Record<OutboxStatus, number>;

type ClaimRow = RowDataPacket & {
  id: string;
  orderId: string;
  eventType: OrderEmailEventType;
  attempts: number | string;
};

type OrderSnapshotRow = RowDataPacket & {
  orderId: string;
  recipientEmail: string;
  customerName: string;
  shippingName: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  subtotal: string;
  shipping: string;
  total: string;
  createdAt: string;
};

type OrderItemRow = RowDataPacket & {
  productName: string;
  color: string;
  size: string;
  quantity: number | string;
  unitPrice: string;
};

export interface OrderEmailOutboxRepository {
  claimBatch(input: {
    workerId: string;
    limit: number;
    now: number;
    leaseMs?: number;
  }): Promise<ClaimedOutboxEvent[]>;
  loadSnapshot(orderId: string): Promise<OrderEmailSnapshot | null>;
  markSent(input: { id: string; workerId: string; now: number }): Promise<boolean>;
  markFailure(input: {
    id: string;
    workerId: string;
    previousAttempts: number;
    errorSummary: string;
    now: number;
  }): Promise<"RETRY_SCHEDULED" | "FAILED" | "LOST_LEASE">;
  requeueFailed(input?: {
    id?: string;
    orderId?: string;
    eventType?: OrderEmailEventType;
    now?: number;
  }): Promise<number>;
  stats(): Promise<OutboxStats>;
}

/**
 * Enqueues a transactional order email inside the caller's MySQL transaction.
 * The UNIQUE (order_id, event_type) constraint guarantees at most one outbox
 * record per order and milestone even under replayed requests.
 */
export async function enqueueOrderEmail(
  connection: PoolConnection,
  input: {
    orderId: string;
    eventType: OrderEmailEventType;
    now?: number;
  },
): Promise<boolean> {
  const now = input.now ?? Date.now();
  const [result] = await connection.execute<ResultSetHeader>(
    `INSERT IGNORE INTO order_email_outbox
       (id, order_id, event_type, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'PENDING', 0, ?, ?, ?)`,
    [randomUUID(), input.orderId, input.eventType, now, now, now],
  );
  return result.affectedRows === 1;
}

export async function claimOrderEmailBatch({
  workerId,
  limit,
  now,
  leaseMs = ORDER_EMAIL_LEASE_MS,
}: {
  workerId: string;
  limit: number;
  now: number;
  leaseMs?: number;
}): Promise<ClaimedOutboxEvent[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const leaseExpiresAt = now + Math.max(1_000, Math.floor(leaseMs));

  return withTransaction(async (db) => {
    const [pendingRows] = await db.query<ClaimRow[]>(
      `SELECT id, order_id AS orderId, event_type AS eventType, attempts
       FROM order_email_outbox
       WHERE status = 'PENDING' AND next_attempt_at <= ?
       ORDER BY next_attempt_at ASC, created_at ASC
       LIMIT ?
       FOR UPDATE SKIP LOCKED`,
      [now, safeLimit],
    );

    let rows = pendingRows;
    if (rows.length < safeLimit) {
      const remaining = safeLimit - rows.length;
      const [reclaimedRows] = await db.query<ClaimRow[]>(
        `SELECT id, order_id AS orderId, event_type AS eventType, attempts
         FROM order_email_outbox
         WHERE status = 'PROCESSING' AND lease_expires_at <= ?
         ORDER BY lease_expires_at ASC
         LIMIT ?
         FOR UPDATE SKIP LOCKED`,
        [now, remaining],
      );
      if (reclaimedRows.length > 0) {
        rows = [...rows, ...reclaimedRows];
      }
    }
    if (rows.length === 0) return [];

    const ids = rows.map((row) => row.id);
    const placeholders = ids.map(() => "?").join(", ");
    await db.execute(
      `UPDATE order_email_outbox
       SET status = 'PROCESSING', lease_owner = ?, lease_expires_at = ?, updated_at = ?
       WHERE id IN (${placeholders})`,
      [workerId, leaseExpiresAt, now, ...ids],
    );

    return rows.map((row) => ({
      id: row.id,
      orderId: row.orderId,
      eventType: row.eventType,
      attempts: Number(row.attempts),
    }));
  });
}

export async function loadOrderEmailSnapshot(orderId: string): Promise<OrderEmailSnapshot | null> {
  const pool = getPool();
  const [orderRows] = await pool.execute<OrderSnapshotRow[]>(
    `SELECT o.id AS orderId, u.email AS recipientEmail, u.full_name AS customerName,
            o.full_name AS shippingName, o.payment_method AS paymentMethod,
            o.payment_status AS paymentStatus, COALESCE(l.status, 'PENDING') AS orderStatus,
            o.subtotal, o.shipping, o.total, o.created_at AS createdAt
     FROM orders o
     JOIN users u ON u.id = o.user_id
     LEFT JOIN order_lifecycle l ON l.order_id = o.id
     WHERE o.id = ?`,
    [orderId],
  );
  const order = orderRows[0];
  if (!order) return null;

  const [itemRows] = await pool.execute<OrderItemRow[]>(
    `SELECT product_name AS productName, color, size, quantity, unit_price AS unitPrice
     FROM order_items
     WHERE order_id = ?
     ORDER BY product_name ASC, color ASC, size ASC`,
    [orderId],
  );

  return {
    orderId: order.orderId,
    recipientEmail: order.recipientEmail,
    customerName: order.customerName,
    shippingName: order.shippingName,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    subtotal: orderInteger(order.subtotal),
    shipping: orderInteger(order.shipping),
    total: orderInteger(order.total),
    createdAt: orderInteger(order.createdAt),
    items: itemRows.map((item) => ({
      productName: item.productName,
      color: item.color,
      size: item.size,
      quantity: Number(item.quantity),
      unitPrice: orderInteger(item.unitPrice),
    })),
  };
}

export async function markOrderEmailSent({
  id,
  workerId,
  now,
}: {
  id: string;
  workerId: string;
  now: number;
}): Promise<boolean> {
  const [result] = await getPool().execute<ResultSetHeader>(
    `UPDATE order_email_outbox
     SET status = 'SENT', sent_at = ?, lease_owner = NULL, lease_expires_at = NULL,
         last_error = NULL, updated_at = ?
     WHERE id = ? AND status = 'PROCESSING' AND lease_owner = ?`,
    [now, now, id, workerId],
  );
  return result.affectedRows === 1;
}

export async function markOrderEmailRetryOrFailed({
  id,
  workerId,
  previousAttempts,
  errorSummary,
  now,
}: {
  id: string;
  workerId: string;
  previousAttempts: number;
  errorSummary: string;
  now: number;
}): Promise<"RETRY_SCHEDULED" | "FAILED" | "LOST_LEASE"> {
  const retryDelay = nextOrderEmailRetryDelayMs(previousAttempts);
  const nextAttempts = previousAttempts + 1;

  if (retryDelay === null) {
    const [result] = await getPool().execute<ResultSetHeader>(
      `UPDATE order_email_outbox
       SET status = 'FAILED', attempts = ?, lease_owner = NULL, lease_expires_at = NULL,
           last_error = ?, updated_at = ?
       WHERE id = ? AND status = 'PROCESSING' AND lease_owner = ?`,
      [nextAttempts, errorSummary, now, id, workerId],
    );
    return result.affectedRows === 1 ? "FAILED" : "LOST_LEASE";
  }

  const [result] = await getPool().execute<ResultSetHeader>(
    `UPDATE order_email_outbox
     SET status = 'PENDING', attempts = ?, next_attempt_at = ?, lease_owner = NULL,
         lease_expires_at = NULL, last_error = ?, updated_at = ?
     WHERE id = ? AND status = 'PROCESSING' AND lease_owner = ?`,
    [nextAttempts, now + retryDelay, errorSummary, now, id, workerId],
  );
  return result.affectedRows === 1 ? "RETRY_SCHEDULED" : "LOST_LEASE";
}

export async function requeueFailedOrderEmails(input?: {
  id?: string;
  orderId?: string;
  eventType?: OrderEmailEventType;
  now?: number;
}): Promise<number> {
  const now = input?.now ?? Date.now();
  const clauses = ["status = 'FAILED'"];
  const params: (string | number)[] = [now, now];

  if (input?.id) {
    clauses.push("id = ?");
    params.push(input.id);
  }
  if (input?.orderId) {
    clauses.push("order_id = ?");
    params.push(input.orderId);
  }
  if (input?.eventType) {
    clauses.push("event_type = ?");
    params.push(input.eventType);
  }

  const [result] = await getPool().execute<ResultSetHeader>(
    `UPDATE order_email_outbox
     SET status = 'PENDING', attempts = 0, next_attempt_at = ?, lease_owner = NULL,
         lease_expires_at = NULL, last_error = NULL, updated_at = ?
     WHERE ${clauses.join(" AND ")}`,
    params,
  );
  return result.affectedRows;
}

export async function getOrderEmailOutboxStats(): Promise<OutboxStats> {
  const [rows] = await getPool().query<(RowDataPacket & { status: OutboxStatus; total: number | string })[]>(
    "SELECT status, COUNT(*) AS total FROM order_email_outbox GROUP BY status",
  );
  const counts: OutboxStats = { PENDING: 0, PROCESSING: 0, SENT: 0, FAILED: 0 };
  for (const row of rows) {
    if (row.status in counts) counts[row.status] = Number(row.total);
  }
  return counts;
}

export const orderEmailOutboxRepository: OrderEmailOutboxRepository = {
  claimBatch: claimOrderEmailBatch,
  loadSnapshot: loadOrderEmailSnapshot,
  markSent: markOrderEmailSent,
  markFailure: markOrderEmailRetryOrFailed,
  requeueFailed: requeueFailedOrderEmails,
  stats: getOrderEmailOutboxStats,
};
