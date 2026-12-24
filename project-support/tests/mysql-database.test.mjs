import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFile } from "node:fs/promises";
import { createPool } from "mysql2/promise";

const developmentDatabaseUrl = process.env.DATABASE_URL;
const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!developmentDatabaseUrl) throw new Error("DATABASE_URL is required for the down-migration guard test");
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required for destructive MySQL migration tests");
const developmentDatabaseName = decodeURIComponent(new URL(developmentDatabaseUrl).pathname.slice(1));
const testDatabaseName = decodeURIComponent(new URL(testDatabaseUrl).pathname.slice(1));
if (!testDatabaseName.endsWith("_test")) throw new Error("TEST_DATABASE_URL must target a database ending in _test");
if (developmentDatabaseName === testDatabaseName) throw new Error("DATABASE_URL and TEST_DATABASE_URL must target separate databases");
process.env.DATABASE_URL = testDatabaseUrl;

const database = await import("../../lib/database.ts");

async function runSql(connection, sql) {
  for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) {
    await connection.query(statement);
  }
}

after(async () => {
  await database.getPool?.().end();
});

test("MySQL migration creates the current FORME schema and is repeatable", async () => {
  const pool = database.getPool();
  await database.runMigrations(pool);
  await database.runMigrations(pool);

  const [tables] = await pool.query(
    "SELECT table_name AS tableName, table_collation AS tableCollation FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name",
  );
  assert.deepEqual(tables.map(({ tableName }) => tableName), [
    "admin_profiles",
    "inventory",
    "inventory_color_sizes",
    "inventory_colors",
    "login_attempts",
    "order_email_outbox",
    "order_items",
    "order_lifecycle",
    "orders",
    "password_reset_attempts",
    "password_reset_tokens",
    "payment_attempts",
    "sale_event_products",
    "sale_events",
    "sessions",
    "users",
  ]);
  assert.ok(tables.every(({ tableCollation }) => tableCollation === "utf8mb4_bin"));
  const [emailColumns] = await pool.query(`
    SELECT collation_name AS collationName
    FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'email'`);
  assert.equal(emailColumns[0].collationName, "utf8mb4_0900_ai_ci");
  const [passwordLoginColumns] = await pool.query(`
    SELECT column_default AS columnDefault, is_nullable AS isNullable
    FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'password_login_enabled'`);
  assert.equal(passwordLoginColumns[0].columnDefault, "1");
  assert.equal(passwordLoginColumns[0].isNullable, "NO");

  const [foreignKeys] = await pool.query(`
    SELECT kcu.table_name AS tableName, kcu.column_name AS columnName,
      kcu.referenced_table_name AS referencedTableName, rc.delete_rule AS deleteRule
    FROM information_schema.referential_constraints rc
    JOIN information_schema.key_column_usage kcu
      ON kcu.constraint_schema = rc.constraint_schema
      AND kcu.table_name = rc.table_name
      AND kcu.constraint_name = rc.constraint_name
    WHERE rc.constraint_schema = DATABASE()
    ORDER BY kcu.table_name, kcu.column_name`);
  assert.deepEqual(foreignKeys, [
    { tableName: "admin_profiles", columnName: "user_id", referencedTableName: "users", deleteRule: "CASCADE" },
    { tableName: "inventory_color_sizes", columnName: "color_id", referencedTableName: "inventory_colors", deleteRule: "CASCADE" },
    { tableName: "inventory_colors", columnName: "inventory_id", referencedTableName: "inventory", deleteRule: "CASCADE" },
    { tableName: "order_email_outbox", columnName: "order_id", referencedTableName: "orders", deleteRule: "CASCADE" },
    { tableName: "order_items", columnName: "order_id", referencedTableName: "orders", deleteRule: "RESTRICT" },
    { tableName: "order_lifecycle", columnName: "order_id", referencedTableName: "orders", deleteRule: "CASCADE" },
    { tableName: "order_lifecycle", columnName: "updated_by", referencedTableName: "users", deleteRule: "RESTRICT" },
    { tableName: "orders", columnName: "user_id", referencedTableName: "users", deleteRule: "RESTRICT" },
    { tableName: "password_reset_tokens", columnName: "user_id", referencedTableName: "users", deleteRule: "CASCADE" },
    { tableName: "payment_attempts", columnName: "order_id", referencedTableName: "orders", deleteRule: "RESTRICT" },
    { tableName: "sale_event_products", columnName: "event_id", referencedTableName: "sale_events", deleteRule: "CASCADE" },
    { tableName: "sale_event_products", columnName: "product_id", referencedTableName: "inventory", deleteRule: "CASCADE" },
    { tableName: "sessions", columnName: "user_id", referencedTableName: "users", deleteRule: "CASCADE" },
  ]);

  const [indexes] = await pool.query(`
    SELECT table_name AS tableName, index_name AS indexName
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND index_name IN ('sessions_user_id', 'inventory_colors_item', 'order_email_outbox_due', 'order_email_outbox_lease',
        'order_items_order', 'orders_customer_history', 'orders_history',
        'password_reset_attempts_window', 'password_reset_tokens_expires', 'password_reset_tokens_user',
        'sale_event_products_product', 'sale_events_created', 'sale_events_schedule')
    GROUP BY table_name, index_name
    ORDER BY table_name, index_name`);
  assert.deepEqual(indexes, [
    { tableName: "inventory_colors", indexName: "inventory_colors_item" },
    { tableName: "order_email_outbox", indexName: "order_email_outbox_due" },
    { tableName: "order_email_outbox", indexName: "order_email_outbox_lease" },
    { tableName: "order_items", indexName: "order_items_order" },
    { tableName: "orders", indexName: "orders_customer_history" },
    { tableName: "orders", indexName: "orders_history" },
    { tableName: "password_reset_attempts", indexName: "password_reset_attempts_window" },
    { tableName: "password_reset_tokens", indexName: "password_reset_tokens_expires" },
    { tableName: "password_reset_tokens", indexName: "password_reset_tokens_user" },
    { tableName: "sale_event_products", indexName: "sale_event_products_product" },
    { tableName: "sale_events", indexName: "sale_events_created" },
    { tableName: "sale_events", indexName: "sale_events_schedule" },
    { tableName: "sessions", indexName: "sessions_user_id" },
  ]);

  const [bigint] = await pool.query("SELECT CAST(9007199254740993 AS UNSIGNED) AS value");
  assert.equal(bigint[0].value, "9007199254740993");
});

