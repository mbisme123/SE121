import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";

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
  await db.execute("DELETE FROM payment_review_resolution_events WHERE attempt_id IN (SELECT id FROM payment_attempts WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)))", [prefix + "%"]);
  await db.execute("DELETE FROM payment_attempts WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?))", [prefix + "%"]);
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

test('configured sandbox checkout returns a replayable payment redirect', async () => {
  await fixture('vnpay-api');
  const env = {VNPAY_TMN_CODE:'TEST1234', VNPAY_HASH_SECRET:'test-only-secret', VNPAY_PAYMENT_URL:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html', VNPAY_RETURN_URL:'https://example.test/payment/vnpay/return', VNPAY_SERVER_IP:'127.0.0.1', PAYMENT_CRON_SECRET:'test-cron-secret'};
  const previous = Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  Object.assign(process.env,env);
  try {
    const input=body([line('vnpay-api')],{paymentMethod:'VNPAY'});
    const first=await placeOrder(request(input));
    assert.equal(first.status,201);
    const result=(await first.json()).data;
    assert.equal(result.order.paymentMethod,'VNPAY');
    assert.equal(new URL(result.payment.paymentUrl).origin,'https://sandbox.vnpayment.vn');
    const replay=await placeOrder(request(input));
    assert.equal(replay.status,200);
    assert.deepEqual((await replay.json()).data.payment,result.payment);
    assert.equal(await stock('vnpay-api-black'),7);
  } finally { for (const key of Object.keys(env)) if (previous[key] === undefined) delete process.env[key]; else process.env[key]=previous[key]; }
});

test('VNPay placement holds stock once and replays the exact stored payment URL', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  await fixture('vnpay-atomic');
  const input = parseOrderInput(body([line('vnpay-atomic')], {paymentMethod:'VNPAY'}));
  const now = Date.parse('2026-11-22T05:34:56Z');
  const vnpay = {tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const first = await orderRepository.place(customer.id, input, {now,clientIp:'127.0.0.1',vnpay});
  assert.equal(first.order.paymentMethod, 'VNPAY');
  assert.equal(first.order.total, 279000);
  assert.equal(new URL(first.payment.paymentUrl).searchParams.get('vnp_Amount'), '27900000');
  assert.equal(first.payment.expiresAt, now + 900000);
  const history = await orderHistoryReader.detail({role:'CUSTOMER',customerId:customer.id},first.order.id);
  assert.equal(history.paymentExpiresAt, now + 900000);
  assert.equal(await stock('vnpay-atomic-black'), 7);
  const second = await orderRepository.place(customer.id, input, {now:now+10000,clientIp:'127.0.0.2',vnpay});
  assert.equal(second.replayed, true);
  assert.deepEqual(second.payment, first.payment);
  assert.equal(await stock('vnpay-atomic-black'), 7);
  await assert.rejects(orderRepository.place(customer.id, {...input,address:'Địa chỉ khác'}, {now,clientIp:'127.0.0.1',vnpay}), {code:'IDEMPOTENCY_CONFLICT'});
  await db.execute("UPDATE orders SET payment_status='EXPIRED' WHERE id=?", [first.order.id]);
  await db.execute("UPDATE payment_attempts SET status='EXPIRED' WHERE order_id=?", [first.order.id]);
  const expired = await orderRepository.place(customer.id, input, {now:now+900000,clientIp:'127.0.0.1',vnpay});
  assert.equal(expired.order.paymentStatus, 'EXPIRED');
  assert.equal(expired.payment, undefined);
  assert.equal(await stock('vnpay-atomic-black'), 7);
  await fixture('vnpay-rollback');
  const badInput = parseOrderInput(body([line('vnpay-rollback')], {paymentMethod:'VNPAY'}));
  const countBefore = await orders();
  await assert.rejects(orderRepository.place(customer.id, badInput, {now,clientIp:'not-an-ip',vnpay}));
  assert.equal(await orders(), countBefore);
  assert.equal(await stock('vnpay-rollback-black'), 8);
});

test('VNPay IPN pays atomically and is idempotent; a late success requires review', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  await fixture('vnpay-ipn');
  const now = Date.parse('2026-11-22T05:34:56Z');
  const vnpay = {tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const input = parseOrderInput(body([line('vnpay-ipn')], {paymentMethod:'VNPAY'}));
  const placed = await orderRepository.place(customer.id, input, {now,clientIp:'127.0.0.1',vnpay});
  const callback = {txnRef:placed.payment.txnRef,amount:placed.order.total,responseCode:'00',transactionStatus:'00',transactionNo:'12345',bankCode:'NCB',cardType:'ATM',payDate:'20261122123500'};
  assert.equal(await paymentRepository.applyIpn(callback, now + 1000), '00');
  assert.equal(await paymentRepository.applyIpn(callback, now + 2000), '00');
  const saved = await row('SELECT payment_status, paid_at FROM orders WHERE id=?', placed.order.id);
  assert.equal(saved.payment_status,'PAID');
  assert.equal(saved.paid_at, String(now + 1000));
  assert.equal(await paymentRepository.applyIpn({...callback, transactionNo:'99999'}, now + 3000), '02');
  await fixture('vnpay-duplicate-txn');
  const duplicate = await orderRepository.place(customer.id, parseOrderInput(body([line('vnpay-duplicate-txn')], {paymentMethod:'VNPAY'})), {now,clientIp:'127.0.0.1',vnpay});
  assert.equal(await paymentRepository.applyIpn({...callback, txnRef:duplicate.payment.txnRef}, now + 3000), '02');
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',duplicate.order.id)).payment_status,'PENDING');
  await fixture('vnpay-late');
  const late = await orderRepository.place(customer.id, parseOrderInput(body([line('vnpay-late')], {paymentMethod:'VNPAY'})), {now,clientIp:'127.0.0.1',vnpay});
  await db.execute("UPDATE orders SET payment_status='EXPIRED' WHERE id=?", [late.order.id]);
  await db.execute("UPDATE payment_attempts SET status='EXPIRED' WHERE order_id=?", [late.order.id]);
  await db.execute("UPDATE order_lifecycle SET status='CANCELLED' WHERE order_id=?", [late.order.id]);
  assert.equal(await paymentRepository.applyIpn({...callback,txnRef:late.payment.txnRef,transactionNo:'67890'}, now+3000), '02');
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',late.order.id)).payment_status,'REVIEW_REQUIRED');
});

test('public IPN verifies signed callbacks and does not require a customer session', async () => {
  const { vnpayIpnGET } = await import('../../lib/payment-api.ts');
  const { orderRepository } = await import('../../lib/order-repository.ts');
  await fixture('vnpay-ipn-http');
  const env = {VNPAY_TMN_CODE:'TEST1234', VNPAY_HASH_SECRET:'test-only-secret', VNPAY_PAYMENT_URL:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html', VNPAY_RETURN_URL:'https://example.test/payment/vnpay/return', VNPAY_SERVER_IP:'127.0.0.1'};
  const previous = Object.fromEntries(Object.keys(env).map(k => [k,process.env[k]]));
  Object.assign(process.env,env);
  try {
    const now=Date.now(), vnpay={tmnCode:env.VNPAY_TMN_CODE,hashSecret:env.VNPAY_HASH_SECRET,paymentUrl:env.VNPAY_PAYMENT_URL,returnUrl:env.VNPAY_RETURN_URL,queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:env.VNPAY_SERVER_IP,trustProxy:false};
    const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-ipn-http')],{paymentMethod:'VNPAY'})),{now,clientIp:'127.0.0.1',vnpay});
    const params = new URLSearchParams({vnp_Amount:String(placed.order.total*100),vnp_ResponseCode:'00',vnp_TmnCode:env.VNPAY_TMN_CODE,vnp_TransactionNo:'34567',vnp_TransactionStatus:'00',vnp_TxnRef:placed.payment.txnRef});
    const data=[...params].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g,'+')}`).join('&');
    params.set('vnp_SecureHash',createHmac('sha512',env.VNPAY_HASH_SECRET).update(data).digest('hex'));
    const invalid=new URLSearchParams(params); invalid.set('vnp_SecureHash','0'.repeat(128));
    assert.equal((await (await vnpayIpnGET(new Request(`http://local.test/api/payments/vnpay/ipn?${invalid}`))).json()).RspCode,'97');
    assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id)).payment_status,'PENDING');
    const response=await vnpayIpnGET(new Request(`http://local.test/api/payments/vnpay/ipn?${params}`));
    assert.equal((await response.json()).RspCode,'00');
    assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id)).payment_status,'PAID');
  } finally { for (const key of Object.keys(env)) if (previous[key] === undefined) delete process.env[key]; else process.env[key]=previous[key]; }
});

