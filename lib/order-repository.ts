import { createHash, randomUUID } from "node:crypto";
import { getDatabase, inTransaction } from "./database.ts";
import { OrderConflict, type OrderReceipt } from "./orders.ts";
import type { OrderRepository } from "./backend-contracts.ts";
import { syncInventoryTotals } from "./inventory-repository.ts";

export const orderRepository: OrderRepository = {
  place(customerId, input) {
    const db = getDatabase();
    const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    return inTransaction(db, () => {
      const saved = db.prepare(`SELECT id, request_hash, subtotal, shipping, total,
        payment_method AS paymentMethod, payment_status AS paymentStatus
        FROM orders WHERE user_id = ? AND idempotency_key = ?`).get(customerId, input.idempotencyKey) as (OrderReceipt & { request_hash: string }) | undefined;
      if (saved) {
        if (saved.request_hash !== requestHash) throw new OrderConflict("IDEMPOTENCY_CONFLICT", "Thông tin đơn đã thay đổi. Vui lòng gửi lại với mã đặt hàng mới.");
        const { request_hash: _, ...order } = saved;
        return { order, replayed: true };
      }

      const find = db.prepare(`SELECT inventory.name, inventory.price, inventory_colors.id AS colorId
        FROM inventory JOIN inventory_colors ON inventory.id = inventory_colors.inventory_id
        JOIN inventory_color_sizes ON inventory_colors.id = inventory_color_sizes.color_id
        WHERE inventory.id = ? AND inventory_colors.name = ? AND inventory_color_sizes.size = ?`);
      const lines = input.items.map(item => {
        const product = find.get(item.productId, item.color, item.size) as { name: string; price: number; colorId: string } | undefined;
        if (!product) throw new OrderConflict("OUT_OF_STOCK", "Sản phẩm, màu hoặc size đã chọn không còn trong kho. Vui lòng kiểm tra lại giỏ hàng.");
        return { ...item, ...product };
      });
      const subtotal = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
      const shipping = subtotal >= 699000 ? 0 : 30000;
      const order: OrderReceipt = { id: randomUUID(), subtotal, shipping, total: subtotal + shipping, paymentMethod: "CASH", paymentStatus: "PENDING" };
      db.prepare(`INSERT INTO orders (id, user_id, idempotency_key, request_hash, full_name, phone, address, payment_method, payment_status, subtotal, shipping, total, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'CASH', 'PENDING', ?, ?, ?, ?)`)
        .run(order.id, customerId, input.idempotencyKey, requestHash, input.fullName, input.phone, input.address, subtotal, shipping, order.total, Date.now());
      const decrement = db.prepare("UPDATE inventory_color_sizes SET quantity = quantity - ? WHERE color_id = ? AND size = ? AND quantity >= ?");
      const insert = db.prepare("INSERT INTO order_items (order_id, product_id, product_name, color, size, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)");
      for (const line of lines) {
        if (decrement.run(line.quantity, line.colorId, line.size, line.quantity).changes !== 1)
          throw new OrderConflict("OUT_OF_STOCK", `${line.name} (${line.color}, size ${line.size}) không đủ số lượng. Vui lòng kiểm tra lại giỏ hàng.`);
        insert.run(order.id, line.productId, line.name, line.color, line.size, line.quantity, line.price);
      }
      for (const productId of new Set(lines.map(line => line.productId))) syncInventoryTotals(db, productId);
      return { order, replayed: false };
    });
  },
};
