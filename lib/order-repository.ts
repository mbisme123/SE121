import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { withTransaction } from "./database.ts";
import { OrderConflict, PriceChangedError, orderInteger, type OrderReceipt } from "./orders.ts";
import type { OrderRepository } from "./backend-contracts.ts";
import { syncInventoryTotals } from "./inventory-repository.ts";
import { calculateSalePrice } from "./sale-events.ts";
import { buildVnpayPaymentUrl, formatVnpayDate } from "./vnpay.ts";

type ReceiptRow = RowDataPacket & Omit<OrderReceipt, "subtotal" | "shipping" | "total"> & { request_hash: string; subtotal: string; shipping: string; total: string };
type ProductRow = RowDataPacket & { name: string; price: string; paymentReviewHold: number };
type DiscountRow = RowDataPacket & { discountPercent: number };

export const orderRepository: OrderRepository = {
  async place(customerId, input, context) {
    if (input.paymentMethod === "VNPAY" && !context?.vnpay) throw new Error("VNPay checkout is not configured");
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
        const order = { ...row, subtotal: orderInteger(row.subtotal), shipping: orderInteger(row.shipping), total: orderInteger(row.total) };
        if (order.paymentMethod === "VNPAY") {
          const [attempts] = await db.execute<(RowDataPacket & { txnRef: string; paymentUrl: string; expiresAt: string })[]>("SELECT txn_ref AS txnRef, payment_url AS paymentUrl, expires_at AS expiresAt FROM payment_attempts WHERE order_id = ?", [order.id]);
          if (!attempts[0]) throw new Error("Missing payment attempt");
          const attempt = attempts[0];
          return { order, replayed: true, ...(order.paymentStatus === "PENDING" ? { payment: { provider: "VNPAY" as const, txnRef: attempt.txnRef, paymentUrl: attempt.paymentUrl, expiresAt: orderInteger(attempt.expiresAt) } } : {}) };
        }
        return { order, replayed: true };
      }

      const products = new Map<string, ProductRow>();
      const productIds = [...new Set(input.items.map(line => line.productId))].sort();
      for (const productId of productIds) {
        const [rows] = await db.execute<ProductRow[]>("SELECT name, price, payment_review_hold AS paymentReviewHold FROM inventory WHERE id = ? FOR UPDATE", [productId]);
        if (rows[0]?.paymentReviewHold) throw new OrderConflict("OUT_OF_STOCK", "Sản phẩm tạm thời không thể đặt. Vui lòng thử lại sau.");
        if (rows[0]) products.set(productId, rows[0]);
      }
      const now = context?.now ?? Date.now();
      const discounts = new Map<string, number>();
      for (const productId of productIds) {
        const [rows] = await db.execute<DiscountRow[]>(`SELECT p.discount_percent AS discountPercent
          FROM sale_event_products p JOIN sale_events e ON e.id = p.event_id
          WHERE p.product_id = ? AND e.enabled = 1 AND e.starts_at <= ? AND ? < e.ends_at
          ORDER BY e.starts_at DESC, e.id DESC LIMIT 1 FOR UPDATE`, [productId, now, now]);
        if (rows[0]) discounts.set(productId, rows[0].discountPercent);
      }
      const lines = [];
      for (const item of input.items) {
        const product = products.get(item.productId);
        const [variants] = await db.execute<(RowDataPacket & { colorId: string })[]>(`SELECT c.id AS colorId FROM inventory_colors c
          JOIN inventory_color_sizes s ON s.color_id = c.id WHERE c.inventory_id = ? AND c.name = ? AND s.size = ? FOR UPDATE`, [item.productId, item.color, item.size]);
        if (!product || !variants[0]) throw new OrderConflict("OUT_OF_STOCK", "Sản phẩm, màu hoặc size đã chọn không còn trong kho. Vui lòng kiểm tra lại giỏ hàng.");
        const basePrice = orderInteger(product.price);
        const discount = discounts.get(item.productId);
        const price = discount === undefined ? basePrice : calculateSalePrice(basePrice, discount);
        if (item.expectedUnitPrice !== undefined && item.expectedUnitPrice !== price) {
          throw new PriceChangedError("Giá sản phẩm đã thay đổi. Vui lòng kiểm tra và xác nhận lại.");
        }
        lines.push({ ...item, name: product.name, price, colorId: variants[0].colorId });
      }
      const subtotal = orderInteger(lines.reduce((sum, line) => sum + line.price * line.quantity, 0));
      const shipping = subtotal >= 699000 ? 0 : 30000;
      const order: OrderReceipt = { id: randomUUID(), subtotal, shipping, total: orderInteger(subtotal + shipping), paymentMethod: input.paymentMethod, paymentStatus: "PENDING" };
      await db.execute(`INSERT INTO orders (id, user_id, idempotency_key, request_hash, full_name, phone, address, payment_method, payment_status, subtotal, shipping, total, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?)`,
        [order.id, customerId, input.idempotencyKey, requestHash, input.fullName, input.phone, input.address, input.paymentMethod, subtotal, shipping, order.total, now]);
      for (const line of lines) {
        const [result] = await db.execute<ResultSetHeader>("UPDATE inventory_color_sizes SET quantity = quantity - ? WHERE color_id = ? AND size = ? AND quantity >= ?", [line.quantity, line.colorId, line.size, line.quantity]);
        if (result.affectedRows !== 1) throw new OrderConflict("OUT_OF_STOCK", `${line.name} (${line.color}, size ${line.size}) không đủ số lượng. Vui lòng kiểm tra lại giỏ hàng.`);
        await db.execute("INSERT INTO order_items (order_id, product_id, product_name, color, size, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)", [order.id, line.productId, line.name, line.color, line.size, line.quantity, line.price]);
      }
      for (const productId of productIds) await syncInventoryTotals(db, productId);
      if (input.paymentMethod === "VNPAY" && context?.vnpay) {
        const expiresAt = now + 900000;
        const txnRef = formatVnpayDate(now).slice(0, 8) + randomBytes(16).toString("hex");
        const paymentUrl = buildVnpayPaymentUrl(context.vnpay, { txnRef, amount: order.total, orderInfo: `Thanh toan ${txnRef}`, clientIp: context.clientIp, createdAt: now, expiresAt });
        await db.execute("INSERT INTO order_lifecycle (order_id,status,updated_at,updated_by,updated_source) VALUES (?, 'PENDING', ?, ?, 'USER')", [order.id, now, customerId]);
        await db.execute("INSERT INTO payment_attempts (id,order_id,provider,txn_ref,amount,status,payment_url,created_at,expires_at,updated_at) VALUES (?, ?, 'VNPAY', ?, ?, 'PENDING', ?, ?, ?, ?)", [randomUUID(), order.id, txnRef, order.total, paymentUrl, now, expiresAt, now]);
        return { order, replayed: false, payment: { provider: "VNPAY" as const, txnRef, paymentUrl, expiresAt } };
      }
      return { order, replayed: false };
    });
  },
};