test('payment status is private and does not disclose another customer transaction', async () => {
  const { paymentStatusGET } = await import('../../lib/payment-api.ts');
  const { orderRepository } = await import('../../lib/order-repository.ts');
  await fixture('vnpay-owned');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-owned')],{paymentMethod:'VNPAY'})),{now,clientIp:'127.0.0.1',vnpay});
  const url=`http://local.test/api/payments/vnpay/status?txnRef=${placed.payment.txnRef}`;
  assert.equal((await paymentStatusGET(new Request(url))).status,401);
  assert.equal((await paymentStatusGET(new Request(url,{headers:{Cookie:await cookie(other.id)}}))).status,404);
  const response=await paymentStatusGET(new Request(url,{headers:{Cookie:customerCookie}}));
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  const payload=await response.json();
  assert.equal(payload.data.orderId,placed.order.id);
  assert.equal(payload.data.paymentStatus,'PENDING');
  assert.equal(JSON.stringify(payload).includes(placed.payment.paymentUrl),false);
});

test('reconciliation restores stock once only for a definite failure and keeps uncertain stock', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { reconcileDuePayments } = await import('../../lib/payment-reconcile.ts');
  await fixture('vnpay-expiry'); await fixture('vnpay-uncertain');
  const now=Date.now(), start=now-1000000, vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const make=async id=>orderRepository.place(customer.id,parseOrderInput(body([line(id)],{paymentMethod:'VNPAY'})),{now:start,clientIp:'127.0.0.1',vnpay});
  const expired=await make('vnpay-expiry'), uncertain=await make('vnpay-uncertain');
  const gateway={query:async attempt=>attempt.txnRef===expired.payment.txnRef ? {kind:'EXPIRED'} : {kind:'REVIEW'}};
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway});
  await reconcileDuePayments({now:now+1000,limit:100,leaseMs:60000,gateway});
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',expired.order.id)).payment_status,'EXPIRED');
  assert.equal((await row('SELECT status FROM order_lifecycle WHERE order_id=?',expired.order.id)).status,'CANCELLED');
  assert.equal(await stock('vnpay-expiry-black'),8);
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',uncertain.order.id)).payment_status,'REVIEW_REQUIRED');
  assert.equal(await stock('vnpay-uncertain-black'),7);
});

