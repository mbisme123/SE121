import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
if (!new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")) throw new Error("Tests require a dedicated _test database");
if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === new URL(process.env.TEST_DATABASE_URL).pathname) throw new Error("Test and development databases must differ");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { placeOrder } = await import("../../lib/order-api.ts");
const { getPool } = await import("../../lib/database.ts");
const { createUser, createManagedUser, createSession } = await import("../../lib/auth-repository.ts");
const { inventoryWriter } = await import("../../lib/inventory-repository.ts");
const { saleEventRepository } = await import("../../lib/sale-event-repository.ts");
const { parseOrderInput } = await import("../../lib/orders.ts");
const { orderHistoryReader } = await import("../../lib/order-history-repository.ts");
const { salesReportReader } = await import("../../lib/sales-report-repository.ts");
const { createSalesReportService } = await import("../../lib/sales-reports.ts");
const { renderSalesPdf, salesPdfProductRows } = await import("../../lib/sales-report-pdf.ts");
const db = getPool();
async function row(sql, ...values) { const [rows] = await db.execute(sql, values); return rows[0]; }
const prefix = "taskfive-orders-";
async function clean() {
  await db.execute("DELETE FROM sale_events WHERE id LIKE ?", [prefix + "%"]);
  await db.execute("DELETE FROM order_lifecycle WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?))", [prefix + "%"]);
  await db.execute("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?))", [prefix + "%"]);
  await db.execute("DELETE FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)", [prefix + "%"]);
  await db.execute("DELETE FROM users WHERE email LIKE ?", [prefix + "%"]);
  await db.execute("DELETE FROM inventory WHERE id LIKE ?", [prefix + "%"]);
}
await clean();
after(async () => { await clean(); await db.end(); });
const customer = await createUser({ fullName: "Khách mẫu", email: "taskfive-orders-checkout@gmail.com", passwordHash: "fixture" });
const other = await createUser({ fullName: "Khách khác", email: "taskfive-orders-other@gmail.com", passwordHash: "fixture" });
const admin = await createManagedUser({ fullName: "Admin mẫu", email: "taskfive-orders-admin@gmail.com", passwordHash: "fixture", role: "ADMIN", birthDate: "1990-01-01", phone: "0901234567", address: "Địa chỉ mẫu" });
const cookie = async id => `forme_session=${await createSession(id)}`;
const customerCookie = await cookie(customer.id);
const origin = "http://local.test";
const body = (items, overrides = {}) => ({ idempotencyKey: randomUUID(), paymentMethod: "CASH", fullName: "Khách mẫu", phone: "0901234567", address: "12 Nguyễn Huệ, TP.HCM", items, ...overrides });
const request = (data, auth = customerCookie, source = origin) => new Request(`${origin}/api/orders`, { method: "POST", headers: { Origin: source, Cookie: auth, "Content-Type": "application/json" }, body: JSON.stringify(data) });
const line = (productId, quantity = 1, color = "Đen", size = "M") => ({ productId: prefix + productId, color, size, quantity });
async function fixture(id, black = 8, white = 5, price = 249000) {
  await inventoryWriter.create(prefix + id, {
    input: { name: "Áo mẫu", category: "Áo thun", quantity: black + white, price, fabric: "Cotton", care: "Giặt nhẹ" },
    colors: [{ id: `${prefix}${id}-black`, name: "Đen", hex: "#000000", quantity: black, warningQuantity: 2, sizes: black >= 4 ? [{size:"M",quantity:black-2,warningQuantity:2},{size:"L",quantity:2,warningQuantity:1}] : [{size:"M",quantity:black,warningQuantity:2}], image: new Uint8Array([1]) }, { id: `${prefix}${id}-white`, name: "Trắng", hex: "#ffffff", quantity: white, warningQuantity: 2, sizes:[{size:"M",quantity:white,warningQuantity:2}], image: new Uint8Array([2]) }],
  });
}
async function activeSale(id, discountPercent, overrides = {}) {
  const now = Date.now();
  const eventId = `${prefix}event-${id}`;
  await saleEventRepository.create(eventId, {
    title: `Ưu đãi ${id}`, description: null, startsAt: now - 60_000, endsAt: now + 60_000, enabled: true,
    products: [{ productId: `${prefix}${id}`, discountPercent }], ...overrides,
  }, new Uint8Array([1]), now, now);
  return eventId;
}
const stock = async id => (await row("SELECT quantity FROM inventory_colors WHERE id=?", prefix + id)).quantity;
const total = async id => (await row("SELECT quantity FROM inventory WHERE id=?", prefix + id)).quantity;
const orders = async () => Number((await row("SELECT count(*) AS n FROM orders WHERE user_id IN (?, ?)", customer.id, other.id)).n);

