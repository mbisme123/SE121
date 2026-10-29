import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { backup } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { getDatabase, inTransaction } from "../lib/database.ts";
import { hashPassword } from "../lib/auth.ts";
import { normalizeInventorySearch } from "../lib/inventory.ts";

export const testDatabasePath = join(fileURLToPath(new URL("../", import.meta.url)), "data", "testing", "forme-test.db");
export const testAccounts = [
  { id: "00000000-0000-4000-8000-000000000001", name: "Admin kiểm thử", email: "test.admin@gmail.com", role: "ADMIN" },
  { id: "00000000-0000-4000-8000-000000000002", name: "Khách kiểm thử 1", email: "test.customer1@gmail.com", role: "CUSTOMER" },
  { id: "00000000-0000-4000-8000-000000000003", name: "Khách kiểm thử 2", email: "test.customer2@gmail.com", role: "CUSTOMER" },
  { id: "00000000-0000-4000-8000-000000000004", name: "Khách chưa mua", email: "test.empty@gmail.com", role: "CUSTOMER" },
];
const fixedTime = Date.parse("2026-10-15T12:00:00+07:00");

export async function seedTestFixtures(db) {
  const manifest = JSON.parse(readFileSync(new URL("../assets/catalog/manifest.json", import.meta.url), "utf8"));
  const selected = [0, 6, 10, 18, 24, 27, 2].map(index => manifest[index]);
  const users = await Promise.all(testAccounts.map(async user => ({ ...user, hash: await hashPassword("12345678") })));
  const products = selected.map((item, index) => {
    const id = `test-product-${String(index + 1).padStart(2, "0")}`;
    const colors = item.colors.map((color, colorIndex) => {
      const sizes = ["S", "M", "L", "XL"].map((size, sizeIndex) => ({ size, quantity: index === 2 ? 0 : index === 1 ? 10 : [10, 0, 2, 5][sizeIndex], warningQuantity: [3, 0, 3, 5][sizeIndex] }));
      return { id: `${id}-color-${colorIndex + 1}`, name: color.name, hex: color.hex, image: readFileSync(new URL(`../assets/catalog/${color.file}`, import.meta.url)), quantity: sizes.reduce((sum, size) => sum + size.quantity, 0), warningQuantity: 5, sizes };
    });
    return { id, input: { name: index === 6 ? "Áo thun Oversize Unisex" : item.name, gender: index === 6 ? "Unisex" : item.gender, category: item.category, price: item.price, fabric: item.fabric, care: item.care, quantity: colors.reduce((sum, color) => sum + color.quantity, 0) }, colors };
  });

  inTransaction(db, () => {
    for (const table of ["order_items", "orders", "sessions", "login_attempts", "admin_profiles", "users", "inventory_color_sizes", "inventory_colors", "inventory"]) db.exec(`DELETE FROM ${table}`);
    for (const user of users) db.prepare("INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(user.id, user.name, user.email, user.hash, user.role, fixedTime);
    db.prepare("INSERT INTO admin_profiles VALUES (?, '1990-01-01', '0900000001', 'Địa chỉ quản trị kiểm thử')").run(users[0].id);
    for (const product of products) {
      const item = product.input;
      db.prepare("INSERT INTO inventory (id,name,category,quantity,price,fabric,care,search_text,gender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(product.id, item.name, item.category, item.quantity, item.price, item.fabric, item.care, normalizeInventorySearch(`${item.name} ${item.category} ${item.fabric} ${item.care}`), item.gender ?? "Unisex");
      for (const color of product.colors) {
        db.prepare("INSERT INTO inventory_colors (id,inventory_id,name,hex,image,quantity,warning_quantity) VALUES (?, ?, ?, ?, ?, ?, ?)").run(color.id, product.id, color.name, color.hex, color.image, color.quantity, color.warningQuantity);
        for (const stock of color.sizes) db.prepare("INSERT INTO inventory_color_sizes (color_id,size,quantity,warning_quantity) VALUES (?, ?, ?, ?)").run(color.id, stock.size, stock.quantity, stock.warningQuantity);
      }
    }
    function order(id, customer, createdAt, items) {
      const subtotal = items.reduce((sum, item) => sum + item.quantity * item.price, 0);
      const shipping = subtotal >= 699000 ? 0 : 30000;
      const hash = createHash("sha256").update(JSON.stringify(items)).digest("hex");
      db.prepare(`INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at)
        VALUES (?, ?, ?, ?, 'Người nhận kiểm thử', '0900000002', 'Địa chỉ kiểm thử, không giao hàng thực tế', 'CASH', 'PENDING', ?, ?, ?, ?)`)
        .run(id, customer, id, hash, subtotal, shipping, subtotal + shipping, Date.parse(createdAt));
      for (const item of items) db.prepare("INSERT INTO order_items VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, item.productId, item.name, item.color, item.size, item.quantity, item.price);
    }
    order("test-order-001", users[1].id, "2026-10-14T00:00:00+07:00", [{ productId: products[0].id, name: products[0].input.name, color: "Trắng", size: "S", quantity: 2, price: 200000 }]);
    order("test-order-022", users[2].id, "2026-10-14T23:59:59.999+07:00", [{ productId: products[2].id, name: products[2].input.name, color: "Đen", size: "M", quantity: 1, price: 150000 }]);
    for (let index = 0; index < 20; index++) {
      const date = index < 10 ? "2026-10-15T09:00:00+07:00" : `2026-09-${String(index - 9).padStart(2, "0")}T18:00:00+07:00`;
      const item = { productId: `test-history-${String(index + 1).padStart(2, "0")}`, name: `Áo mẫu lịch sử ${index + 1} (đã ngừng bán)`, color: "Đen", size: "M", quantity: index === 0 ? 3 : 1 + index % 3, price: index === 0 ? 101 : 20000 + index * 1000 };
      const items = index > 0 && index % 4 === 0 ? [item, { ...item, color: "Trắng", size: "L", quantity: 1 }] : [item];
      order(`test-order-${String(index + 2).padStart(3, "0")}`, users[1].id, date, items);
    }
    for (const [id, date] of [["023", "2025-12-31T23:59:59.999+07:00"], ["024", "2026-01-01T00:00:00+07:00"]]) order(`test-order-${id}`, users[2].id, date, [{ productId: products[1].id, name: products[1].input.name, color: "Trắng", size: "S", quantity: 1, price: 101 }]);
  });
}

async function prepare() {
  const reset = process.argv.includes("--reset");
  if (process.argv.slice(2).some(value => value !== "--reset")) throw new Error("Chỉ hỗ trợ tùy chọn --reset; đường dẫn test database được cố định.");
  for (const path of [new URL("../data", import.meta.url), new URL("../data/testing", import.meta.url), testDatabasePath]) {
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error("Không tạo/reset test database qua liên kết thư mục hoặc tệp.");
  }
  if (existsSync(testDatabasePath) && !reset) { console.log(`Database thử đã tồn tại: ${testDatabasePath}\nKhông thay đổi dữ liệu. Dùng npm run db:test:reset để khôi phục bộ mẫu.`); return; }
  mkdirSync(dirname(testDatabasePath), { recursive: true });
  process.env.AUTH_DB_PATH = testDatabasePath;
  const db = getDatabase();
  try {
    if (reset) {
      const saved = join(dirname(testDatabasePath), "backups", `before-reset-${new Date().toISOString().replace(/[:.]/g, "-")}.db`);
      mkdirSync(dirname(saved), { recursive: true });
      await backup(db, saved); console.log(`Đã sao lưu test database: ${saved}`);
    }
    await seedTestFixtures(db);
    console.log(JSON.stringify({ database: testDatabasePath, accounts: 4, products: 7, orders: 24, referenceDate: "2026-10-15", note: "Dữ liệu tổng hợp mới, không đọc hoặc sửa data/forme.db." }, null, 2));
  } finally { db.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await prepare();