test('a stale reconciliation lease cannot override a newer uncertain result', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { reconcileDuePayments } = await import('../../lib/payment-reconcile.ts');
  await fixture('vnpay-lease');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-lease')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  let release, claimed, releaseSecond, claimedSecond;
  const entered=new Promise(resolve=>claimed=resolve), wait=new Promise(resolve=>release=resolve);
  const enteredSecond=new Promise(resolve=>claimedSecond=resolve), waitSecond=new Promise(resolve=>releaseSecond=resolve);
  const first=reconcileDuePayments({now,limit:100,leaseMs:1000,gateway:{query:async()=>{claimed();await wait;return {kind:'EXPIRED'};}}});
  await entered;
  const second=reconcileDuePayments({now:now+1001,limit:100,leaseMs:1000,gateway:{query:async()=>{claimedSecond();await waitSecond;return {kind:'REVIEW'};}}});
  await enteredSecond;
  release(); await first;
  releaseSecond(); await second;
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id)).payment_status,'REVIEW_REQUIRED');
  assert.equal(await stock('vnpay-lease-black'),7);
});

test('IPN wins while reconciliation is waiting and stock is not restored', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const { reconcileDuePayments } = await import('../../lib/payment-reconcile.ts');
  await fixture('vnpay-race');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-race')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  let release, claimed; const entered=new Promise(resolve=>claimed=resolve), wait=new Promise(resolve=>release=resolve);
  const work=reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>{claimed();await wait;return {kind:'EXPIRED'};}}});
  await entered;
  const result=await paymentRepository.applyIpn({txnRef:placed.payment.txnRef,amount:placed.order.total,responseCode:'00',transactionStatus:'00',transactionNo:'456789',bankCode:null,cardType:null,payDate:null},now);
  assert.equal(result,'00');
  release(); const summary=await work;
  assert.equal(summary.paid,1);
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id)).payment_status,'PAID');
  assert.equal((await row('SELECT status FROM order_lifecycle WHERE order_id=?',placed.order.id)).status,'PENDING');
  assert.equal(await stock('vnpay-race-black'),7);
});

