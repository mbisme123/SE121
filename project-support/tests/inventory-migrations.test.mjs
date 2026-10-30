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
