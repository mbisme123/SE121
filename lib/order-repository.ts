import { createHash, randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { withTransaction } from "./database.ts";
import { OrderConflict, orderInteger, type OrderReceipt } from "./orders.ts";
import type { OrderRepository } from "./backend-contracts.ts";
import { syncInventoryTotals } from "./inventory-repository.ts";

type ReceiptRow = RowDataPacket & Omit<OrderReceipt, "subtotal" | "shipping" | "total"> & { request_hash: string; subtotal: string; shipping: string; total: string };
type ProductRow = RowDataPacket & { name: string; price: string };

export const orderRepository: OrderRepository = {
  async place(customerId, input) {
    const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    return withTransaction(async db => {
      // The customer mutex protects absent idempotency keys without locking index gaps.
      await db.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [customerId]);
      const [existing] = await db.execute<(RowDataPacket & { id: string })[]>("SELECT id FROM orders WHERE user_id = ? AND idempotency_key = ?", [customerId, input.idempotencyKey]);
      if (existing[0]) {
        const [saved] = await db.execute<ReceiptRow[]>(`SELECT id, request_hash, subtotal, shipping, total,
          payment_method AS paymentMethod, payment_status AS paymentStatus FROM orders WHERE id = ? FOR UPDATE`, [existing[0].id]);
        if (saved[0].request_hash !== requestHash) throw new OrderConflict("IDEMPOTENCY_CONFLICT", "Thông tin đơn đã thay đổi. Vui lòng gửi lại với mã đặt hàng mới.");
        const { request_hash: _, ...row } = saved[0];
        return { order: { ...row, subtotal: orderInteger(row.subtotal), shipping: orderInteger(row.shipping), total: orderInteger(row.total) }, replayed: true };
      }

      const products = new Map<string, ProductRow>();
      const productIds = [...new Set(input.items.map(line => line.productId))].sort();
      for (const productId of productIds) {
        const [rows] = await db.execute<ProductRow[]>("SELECT name, price FROM inventory WHERE id = ? FOR UPDATE", [productId]);
        if (rows[0]) products.set(productId, rows[0]);
      }
      const lines = [];
      for (const item of input.items) {
        const product = products.get(item.productId);
        const [variants] = await db.execute<(RowDataPacket & { colorId: string })[]>(`SELECT c.id AS colorId FROM inventory_colors c
          JOIN inventory_color_sizes s ON s.color_id = c.id WHERE c.inventory_id = ? AND c.name = ? AND s.size = ? FOR UPDATE`, [item.productId, item.color, item.size]);
        if (!product || !variants[0]) throw new OrderConflict("OUT_OF_STOCK", "Sản phẩm, màu hoặc size đã chọn không còn trong kho. Vui lòng kiểm tra lại giỏ hàng.");
        lines.push({ ...item, name: product.name, price: orderInteger(product.price), colorId: variants[0].colorId });
      }
      const subtotal = orderInteger(lines.reduce((sum, line) => sum + line.price * line.quantity, 0));
      const shipping = subtotal >= 699000 ? 0 : 30000;
      const order: OrderReceipt = { id: randomUUID(), subtotal, shipping, total: orderInteger(subtotal + shipping), paymentMethod: "CASH", paymentStatus: "PENDING" };
      await db.execute(`INSERT INTO orders (id, user_id, idempotency_key, request_hash, full_name, phone, address, payment_method, payment_status, subtotal, shipping, total, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'CASH', 'PENDING', ?, ?, ?, ?)`,
        [order.id, customerId, input.idempotencyKey, requestHash, input.fullName, input.phone, input.address, subtotal, shipping, order.total, Date.now()]);
      for (const line of lines) {
        const [result] = await db.execute<ResultSetHeader>("UPDATE inventory_color_sizes SET quantity = quantity - ? WHERE color_id = ? AND size = ? AND quantity >= ?", [line.quantity, line.colorId, line.size, line.quantity]);
        if (result.affectedRows !== 1) throw new OrderConflict("OUT_OF_STOCK", `${line.name} (${line.color}, size ${line.size}) không đủ số lượng. Vui lòng kiểm tra lại giỏ hàng.`);
        await db.execute("INSERT INTO order_items (order_id, product_id, product_name, color, size, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)", [order.id, line.productId, line.name, line.color, line.size, line.quantity, line.price]);
      }
      for (const productId of productIds) await syncInventoryTotals(db, productId);
      return { order, replayed: false };
    });
  },
};
