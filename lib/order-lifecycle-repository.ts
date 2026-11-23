import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { withTransaction } from "./database.ts";
import { syncInventoryTotals } from "./inventory-repository.ts";
import { OrderLifecycleConflict, type OrderStatus, type OrderUpdate } from "./order-lifecycle.ts";
import { orderInteger } from "./orders.ts";
import type { PublicUser } from "./auth.ts";

type LifecycleRow = RowDataPacket & { status: OrderStatus; note: string | null };
type LineRow = RowDataPacket & { productId: string; color: string; size: string; quantity: number };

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
          const [lines] = await db.execute<LineRow[]>("SELECT product_id AS productId, color, size, quantity FROM order_items WHERE order_id = ? ORDER BY product_id, color, size", [id]);
          const productIds = [...new Set(lines.map(line => line.productId))].sort();
          const totals = new Map<string, number>();
          for (const productId of productIds) {
            const [products] = await db.execute<(RowDataPacket & { quantity: number })[]>("SELECT quantity FROM inventory WHERE id = ? FOR UPDATE", [productId]);
            if (products[0]) totals.set(productId, products[0].quantity);
          }
          let skipped = 0;
          for (const line of lines) {
            if (!totals.has(line.productId)) { skipped++; continue; }
            const [variants] = await db.execute<(RowDataPacket & { id: string })[]>(`SELECT c.id FROM inventory_colors c JOIN inventory_color_sizes s ON s.color_id = c.id
              WHERE c.inventory_id = ? AND c.name = ? AND s.size = ? FOR UPDATE`, [line.productId, line.color, line.size]);
            if (!variants[0]) { skipped++; continue; }
            const total = totals.get(line.productId)! + line.quantity;
            if (total > 1000000) throw new OrderLifecycleConflict("Hoàn tồn vượt giới hạn kho. Vui lòng kiểm tra tồn trước khi hủy.");
            const [restored] = await db.execute<ResultSetHeader>("UPDATE inventory_color_sizes SET quantity = quantity + ? WHERE color_id = ? AND size = ? AND quantity + ? <= 1000000", [line.quantity, variants[0].id, line.size, line.quantity]);
            if (restored.affectedRows !== 1) throw new OrderLifecycleConflict("Không thể hoàn tồn trong giới hạn kho.");
            totals.set(line.productId, total);
          }
          for (const productId of productIds) if (totals.has(productId)) await syncInventoryTotals(db, productId);
          note = skipped ? `${skipped} dòng không hoàn tồn vì sản phẩm, màu hoặc size không còn tồn tại; không tái tạo hàng đã xóa.` : null;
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
