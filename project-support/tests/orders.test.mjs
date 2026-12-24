import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
if (!new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")) throw new Error("Tests require a dedicated _test database");
if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === new URL(process.env.TEST_DATABASE_URL).pathname) throw new Error("Test and development databases must differ");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { createDemoPaymentRedirect } = await import("../../lib/vnpay-demo.ts");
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

test("overlapping sale events charge identical highest-discount price in catalog and checkout with fallback on disable", async () => {
  await fixture("overlap-order", 6, 0, 200000);
  const now = Date.now();
  const lowLaterId = `${prefix}event-ov-low`;
  const highEarlierId = `${prefix}event-ov-high`;
  // Intentionally make the 30% event start EARLIER than the 20% event to verify highest discount beats starts_at DESC!
  await saleEventRepository.create(highEarlierId, {
    title: "Ưu đãi 30%", description: null, startsAt: now - 120_000, endsAt: now + 120_000, enabled: true,
    products: [{ productId: `${prefix}overlap-order`, discountPercent: 30 }],
  }, new Uint8Array([1]), now - 2, now);
  await saleEventRepository.create(lowLaterId, {
    title: "Ưu đãi 20%", description: null, startsAt: now - 30_000, endsAt: now + 180_000, enabled: true,
    products: [{ productId: `${prefix}overlap-order`, discountPercent: 20 }],
  }, new Uint8Array([2]), now - 1, now);

  const { createCatalogService } = await import("../../lib/catalog-service.ts");
  const { saleEventCatalogReader } = await import("../../lib/sale-event-repository.ts");
  const catalog = await createCatalogService(saleEventCatalogReader, () => now).getCatalog();
  const catalogProduct = catalog.products.find(p => p.id === `${prefix}overlap-order`);
  assert.equal(catalogProduct.price, 140000);
  assert.equal(catalogProduct.saleEvent.id, highEarlierId);

  // Stale lower-discount expectedUnitPrice (160000) is rejected with 409 PRICE_CHANGED
  let response = await placeOrder(request(body([{ ...line("overlap-order"), expectedUnitPrice: 160000 }])));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, "PRICE_CHANGED");

  // Matching highest-discount expectedUnitPrice (140000) succeeds and snapshots 140000
  response = await placeOrder(request(body([{ ...line("overlap-order"), expectedUnitPrice: 140000 }])));
  assert.equal(response.status, 201);
  let receipt = (await response.json()).data.order;
  assert.equal(receipt.subtotal, 140000);
  assert.equal((await row("SELECT unit_price FROM order_items WHERE order_id = ?", receipt.id)).unit_price, "140000");

  // Disabling the winning 30% event immediately falls back to 20% (160000) in both catalog and checkout
  await db.execute("UPDATE sale_events SET enabled = 0 WHERE id = ?", [highEarlierId]);
  const fallbackCatalog = await createCatalogService(saleEventCatalogReader, () => Date.now()).getCatalog();
  assert.equal(fallbackCatalog.products.find(p => p.id === `${prefix}overlap-order`).price, 160000);
  response = await placeOrder(request(body([{ ...line("overlap-order"), expectedUnitPrice: 160000 }])));
  assert.equal(response.status, 201);
  receipt = (await response.json()).data.order;
  assert.equal(receipt.subtotal, 160000);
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
  const keys = ['VNPAY_DEMO', 'VNPAY_DEMO_SCAN_SECRET'];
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

test('simulated checkout returns a replayable local redirect and handles previously stored URLs', async () => {
  await fixture('vnpay-api');
  const env = { VNPAY_DEMO: '1', VNPAY_DEMO_SCAN_SECRET: 'a'.repeat(43) };
  const previous = Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  Object.assign(process.env,env);
  try {
    const input=body([line('vnpay-api')],{paymentMethod:'VNPAY'});
    const results = await Promise.all([placeOrder(request(input)), placeOrder(request(input))]);
    assert.deepEqual(results.map(response => response.status).sort(), [200, 201]);
    const first = results.find(response => response.status === 201);
    const result=(await first.json()).data;
    assert.equal(result.order.paymentMethod,'VNPAY');
    assert.equal(result.payment.paymentUrl, '/payment/vnpay/demo?txnRef=' + result.payment.txnRef);
    const parallelReplay = results.find(response => response.status === 200);
    assert.deepEqual((await parallelReplay.json()).data.payment, result.payment);
    await db.execute('UPDATE payment_attempts SET payment_url = ? WHERE txn_ref = ?', ['https://legacy.example.test/pay', result.payment.txnRef]);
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
  const first = await orderRepository.place(customer.id, input, { now, createPaymentRedirect: createDemoPaymentRedirect });
  assert.equal(first.order.paymentMethod, 'VNPAY');
  assert.equal(first.order.total, 279000);
  assert.equal(first.payment.paymentUrl, '/payment/vnpay/demo?txnRef=' + first.payment.txnRef);
  assert.equal(first.payment.expiresAt, now + 300000);
  const history = await orderHistoryReader.detail({role:'CUSTOMER',customerId:customer.id},first.order.id);
  assert.equal(history.paymentExpiresAt, now + 300000);
  assert.equal(await stock('vnpay-atomic-black'), 7);
  // Previously stored custom deadlines remain preserved on replay.
  await db.execute("UPDATE payment_attempts SET expires_at = ? WHERE order_id = ?", [now + 900000, first.order.id]);
  const second = await orderRepository.place(customer.id, input, { now: now + 10000, createPaymentRedirect: createDemoPaymentRedirect });
  assert.equal(second.replayed, true);
  assert.deepEqual(second.payment, { ...first.payment, expiresAt: now + 900000 });
  assert.equal(await stock('vnpay-atomic-black'), 7);
  await assert.rejects(orderRepository.place(customer.id, {...input,address:'Địa chỉ khác'}, { now, createPaymentRedirect: createDemoPaymentRedirect }), {code:'IDEMPOTENCY_CONFLICT'});
  await db.execute("UPDATE orders SET payment_status='EXPIRED' WHERE id=?", [first.order.id]);
  await db.execute("UPDATE payment_attempts SET status='EXPIRED' WHERE order_id=?", [first.order.id]);
  const expired = await orderRepository.place(customer.id, input, { now: now + 900000, createPaymentRedirect: createDemoPaymentRedirect });
  assert.equal(expired.order.paymentStatus, 'EXPIRED');
  assert.equal(expired.payment, undefined);
  assert.equal(await stock('vnpay-atomic-black'), 7);
  await fixture('vnpay-rollback');
  const badInput = parseOrderInput(body([line('vnpay-rollback')], {paymentMethod:'VNPAY'}));
  const countBefore = await orders();
  await assert.rejects(orderRepository.place(customer.id, badInput, { now, createPaymentRedirect() { throw new Error('Adapter failed'); } }));
  assert.equal(await orders(), countBefore);
  assert.equal(await stock('vnpay-rollback-black'), 8);
});

test('simulated confirmation checks ownership, keeps stock deducted on PAID, and commits only once', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const now = Date.now();
  await fixture('demo-confirm');
  const input = parseOrderInput(body([line('demo-confirm', 2, 'Đen', 'M'), line('demo-confirm', 1, 'Trắng', 'M')], { paymentMethod: 'VNPAY' }));
  const placed = await orderRepository.place(customer.id, input, { now, createPaymentRedirect: createDemoPaymentRedirect });
  const { txnRef, expiresAt } = placed.payment;
  assert.equal(expiresAt, now + 300_000);
  const confirmCmd = { txnRef, action: 'confirm', ownerId: customer.id };
  assert.deepEqual(await paymentRepository.resolveDemo({ ...confirmCmd, ownerId: other.id }, () => now + 1), { kind: 'missing' });
  assert.equal((await paymentRepository.resolveDemo({ txnRef, action: 'expire', ownerId: customer.id }, () => expiresAt - 1)).kind, 'not_expired');
  assert.equal((await paymentRepository.ownedStatus(customer.id, txnRef, () => now + 1)).paymentStatus, 'PENDING');
  const outcomes = await Promise.all([
    paymentRepository.resolveDemo(confirmCmd, () => now + 2),
    paymentRepository.resolveDemo(confirmCmd, () => now + 2),
  ]);
  assert.equal(outcomes.filter(r => r.kind === 'completed' && r.changed).length, 1);
  assert.equal(outcomes.filter(r => r.kind === 'completed' && !r.changed).length, 1);
  for (const outcome of outcomes) {
    assert.equal(outcome.kind, 'completed');
    assert.equal(outcome.status.paymentStatus, 'PAID');
    assert.equal(outcome.status.failureReason, null);
  }
  // Subsequent cancel after PAID does not alter status or restore stock.
  const lateCancel = await paymentRepository.resolveDemo({ txnRef, action: 'cancel', ownerId: customer.id }, () => now + 3);
  assert.equal(lateCancel.kind, 'completed');
  assert.equal(lateCancel.changed, false);
  assert.equal(lateCancel.status.paymentStatus, 'PAID');
  const saved = await row('SELECT o.payment_status, o.paid_at, p.status AS attempt_status, p.paid_at AS attempt_paid_at, p.response_code FROM orders o JOIN payment_attempts p ON p.order_id=o.id WHERE o.id=?', placed.order.id);
  assert.equal(saved.payment_status, 'PAID');
  assert.equal(saved.attempt_status, 'PAID');
  assert.equal(saved.response_code, 'DEMO_PAID');
  assert.equal(saved.paid_at, String(now + 2));
  assert.equal(saved.attempt_paid_at, saved.paid_at);
  assert.equal(await stock('demo-confirm-black'), 6);
  assert.equal(await stock('demo-confirm-white'), 4);
  assert.equal(await total('demo-confirm'), 10);
});

test('simulated cancel restores multi-color and multi-size stock once and persists reason across reloads', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const now = Date.now();
  await fixture('demo-cancel', 8, 5);
  const input = parseOrderInput(body([
    line('demo-cancel', 2, 'Đen', 'M'),
    line('demo-cancel', 1, 'Đen', 'L'),
    line('demo-cancel', 2, 'Trắng', 'M'),
  ], { paymentMethod: 'VNPAY' }));
  const placed = await orderRepository.place(customer.id, input, { now, createPaymentRedirect: createDemoPaymentRedirect });
  const { txnRef } = placed.payment;
  assert.equal(await stock('demo-cancel-black'), 5);
  assert.equal(await stock('demo-cancel-white'), 3);
  assert.equal(await total('demo-cancel'), 8);

  // Other customer cannot cancel.
  assert.deepEqual(await paymentRepository.resolveDemo({ txnRef, action: 'cancel', ownerId: other.id }, () => now + 1), { kind: 'missing' });

  const results = await Promise.all([
    paymentRepository.resolveDemo({ txnRef, action: 'cancel', ownerId: customer.id }, () => now + 10),
    paymentRepository.resolveDemo({ txnRef, action: 'cancel', ownerId: customer.id }, () => now + 10),
    paymentRepository.resolveDemo({ txnRef, action: 'cancel', ownerId: customer.id }, () => now + 10),
  ]);
  assert.equal(results.filter(r => r.kind === 'completed' && r.changed).length, 1);
  for (const res of results) {
    assert.equal(res.kind, 'completed');
    assert.equal(res.status.paymentStatus, 'EXPIRED');
    assert.equal(res.status.orderStatus, 'CANCELLED');
    assert.equal(res.status.failureReason, 'cancelled');
  }
  assert.equal(await stock('demo-cancel-black'), 8);
  assert.equal(await stock('demo-cancel-white'), 5);
  assert.equal(await total('demo-cancel'), 13);
  const lifecycle = await row('SELECT status, updated_by, updated_source FROM order_lifecycle WHERE order_id = ?', placed.order.id);
  assert.deepEqual(lifecycle, { status: 'CANCELLED', updated_by: customer.id, updated_source: 'USER' });
  const reloaded = await paymentRepository.ownedStatus(customer.id, txnRef, () => now + 20);
  assert.equal(reloaded.paymentStatus, 'EXPIRED');
  assert.equal(reloaded.orderStatus, 'CANCELLED');
  assert.equal(reloaded.failureReason, 'cancelled');
});