test("VNPay migration preserves paid COD and refuses rollback with online orders", async () => {
  const connection = await database.getPool().getConnection();
  const up = await readFile(new URL("../../database/migrations/004_vnpay_payments.up.sql", import.meta.url), "utf8");
  const down = await readFile(new URL("../../database/migrations/004_vnpay_payments.down.sql", import.meta.url), "utf8");
  const userId = "vnpay-migration-test-user", orderId = "vnpay-migration-test-order";
  try {
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = DATABASE()");
    await runSql(connection, down);
    await connection.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES (?, 'Test User', 'vnpay-migration-test@gmail.com', 'fixture', 'CUSTOMER', 0)", [userId]);
    await connection.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES (?,?,?,?,'Test User','0900000000','test address','CASH','PENDING',10000,0,10000,0)", [orderId,userId,orderId,'0'.repeat(64)]);
    await connection.execute("INSERT INTO order_lifecycle (order_id,status,paid_at,updated_at,updated_by) VALUES (?, 'DELIVERED', 123456, 123456, ?)", [orderId,userId]);
    await runSql(connection, up);
    await runSql(connection, up);
    const [rows] = await connection.execute("SELECT payment_status AS status, paid_at AS paidAt FROM orders WHERE id=?", [orderId]);
    assert.equal(rows[0].status, 'PAID');
    assert.equal(rows[0].paidAt, '123456');
    await connection.execute("UPDATE orders SET payment_method='VNPAY' WHERE id=?", [orderId]);
    await connection.execute("UPDATE order_lifecycle SET updated_source='SYSTEM', updated_by=NULL WHERE order_id=?", [orderId]);
    await assert.rejects(connection.execute("UPDATE order_lifecycle SET updated_source='USER' WHERE order_id=?", [orderId]));
    await assert.rejects(connection.execute("UPDATE orders SET payment_status='INVALID' WHERE id=?", [orderId]));
    await connection.execute("INSERT INTO payment_attempts (id,order_id,provider,txn_ref,amount,status,payment_url,created_at,expires_at,updated_at,transaction_no) VALUES ('test-attempt',?,'VNPAY','unique-ref',10000,'PENDING','https://example.test',1,2,1,'123')", [orderId]);
    await assert.rejects(connection.execute("INSERT INTO payment_attempts (id,order_id,provider,txn_ref,amount,status,payment_url,created_at,expires_at,updated_at) VALUES ('test-attempt-2',?,'VNPAY','different-ref',10000,'PENDING','https://example.test',1,2,1)", [orderId]));
    await assert.rejects(runSql(connection, down), /forme_down_migration_requires_no_vnpay_orders/);
    await connection.execute("DELETE FROM payment_attempts WHERE order_id=?", [orderId]);
    await connection.execute("UPDATE order_lifecycle SET updated_source='USER', updated_by=? WHERE order_id=?", [userId,orderId]);
    await connection.execute("UPDATE orders SET payment_method='CASH' WHERE id=?", [orderId]);
  } finally {
    await connection.execute("DELETE FROM payment_attempts WHERE order_id=?", [orderId]);
    await connection.execute("DELETE FROM order_lifecycle WHERE order_id=?", [orderId]);
    await connection.execute("DELETE FROM orders WHERE id=?", [orderId]);
    await connection.execute("DELETE FROM users WHERE id=?", [userId]);
    connection.release();
  }
});

