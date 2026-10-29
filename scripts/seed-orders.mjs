import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { backup } from "node:sqlite";
import { getDatabase, inTransaction } from "../lib/database.ts";

const db = getDatabase();
const customers = db.prepare("SELECT id, email FROM users WHERE role = 'CUSTOMER' AND email LIKE 'forme.demo.%@gmail.com' ORDER BY email").all();
const variants = db.prepare(`SELECT i.id, i.name, i.price, c.name AS color, s.size
  FROM inventory i JOIN inventory_colors c ON c.inventory_id = i.id
  JOIN inventory_color_sizes s ON s.color_id = c.id ORDER BY i.id, c.id, s.size`).all();
if (!customers.length || !variants.length) throw new Error("Cần tài khoản khách mẫu forme.demo.*@gmail.com và hàng có màu/size trước khi tạo đơn mẫu.");

const dbPath = process.env.AUTH_DB_PATH || join(process.cwd(), "data", "forme.db");
const backupPath = join(dirname(dbPath), "backups", `before-order-seed-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
mkdirSync(dirname(backupPath), { recursive: true });
await backup(db, backupPath);
const products = [...new Set(variants.map(item => item.id))].map(id => variants.filter(item => item.id === id));
const daysAgo = [0, 0, 1, 2, 3, 5, 7, 10, 14, 20, 30, 40, 50, 60, 75, 90, 105, 120, 150, 180, 210, 240, 270, 300, 330, 365, 390, 420, 450, 480];
const now = Date.now();
const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
const midnight = Date.parse(`${today}T00:00:00+07:00`);
let added = 0;
inTransaction(db, () => {
  const insertOrder = db.prepare(`INSERT INTO orders
    (id, user_id, idempotency_key, request_hash, full_name, phone, address, payment_method, payment_status, subtotal, shipping, total, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'CASH', 'PENDING', ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`);
  const insertItem = db.prepare("INSERT INTO order_items (order_id, product_id, product_name, color, size, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)");
  customers.forEach((customer, customerIndex) => {
    const customerKey = createHash("sha256").update(customer.email.toLowerCase()).digest("hex").slice(0, 12);
    daysAgo.forEach((day, index) => {
      const id = `demo-order-v1-${customerKey}-${String(index + 1).padStart(2, "0")}`;
      const lines = Array.from({ length: 1 + index % 3 }, (_, lineIndex) => {
        const choices = products[(index + customerIndex + lineIndex * 2) % products.length];
        const item = choices[(index + customerIndex + lineIndex) % choices.length];
        return { ...item, quantity: 1 + (index + lineIndex) % 3, unitPrice: Math.max(1, Math.round(item.price * (85 + index % 4 * 5) / 100)) };
      });
      const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
      const shipping = subtotal >= 699000 ? 0 : 30000;
      const createdAt = Math.min(now, midnight - day * 86400000 + (index % 2 === 0 ? 0 : (9 + customerIndex % 3) * 3600000 + 30 * 60000));
      const requestHash = createHash("sha256").update(JSON.stringify(lines)).digest("hex");
      if (!insertOrder.run(id, customer.id, id, requestHash, `Người nhận mẫu ${customerIndex + 1}`, `090000${String(customerIndex + 1).padStart(4, "0")}`, "Địa chỉ mẫu - không dùng để giao hàng thực tế", subtotal, shipping, subtotal + shipping, createdAt).changes) return;
      for (const line of lines) insertItem.run(id, line.id, line.name, line.color, line.size, line.quantity, line.unitPrice);
      added++;
    });
  });
});
console.log(JSON.stringify({ added, customers: customers.length, ordersPerCustomer: daysAgo.length, backup: backupPath, note: "Đơn mẫu để xem báo cáo/lịch sử; không trừ tồn kho hoặc thay dữ liệu đã có." }, null, 2));
db.close();