test("checkout requires customer session and same-origin, validates untrusted inputs", async () => {
  await fixture("validate");
  const valid = body([line("validate")]);
  for (const [auth, source, status] of [["", origin, 401], [await cookie(admin.id), origin, 403], [customerCookie, "https://evil.test", 403], [customerCookie, "", 403]])
    assert.equal((await placeOrder(request(valid, auth, source))).status, status);
  for (const overrides of [{ paymentMethod: "BANK" }, { items: [] }, { items: [line("validate", -1)] }, { items: [line("validate", 1.5)] }, { items: [line("validate", "2")] }, { items: [line("validate", 11)] }, { items: [line("validate", 1, "Đen", "XXL")] }, { items: [line("validate"), line("validate")] }, { phone: "abc1234567" }, { fullName: " " }, { address: " " }, { idempotencyKey: "" }])
    assert.equal((await placeOrder(request({ ...valid, ...overrides }))).status, 422, JSON.stringify(overrides));
  assert.equal((await placeOrder(request({ ...valid, address: "a".repeat(25000) }))).status, 422);
  assert.equal(await stock("validate-black"), 8);
  assert.equal(await orders(), 0);
});

test("expected unit price parser preserves optional values and rejects unsafe prices", () => {
  const legacy = parseOrderInput(body([line("parser")]));
  assert.equal(Object.hasOwn(legacy.items[0], "expectedUnitPrice"), false);
  const expected = parseOrderInput(body([{ ...line("parser"), expectedUnitPrice: 150000 }]));
  assert.equal(expected.items[0].expectedUnitPrice, 150000);
  for (const expectedUnitPrice of [0, -1, 1.5, "150000", 1_000_000_001, Number.NaN])
    assert.equal(parseOrderInput(body([{ ...line("parser"), expectedUnitPrice }])), null, String(expectedUnitPrice));
});

test("price changed rejects atomically while correct and legacy callers use server sale prices", async () => {
  await fixture("price-change", 4, 0, 200000);
  await activeSale("price-change", 25);
  const before = await orders();
  const stale = body([{ ...line("price-change"), expectedUnitPrice: 200000 }]);
  let response = await placeOrder(request(stale));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "PRICE_CHANGED");
  assert.equal(await stock("price-change-black"), 4);
  assert.equal(await orders(), before);
  assert.equal(Number((await row("SELECT COUNT(*) AS n FROM order_items WHERE product_id = ?", prefix + "price-change")).n), 0);

  response = await placeOrder(request(body([{ ...line("price-change"), expectedUnitPrice: 150000 }])));
  assert.equal(response.status, 201);
  let receipt = (await response.json()).data.order;
  assert.deepEqual([receipt.subtotal, receipt.shipping, receipt.total], [150000, 30000, 180000]);
  assert.equal((await row("SELECT unit_price FROM order_items WHERE order_id = ?", receipt.id)).unit_price, "150000");

  response = await placeOrder(request(body([line("price-change")], { address: "Địa chỉ caller cũ" })));
  assert.equal(response.status, 201);
  receipt = (await response.json()).data.order;
  assert.equal(receipt.subtotal, 150000);
});

test("sale event checkout applies shipping threshold after discount", async () => {
  await fixture("shipping-sale", 2, 0, 700000);
  await activeSale("shipping-sale", 1);
  const response = await placeOrder(request(body([{ ...line("shipping-sale"), expectedUnitPrice: 693000 }])));
  assert.equal(response.status, 201);
  const receipt = (await response.json()).data.order;
  assert.deepEqual([receipt.subtotal, receipt.shipping, receipt.total], [693000, 30000, 723000]);
});

