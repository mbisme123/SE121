import assert from "node:assert/strict";
import { readFile, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createPool } from "mysql2/promise";
import { resetTestDatabase } from "../../scripts/prepare-test-db.mjs";
import { assertSafeRestoreTarget, backupDatabase, restoreDatabase } from "../../scripts/database-backup-lib.mjs";

test("restore safety accepts only explicit test or development databases", () => {
  assert.equal(assertSafeRestoreTarget("mysql://user:secret@127.0.0.1:3306/forme_test"), "forme_test");
  assert.equal(assertSafeRestoreTarget("mysql://user:secret@127.0.0.1:3306/forme_dev"), "forme_dev");
  assert.throws(() => assertSafeRestoreTarget("mysql://user:secret@127.0.0.1:3306/forme"), /_test or _dev/);
  assert.throws(() => assertSafeRestoreTarget("mysql://user:secret@127.0.0.1:3306/"), /database name/);
});

test("logical backup restores schema and data without persisting credentials", async () => {
  const url = await resetTestDatabase();
  const directory = await mkdtemp(join(tmpdir(), "forme-backup-"));
  const backupPath = join(directory, "forme-test-backup.json");
  const password = new URL(url).password;

  try {
    const backup = await backupDatabase({ url, outputPath: backupPath, now: new Date("2026-11-22T12:00:00.000Z") });
    assert.equal(backup.database, "forme_test");
    assert.equal(backup.tableCount, 16);
    assert.ok(backup.rowCount > 0);
    assert.equal((await readFile(backupPath, "utf8")).includes(password), false);

    const mutationPool = createPool({ uri: url, supportBigNumbers: true, bigNumberStrings: true });
    await mutationPool.query("INSERT INTO login_attempts (email_hash, failures, window_started_at, blocked_until) VALUES (?, 1, 1, 0)", ["f".repeat(64)]);
    await mutationPool.end();

    const restored = await restoreDatabase({ url, inputPath: backupPath });
    assert.equal(restored.database, "forme_test");
    assert.equal(restored.tableCount, 16);

    const verificationPool = createPool({ uri: url, supportBigNumbers: true, bigNumberStrings: true });
    const [[marker]] = await verificationPool.query("SELECT COUNT(*) AS count FROM login_attempts WHERE email_hash = ?", ["f".repeat(64)]);
    const [[fixtures]] = await verificationPool.query("SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM inventory) AS products, (SELECT COUNT(*) FROM orders) AS orders");
    await verificationPool.end();
    assert.equal(Number(marker.count), 0);
    assert.deepEqual({ users: Number(fixtures.users), products: Number(fixtures.products), orders: Number(fixtures.orders) }, { users: 4, products: 7, orders: 24 });
  } finally {
    await rm(directory, { recursive: true, force: true });
    await resetTestDatabase();
  }
});