test("MySQL identifiers and idempotency keys are case-sensitive while email is not", async () => {
  const connection = await database.getPool().getConnection();
  await connection.beginTransaction();
  try {
    const user = ["Case-User", "Test User", "Case.Email@example.test", "hash", "CUSTOMER", "1"];
    await connection.execute(
      "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      user,
    );
    await connection.execute(
      "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ["case-user", "Other User", "other@example.test", "hash", "CUSTOMER", "1"],
    );
    await assert.rejects(
      connection.execute(
        "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        ["email-duplicate", "Email Duplicate", "case.email@example.test", "hash", "CUSTOMER", "1"],
      ),
      error => error.code === "ER_DUP_ENTRY",
    );

    const order = (id, idempotencyKey) => [
      id, "Case-User", idempotencyKey, "a".repeat(64), "Test User", "0900000000", "Test address",
      "CASH", "PENDING", "100", "0", "100", "1",
    ];
    const sql = `INSERT INTO orders
      (id, user_id, idempotency_key, request_hash, full_name, phone, address, payment_method,
       payment_status, subtotal, shipping, total, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await connection.execute(sql, order("Case-Order", "Request-Key"));
    await connection.execute(sql, order("case-order", "request-key"));
  } finally {
    await connection.rollback();
    connection.release();
  }
});

test("migration 006 safely drops legacy 005 VNPay operations tables and constraints", async () => {
  const pool = database.getPool();
  await database.runMigrations(pool);
  const connection = await pool.getConnection();
  const up006 = await readFile(new URL("../../database/migrations/006_drop_vnpay_operations.up.sql", import.meta.url), "utf8");
  const userId = "vnpay-006-test-user", orderId = "vnpay-006-test-order", attemptId = "vnpay-006-test-attempt";
  try {
    await connection.query("ALTER TABLE payment_attempts ADD COLUMN review_resolution_kind VARCHAR(32) NULL");
    await connection.query("ALTER TABLE payment_attempts MODIFY review_resolved_by VARCHAR(191) NULL");
    await connection.query(
      "ALTER TABLE payment_attempts ADD CONSTRAINT payment_review_resolution_check CHECK ((review_resolved_at IS NULL AND review_resolved_by IS NULL AND review_resolution_ref IS NULL AND review_resolution_kind IS NULL) OR (review_resolved_at IS NOT NULL AND review_resolved_by IS NOT NULL AND review_resolution_ref IS NOT NULL AND review_resolution_kind IS NOT NULL AND review_resolution_kind IN ('NO_CHARGE_CONFIRMED','SANDBOX_REFUND_RECORDED','LEGACY_MANUAL_REVIEW')))",
    );
    await connection.query(`CREATE TABLE payment_reconcile_runs (
      id VARCHAR(191) PRIMARY KEY, trigger_source VARCHAR(16) NOT NULL, started_at BIGINT UNSIGNED NOT NULL,
      finished_at BIGINT UNSIGNED NULL, status VARCHAR(16) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await connection.query(`CREATE TABLE payment_review_resolution_events (
      id VARCHAR(191) PRIMARY KEY, attempt_id VARCHAR(191) NOT NULL, resolution_kind VARCHAR(32) NOT NULL,
      resolution_ref VARCHAR(100) NOT NULL, resolved_by VARCHAR(191) NOT NULL, resolved_at BIGINT UNSIGNED NOT NULL,
      CONSTRAINT payment_review_event_attempt_fk FOREIGN KEY (attempt_id) REFERENCES payment_attempts(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await connection.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES (?, 'Legacy User', 'vnpay-006-test@gmail.com', 'fixture', 'CUSTOMER', 0)", [userId]);
    await connection.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES (?,?,?,?,'Legacy User','0900000000','test address','VNPAY','REVIEW_REQUIRED',10000,0,10000,0)", [orderId, userId, orderId, "0".repeat(64)]);
    await connection.execute("INSERT INTO payment_attempts (id,order_id,provider,txn_ref,amount,status,payment_url,created_at,expires_at,updated_at,review_resolved_at,review_resolved_by,review_resolution_ref,review_resolution_kind) VALUES (?,?,'VNPAY','vnpay006ref',10000,'REVIEW_REQUIRED','/payment/vnpay/demo?txnRef=vnpay006ref',1,2,1,1,'admin-1','REF-1','NO_CHARGE_CONFIRMED')", [attemptId, orderId]);
    await connection.execute("INSERT INTO payment_review_resolution_events (id,attempt_id,resolution_kind,resolution_ref,resolved_by,resolved_at) VALUES ('vnpay-006-evt',?,'NO_CHARGE_CONFIRMED','REF-1','admin-1',1)", [attemptId]);

    await runSql(connection, up006);
    await runSql(connection, up006);

    const [legacyTables] = await connection.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('payment_reconcile_runs','payment_review_resolution_events')",
    );
    assert.equal(legacyTables.length, 0);
    const [legacyCols] = await connection.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payment_attempts' AND column_name = 'review_resolution_kind'",
    );
    assert.equal(legacyCols.length, 0);
    const [legacyChecks] = await connection.query(
      "SELECT constraint_name FROM information_schema.table_constraints WHERE constraint_schema = DATABASE() AND table_name = 'payment_attempts' AND constraint_name = 'payment_review_resolution_check'",
    );
    assert.equal(legacyChecks.length, 0);
    const [resolvedByCol] = await connection.query(
      "SELECT character_maximum_length AS maxLen FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'payment_attempts' AND column_name = 'review_resolved_by'",
    );
    assert.equal(Number(resolvedByCol[0].maxLen), 64);
  } finally {
    await runSql(connection, up006).catch(() => {});
    await connection.execute("DELETE FROM payment_attempts WHERE order_id = ?", [orderId]);
    await connection.execute("DELETE FROM orders WHERE id = ?", [orderId]);
    await connection.execute("DELETE FROM users WHERE id = ?", [userId]);
    connection.release();
  }
});

test("MySQL down migration is restricted to an explicit test database", async () => {
  const pool = database.getPool();
  await database.runMigrations(pool);
  const downMigrations = await Promise.all(["008_order_email_outbox", "007_password_reset", "006_drop_vnpay_operations", "004_vnpay_payments", "003_sale_events", "002_inventory_order", "001_initial"].map(async name => ({
    name,
    sql: await readFile(new URL(`../../database/migrations/${name}.down.sql`, import.meta.url), "utf8"),
  })));
  const developmentPool = createPool({ uri: developmentDatabaseUrl });
  const developmentConnection = await developmentPool.getConnection();
  try {
    await developmentConnection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = DATABASE()");
    for (const migration of downMigrations) {
      const guardSql = migration.sql.split(";").map(part => part.trim()).filter(Boolean).slice(0, 4).join(";");
      await assert.rejects(runSql(developmentConnection, guardSql), /forme_down_migration_requires_test_database/i, migration.name);
    }
  } finally {
    developmentConnection.release();
    await developmentPool.end();
  }

  const connection = await pool.getConnection();

  try {
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = 'forme_production'");
    for (const migration of downMigrations) {
      const guardSql = migration.sql.split(";").map(part => part.trim()).filter(Boolean).slice(0, 4).join(";");
      await assert.rejects(runSql(connection, guardSql), /forme_down_migration_requires_test_database/i, migration.name);
    }
    await connection.query("SET @FORME_TEST_DATABASE = DATABASE()");
    for (const migration of downMigrations) await runSql(connection, migration.sql);
    const [tables] = await connection.query(
      "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE()",
    );
    assert.equal(tables[0].count, "0");
  } finally {
    connection.release();
    await database.runMigrations(pool);
  }
});