test('stock restoration error rolls back and moves payment to review', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { reconcileDuePayments } = await import('../../lib/payment-reconcile.ts');
  await fixture('vnpay-overflow');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-overflow')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  await db.execute('UPDATE inventory SET quantity=1000000 WHERE id=?',[prefix+'vnpay-overflow']);
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'EXPIRED'})}});
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id)).payment_status,'REVIEW_REQUIRED');
  assert.equal((await row('SELECT status FROM order_lifecycle WHERE order_id=?',placed.order.id)).status,'PENDING');
  assert.equal(await stock('vnpay-overflow-black'),7);
});

test('late successful IPN after actual expiry quarantines the affected product from further checkout', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const { reconcileDuePayments } = await import('../../lib/payment-reconcile.ts');
  await fixture('vnpay-late-hold');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-late-hold')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'EXPIRED'})}});
  assert.equal(await stock('vnpay-late-hold-black'),8);
  assert.equal(await paymentRepository.applyIpn({txnRef:placed.payment.txnRef,amount:placed.order.total,responseCode:'00',transactionStatus:'00',transactionNo:'789123',bankCode:'NCB',cardType:'ATM',payDate:'20261122123500'},now+1),'02');
  const saved=await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id);
  assert.equal(saved.payment_status,'REVIEW_REQUIRED');
  assert.equal((await row('SELECT transaction_no FROM payment_attempts WHERE order_id=?',placed.order.id)).transaction_no,'789123');
  const { catalogReader } = await import('../../lib/inventory-repository.ts');
  assert.equal((await catalogReader.published()).some(item=>item.id===prefix+'vnpay-late-hold'),false);
  await assert.rejects(inventoryWriter.delete(prefix+'vnpay-late-hold'), /đang được giữ để đối soát/);
  const next=await placeOrder(request(body([line('vnpay-late-hold')])));
  assert.equal(next.status,409);
  assert.equal(await stock('vnpay-late-hold-black'),8);
  const { releaseReviewedStock } = await import('../../lib/payment-review.ts');
  assert.equal(await releaseReviewedStock(placed.payment.txnRef,now+2,'operator1','ticket1','NO_CHARGE_CONFIRMED'),true);
  const review = await row('SELECT review_resolved_by,review_resolution_ref FROM payment_attempts WHERE order_id=?',placed.order.id);
  assert.equal(review.review_resolved_by,'operator1');
  assert.equal(review.review_resolution_ref,'ticket1');
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-late-hold')).payment_review_hold,0);
  assert.equal((await catalogReader.published()).some(item=>item.id===prefix+'vnpay-late-hold'),true);
  assert.equal(await paymentRepository.applyIpn({txnRef:placed.payment.txnRef,amount:placed.order.total,responseCode:'00',transactionStatus:'00',transactionNo:'789123',bankCode:'NCB',cardType:'ATM',payDate:'20261122123500'},now+3),'02');
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-late-hold')).payment_review_hold,0);
  assert.equal(await paymentRepository.applyIpn({txnRef:placed.payment.txnRef,amount:placed.order.total,responseCode:'00',transactionStatus:'00',transactionNo:'789124',bankCode:'NCB',cardType:'ATM',payDate:'20261122123500'},now+4),'02');
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-late-hold')).payment_review_hold,1);
  assert.equal((await row('SELECT review_resolution_kind FROM payment_attempts WHERE order_id=?',placed.order.id)).review_resolution_kind,null);
  const evidence=await row('SELECT COUNT(*) AS count FROM payment_review_resolution_events WHERE attempt_id=(SELECT id FROM payment_attempts WHERE order_id=?)',placed.order.id);
  assert.equal(Number(evidence.count),1);
});

