import test, { after } from "node:test";
import assert from "node:assert/strict";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { getPool } = await import("../../lib/database.ts");
const pool = getPool();
after(() => pool.end());
await pool.execute("DELETE FROM inventory WHERE search_text LIKE '%taskfourapi%'");
await pool.execute("DELETE FROM users WHERE email IN ('admin.kho@gmail.com','customer.kho@gmail.com')");
const { addInventory, listInventory, updateInventory, deleteInventory, inventoryImage } = await import("../../lib/inventory-api.ts");
const { createManagedUser, createUser, createSession } = await import("../../lib/auth-server.ts");
const { parseInventoryInput } = await import("../../lib/inventory.ts");
const origin = "http://local.test";
const input = { name: "Áo thun Đà Nẵng", category: "Áo thun", quantity: 12, price: 249000, fabric: "100% cotton taskfourapi", care: "Giặt dưới 30°C" };
const admin = await createManagedUser({ fullName: "Admin Kho", email: "admin.kho@gmail.com", passwordHash: "fixture", role: "ADMIN", birthDate: "1990-01-01", phone: "0901234567", address: "12 Nguyễn Huệ" });
const customer = await createUser({ fullName: "Khách Hàng", email: "customer.kho@gmail.com", passwordHash: "fixture" });
const adminCookie = `forme_session=${await createSession(admin.id)}`;
const customerCookie = `forme_session=${await createSession(customer.id)}`;
function request(method, path = "", body, cookie = adminCookie, requestOrigin = origin) {
  return new Request(`${origin}/api/admin/inventory${path}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: requestOrigin, Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const context = (id) => ({ params: Promise.resolve({ id }) });

function uploadRequest(method, data, files = [], path = "", cookie = adminCookie) {
  const form = new FormData();
  form.append("data", JSON.stringify(data));
  files.forEach((file, index) => { if (file) form.append(`image-${index}`, file); });
  return new Request(`${origin}/api/admin/inventory${path}`, { method, headers: { Origin: origin, Cookie: cookie }, body: form });
}

test("inventory validates category, integer quantity and whole-dong price", () => {
  assert.deepEqual(parseInventoryInput(input), input);
  for (const change of [{ quantity: -1 }, { quantity: 1.5 }, { quantity: "2" }, { price: 0 }, { price: 1.5 }, { price: Infinity }, { category: "invalid" }, { name: " " }, { fabric: "" }, { care: "a".repeat(501) }])
    assert.equal(parseInventoryInput({ ...input, ...change }), null);
});

test("inventory denies guests, customers and cross-origin writes", async () => {
  for (const [cookie, expected] of [["", 401], [customerCookie, 403]]) {
    assert.equal((await listInventory(request("GET", "", undefined, cookie))).status, expected);
    assert.equal((await addInventory(request("POST", "", input, cookie))).status, expected);
    assert.equal((await updateInventory(request("PATCH", "/missing", input, cookie), context("missing"))).status, expected);
    assert.equal((await deleteInventory(request("DELETE", "/missing", undefined, cookie), context("missing"))).status, expected);
  }
  for (const [handler, method] of [[addInventory, "POST"], [updateInventory, "PATCH"], [deleteInventory, "DELETE"]])
    assert.equal((await handler(request(method, "", input, adminCookie, "https://evil.test"), context("missing"))).status, 403);
});

test("inventory stores, searches without accents, edits, paginates and deletes", async () => {
  let response = await addInventory(request("POST", "", input));
  assert.equal(response.status, 201);
  const item = (await response.json()).data.item;
  response = await listInventory(request("GET", "?q=ao%20thun%20da%20nang"));
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).data.items[0].id, item.id);
  response = await listInventory(request("GET", "?q=%27%20OR%201%3D1%20--"));
  assert.equal((await response.json()).data.total, 0);
  response = await updateInventory(request("PATCH", `/${item.id}`, { ...input, expectedVersion: item.version, name: "Quần linen", category: "Quần", quantity: 0, price: 399000 }), context(item.id));
  assert.equal(response.status, 200);
  response = await listInventory(request("GET", "?q=quan%20linen"));
  const updated = (await response.json()).data.items[0];
  assert.equal(updated.quantity, 0);
  assert.equal(updated.price, 399000);
  response = await updateInventory(request("PATCH", `/${item.id}`, { ...input, quantity: -1 }), context(item.id));
  assert.equal(response.status, 422);
  assert.equal((await addInventory(request("POST", "", { ...input, price: 0 }))).status, 422);
  assert.equal((await addInventory(request("POST", "", { ...input, care: "a".repeat(9000) }))).status, 422);
  for (let index = 0; index < 20; index++)
    assert.equal((await addInventory(request("POST", "", { ...input, name: `Áo mẫu ${index}` }))).status, 201);
  const first = (await (await listInventory(request("GET", "?q=taskfourapi"))).json()).data;
  assert.equal(first.items.length, 20);
  assert.equal(first.total, 21);
  const second = (await (await listInventory(request("GET", "?q=taskfourapi&page=2"))).json()).data;
  assert.equal(second.items.length, 1);
  assert.equal(second.items[0].id, item.id);
  assert.equal((await listInventory(request("GET", "?page=-1"))).status, 422);
  assert.equal((await deleteInventory(request("DELETE", `/${item.id}`), context(item.id))).status, 200);
  assert.equal((await deleteInventory(request("DELETE", `/${item.id}`), context(item.id))).status, 404);
  assert.equal((await updateInventory(request("PATCH", `/${item.id}`, input), context(item.id))).status, 404);
  assert.equal((await (await listInventory(request("GET", "?q=quan%20linen"))).json()).data.total, 0);
});

test("multiple color images are validated, retained, replaced and removed atomically", async () => {
  const sharp = (await import("sharp")).default;
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).png().toBuffer();
  const file = new File([png], "photo.png", { type: "image/png" });
  const colors = [{ name: "Đỏ", hex: "#ff0000", quantity: 4, warningQuantity: 5 }, { name: "Xanh", hex: "#0000ff", quantity: 8, warningQuantity: 2 }];
  let response = await addInventory(uploadRequest("POST", { ...input, quantity: undefined, colors }, [file, file]));
  assert.equal(response.status, 201);
  let item = (await response.json()).data.item;
  assert.equal(item.colors.length, 2);
  assert.equal(item.quantity, 12);
  assert.equal(item.colors[0].quantity, 4);
  assert.equal(item.colors[0].warningQuantity, 5);
  const originalId = item.colors[0].id;
  response = await inventoryImage(request("GET"), context(originalId));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).format, "webp");
  for (const [cookie, status] of [["", 401], [customerCookie, 403]])
    assert.equal((await inventoryImage(request("GET", "", undefined, cookie), context(originalId))).status, status);
  response = await listInventory(request("GET", `?q=${encodeURIComponent(input.name)}`));
  assert.ok((await response.json()).data.items.some((entry) => entry.id === item.id && entry.colors.length === 2));
  response = await updateInventory(request("PATCH", "", { ...input, quantity: 20 }), context(item.id));
  item = (await response.json()).data.item;
  assert.equal(item.colors[0].id, originalId);
  const retained = item.colors.map((color) => ({ name: color.name, hex: color.hex, imageId: color.id, quantity: color.quantity, warningQuantity: color.warningQuantity }));
  response = await updateInventory(uploadRequest("PATCH", { ...input, expectedVersion: item.version, colors: retained }, [file], `/${item.id}`), context(item.id));
  assert.equal(response.status, 200);
  item = (await response.json()).data.item;
  assert.notEqual(item.colors[0].id, originalId);
  assert.equal(item.colors[1].id, retained[1].imageId);
  assert.equal((await inventoryImage(request("GET"), context(originalId))).status, 404);
  const other = (await (await addInventory(request("POST", "", input))).json()).data.item;
  response = await updateInventory(request("PATCH", "", { ...input, expectedVersion: other.version, colors: [{ ...colors[0], imageId: item.colors[0].id }] }), context(other.id));
  assert.equal(response.status, 422);
  const invalidFile = new File(["not an image"], "fake.png", { type: "image/png" });
  for (const badFile of [invalidFile, new File([png], "fake.svg", { type: "image/svg+xml" }), new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" })])
    assert.equal((await addInventory(uploadRequest("POST", { ...input, colors: [colors[0]] }, [badFile]))).status, 422);
  assert.equal((await addInventory(uploadRequest("POST", { ...input, colors }, [file]))).status, 422);
  assert.equal((await addInventory(uploadRequest("POST", { ...input, colors: [colors[0], colors[0]] }, [file, file]))).status, 422);
  assert.equal((await addInventory(uploadRequest("POST", { ...input, colors: Array(11).fill(colors[0]) }, [file]))).status, 422);
  assert.equal((await addInventory(uploadRequest("POST", { ...input, colors }, [file, file], "", customerCookie))).status, 403);
  for (const invalid of [{ quantity: -1 }, { quantity: 1.5 }, { quantity: "2" }, { quantity: 1000001 }, { quantity: null }, { quantity: undefined }, { warningQuantity: -1 }, { warningQuantity: 1.5 }, { warningQuantity: "2" }, { warningQuantity: 1000001 }, { warningQuantity: null }, { warningQuantity: undefined }]) {
    response = await updateInventory(request("PATCH", "", { ...input, expectedVersion: item.version, colors: [{ ...retained[1], ...invalid }] }), context(item.id));
    assert.equal(response.status, 422);
    const unchanged = (await (await listInventory(request("GET", `?q=${encodeURIComponent(input.name)}`))).json()).data.items.find(entry => entry.id === item.id);
    assert.equal(unchanged.quantity, 12);
    assert.equal(unchanged.colors.length, 2);
  }
  response = await updateInventory(request("PATCH", "", { ...input, expectedVersion: item.version, colors: item.colors.map(color => ({ ...color, imageId: color.id, sizes: color.sizes.map(size => ({...size,quantity:600000})) })) }), context(item.id));
  assert.equal(response.status, 422);
  response = await updateInventory(request("PATCH", "", { ...input, expectedVersion: item.version, quantity: 999, colors: [{ ...retained[1], quantity: 0, warningQuantity: 3 }] }), context(item.id));
  assert.equal(response.status, 200);
  const remaining = (await response.json()).data.item;
  assert.equal(remaining.colors.length, 1);
  assert.equal(remaining.quantity, 0);
  assert.equal(remaining.colors[0].quantity, 0);
  assert.equal(remaining.colors[0].warningQuantity, 3);
  assert.equal((await inventoryImage(request("GET"), context(item.colors[0].id))).status, 404);
  assert.equal((await deleteInventory(request("DELETE"), context(item.id))).status, 200);
  assert.equal((await inventoryImage(request("GET"), context(item.colors[1].id))).status, 404);
});