test("checkout replay wins before current event price and changed expected payload conflicts", async () => {
  await fixture("event-replay", 3, 0, 200000);
  const eventId = await activeSale("event-replay", 25);
  const input = body([{ ...line("event-replay"), expectedUnitPrice: 150000 }]);
  let response = await placeOrder(request(input));
  assert.equal(response.status, 201);
  const receipt = (await response.json()).data.order;
  assert.equal(await stock("event-replay-black"), 2);
  await db.execute("UPDATE sale_events SET enabled = 0 WHERE id = ?", [eventId]);
  response = await placeOrder(request(input));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data.order, receipt);
  assert.equal(await stock("event-replay-black"), 2);
  response = await placeOrder(request({ ...input, items: [{ ...input.items[0], expectedUnitPrice: 200000 }] }));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "IDEMPOTENCY_CONFLICT");
  assert.equal(await stock("event-replay-black"), 2);
});

test("sale event checkout snapshot survives event deletion in history reports and PDF", async () => {
  await fixture("event-snapshot", 3, 0, 200000);
  const eventId = await activeSale("event-snapshot", 25);
  const response = await placeOrder(request(body([{ ...line("event-snapshot"), expectedUnitPrice: 150000 }])));
  assert.equal(response.status, 201);
  const receipt = (await response.json()).data.order;
  await db.execute("DELETE FROM sale_events WHERE id = ?", [eventId]);
  const history = await orderHistoryReader.detail({ role: "CUSTOMER", customerId: customer.id }, receipt.id);
  assert.equal(history.items[0].unitPrice, 150000);
  const report = await createSalesReportService(salesReportReader).report({ from: "0001-01-01", to: "9999-12-31", groupBy: "year", page: 1, fromMs: -62_135_596_800_000, toMs: 253_402_300_800_000 }, true);
  const sold = report.products.items.find(item => item.productId === `${prefix}event-snapshot`);
  assert.deepEqual([sold.revenue, sold.estimatedCost, sold.estimatedProfit], [150000, 90000, 60000]);
  assert.deepEqual(salesPdfProductRows(report).find(row => row[0].includes(`${prefix}event-snapshot`)).slice(1), ["1", "150.000 đ", "90.000 đ", "60.000 đ"]);
  const pdf = await renderSalesPdf(report);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
});

test("cash order uses server prices, decrements exact colors across sizes and saves unpaid receipt", async () => {
  await fixture("purchase");
  const data = body([line("purchase", 2), line("purchase", 1, "Đen", "L"), line("purchase", 1, "Trắng")], { total: 1, userId: admin.id });
  const response = await placeOrder(request(data));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const { order } = (await response.json()).data;
  assert.equal(order.subtotal, 996000);
  assert.equal(order.shipping, 0);
  assert.equal(order.total, 996000);
  assert.equal(order.paymentStatus, "PENDING");
  assert.equal(order.paymentMethod, "CASH");
  assert.equal(await stock("purchase-black"), 5);
  assert.equal(await stock("purchase-white"), 4);
  assert.equal(await total("purchase"), 9);
  const [sizes] = await db.execute("SELECT color_id, size, quantity FROM inventory_color_sizes WHERE color_id IN (?, ?) ORDER BY color_id, size", [prefix + "purchase-black", prefix + "purchase-white"]);
  assert.deepEqual(sizes, [
    { color_id: prefix + "purchase-black", size: "L", quantity: 1 },
    { color_id: prefix + "purchase-black", size: "M", quantity: 4 },
    { color_id: prefix + "purchase-white", size: "M", quantity: 4 },
  ]);
  const saved = await row("SELECT * FROM orders WHERE id=?", order.id);
  assert.equal(saved.user_id, customer.id);
  assert.equal(saved.address, data.address);
  assert.equal(Number((await row("SELECT count(*) AS n FROM order_items WHERE order_id=?", order.id)).n), 3);
  assert.equal(Number((await row("SELECT sum(unit_price * quantity) AS total FROM order_items WHERE order_id=?", order.id)).total), order.subtotal);
  const { orderHistoryReader } = await import("../../lib/order-history-repository.ts");
  const detail = await orderHistoryReader.detail({ role: "CUSTOMER", customerId: customer.id }, order.id);
  assert.deepEqual(detail.items.map(item => [item.color, item.size]), [["Đen", "L"], ["Đen", "M"], ["Trắng", "M"]]);
  const replay = await placeOrder(request({ ...data, items: [...data.items].reverse() }));
  assert.equal(replay.status, 200);
  assert.deepEqual((await replay.json()).data.order, order);
  assert.equal(await stock("purchase-black"), 5);
  assert.equal((await placeOrder(request({ ...data, address: "Địa chỉ khác" }))).status, 409);
  assert.equal(await stock("purchase-black"), 5);
  assert.equal((await placeOrder(request(data, await cookie(other.id)))).status, 201);
  assert.equal(await stock("purchase-black"), 2);
});

