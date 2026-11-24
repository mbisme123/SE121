import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createPool } from "mysql2/promise";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) throw new Error("TEST_DATABASE_URL must target an isolated _test database");
const pool = createPool({ uri: url, supportBigNumbers: true, bigNumberStrings: true });
const suffix = randomBytes(6).toString("hex");
const items = `task4_${suffix}_inventory`;
const colors = `task4_${suffix}_colors`;

async function migration(connection, direction) {
  const sql = await readFile(new URL(`../../database/migrations/002_inventory_order.${direction}.sql`, import.meta.url), "utf8");
  assert.match(sql, /ALTER TABLE inventory ADD COLUMN sort_order|ALTER TABLE inventory DROP COLUMN sort_order/);
  assert.match(sql, /ALTER TABLE inventory_colors (?:ADD|DROP) COLUMN position/);
  assert.match(sql, /table_name = 'inventory'/);
  assert.match(sql, /table_name = 'inventory_colors'/);
  const substituted = sql.replace(/\binventory_colors\b/g, colors).replace(/\binventory\b/g, items);
  assert.doesNotMatch(substituted, /\binventory(?:_colors)?\b/);
  for (const statement of substituted.split(";").map(part => part.trim()).filter(Boolean)) await connection.query(statement);
}

test("ordering migration backfills legacy rows and resumes nullable color positions", async () => {
  const connection = await pool.getConnection();
  try {
    await connection.query(`CREATE TABLE ${items} (id VARCHAR(191) PRIMARY KEY) ENGINE=InnoDB`);
    await connection.query(`CREATE TABLE ${colors} (id VARCHAR(191) PRIMARY KEY, inventory_id VARCHAR(191) NOT NULL) ENGINE=InnoDB`);
    await connection.query(`INSERT INTO ${items} (id) VALUES ('z-old'),('a-new')`);
    await connection.query(`INSERT INTO ${colors} (id,inventory_id) VALUES ('z-color','z-old'),('a-color','z-old'),('m-color','z-old'),('other-color','a-new')`);
    await migration(connection, "up");
    const [backfilledItems] = await connection.query(`SELECT id,sort_order FROM ${items} ORDER BY sort_order`);
    assert.deepEqual(backfilledItems, [{id:"a-new",sort_order:"1"},{id:"z-old",sort_order:"2"}]);
    const [backfilledColors] = await connection.query(`SELECT id,position FROM ${colors} ORDER BY inventory_id,position`);
    assert.deepEqual(backfilledColors,[{id:"other-color",position:0},{id:"a-color",position:0},{id:"m-color",position:1},{id:"z-color",position:2}]);
    await migration(connection, "up");
    const [unchanged] = await connection.query(`SELECT id,sort_order FROM ${items} ORDER BY sort_order`);
    assert.deepEqual(unchanged, backfilledItems);

    await assert.rejects(migration(connection,"down"),/forme_down_migration_requires_test_database/);
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = DATABASE()");
    await migration(connection,"down");
    await migration(connection,"down");
    await connection.query(`ALTER TABLE ${colors} ADD COLUMN position INT UNSIGNED NULL`);
    await connection.query(`UPDATE ${colors} SET position=7 WHERE id='m-color'`);
    await migration(connection,"up");
    const [resumed] = await connection.query(`SELECT id,position FROM ${colors} ORDER BY id`);
    assert.deepEqual(resumed,[{id:"a-color",position:0},{id:"m-color",position:7},{id:"other-color",position:0},{id:"z-color",position:2}]);
    const [columns] = await connection.execute("SELECT IS_NULLABLE AS nullable FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = 'position'",[colors]);
    assert.equal(columns[0].nullable,"NO");
    await assert.rejects(connection.query(`UPDATE ${colors} SET position=NULL WHERE id='a-color'`));
    await migration(connection,"up");
    const [stable] = await connection.query(`SELECT id,position FROM ${colors} ORDER BY id`);
    assert.deepEqual(stable,resumed);
    await migration(connection,"down");
    await migration(connection,"down");
  } finally {
    try {
      await connection.query(`DROP TABLE IF EXISTS ${colors}`);
      await connection.query(`DROP TABLE IF EXISTS ${items}`);
    } finally {
      connection.release();
      await pool.end();
    }
  }
});

