import type { RowDataPacket } from "mysql2/promise";
import { withTransaction } from "./database.ts";
import { enqueueOrderEmail } from "./order-email-outbox.ts";
import { restoreOrderStock } from "./order-stock.ts";
import { decideOrderLifecycle, type OrderStatus, type OrderUpdate } from "./order-lifecycle.ts";
import { orderInteger } from "./orders.ts";
import type { PublicUser } from "./auth.ts";
import type { PaymentMethod, PaymentStatus } from "./payment.ts";

type LifecycleRow = RowDataPacket & { status: OrderStatus; note: string | null };
type OrderRow = RowDataPacket & { paidAt: string | null; paymentMethod: PaymentMethod; paymentStatus: PaymentStatus };

export const orderLifecycleRepository = {
  async change(actor: PublicUser, id: string, update: OrderUpdate) {
    return withTransaction(async db => {
      // Acquire the actor FK lock before stock locks, matching checkout's customer mutex.
      await db.execute("SELECT id FROM users WHERE id = ? FOR SHARE", [actor.id]);
      const [[order]] = await db.execute<OrderRow[]>(`SELECT paid_at AS paidAt, payment_method AS paymentMethod, payment_status AS paymentStatus FROM orders WHERE id = ?${actor.role === "CUSTOMER" ? " AND user_id = ?" : ""} FOR UPDATE`, [id, ...(actor.role === "CUSTOMER" ? [actor.id] : [])]);
      if (!order) return false;
      // The locked order serializes lifecycle creation as well as updates; avoid absent-row gap locks.
      const [rows] = await db.execute<LifecycleRow[]>("SELECT status, cancellation_note AS note FROM order_lifecycle WHERE order_id = ?", [id]);
      if (rows[0]) await db.execute("SELECT order_id FROM order_lifecycle WHERE order_id = ? FOR UPDATE", [id]);
      const decision = decideOrderLifecycle({
        status: rows[0]?.status ?? "PENDING",
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        paidAt: order.paidAt === null ? null : orderInteger(order.paidAt),
      }, actor.role, update);
      if (decision.kind === "unchanged") return true;

      const updatedAt = Date.now();
      let note = rows[0]?.note ?? null;
      if (decision.kind === "recordPayment") {
        await db.execute("UPDATE orders SET payment_status = 'PAID', paid_at = ? WHERE id = ?", [updatedAt, id]);
      } else if (decision.restoreStock) {
        note = (await restoreOrderStock(db, id)).note;
      }
      await db.execute(`INSERT INTO order_lifecycle (order_id, status, updated_at, updated_by, updated_source, cancellation_note)
        VALUES (?, ?, ?, ?, 'USER', ?) ON DUPLICATE KEY UPDATE
        status = VALUES(status), updated_at = VALUES(updated_at),
        updated_by = VALUES(updated_by), updated_source = VALUES(updated_source), cancellation_note = VALUES(cancellation_note)`, [id, decision.status, updatedAt, actor.id, note]);
      if (decision.kind === "changeStatus" && decision.status === "SHIPPING") {
        await enqueueOrderEmail(db, { orderId: id, eventType: "ORDER_SHIPPING", now: updatedAt });
      }
      return true;
    });
  },
};