test('late IPN with reused provider transaction still quarantines and records the conflict', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const { reconcileDuePayments } = await import('../../lib/payment-reconcile.ts');
  await fixture('vnpay-conflict-paid'); await fixture('vnpay-conflict-expired');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const make=async (id,at)=>orderRepository.place(customer.id,parseOrderInput(body([line(id)],{paymentMethod:'VNPAY'})),{now:at,clientIp:'127.0.0.1',vnpay});
  const paid=await make('vnpay-conflict-paid',now), late=await make('vnpay-conflict-expired',now-1000000);
  const callback={amount:paid.order.total,responseCode:'00',transactionStatus:'00',transactionNo:'77777',bankCode:'NCB',cardType:'ATM',payDate:'20261122123500'};
  assert.equal(await paymentRepository.applyIpn({...callback,txnRef:paid.payment.txnRef},now),'00');
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'EXPIRED'})}});
  assert.equal(await paymentRepository.applyIpn({...callback,txnRef:late.payment.txnRef},now+1),'02');
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',late.order.id)).payment_status,'REVIEW_REQUIRED');
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-conflict-expired')).payment_review_hold,1);
  const {getPaymentReview}=await import('../../lib/payment-review-repository.ts');
  assert.equal((await getPaymentReview(late.payment.txnRef)).transactionNo,'77777');
  const {resolvePaymentReview}=await import('../../lib/payment-review.ts');
  assert.equal((await resolvePaymentReview({txnRef:late.payment.txnRef,resolution:'SANDBOX_REFUND_RECORDED',reference:'REFUND_1',actor:'admin-1',now:now+2})).kind,'RESOLVED');
  assert.equal(await stock('vnpay-conflict-expired-black'),8);
  assert.equal((await row('SELECT review_resolution_kind FROM payment_attempts WHERE order_id=?',late.order.id)).review_resolution_kind,'SANDBOX_REFUND_RECORDED');
});

test('stock remains quarantined until every late-payment incident for the product is resolved', async () => {
  const { orderRepository }=await import('../../lib/order-repository.ts');
  const { paymentRepository }=await import('../../lib/payment-repository.ts');
  const { reconcileDuePayments }=await import('../../lib/payment-reconcile.ts');
  const { releaseReviewedStock }=await import('../../lib/payment-review.ts');
  await fixture('vnpay-two-incidents');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const make=()=>orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-two-incidents')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  const first=await make(),second=await make();
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'EXPIRED'})}});
  const callback={amount:first.order.total,responseCode:'00',transactionStatus:'00',bankCode:null,cardType:null,payDate:null};
  await paymentRepository.applyIpn({...callback,txnRef:first.payment.txnRef,transactionNo:'987001'},now+1);
  await paymentRepository.applyIpn({...callback,txnRef:second.payment.txnRef,transactionNo:'987002'},now+1);
  assert.equal(await releaseReviewedStock(first.payment.txnRef,now+2,'operator1','ticket1','NO_CHARGE_CONFIRMED'),true);
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-two-incidents')).payment_review_hold,1);
  assert.equal(await releaseReviewedStock(first.payment.txnRef,now+3,'operator1','ticket1','NO_CHARGE_CONFIRMED'),true);
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-two-incidents')).payment_review_hold,1);
  assert.equal(await releaseReviewedStock(second.payment.txnRef,now+4,'operator1','ticket2','NO_CHARGE_CONFIRMED'),true);
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-two-incidents')).payment_review_hold,0);
});