test('late confirm at exact deadline expires transaction and restores stock once under SYSTEM lifecycle', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const now = Date.now();
  await fixture('demo-late', 6, 4);
  const input = parseOrderInput(body([line('demo-late', 2, 'Đen', 'M'), line('demo-late', 1, 'Trắng', 'M')], { paymentMethod: 'VNPAY' }));
  const placed = await orderRepository.place(customer.id, input, { now, createPaymentRedirect: createDemoPaymentRedirect });
  const { txnRef, expiresAt } = placed.payment;

  // At exact boundary now === expiresAt, confirm and concurrent expire both converge on EXPIRED + single restock.
  const races = await Promise.all([
    paymentRepository.resolveDemo({ txnRef, action: 'confirm', ownerId: customer.id }, () => expiresAt),
    paymentRepository.resolveDemo({ txnRef, action: 'expire' }, () => expiresAt),
    paymentRepository.resolveDemo({ txnRef, action: 'expire' }, () => expiresAt + 5),
  ]);
  assert.equal(races.filter(r => r.kind === 'completed' && r.changed).length, 1);
  for (const res of races) {
    assert.equal(res.kind, 'completed');
    assert.equal(res.status.paymentStatus, 'EXPIRED');
    assert.equal(res.status.orderStatus, 'CANCELLED');
    assert.equal(res.status.failureReason, 'expired');
  }
  assert.equal(await stock('demo-late-black'), 6);
  assert.equal(await stock('demo-late-white'), 4);
  assert.equal(await total('demo-late'), 10);
  const lifecycle = await row('SELECT status, updated_by, updated_source FROM order_lifecycle WHERE order_id = ?', placed.order.id);
  assert.deepEqual(lifecycle, { status: 'CANCELLED', updated_by: null, updated_source: 'SYSTEM' });
  const reloaded = await paymentRepository.ownedStatus(customer.id, txnRef, () => expiresAt + 10);
  assert.equal(reloaded.failureReason, 'expired');
});

