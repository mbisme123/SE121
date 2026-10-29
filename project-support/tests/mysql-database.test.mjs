import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFile } from "node:fs/promises";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL
  ?? "mysql://forme:forme_dev@127.0.0.1:3306/forme_test";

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
    "SELECT table_name, table_collation FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name",
  );
  assert.deepEqual(tables.map(({ table_name }) => table_name), [
    "admin_profiles",
    "inventory",
    "inventory_colors",
    "inventory_color_sizes",
    "login_attempts",
    "order_items",
    "order_lifecycle",
    "orders",
    "sessions",
    "users",
  ]);
  assert.ok(tables.every(({ table_collation }) => table_collation.startsWith("utf8mb4_")));

  const [foreignKeys] = await pool.query(`
    SELECT kcu.table_name, kcu.column_name, kcu.referenced_table_name, rc.delete_rule
    FROM information_schema.referential_constraints rc
    JOIN information_schema.key_column_usage kcu
      ON kcu.constraint_schema = rc.constraint_schema
      AND kcu.table_name = rc.table_name
      AND kcu.constraint_name = rc.constraint_name
    WHERE rc.constraint_schema = DATABASE()
    ORDER BY kcu.table_name, kcu.column_name`);
  assert.deepEqual(foreignKeys, [
    { table_name: "admin_profiles", column_name: "user_id", referenced_table_name: "users", delete_rule: "CASCADE" },
    { table_name: "inventory_colors", column_name: "inventory_id", referenced_table_name: "inventory", delete_rule: "CASCADE" },
    { table_name: "inventory_color_sizes", column_name: "color_id", referenced_table_name: "inventory_colors", delete_rule: "CASCADE" },
    { table_name: "order_items", column_name: "order_id", referenced_table_name: "orders", delete_rule: "RESTRICT" },
    { table_name: "order_lifecycle", column_name: "order_id", referenced_table_name: "orders", delete_rule: "CASCADE" },
    { table_name: "order_lifecycle", column_name: "updated_by", referenced_table_name: "users", delete_rule: "RESTRICT" },
    { table_name: "orders", column_name: "user_id", referenced_table_name: "users", delete_rule: "RESTRICT" },
    { table_name: "sessions", column_name: "user_id", referenced_table_name: "users", delete_rule: "CASCADE" },
  ]);

  const [indexes] = await pool.query(`
    SELECT table_name, index_name
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND index_name IN ('sessions_user_id', 'inventory_colors_item', 'order_items_order', 'orders_customer_history', 'orders_history')
    GROUP BY table_name, index_name
    ORDER BY table_name, index_name`);
  assert.deepEqual(indexes, [
    { table_name: "inventory_colors", index_name: "inventory_colors_item" },
    { table_name: "order_items", index_name: "order_items_order" },
    { table_name: "orders", index_name: "orders_customer_history" },
    { table_name: "orders", index_name: "orders_history" },
    { table_name: "sessions", index_name: "sessions_user_id" },
  ]);

  const [bigint] = await pool.query("SELECT CAST(9007199254740993 AS UNSIGNED) AS value");
  assert.equal(bigint[0].value, "9007199254740993");
});

test("MySQL down migration is restricted to an explicit test database", async () => {
  const pool = database.getPool();
  await database.runMigrations(pool);
  const downSql = await readFile(new URL("../../database/migrations/001_initial.down.sql", import.meta.url), "utf8");
  const connection = await pool.getConnection();

  try {
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = 'forme_production'");
    await assert.rejects(runSql(connection, downSql), /forme_down_migration_requires_test_database/i);
    await connection.query("SET @FORME_TEST_DATABASE = DATABASE()");
    await runSql(connection, downSql);
    const [tables] = await connection.query(
      "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE()",
    );
    assert.equal(tables[0].count, 0);
  } finally {
    connection.release();
    await database.runMigrations(pool);
  }
});
