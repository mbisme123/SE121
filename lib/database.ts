import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (cause) {
    db.exec("ROLLBACK");
    throw cause;
  }
}

let database: DatabaseSync | undefined;
let databasePath = "";

export function migrateInventoryMetadata(db: DatabaseSync) {
  inTransaction(db, () => {
    const columns = db.prepare("PRAGMA table_info(inventory)").all() as { name: string }[];
    if (!columns.some(column => column.name === "version"))
      db.exec("ALTER TABLE inventory ADD COLUMN version INTEGER NOT NULL DEFAULT 0 CHECK(version >= 0)");
    if (!columns.some(column => column.name === "gender")) {
      db.exec("ALTER TABLE inventory ADD COLUMN gender TEXT NOT NULL DEFAULT 'Unisex' CHECK(gender IN ('Nam', 'Nữ', 'Unisex'))");
      const rows = db.prepare("SELECT id, name FROM inventory").all() as { id: string; name: string }[];
      const update = db.prepare("UPDATE inventory SET gender = ? WHERE id = ?");
      for (const row of rows) {
        const suffix = row.name.trim().match(/(?:^|\s)(nam|nữ)$/iu)?.[1].toLocaleLowerCase("vi");
        if (suffix) update.run(suffix === "nam" ? "Nam" : "Nữ", row.id);
      }
    }
  });
}

export function migrateInventorySizeStock(db: DatabaseSync) {
  inTransaction(db, () => {
    db.exec(`CREATE TABLE IF NOT EXISTS inventory_color_sizes (
      color_id TEXT NOT NULL REFERENCES inventory_colors(id) ON DELETE CASCADE,
      size TEXT NOT NULL CHECK(size IN ('S', 'M', 'L', 'XL')),
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 0 AND 1000000),
      warning_quantity INTEGER NOT NULL CHECK(warning_quantity BETWEEN 0 AND 1000000),
      PRIMARY KEY(color_id, size)
    ) STRICT;
    INSERT INTO inventory_color_sizes (color_id, size, quantity, warning_quantity)
      SELECT id, 'M', quantity, warning_quantity FROM inventory_colors
      WHERE NOT EXISTS (SELECT 1 FROM inventory_color_sizes WHERE color_id = inventory_colors.id);`);
  });
}

export function migrateInventoryColorStock(db: DatabaseSync) {
  const columns = db.prepare("PRAGMA table_info(inventory_colors)").all() as { name: string }[];
  let hasQuantity = columns.some((column) => column.name === "quantity");
  let hasWarning = columns.some((column) => column.name === "warning_quantity");
  if (hasQuantity && hasWarning) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    const current = db.prepare("PRAGMA table_info(inventory_colors)").all() as { name: string }[];
    hasQuantity = current.some((column) => column.name === "quantity");
    hasWarning = current.some((column) => column.name === "warning_quantity");
    if (!hasWarning) db.exec("ALTER TABLE inventory_colors ADD COLUMN warning_quantity INTEGER NOT NULL DEFAULT 5 CHECK(warning_quantity BETWEEN 0 AND 1000000)");
    if (!hasQuantity) {
      db.exec("ALTER TABLE inventory_colors ADD COLUMN quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity BETWEEN 0 AND 1000000)");
      const items = db.prepare("SELECT id, quantity FROM inventory").all() as { id: string; quantity: number }[];
      const update = db.prepare("UPDATE inventory_colors SET quantity = ? WHERE id = ?");
      for (const item of items) {
        const colors = db.prepare("SELECT id FROM inventory_colors WHERE inventory_id = ? ORDER BY rowid").all(item.id) as { id: string }[];
        colors.forEach((color, index) => update.run(Math.floor(item.quantity / colors.length) + (index < item.quantity % colors.length ? 1 : 0), color.id));
      }
    }
    db.exec("COMMIT");
  } catch (error) { db.exec("ROLLBACK"); throw error; }
}

export function getDatabase() {
  const path = process.env.AUTH_DB_PATH || join(process.cwd(), "data", "forme.db");
  if (database && databasePath === path) return database;
  database?.close();
  mkdirSync(dirname(path), { recursive: true });
  database = new DatabaseSync(path, { timeout: 5_000 });
  databasePath = path;
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL CHECK(length(full_name) BETWEEN 2 AND 100),
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('CUSTOMER', 'ADMIN')) DEFAULT 'CUSTOMER',
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS admin_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      birth_date TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS login_attempts (
      email_hash TEXT PRIMARY KEY,
      failures INTEGER NOT NULL,
      window_started_at INTEGER NOT NULL,
      blocked_until INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inventory (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 0 AND 1000000),
      price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 1000000000),
      fabric TEXT NOT NULL,
      care TEXT NOT NULL,
      search_text TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inventory_colors (
      id TEXT PRIMARY KEY,
      inventory_id TEXT NOT NULL REFERENCES inventory(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      hex TEXT NOT NULL,
      image BLOB NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS inventory_colors_item ON inventory_colors(inventory_id);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      idempotency_key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      payment_method TEXT NOT NULL CHECK(payment_method = 'CASH'),
      payment_status TEXT NOT NULL CHECK(payment_status = 'PENDING'),
      subtotal INTEGER NOT NULL CHECK(subtotal > 0),
      shipping INTEGER NOT NULL CHECK(shipping >= 0),
      total INTEGER NOT NULL CHECK(total = subtotal + shipping),
      created_at INTEGER NOT NULL,
      UNIQUE(user_id, idempotency_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS order_items (
      order_id TEXT NOT NULL REFERENCES orders(id),
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      color TEXT NOT NULL,
      size TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 10),
      unit_price INTEGER NOT NULL CHECK(unit_price > 0)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS orders_customer_history ON orders(user_id, created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS orders_history ON orders(created_at DESC, id DESC);
    CREATE TABLE IF NOT EXISTS order_lifecycle (
      order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('PENDING', 'CONFIRMED', 'SHIPPING', 'DELIVERED', 'CANCELLED')),
      paid_at INTEGER,
      updated_at INTEGER NOT NULL,
      updated_by TEXT NOT NULL REFERENCES users(id),
      cancellation_note TEXT,
      CHECK(paid_at IS NULL OR status = 'DELIVERED')
    ) STRICT;
  `);
  migrateInventoryMetadata(database);
  migrateInventoryColorStock(database);
  migrateInventorySizeStock(database);
  return database;
}