test('concurrent confirm vs cancel before deadline settles atomically with matching stock invariant', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const now = Date.now();
  await fixture('demo-race', 5, 0);
  const input = parseOrderInput(body([line('demo-race', 2, 'Đen', 'M')], { paymentMethod: 'VNPAY' }));
  const placed = await orderRepository.place(customer.id, input, { now, createPaymentRedirect: createDemoPaymentRedirect });
  const { txnRef } = placed.payment;

  const [confirmRes, cancelRes] = await Promise.all([
    paymentRepository.resolveDemo({ txnRef, action: 'confirm', ownerId: customer.id }, () => now + 100),
    paymentRepository.resolveDemo({ txnRef, action: 'cancel', ownerId: customer.id }, () => now + 100),
  ]);
  assert.equal(confirmRes.kind, 'completed');
  assert.equal(cancelRes.kind, 'completed');
  assert.equal(Number(confirmRes.changed) + Number(cancelRes.changed), 1);
  assert.equal(confirmRes.status.paymentStatus, cancelRes.status.paymentStatus);
  if (confirmRes.status.paymentStatus === 'PAID') {
    assert.equal(await stock('demo-race-black'), 3);
    assert.equal((await row('SELECT status FROM order_lifecycle WHERE order_id = ?', placed.order.id)).status, 'PENDING');
  } else {
    assert.equal(confirmRes.status.paymentStatus, 'EXPIRED');
    assert.equal(confirmRes.status.failureReason, 'cancelled');
    assert.equal(await stock('demo-race-black'), 5);
    assert.equal((await row('SELECT status FROM order_lifecycle WHERE order_id = ?', placed.order.id)).status, 'CANCELLED');
  }
});