test('concurrent release and a new late IPN keep product blocked for the unresolved incident', async () => {
  const { orderRepository }=await import('../../lib/order-repository.ts');
  const { paymentRepository }=await import('../../lib/payment-repository.ts');
  const { reconcileDuePayments }=await import('../../lib/payment-reconcile.ts');
  const { releaseReviewedStock }=await import('../../lib/payment-review.ts');
  await fixture('vnpay-review-race');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const make=()=>orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-review-race')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  const first=await make(),second=await make();
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'EXPIRED'})}});
  const callback={amount:first.order.total,responseCode:'00',transactionStatus:'00',bankCode:null,cardType:null,payDate:null};
  await paymentRepository.applyIpn({...callback,txnRef:first.payment.txnRef,transactionNo:'876001'},now+1);
  const [released,ipn]=await Promise.all([releaseReviewedStock(first.payment.txnRef,now+2,'operator1','ticket1','NO_CHARGE_CONFIRMED'),paymentRepository.applyIpn({...callback,txnRef:second.payment.txnRef,transactionNo:'876002'},now+2)]);
  assert.equal(released,true); assert.equal(ipn,'02');
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',second.order.id)).payment_status,'REVIEW_REQUIRED');
  assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'vnpay-review-race')).payment_review_hold,1);
});

test('payment review resolution records explicit evidence and restores a held order once', async () => {
  const {orderRepository}=await import('../../lib/order-repository.ts');
  const {reconcileDuePayments}=await import('../../lib/payment-reconcile.ts');
  const {resolvePaymentReview}=await import('../../lib/payment-review.ts');
  await fixture('ops-review-pending');
  const now=Date.now(), vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('ops-review-pending')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'REVIEW'})}});
  const input={txnRef:placed.payment.txnRef,resolution:'NO_CHARGE_CONFIRMED',reference:'CASE_123',actor:'admin-123',now:now+1000};
  assert.equal((await resolvePaymentReview(input)).kind,'RESOLVED');
  assert.equal(await stock('ops-review-pending-black'),8);
  assert.equal((await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id)).payment_status,'EXPIRED');
  const attempt=await row('SELECT status,review_resolution_kind,review_resolution_ref,review_resolved_by FROM payment_attempts WHERE order_id=?',placed.order.id);
  assert.deepEqual(attempt,{status:'REVIEW_REQUIRED',review_resolution_kind:'NO_CHARGE_CONFIRMED',review_resolution_ref:'CASE_123',review_resolved_by:'admin-123'});
  assert.equal((await resolvePaymentReview(input)).kind,'REPLAY');
  assert.equal((await resolvePaymentReview({...input,reference:'DIFFERENT'})).kind,'CONFLICT');
  assert.equal(await stock('ops-review-pending-black'),8);
});

