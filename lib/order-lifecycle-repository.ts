import type { RowDataPacket } from "mysql2/promise";
import { withTransaction } from "./database.ts";
import { restoreOrderStock } from "./order-stock.ts";
import { OrderLifecycleConflict, type OrderStatus, type OrderUpdate } from "./order-lifecycle.ts";
import { orderInteger } from "./orders.ts";
import type { PublicUser } from "./auth.ts";

type LifecycleRow = RowDataPacket & { status: OrderStatus; note: string | null };

export const orderLifecycleRepository = {
  async change(actor: PublicUser, id: string, update: OrderUpdate) {
    return withTransaction(async db => {
      // Acquire the actor FK lock before stock locks, matching checkout's customer mutex.
      await db.execute("SELECT id FROM users WHERE id = ? FOR SHARE", [actor.id]);
      const [orders] = await db.execute<(RowDataPacket & { paidAt: string | null; paymentMethod: string; paymentStatus: string })[]>(`SELECT id, paid_at AS paidAt, payment_method AS paymentMethod, payment_status AS paymentStatus FROM orders WHERE id = ?${actor.role === "CUSTOMER" ? " AND user_id = ?" : ""} FOR UPDATE`, [id, ...(actor.role === "CUSTOMER" ? [actor.id] : [])]);
      if (!orders[0]) return false;
      // The locked order serializes lifecycle creation as well as updates; avoid absent-row gap locks.
      const [rows] = await db.execute<LifecycleRow[]>("SELECT status, cancellation_note AS note FROM order_lifecycle WHERE order_id = ?", [id]);
      if (rows[0]) await db.execute("SELECT order_id FROM order_lifecycle WHERE order_id = ? FOR UPDATE", [id]);
      let status: OrderStatus = rows[0]?.status ?? "PENDING";
      let paidAt = orders[0].paidAt == null ? null : orderInteger(orders[0].paidAt);
      let note = rows[0]?.note ?? null;
      if (orders[0].paymentMethod === "VNPAY" && ("paymentStatus" in update || update.orderStatus === "CANCELLED" || orders[0].paymentStatus !== "PAID")) throw new OrderLifecycleConflict("Đơn VNPay chưa thể thực hiện thao tác này. Vui lòng liên hệ quản trị viên.");
      if ("paymentStatus" in update) {
        if (status !== "DELIVERED") throw new OrderLifecycleConflict("Chỉ xác nhận thu tiền sau khi đơn đã giao.");
        if (paidAt !== null) return true;
        paidAt = Date.now();
        await db.execute("UPDATE orders SET payment_status = 'PAID', paid_at = ? WHERE id = ?", [paidAt, id]);
      } else {
        if (update.orderStatus === status) return true;
        const next: Partial<Record<OrderStatus, OrderStatus>> = { PENDING: "CONFIRMED", CONFIRMED: "SHIPPING", SHIPPING: "DELIVERED" };
        const cancel = update.orderStatus === "CANCELLED" && (status === "PENDING" || (actor.role === "ADMIN" && status === "CONFIRMED"));
        if (!cancel && (actor.role !== "ADMIN" || next[status] !== update.orderStatus))
          throw new OrderLifecycleConflict("Trạng thái đơn đã thay đổi hoặc không cho phép thao tác này. Vui lòng tải lại đơn.");
        status = update.orderStatus;
        if (cancel) {
          note = (await restoreOrderStock(db, id)).note;
        }
      }
      await db.execute(`INSERT INTO order_lifecycle (order_id, status, updated_at, updated_by, updated_source, cancellation_note)
        VALUES (?, ?, ?, ?, 'USER', ?) ON DUPLICATE KEY UPDATE
        status = VALUES(status), updated_at = VALUES(updated_at),
        updated_by = VALUES(updated_by), updated_source = VALUES(updated_source), cancellation_note = VALUES(cancellation_note)`, [id, status, Date.now(), actor.id, note]);
      return true;
    });
  },
};