test('failed demo cancel or expire rolls back stock restoration atomically and succeeds cleanly on retry', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const now = Date.now();
  await fixture('demo-rb', 6, 3);
  const input = parseOrderInput(body([line('demo-rb', 2, 'Đen', 'M'), line('demo-rb', 1, 'Trắng', 'M')], { paymentMethod: 'VNPAY' }));
  const placed = await orderRepository.place(customer.id, input, { now, createPaymentRedirect: createDemoPaymentRedirect });
  const { txnRef, expiresAt } = placed.payment;

  await db.query(`ALTER TABLE order_lifecycle ADD CONSTRAINT taskfive_demo_rb_fail CHECK (order_id <> '${placed.order.id}' OR status <> 'CANCELLED')`);
  try {
    await assert.rejects(paymentRepository.resolveDemo({ txnRef, action: 'expire' }, () => expiresAt + 1));
    // Rollback must preserve original deducted stock and PENDING statuses.
    assert.equal(await stock('demo-rb-black'), 4);
    assert.equal(await stock('demo-rb-white'), 2);
    assert.equal(await total('demo-rb'), 6);
    const saved = await row('SELECT o.payment_status, p.status AS attempt_status, l.status AS order_status FROM orders o JOIN payment_attempts p ON p.order_id=o.id JOIN order_lifecycle l ON l.order_id=o.id WHERE o.id=?', placed.order.id);
    assert.deepEqual(saved, { payment_status: 'PENDING', attempt_status: 'PENDING', order_status: 'PENDING' });
  } finally {
    await db.query('ALTER TABLE order_lifecycle DROP CHECK taskfive_demo_rb_fail');
  }

  const repaired = await paymentRepository.resolveDemo({ txnRef, action: 'expire' }, () => expiresAt + 2);
  assert.equal(repaired.kind, 'completed');
  assert.equal(repaired.changed, true);
  assert.equal(repaired.status.paymentStatus, 'EXPIRED');
  assert.equal(await stock('demo-rb-black'), 6);
  assert.equal(await stock('demo-rb-white'), 3);
  assert.equal(await total('demo-rb'), 9);
});