test('payment review resolution racing an IPN never both pays and restores the same stock',async()=>{
  const {orderRepository}=await import('../../lib/order-repository.ts');
  const {paymentRepository}=await import('../../lib/payment-repository.ts');
  const {reconcileDuePayments}=await import('../../lib/payment-reconcile.ts');
  const {resolvePaymentReview}=await import('../../lib/payment-review.ts');
  await fixture('ops-review-race');
  const now=Date.now(),vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('ops-review-race')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'REVIEW'})}});
  const callback={txnRef:placed.payment.txnRef,amount:placed.order.total,responseCode:'00',transactionStatus:'00',transactionNo:'998877',bankCode:null,cardType:null,payDate:null};
  const [resolution,ipn]=await Promise.all([resolvePaymentReview({txnRef:placed.payment.txnRef,resolution:'NO_CHARGE_CONFIRMED',reference:'CASE_RACE',actor:'admin-1',now:now+1}),paymentRepository.applyIpn(callback,now+1)]);
  const saved=await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id);
  const current=await stock('ops-review-race-black');
  if(saved.payment_status==='PAID'){assert.equal(ipn,'00');assert.equal(resolution.kind,'NOT_FOUND');assert.equal(current,7);}
  else {assert.equal(saved.payment_status,'REVIEW_REQUIRED');assert.equal(resolution.kind,'RESOLVED');assert.equal(ipn,'02');assert.equal(current,8);assert.equal((await row('SELECT payment_review_hold FROM inventory WHERE id=?',prefix+'ops-review-race')).payment_review_hold,1);}
});

test('payment review resolution rolls back on stock restoration failure',async()=>{
  const {orderRepository}=await import('../../lib/order-repository.ts');
  const {reconcileDuePayments}=await import('../../lib/payment-reconcile.ts');
  const {resolvePaymentReview}=await import('../../lib/payment-review.ts');
  await fixture('ops-review-overflow');
  const now=Date.now(),vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('ops-review-overflow')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  await reconcileDuePayments({now,limit:100,leaseMs:60000,gateway:{query:async()=>({kind:'REVIEW'})}});
  await db.execute('UPDATE inventory SET quantity=1000000 WHERE id=?',[prefix+'ops-review-overflow']);
  await assert.rejects(resolvePaymentReview({txnRef:placed.payment.txnRef,resolution:'SANDBOX_REFUND_RECORDED',reference:'CASE_1',actor:'admin-1',now:now+1}));
  const saved=await row('SELECT payment_status FROM orders WHERE id=?',placed.order.id);
  assert.equal(saved.payment_status,'REVIEW_REQUIRED');
  assert.equal((await row('SELECT status FROM order_lifecycle WHERE order_id=?',placed.order.id)).status,'PENDING');
  assert.equal((await row('SELECT review_resolution_kind FROM payment_attempts WHERE order_id=?',placed.order.id)).review_resolution_kind,null);
  assert.equal(await stock('ops-review-overflow-black'),7);
});

test('overlapping reconciliation runs claim the due payment once and both finish their audit',async()=>{
  const {orderRepository}=await import('../../lib/order-repository.ts');
  const {runPaymentReconciliation}=await import('../../lib/payment-operations.ts');
  await fixture('ops-run-overlap');
  const now=Date.now(),vnpay={tmnCode:'TEST1234',hashSecret:'test-only-secret',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',returnUrl:'https://example.test/payment/vnpay/return',queryUrl:'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction',serverIp:'127.0.0.1',trustProxy:false};
  await orderRepository.place(customer.id,parseOrderInput(body([line('ops-run-overlap')],{paymentMethod:'VNPAY'})),{now:now-1000000,clientIp:'127.0.0.1',vnpay});
  let release,entered,queries=0;const blocked=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
  const gateway={query:async()=>{queries++;entered();await blocked;return {kind:'REVIEW'};}};
  try {
    const first=runPaymentReconciliation({id:'ops-overlap-first',now,triggerSource:'CLI',limit:1,leaseMs:60000,gateway});
    await started;
    const second=await runPaymentReconciliation({id:'ops-overlap-second',now,triggerSource:'HTTP',limit:1,leaseMs:60000,gateway});
    release();const done=await first;
    assert.equal(queries,1);assert.equal(done.review,1);assert.equal(second.review,0);
    const rows=await db.execute("SELECT status FROM payment_reconcile_runs WHERE id IN ('ops-overlap-first','ops-overlap-second')");
    assert.equal(rows[0].filter(row=>row.status==='SUCCEEDED').length,2);
  } finally {release();await db.execute("DELETE FROM payment_reconcile_runs WHERE id IN ('ops-overlap-first','ops-overlap-second')");}
});
