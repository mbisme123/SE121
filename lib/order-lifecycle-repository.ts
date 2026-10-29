import { getDatabase, inTransaction } from "./database.ts";
import { syncInventoryTotals } from "./inventory-repository.ts";
import { OrderLifecycleConflict, type OrderStatus, type OrderUpdate } from "./order-lifecycle.ts";
import type { PublicUser } from "./auth.ts";

export const orderLifecycleRepository = {
  change(actor: PublicUser, id: string, update: OrderUpdate) {
    const db = getDatabase();
    return inTransaction(db, () => {
      const row = db.prepare(`SELECT o.user_id, coalesce(l.status, 'PENDING') AS status, l.paid_at AS paidAt,
        l.cancellation_note AS note FROM orders o LEFT JOIN order_lifecycle l ON l.order_id = o.id
        WHERE o.id = ?${actor.role === "CUSTOMER" ? " AND o.user_id = ?" : ""}`)
        .get(id, ...(actor.role === "CUSTOMER" ? [actor.id] : [])) as { user_id: string; status: OrderStatus; paidAt: number | null; note: string | null } | undefined;
      if (!row) return false;
      let status = row.status, paidAt = row.paidAt, note = row.note;
      if ("paymentStatus" in update) {
        if (status !== "DELIVERED") throw new OrderLifecycleConflict("Chỉ xác nhận thu tiền sau khi đơn đã giao.");
        if (paidAt !== null) return true;
        paidAt = Date.now();
      } else {
        if (update.orderStatus === status) return true;
        const next: Partial<Record<OrderStatus, OrderStatus>> = { PENDING: "CONFIRMED", CONFIRMED: "SHIPPING", SHIPPING: "DELIVERED" };
        const cancel = update.orderStatus === "CANCELLED" && (status === "PENDING" || (actor.role === "ADMIN" && status === "CONFIRMED"));
        if (!cancel && (actor.role !== "ADMIN" || next[status] !== update.orderStatus))
          throw new OrderLifecycleConflict("Trạng thái đơn đã thay đổi hoặc không cho phép thao tác này. Vui lòng tải lại đơn.");
        status = update.orderStatus;
        if (cancel) {
          const lines = db.prepare("SELECT product_id AS productId, color, size, quantity FROM order_items WHERE order_id = ?").all(id) as { productId: string; color: string; size: string; quantity: number }[];
          let skipped = 0;
          for (const line of lines) {
            const variant = db.prepare(`SELECT c.id FROM inventory_colors c JOIN inventory_color_sizes s ON s.color_id = c.id
              WHERE c.inventory_id = ? AND c.name = ? AND s.size = ?`).get(line.productId, line.color, line.size) as { id: string } | undefined;
            if (!variant) { skipped++; continue; }
            const total = db.prepare("SELECT quantity FROM inventory WHERE id = ?").get(line.productId) as { quantity: number };
            if (total.quantity + line.quantity > 1000000) throw new OrderLifecycleConflict("Hoàn tồn vượt giới hạn kho. Vui lòng kiểm tra tồn trước khi hủy.");
            const restored = db.prepare("UPDATE inventory_color_sizes SET quantity = quantity + ? WHERE color_id = ? AND size = ? AND quantity + ? <= 1000000")
              .run(line.quantity, variant.id, line.size, line.quantity);
            if (restored.changes !== 1) throw new OrderLifecycleConflict("Không thể hoàn tồn trong giới hạn kho.");
            syncInventoryTotals(db, line.productId);
          }
          note = skipped ? `${skipped} dòng không hoàn tồn vì sản phẩm, màu hoặc size không còn tồn tại; không tái tạo hàng đã xóa.` : null;
        }
      }
      db.prepare(`INSERT INTO order_lifecycle (order_id, status, paid_at, updated_at, updated_by, cancellation_note)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(order_id) DO UPDATE SET
        status = excluded.status, paid_at = excluded.paid_at, updated_at = excluded.updated_at,
        updated_by = excluded.updated_by, cancellation_note = excluded.cancellation_note`)
        .run(id, status, paidAt, Date.now(), actor.id, note);
      return true;
    });
  },
};