test('local expiry sweeper expires due demo orders in batches, isolates faults, and ignores non-demo or future orders', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { createDemoExpirySweeper } = await import('../../lib/vnpay-demo-payment.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const baseNow = Date.now() - 600_000;
  await fixture('demo-sw', 10, 5);

  const due1 = await orderRepository.place(customer.id, parseOrderInput(body([line('demo-sw', 1, 'Đen', 'M')], { paymentMethod: 'VNPAY' })), { now: baseNow, createPaymentRedirect: createDemoPaymentRedirect });
  const dueFault = await orderRepository.place(customer.id, parseOrderInput(body([line('demo-sw', 1, 'Đen', 'M')], { paymentMethod: 'VNPAY' })), { now: baseNow + 1000, createPaymentRedirect: createDemoPaymentRedirect });
  const due2 = await orderRepository.place(customer.id, parseOrderInput(body([line('demo-sw', 1, 'Đen', 'M')], { paymentMethod: 'VNPAY' })), { now: baseNow + 2000, createPaymentRedirect: createDemoPaymentRedirect });
  const nonDemo = await orderRepository.place(customer.id, parseOrderInput(body([line('demo-sw', 1, 'Đen', 'M')], { paymentMethod: 'VNPAY' })), { now: baseNow + 3000, createPaymentRedirect: createDemoPaymentRedirect });
  await db.execute("UPDATE payment_attempts SET payment_url = 'https://sandbox.example.test/pay' WHERE order_id = ?", [nonDemo.order.id]);
  const legacyRef = nonDemo.payment.txnRef;
  assert.equal(await paymentRepository.demoAttempt(legacyRef, customer.id), null);
  for (const action of ['confirm', 'cancel', 'expire']) {
    assert.deepEqual(await paymentRepository.resolveDemo(
      { txnRef: legacyRef, action, ownerId: customer.id },
      () => nonDemo.payment.expiresAt - 1,
    ), { kind: 'missing' });
  }
  const future = await orderRepository.place(customer.id, parseOrderInput(body([line('demo-sw', 1, 'Đen', 'M')], { paymentMethod: 'VNPAY' })), { now: Date.now(), createPaymentRedirect: createDemoPaymentRedirect });
  assert.equal(await stock('demo-sw-black'), 5);

  const sweeper = createDemoExpirySweeper(
    { dueDemoRefs: paymentRepository.dueDemoRefs, resolve: paymentRepository.resolveDemo },
    () => Date.now(),
  );
  const demoEnv = { VNPAY_DEMO: '1', DATABASE_URL: process.env.TEST_DATABASE_URL, VNPAY_DEMO_SCAN_SECRET: 'a'.repeat(43) };

  await db.query(`ALTER TABLE order_lifecycle ADD CONSTRAINT taskfive_sweep_fail CHECK (order_id <> '${dueFault.order.id}' OR status <> 'CANCELLED')`);
  try {
    const pass1 = await sweeper({ env: demoEnv, batchSize: 2, maxBatches: 5 });
    assert.equal(pass1.failed, 1);
    assert.deepEqual(pass1.failedRefs, [dueFault.payment.txnRef]);
    assert.equal(pass1.expired >= 2, true);
    // due1 and due2 restored (5 + 2 = 7); dueFault, nonDemo, and future remain PENDING.
    assert.equal(await stock('demo-sw-black'), 7);
    assert.equal((await paymentRepository.ownedStatus(customer.id, due1.payment.txnRef)).paymentStatus, 'EXPIRED');
    assert.equal((await paymentRepository.ownedStatus(customer.id, due2.payment.txnRef)).paymentStatus, 'EXPIRED');
    assert.equal((await paymentRepository.ownedStatus(customer.id, dueFault.payment.txnRef)).paymentStatus, 'PENDING');
    assert.equal((await paymentRepository.ownedStatus(customer.id, nonDemo.payment.txnRef)).paymentStatus, 'PENDING');
    assert.equal((await paymentRepository.ownedStatus(customer.id, future.payment.txnRef)).paymentStatus, 'PENDING');
  } finally {
    await db.query('ALTER TABLE order_lifecycle DROP CHECK taskfive_sweep_fail');
  }

  // Catch-up pass expires dueFault once and leaves nonDemo/future intact.
  const pass2 = await sweeper({ env: demoEnv, batchSize: 5, maxBatches: 2 });
  assert.equal(pass2.expired, 1);
  assert.equal(pass2.failed, 0);
  assert.equal(await stock('demo-sw-black'), 8);
  assert.equal((await paymentRepository.ownedStatus(customer.id, dueFault.payment.txnRef)).paymentStatus, 'EXPIRED');

  // Re-running sweeper is idempotent and does not restock again.
  const pass3 = await sweeper({ env: demoEnv, batchSize: 5, maxBatches: 2 });
  assert.equal(pass3.expired, 0);
  assert.equal(await stock('demo-sw-black'), 8);
});

