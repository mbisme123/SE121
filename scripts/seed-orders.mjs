import { createHash } from "node:crypto";
import { getPool, runMigrations, withTransaction } from "../lib/database.ts";

if (process.env.NODE_ENV && !["development", "test"].includes(process.env.NODE_ENV)) throw new Error("Order seed is only available in development or test");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const databaseName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1));
if (!/_(?:dev|test)$/.test(databaseName)) throw new Error("DATABASE_URL database name must end in _dev or _test");
const pool = getPool();
try {
  await runMigrations(pool);
  const result = await withTransaction(async db => {
    const [customers] = await db.execute("SELECT id, email FROM users WHERE role = 'CUSTOMER' AND email LIKE 'forme.demo.%@gmail.com' ORDER BY email FOR UPDATE");
    const [variants] = await db.execute(`SELECT i.id, i.name, i.price, c.name AS color, s.size
      FROM inventory i JOIN inventory_colors c ON c.inventory_id = i.id
      JOIN inventory_color_sizes s ON s.color_id = c.id ORDER BY i.id, c.id, CASE s.size WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 ELSE 4 END`);
    if (!customers.length || !variants.length) throw new Error("Cần tài khoản khách mẫu forme.demo.*@gmail.com và hàng có màu/size trước khi tạo đơn mẫu.");
    const products = [...new Set(variants.map(item => item.id))].map(id => variants.filter(item => item.id === id));
    const daysAgo = [0, 0, 1, 2, 3, 5, 7, 10, 14, 20, 30, 40, 50, 60, 75, 90, 105, 120, 150, 180, 210, 240, 270, 300, 330, 365, 390, 420, 450, 480];
    const now = Date.now();
    const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
    const midnight = Date.parse(`${today}T00:00:00+07:00`);
    let added = 0;
    for (const [customerIndex, customer] of customers.entries()) {
      const customerKey = createHash("sha256").update(customer.email.toLowerCase()).digest("hex").slice(0, 12);
      for (const [index, day] of daysAgo.entries()) {
        const id = `demo-order-v1-${customerKey}-${String(index + 1).padStart(2, "0")}`;
        const [existing] = await db.execute("SELECT id FROM orders WHERE id = ? FOR UPDATE", [id]);
        if (existing.length) continue;
        const lines = Array.from({ length: 1 + index % 3 }, (_, lineIndex) => {
          const choices = products[(index + customerIndex + lineIndex * 2) % products.length];
          const item = choices[(index + customerIndex + lineIndex) % choices.length];
          const discounted = (BigInt(item.price) * BigInt(85 + index % 4 * 5) + 50n) / 100n;
          return { ...item, quantity: 1 + (index + lineIndex) % 3, unitPrice: discounted > 0n ? discounted : 1n };
        });
        const subtotal = lines.reduce((sum, line) => sum + BigInt(line.quantity) * line.unitPrice, 0n);
        const shipping = subtotal >= 699000n ? 0n : 30000n;
        const createdAt = Math.min(now, midnight - day * 86400000 + (index % 2 === 0 ? 0 : (9 + customerIndex % 3) * 3600000 + 30 * 60000));
        const requestHash = createHash("sha256").update(JSON.stringify(lines, (_, value) => typeof value === "bigint" ? value.toString() : value)).digest("hex");
        await db.execute(`INSERT INTO orders
          (id, user_id, idempotency_key, request_hash, full_name, phone, address, payment_method, payment_status, subtotal, shipping, total, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'CASH', 'PENDING', ?, ?, ?, ?)`,
          [id, customer.id, id, requestHash, `Người nhận mẫu ${customerIndex + 1}`, `090000${String(customerIndex + 1).padStart(4, "0")}`, "Địa chỉ mẫu - không dùng để giao hàng thực tế", subtotal.toString(), shipping.toString(), (subtotal + shipping).toString(), createdAt]);
        for (const line of lines) await db.execute("INSERT INTO order_items (order_id, product_id, product_name, color, size, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)", [id, line.id, line.name, line.color, line.size, line.quantity, line.unitPrice.toString()]);
        added++;
      }
    }
    return { added, customers: customers.length, ordersPerCustomer: daysAgo.length, note: "Đơn mẫu để xem báo cáo/lịch sử; không trừ tồn kho hoặc thay dữ liệu đã có." };
  });
  console.log(JSON.stringify(result, null, 2));
} finally {
  await pool.end();
}
