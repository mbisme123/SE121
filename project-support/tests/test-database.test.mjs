import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, test } from "node:test";
import { createPool } from "mysql2/promise";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required for destructive MySQL fixture tests");

const { requireTestDatabaseUrl, resetTestDatabase, testAccounts } = await import("../../scripts/prepare-test-db.mjs");
const { verifyPassword } = await import("../../lib/auth.ts");
const pool = createPool({ uri: requireTestDatabaseUrl(), supportBigNumbers: true, bigNumberStrings: true });

after(() => pool.end());

test("test database URL is explicit, isolated, and limited to safe suffixes", () => {
  assert.throws(() => requireTestDatabaseUrl({}), /TEST_DATABASE_URL is required/);
  assert.throws(
    () => requireTestDatabaseUrl({ TEST_DATABASE_URL: "mysql://user:pass@localhost/forme" }),
    /must end in _test or _dev/,
  );
  assert.throws(
    () => requireTestDatabaseUrl({
      DATABASE_URL: "mysql://user:pass@localhost/forme_test",
      TEST_DATABASE_URL: "mysql://user:pass@localhost/forme_test",
    }),
    /must target a database separate from DATABASE_URL/,
  );
  assert.throws(
    () => requireTestDatabaseUrl({
      DATABASE_URL: "mysql://user:pass@localhost/forme_dev",
      TEST_DATABASE_URL: "mysql://user:pass@localhost:3306/forme_dev",
    }),
    /must target a database separate from DATABASE_URL/,
  );
});

test("reset script refuses to fall back to DATABASE_URL", () => {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/reset-test-db.mjs"], {
    cwd: new URL("../../", import.meta.url),
    env: { ...process.env, TEST_DATABASE_URL: "", DATABASE_URL: testDatabaseUrl },
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /TEST_DATABASE_URL is required/);
});

test("MySQL fixtures are deterministic and preserve reference totals", async () => {
  await resetTestDatabase();

  const count = async table => {
    const [rows] = await pool.query(`SELECT COUNT(*) AS n FROM ${table}`);
    return Number(rows[0].n);
  };
  assert.equal(await count("users"), 4);
  assert.equal(await count("inventory"), 7);
  assert.equal(await count("orders"), 24);
  assert.equal(await count("sessions"), 0);
  assert.equal(await count("login_attempts"), 0);

  for (const account of testAccounts) {
    const [rows] = await pool.execute("SELECT role, password_hash FROM users WHERE email = ?", [account.email]);
    assert.equal(rows[0].role, account.role);
    assert.ok(await verifyPassword("12345678", rows[0].password_hash));
  }

  const [stockRows] = await pool.execute(
    "SELECT quantity FROM inventory_color_sizes WHERE color_id = ? AND size = ?",
    ["test-product-01-color-1", "S"],
  );
  assert.equal(stockRows[0].quantity, 10);
  const [emptyStockRows] = await pool.execute("SELECT quantity FROM inventory WHERE id = ?", ["test-product-03"]);
  assert.equal(emptyStockRows[0].quantity, 0);
  const [alerts] = await pool.query("SELECT COUNT(*) AS total FROM inventory_color_sizes WHERE quantity <= warning_quantity");
  assert.equal(Number(alerts[0].total), 29);

  const [history] = await pool.query("SELECT user_id AS userId, COUNT(*) AS total FROM orders GROUP BY user_id");
  assert.deepEqual(Object.fromEntries(history.map(row => [row.userId, Number(row.total)])), {
    [testAccounts[1].id]: 21,
    [testAccounts[2].id]: 3,
  });
  const range = [
      Date.parse("2026-10-14T00:00:00+07:00"),
      Date.parse("2026-10-14T23:59:59.999+07:00"),
  ];
  const [dailyOrders] = await pool.execute(`
    SELECT COUNT(*) AS orderCount, SUM(shipping) AS shipping, SUM(total) AS orderTotal
    FROM orders WHERE created_at BETWEEN ? AND ?`, range);
  const [dailyItems] = await pool.execute(`
    SELECT SUM(i.quantity) AS unitsSold, SUM(i.quantity * i.unit_price) AS revenue,
      SUM(i.quantity * ((i.unit_price * 3 + 2) DIV 5)) AS estimatedCost
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.created_at BETWEEN ? AND ?`, range);
  const report = {
    orderCount: Number(dailyOrders[0].orderCount),
    unitsSold: Number(dailyItems[0].unitsSold),
    revenue: Number(dailyItems[0].revenue),
    shipping: Number(dailyOrders[0].shipping),
    orderTotal: Number(dailyOrders[0].orderTotal),
    estimatedCost: Number(dailyItems[0].estimatedCost),
  };
  assert.deepEqual({ ...report, estimatedProfit: report.revenue - report.estimatedCost }, {
    orderCount: 2, unitsSold: 3, revenue: 550000, shipping: 60000,
    orderTotal: 610000, estimatedCost: 330000, estimatedProfit: 220000,
  });
  const [soldProducts] = await pool.query("SELECT COUNT(DISTINCT product_id) AS total FROM order_items");
  assert.equal(Number(soldProducts[0].total), 23);

  await pool.execute(
    "UPDATE inventory_color_sizes SET quantity = 0 WHERE color_id = ? AND size = ?",
    ["test-product-01-color-1", "S"],
  );
  await resetTestDatabase();
  const [restored] = await pool.execute(
    "SELECT quantity FROM inventory_color_sizes WHERE color_id = ? AND size = ?",
    ["test-product-01-color-1", "S"],
  );
  assert.equal(restored[0].quantity, 10);
  assert.equal(await count("orders"), 24);
});

test("fixture failure rolls back clearing the previous baseline", async () => {
  await pool.query("DROP TABLE IF EXISTS fixture_reset_guard");
  await pool.query(`CREATE TABLE fixture_reset_guard (
    user_id VARCHAR(191) PRIMARY KEY,
    CONSTRAINT fixture_reset_guard_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
  await pool.execute("INSERT INTO fixture_reset_guard (user_id) VALUES (?)", [testAccounts[1].id]);
  const [beforeOrders] = await pool.query("SELECT COUNT(*) AS n FROM orders");
  const [beforeUsers] = await pool.query("SELECT COUNT(*) AS n FROM users");
  try {
    await assert.rejects(resetTestDatabase(), error => error.code === "ER_ROW_IS_REFERENCED_2");
    const [afterOrders] = await pool.query("SELECT COUNT(*) AS n FROM orders");
    const [afterUsers] = await pool.query("SELECT COUNT(*) AS n FROM users");
    assert.equal(Number(afterOrders[0].n), Number(beforeOrders[0].n));
    assert.equal(Number(afterUsers[0].n), Number(beforeUsers[0].n));
  } finally {
    await pool.query("DROP TABLE IF EXISTS fixture_reset_guard");
  }
});