test('demo availability, localhost QR payload, read-only status/attempt lookups, and demo-disabled guard', async () => {
  const { orderRepository } = await import('../../lib/order-repository.ts');
  const { paymentRepository } = await import('../../lib/payment-repository.ts');
  const { vnpayAvailabilityGET, paymentStatusGET } = await import('../../lib/payment-api.ts');
  const { demoPaymentDecisions, getDemoPayment } = await import('../../lib/vnpay-demo-payment.ts');
  const { createDemoLocalQrPayload, createDemoQrDataUrl } = await import('../../lib/vnpay-demo-qr.ts');
  await fixture('demo-http', 5, 0);
  const now = Date.now();
  const placed = await orderRepository.place(customer.id, parseOrderInput(body([line('demo-http', 1, 'Đen', 'M')], { paymentMethod: 'VNPAY' })), { now, createPaymentRedirect: createDemoPaymentRedirect });
  const { txnRef } = placed.payment;

  const keys = ['VNPAY_DEMO', 'VNPAY_DEMO_SCAN_SECRET', 'VNPAY_DEMO_PUBLIC_ORIGIN'];
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  try {
    // Demo disabled -> availability false and VNPAY checkout unavailable.
    delete process.env.VNPAY_DEMO;
    delete process.env.VNPAY_DEMO_PUBLIC_ORIGIN;
    const offBody = await vnpayAvailabilityGET().json();
    assert.equal(offBody.available, false);
    assert.equal(offBody.demo, false);

    // Localhost demo mode (no VNPAY_DEMO_PUBLIC_ORIGIN) -> available in localhost mode, local QR payload builds SVG.
    process.env.VNPAY_DEMO = '1';
    process.env.VNPAY_DEMO_SCAN_SECRET = 'a'.repeat(43);
    const onBody = await vnpayAvailabilityGET().json();
    assert.deepEqual(onBody, { available: true, demo: true, mode: 'localhost' });

    const attempt = await getDemoPayment(txnRef, customer.id);
    assert.equal(attempt?.amount, placed.order.total);
    assert.equal(await getDemoPayment(txnRef, other.id), null);
    const qrPayload = createDemoLocalQrPayload({ orderId: attempt.orderId, txnRef, amount: attempt.amount });
    const qrDataUrl = await createDemoQrDataUrl(qrPayload);
    assert.match(qrDataUrl, /^data:image\/svg\+xml;base64,/);

    // Expired GET status and getDemoPayment stay strictly read-only (no DB mutation on GET).
    await db.execute('UPDATE payment_attempts SET expires_at = ? WHERE txn_ref = ?', [now - 1000, txnRef]);
    const statusRes = await paymentStatusGET(new Request(`${origin}/api/payments/vnpay/status?txnRef=${txnRef}`, { headers: { Cookie: customerCookie } }));
    assert.equal(statusRes.status, 200);
    assert.equal((await statusRes.json()).data.paymentStatus, 'PENDING');
    assert.equal((await getDemoPayment(txnRef, customer.id)).status, 'PENDING');
    assert.equal(await stock('demo-http-black'), 4);

    // Confirm decision after expiry atomically expires and restores stock once.
    const lateConfirm = await demoPaymentDecisions.confirm(txnRef, customer.id);
    assert.equal(lateConfirm.kind, 'completed');
    assert.equal(lateConfirm.changed, true);
    assert.equal(lateConfirm.status.paymentStatus, 'EXPIRED');
    assert.equal(lateConfirm.status.failureReason, 'expired');
    assert.equal(await stock('demo-http-black'), 5);
  } finally {
    for (const key of keys) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
});

test('payment status is private and does not disclose another customer transaction', async () => {
  const { paymentStatusGET } = await import('../../lib/payment-api.ts');
  const { orderRepository } = await import('../../lib/order-repository.ts');
  await fixture('vnpay-owned');
  const now = Date.now();
  const placed=await orderRepository.place(customer.id,parseOrderInput(body([line('vnpay-owned')],{paymentMethod:'VNPAY'})),{ now, createPaymentRedirect: createDemoPaymentRedirect });
  const url=`http://local.test/api/payments/vnpay/status?txnRef=${placed.payment.txnRef}`;
  assert.equal((await paymentStatusGET(new Request(url))).status,401);
  assert.equal((await paymentStatusGET(new Request(url,{headers:{Cookie:await cookie(other.id)}}))).status,404);
  const response=await paymentStatusGET(new Request(url,{headers:{Cookie:customerCookie}}));
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  const payload=await response.json();
  assert.equal(payload.data.orderId,placed.order.id);
  assert.equal(payload.data.paymentStatus,'PENDING');
  assert.equal(payload.data.amount,placed.order.total);
  assert.equal(typeof payload.data.serverTime,'number');
  assert.equal(payload.data.failureReason,null);
  assert.equal(JSON.stringify(payload).includes(placed.payment.paymentUrl),false);
});