test("insufficient or removed colors roll back the whole order, including earlier deductions", async () => {
  await fixture("rollback", 4, 1);
  const before = await orders();
  for (const items of [[line("rollback", 2), line("rollback", 2, "Trắng")], [line("rollback", 3), line("rollback", 2, "Đen", "L")], [line("rollback"), line("missing")], [line("rollback", 1, "Đỏ")]]) {
    assert.equal((await placeOrder(request(body(items)))).status, 409);
    assert.equal(await stock("rollback-black"), 4);
    assert.equal(await stock("rollback-white"), 1);
    assert.equal(await total("rollback"), 5);
    assert.equal(await orders(), before);
    assert.equal(Number((await row("SELECT count(*) AS n FROM order_items WHERE product_id = ?", prefix + "rollback")).n), 0);
  }
});

test("competing requests cannot oversell; retries after sold-out still return original receipt", async () => {
  await fixture("last", 1, 0, 99000);
  const first = body([line("last")]);
  const second = body([line("last")]);
  const before = await orders();
  const otherCookie = await cookie(other.id);
  const results = await Promise.all([placeOrder(request(first)), placeOrder(request(second, otherCookie))]);
  assert.equal(await orders(), before + 1);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  const winner = results.findIndex(response => response.status === 201);
  const order = (await results[winner].json()).data.order;
  const retryInput = winner === 0 ? first : second;
  assert.equal(order.shipping, 30000);
  assert.equal(order.total, 129000);
  assert.equal(await stock("last-black"), 0);
  assert.equal(await total("last"), 0);
  await inventoryWriter.delete(prefix + "last");
  const replay = await placeOrder(request(retryInput, winner === 0 ? customerCookie : otherCookie));
  assert.equal(replay.status, 200);
  assert.deepEqual((await replay.json()).data.order, order);
  assert.equal((await row("SELECT product_name FROM order_items WHERE order_id=?", order.id)).product_name, "Áo mẫu");
});

test("storage failure rolls back stock and receipt; same request can succeed after repair", async () => {
  await fixture("failure");
  await activeSale("failure", 25);
  const data = body([{ ...line("failure"), expectedUnitPrice: 186750 }]);
  const before = await orders();
  await db.query("ALTER TABLE order_items ADD CONSTRAINT taskfive_order_failure CHECK (product_id <> 'taskfive-orders-failure')");
  try {
    const response = await placeOrder(request(data));
    assert.equal(response.status, 500);
    assert.equal(JSON.stringify(await response.json()).includes("fixture failure"), false);
    assert.equal(await stock("failure-black"), 8);
    assert.equal(await total("failure"), 13);
    assert.equal(await orders(), before);
    assert.equal(Number((await row("SELECT count(*) AS n FROM order_items WHERE product_id = ?", prefix + "failure")).n), 0);
  } finally { await db.query("ALTER TABLE order_items DROP CHECK taskfive_order_failure"); }
  const repaired = await placeOrder(request(data));
  assert.equal(repaired.status, 201);
  assert.equal((await repaired.json()).data.order.subtotal, 186750);
  assert.equal(await stock("failure-black"), 7);
});

