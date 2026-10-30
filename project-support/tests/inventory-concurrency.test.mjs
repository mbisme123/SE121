import test, { after } from "node:test";
import assert from "node:assert/strict";
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { inventoryReader, inventoryWriter, syncInventoryTotals } = await import("../../lib/inventory-repository.ts");
const { getPool, withTransaction } = await import("../../lib/database.ts");
const { InventoryChangedError } = await import("../../lib/inventory.ts");
const { createManagedUser, createSession } = await import("../../lib/auth-repository.ts");
const { updateInventory } = await import("../../lib/inventory-api.ts");
const pool = getPool();
after(() => pool.end());
await pool.execute("DELETE FROM inventory WHERE id LIKE 'taskfour-concurrency-%'");
await pool.execute("DELETE FROM users WHERE email = 'version.admin@gmail.com'");
const admin = await createManagedUser({ fullName: "Admin thử", email: "version.admin@gmail.com", passwordHash: "fixture", role: "ADMIN", birthDate: "1990-01-01", phone: "0901234567", address: "Địa chỉ thử" });
const cookie = `forme_session=${await createSession(admin.id)}`;
const input = { name: "Áo mẫu nam", gender: "Nữ", category: "Áo thun", quantity: 10, price: 249000, fabric: "Cotton", care: "Giặt nhẹ" };
function fixture(suffix) {
  const id = `taskfour-concurrency-${suffix}`;
  return inventoryWriter.create(id, { input, colors: [{ id: `${id}-black`, name: "Đen", hex: "#000000", image: new Uint8Array([1, 2, 255]), quantity: 10, warningQuantity: 2, sizes: [{ size: "M", quantity: 10, warningQuantity: 2 }] }] });
}
async function update(item, overrides = {}) {
  return updateInventory(new Request(`http://local.test/api/admin/inventory/${item.id}`, { method: "PATCH", headers: { Origin: "http://local.test", Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ ...input, expectedVersion: item.version, colors: item.colors.map(color => ({ ...color, imageId: color.id })), ...overrides }) }), { params: Promise.resolve({ id: item.id }) });
}
test("a competing stock transaction invalidates stale editor and repository revisions", async () => {
  const item = await fixture("sold");
  await withTransaction(async connection => {
    await connection.execute("UPDATE inventory_color_sizes SET quantity = quantity - 2 WHERE color_id = ?", [item.colors[0].id]);
    await syncInventoryTotals(connection, item.id);
  });
  const response = await update(item);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "INVENTORY_CHANGED");
  await assert.rejects(inventoryWriter.update(item.id, { input, expectedVersion: item.version, colors: [] }), InventoryChangedError);
  assert.equal((await inventoryReader.list("", 1)).items.find(row => row.id === item.id).quantity, 8);
  const [sizes] = await pool.execute("SELECT quantity FROM inventory_color_sizes WHERE color_id = ?", [item.colors[0].id]);
  assert.equal(sizes[0].quantity, 8);
});
test("two editors conflict; invalid or missing stock revision cannot bypass protection", async () => {
  const item = await fixture("editors");
  const first = await update(item, { name: "First editor" });
  assert.equal(first.status, 200);
  const saved = (await first.json()).data.item;
  assert.ok(saved.version > item.version);
  assert.equal((await update(item, { name: "Stale editor" })).status, 409);
  for (const expectedVersion of [undefined, null, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1])
    assert.equal((await update(saved, { expectedVersion })).status, 422);
  const metadata = await update(saved, { expectedVersion: undefined, colors: undefined, quantity: 999, price: 299000 });
  assert.equal(metadata.status, 200);
  assert.equal((await metadata.json()).data.item.quantity, 10);
});
test("failed child replacement rolls back metadata, version, colors, sizes and image bytes", async () => {
  const item = await fixture("rollback");
  await assert.rejects(inventoryWriter.update(item.id, { input: { ...input, name: "Must roll back" }, expectedVersion: item.version, colors: [
    { ...item.colors[0], image: Buffer.from([9]), sizes: [{ size: "S", quantity: 1, warningQuantity: 0 }] },
    { ...item.colors[0], image: Buffer.from([8]) },
  ] }));
  assert.deepEqual((await inventoryReader.list("", 1)).items.find(row => row.id === item.id), item);
  const [rows] = await pool.execute("SELECT image FROM inventory_colors WHERE id = ?", [item.colors[0].id]);
  assert.deepEqual(rows[0].image, Buffer.from([1, 2, 255]));
  await assert.rejects(inventoryWriter.create("taskfour-concurrency-failed", { input, colors: [{ ...item.colors[0], image: Buffer.from([3]) }] }));
  const [failed] = await pool.execute("SELECT id FROM inventory WHERE id = 'taskfour-concurrency-failed'");
  assert.equal(failed.length, 0);
});
test("gender is explicit and stale replaced image references return a conflict", async () => {
  const item = await fixture("photo");
  assert.equal(item.gender, "Nữ");
  assert.equal((await update(item, { gender: "invalid" })).status, 422);
  await inventoryWriter.update(item.id, { input, expectedVersion: item.version, colors: [{ ...item.colors[0], id: "taskfour-concurrency-replacement-photo", image: new Uint8Array([2]) }] });
  assert.equal((await update(item)).status, 409);
});
test("BIGINT versions accept MAX_SAFE_INTEGER and roll back an unsafe DTO boundary", async () => {
  const { inventoryColorReader, catalogReader } = await import("../../lib/inventory-repository.ts");
  const item = await fixture("numbers");
  try {
    await pool.execute("UPDATE inventory SET version = ? WHERE id = ?", ["9007199254740991", item.id]);
    assert.equal(await inventoryColorReader.version(item.id), Number.MAX_SAFE_INTEGER);
    assert.equal((await inventoryReader.list("", 1)).items.find(row => row.id === item.id).version, Number.MAX_SAFE_INTEGER);
    assert.equal((await catalogReader.published()).find(row => row.id === item.id).version, Number.MAX_SAFE_INTEGER);
    await pool.execute("DELETE FROM inventory_colors WHERE inventory_id = ?", [item.id]);
    await assert.rejects(inventoryWriter.update(item.id, { input: { ...input, name: "Unsafe version must roll back" }, expectedVersion: Number.MAX_SAFE_INTEGER }), /nonnegative safe integer/);
    const [rows] = await pool.execute("SELECT version, name FROM inventory WHERE id = ?", [item.id]);
    assert.equal(rows[0].version, "9007199254740991");
    assert.equal(rows[0].name, input.name);
  } finally {
    await pool.execute("DELETE FROM inventory WHERE id = ?", [item.id]);
  }
});
