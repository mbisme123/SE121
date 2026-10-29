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
    "SELECT table_name AS tableName, table_collation AS tableCollation FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name",
  );
  assert.deepEqual(tables.map(({ tableName }) => tableName), [
    "admin_profiles",
    "inventory",
    "inventory_color_sizes",
    "inventory_colors",
    "login_attempts",
    "order_items",
    "order_lifecycle",
    "orders",
    "sessions",
    "users",
  ]);
  assert.ok(tables.every(({ tableCollation }) => tableCollation.startsWith("utf8mb4_")));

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
    { tableName: "order_items", columnName: "order_id", referencedTableName: "orders", deleteRule: "RESTRICT" },
    { tableName: "order_lifecycle", columnName: "order_id", referencedTableName: "orders", deleteRule: "CASCADE" },
    { tableName: "order_lifecycle", columnName: "updated_by", referencedTableName: "users", deleteRule: "RESTRICT" },
    { tableName: "orders", columnName: "user_id", referencedTableName: "users", deleteRule: "RESTRICT" },
    { tableName: "sessions", columnName: "user_id", referencedTableName: "users", deleteRule: "CASCADE" },
  ]);

  const [indexes] = await pool.query(`
    SELECT table_name AS tableName, index_name AS indexName
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND index_name IN ('sessions_user_id', 'inventory_colors_item', 'order_items_order', 'orders_customer_history', 'orders_history')
    GROUP BY table_name, index_name
    ORDER BY table_name, index_name`);
  assert.deepEqual(indexes, [
    { tableName: "inventory_colors", indexName: "inventory_colors_item" },
    { tableName: "order_items", indexName: "order_items_order" },
    { tableName: "orders", indexName: "orders_customer_history" },
    { tableName: "orders", indexName: "orders_history" },
    { tableName: "sessions", indexName: "sessions_user_id" },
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
    assert.equal(tables[0].count, "0");
  } finally {
    connection.release();
    await database.runMigrations(pool);
  }
});