test("order service accepts a separate repository and blocks admin without calling it", async () => {
  const { createOrderService } = await import("../../lib/orders.ts");
  const calls = [];
  const service = createOrderService({ async place(userId, input) { calls.push([userId, input]); return { order: { id: "receipt" }, replayed: false }; } });
  const data = body([line("any")]);
  assert.equal(await service.place(admin, data), null);
  assert.equal(await service.place(customer, { ...data, items: [] }), null);
  assert.equal(calls.length, 0);
  assert.equal((await service.place(customer, data)).order.id, "receipt");
  assert.equal(calls[0][0], customer.id);
});


test("simultaneous identical keys share one receipt and a changed payload conflicts", async () => {
  await fixture("same-key", 3, 0, 99000);
  const input = body([line("same-key")]);
  const before = await orders();
  const responses = await Promise.all([placeOrder(request(input)), placeOrder(request(input))]);
  const statuses = responses.map(response => response.status).sort();
  assert.deepEqual(statuses, [200, 201]);
  assert.equal((await placeOrder(request({ ...input, address: "Địa chỉ khác" }))).status, 409);
  const receipts = await Promise.all(responses.slice(0, 2).map(async response => (await response.json()).data.order));
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(await stock("same-key-black"), 2);
  assert.equal(await total("same-key"), 2);
  assert.equal(await orders(), before + 1);
  assert.equal(Number((await row("SELECT count(*) AS n FROM order_items WHERE order_id = ?", receipts[0].id)).n), 1);
});

test("catalog changes preserve price and recipient snapshots on replay", async () => {
  await fixture("snapshot", 3, 0, 99000);
  const input = body([line("snapshot", 2)]);
  const response = await placeOrder(request(input));
  assert.equal(response.status, 201);
  const receipt = (await response.json()).data.order;
  await db.execute("UPDATE inventory SET name = 'Changed', price = 999999 WHERE id = ?", [prefix + "snapshot"]);
  const replay = await placeOrder(request(input));
  assert.equal(replay.status, 200);
  assert.deepEqual((await replay.json()).data.order, receipt);
  const saved = await row("SELECT full_name, phone, address, payment_method, payment_status FROM orders WHERE id = ?", receipt.id);
  assert.deepEqual(saved, { full_name: input.fullName, phone: input.phone, address: input.address, payment_method: "CASH", payment_status: "PENDING" });
  assert.deepEqual(await row("SELECT product_name, color, size, quantity, unit_price FROM order_items WHERE order_id = ?", receipt.id), { product_name: "Áo mẫu", color: "Đen", size: "M", quantity: 2, unit_price: "99000" });
});

test("unsafe persisted receipt totals never enter the public DTO", async () => {
  await fixture("unsafe", 3, 0, 99000);
  const input = body([line("unsafe")]);
  const created = await placeOrder(request(input));
  assert.equal(created.status, 201);
  const id = (await created.json()).data.order.id;
  await db.execute("UPDATE orders SET subtotal = 9007199254740992, total = 9007199254770992 WHERE id = ?", [id]);
  const replay = await placeOrder(request(input));
  assert.equal(replay.status, 500);
  assert.equal((await replay.json()).error.code, "ORDER_FAILED");
  assert.equal(await stock("unsafe-black"), 2);
});


test("reversed multi-product carts from two customers lock consistently and preserve exact final stock", async () => {
  await fixture("locks-a", 3, 0, 99000);
  await fixture("locks-b", 3, 0, 99000);
  const otherCookie = await cookie(other.id);
  const before = await orders();
  const responses = await Promise.all(Array.from({ length: 8 }, (_, index) => {
    const items = [line("locks-a"), line("locks-b")];
    return placeOrder(request(body(index % 2 ? items.reverse() : items), index % 2 ? otherCookie : customerCookie));
  }));
  assert.equal(responses.filter(response => response.status === 201).length, 3);
  assert.equal(responses.filter(response => response.status === 409).length, 5);
  assert.equal(await orders(), before + 3);
  for (const id of ["locks-a", "locks-b"]) {
    assert.equal(await stock(id + "-black"), 0);
    assert.equal(await total(id), 0);
    assert.equal(Number((await row("SELECT count(*) AS n FROM order_items WHERE product_id = ?", prefix + id)).n), 3);
  }
});