test("sale event migration is repeatable, preserves commerce data, and guards down", async () => {
  const eventPool = createPool({ uri: url, supportBigNumbers: true, bigNumberStrings: true });
  const connection = await eventPool.getConnection();
  const run = async direction => {
    const sql = await readFile(new URL(`../../database/migrations/003_sale_events.${direction}.sql`, import.meta.url), "utf8");
    for (const statement of sql.split(";").map(part => part.trim()).filter(Boolean)) await connection.query(statement);
  };
  const count = async table => Number((await connection.query(`SELECT COUNT(*) AS total FROM ${table}`))[0][0].total);
  try {
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = DATABASE()");
    await run("down");
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = NULL, @FORME_TEST_DATABASE = NULL");
    const before = { inventory: await count("inventory"), orders: await count("orders") };
    await run("up");
    await run("up");

    const [tables] = await connection.execute(`SELECT table_name AS tableName FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name IN ('sale_events','sale_event_products') ORDER BY table_name`);
    assert.deepEqual(tables.map(row => row.tableName), ["sale_event_products", "sale_events"]);
    const [checks] = await connection.execute(`SELECT constraint_name FROM information_schema.table_constraints
      WHERE table_schema = DATABASE() AND table_name IN ('sale_events','sale_event_products') AND constraint_type = 'CHECK'`);
    assert.equal(checks.length, 3);
    const [timeColumns] = await connection.execute(`SELECT column_name AS columnName, column_type AS columnType
      FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'sale_events'
      AND column_name IN ('starts_at','ends_at') ORDER BY column_name`);
    assert.deepEqual(timeColumns, [
      { columnName: "ends_at", columnType: "bigint" },
      { columnName: "starts_at", columnType: "bigint" },
    ]);
    const [foreignKeys] = await connection.execute(`SELECT table_name AS tableName, referenced_table_name AS referencedTableName, delete_rule AS deleteRule
      FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE()
      AND table_name = 'sale_event_products' ORDER BY referenced_table_name`);
    assert.deepEqual(foreignKeys, [
      { tableName: "sale_event_products", referencedTableName: "inventory", deleteRule: "CASCADE" },
      { tableName: "sale_event_products", referencedTableName: "sale_events", deleteRule: "CASCADE" },
    ]);
    const [indexes] = await connection.execute(`SELECT table_name AS tableName, index_name AS indexName FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND index_name IN ('sale_events_created','sale_events_schedule','sale_event_products_product')
      GROUP BY table_name,index_name ORDER BY index_name`);
    assert.deepEqual(indexes.map(row => row.indexName), ["sale_event_products_product", "sale_events_created", "sale_events_schedule"]);
    assert.deepEqual({ inventory: await count("inventory"), orders: await count("orders") }, before);

    await assert.rejects(run("down"), /forme_down_migration_requires_test_database/);
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = 'wrong_test'");
    await assert.rejects(run("down"), /forme_down_migration_requires_test_database/);
    await connection.query("SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = DATABASE()");
    await run("down");
    await run("down");
    assert.deepEqual({ inventory: await count("inventory"), orders: await count("orders") }, before);
  } finally {
    try {
      await run("up");
    } finally {
      connection.release();
      await eventPool.end();
    }
  }
});

test('VNPay operations migration preserves legacy audit and enforces safe run records', async () => {
  const testPool=createPool({uri:url,supportBigNumbers:true,bigNumberStrings:true});
  const db=await testPool.getConnection();
  const sql=async direction=>await readFile(new URL(`../../database/migrations/005_vnpay_operations.${direction}.sql`,import.meta.url),'utf8');
  const run=async direction=>{for(const statement of (await sql(direction)).split(';').map(x=>x.trim()).filter(Boolean)) await db.query(statement);};
  const user='ops-migration-test-user', order='ops-migration-test-order';
  try {
    await db.query('SET @FORME_ALLOW_TEST_DOWN = 1, @FORME_TEST_DATABASE = DATABASE()');
    await run('down');
    await db.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES (?, 'Test User','ops-migration-test@gmail.com','test','CUSTOMER',0)",[user]);
    await db.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES (?,?,?,?,'Test User','0900000000','test address','VNPAY','REVIEW_REQUIRED',5000,0,5000,0)",[order,user,order,'0'.repeat(64)]);
    await db.execute("INSERT INTO payment_attempts (id,order_id,provider,txn_ref,amount,status,payment_url,created_at,expires_at,updated_at,review_resolved_at,review_resolved_by,review_resolution_ref) VALUES ('ops-legacy',?,'VNPAY','opslegacy',5000,'REVIEW_REQUIRED','https://example.test',1,2,3,4,'operator1','case1')",[order]);
    await run('up'); await run('up');
    const [legacy]=await db.execute("SELECT review_resolution_kind AS kind,review_resolved_by AS actor,review_resolution_ref AS reference FROM payment_attempts WHERE id='ops-legacy'");
    assert.deepEqual(legacy[0],{kind:'LEGACY_MANUAL_REVIEW',actor:'operator1',reference:'case1'});
    await assert.rejects(db.execute("UPDATE payment_attempts SET review_resolution_kind=NULL WHERE id='ops-legacy'"));
    await assert.rejects(db.execute("INSERT INTO payment_reconcile_runs (id,trigger_source,started_at,status) VALUES ('invalid','INVALID',1,'RUNNING')"));
    await assert.rejects(db.execute("INSERT INTO payment_reconcile_runs (id,trigger_source,started_at,status) VALUES ('invalid','CLI',1,'BAD')"));
    await assert.rejects(db.execute("INSERT INTO payment_reconcile_runs (id,trigger_source,started_at,finished_at,status) VALUES ('invalid','CLI',1,2,'FAILED')"));
    await assert.rejects(db.execute("INSERT INTO payment_reconcile_runs (id,trigger_source,started_at,status,paid_count) VALUES ('invalid','CLI',1,'RUNNING',-1)"));
    await db.query("SET @FORME_TEST_DATABASE = 'wrong_test'");
    await assert.rejects(run('down'),/forme_down_migration_requires_test_database/);
    await db.query('SET @FORME_TEST_DATABASE = DATABASE()');
    await run('down');
    const [columns]=await db.execute("SELECT column_name FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='payment_attempts' AND column_name='review_resolution_kind'");
    assert.equal(columns.length,0);
  } finally {
    try { await db.execute("DELETE FROM payment_attempts WHERE id='ops-legacy'"); await db.execute('DELETE FROM orders WHERE id=?',[order]); await db.execute('DELETE FROM users WHERE id=?',[user]); await run('up'); }
    finally { db.release(); await testPool.end(); }
  }
});