test("locale-divergent carts and Unicode collation ties share a fixed order, hash, receipt and history", async () => {
  const { parseOrderInput } = await import("../../lib/orders.ts");
  const { orderHistoryReader } = await import("../../lib/order-history-repository.ts");
  const colors = ["Đậm", "Đào", "Á", "A\u0301"];
  const english = [...colors].sort(new Intl.Collator("en").compare);
  const vietnamese = [...colors].reverse().sort(new Intl.Collator("vi").compare);
  assert.deepEqual(english.slice(-2), ["Đậm", "Đào"]);
  assert.deepEqual(vietnamese.slice(-2), ["Đào", "Đậm"]);
  const id = prefix + "locale";
  await inventoryWriter.create(id, {
    input: { name: "Locale shirt", category: "Áo", quantity: 12, price: 99000, fabric: "Cotton", care: "Wash" },
    colors: colors.map((name, index) => ({ id: `${id}-${index}`, name, hex: "#000000", quantity: 3, warningQuantity: 1, image: new Uint8Array([1]), sizes: [{ size: "M", quantity: 3, warningQuantity: 1 }] })),
  });
  const item = color => ({ productId: id, color, size: "M", quantity: 1 });
  const input = body(english.map(item));
  const reordered = { ...input, items: vietnamese.map(item) };
  const expectedColors = ["A\u0301", "Á", "Đào", "Đậm"];
  const expected = { ...input, items: expectedColors.map(item) };
  const expectedHash = createHash("sha256").update(JSON.stringify(expected)).digest("hex");
  for (const value of [input, reordered]) {
    const canonical = parseOrderInput(value);
    assert.deepEqual(canonical.items.map(line => line.color), expectedColors);
    assert.equal(createHash("sha256").update(JSON.stringify(canonical)).digest("hex"), expectedHash);
  }
  const response = await placeOrder(request(input));
  assert.equal(response.status, 201);
  const receipt = (await response.json()).data.order;
  const replay = await placeOrder(request(reordered));
  assert.equal(replay.status, 200);
  assert.deepEqual((await replay.json()).data.order, receipt);
  assert.equal((await row("SELECT request_hash FROM orders WHERE id = ?", receipt.id)).request_hash, expectedHash);
  const [saved] = await db.execute("SELECT product_id, product_name, color, size, quantity, unit_price FROM order_items WHERE order_id = ?", [receipt.id]);
  await db.execute("DELETE FROM order_items WHERE order_id = ?", [receipt.id]);
  for (const line of saved.reverse()) await db.execute("INSERT INTO order_items (order_id, product_id, product_name, color, size, quantity, unit_price) VALUES (?, ?, ?, ?, ?, ?, ?)", [receipt.id, line.product_id, line.product_name, line.color, line.size, line.quantity, line.unit_price]);
  const history = await orderHistoryReader.detail({ role: "CUSTOMER", customerId: customer.id }, receipt.id);
  assert.deepEqual(history.items.map(line => line.color), expectedColors);
});

test('VNPay checkout without server configuration is unavailable before any stock change', async () => {
  await fixture('vnpay-unavailable');
  const keys = ['VNPAY_TMN_CODE','VNPAY_HASH_SECRET','VNPAY_PAYMENT_URL','VNPAY_RETURN_URL','VNPAY_SERVER_IP'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    const response = await placeOrder(request(body([line('vnpay-unavailable')], { paymentMethod:'VNPAY' })));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error.code, 'PAYMENT_UNAVAILABLE');
    assert.equal(await stock('vnpay-unavailable-black'), 8);
  } finally {
    for (const key of keys) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
});

test('order input accepts VNPay without weakening existing payment validation', () => {
  const vnpay = parseOrderInput(body([line('parser')], { paymentMethod: 'VNPAY' }));
  assert.equal(vnpay?.paymentMethod, 'VNPAY');
  assert.equal(parseOrderInput(body([line('parser')], { paymentMethod: 'OTHER' })), null);
});
