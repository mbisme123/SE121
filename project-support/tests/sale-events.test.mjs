import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import sharp from "sharp";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
if (!new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")) throw new Error("Tests require a dedicated _test database");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const {
  InvalidSaleEventBannerError,
  SaleEventNotFoundError,
  SaleEventProductNotFoundError,
  calculateSalePrice,
  compareSaleEventPriority,
  formatOverlapWarningMessage,
  parseSaleEventInput,
  pickWinningSalePrices,
  saleEventStatus,
} = await import("../../lib/sale-events.ts");
const { createSaleEventService } = await import("../../lib/sale-event-service.ts");
const { saleEventRepository } = await import("../../lib/sale-event-repository.ts");
const { getPool, runMigrations } = await import("../../lib/database.ts");
const { imageEncoder } = await import("../../lib/image-encoder.ts");
const { listSaleEvents, createSaleEvent, replaceSaleEvent, deleteSaleEvent, adminSaleEventBanner } = await import("../../lib/sale-event-api.ts");
const { createManagedUser, createUser, createSession } = await import("../../lib/auth-server.ts");

const db = getPool();
const prefix = `sale_${randomBytes(5).toString("hex")}`;
const ids = {
  overlap: `${prefix}_overlap`,
  adjacent: `${prefix}_adjacent`,
  cascade: `${prefix}_cascade`,
  rollback: `${prefix}_rollback`,
};
const origin = "http://local.test";
let adminCookie;
let customerCookie;
let bannerFile;
const baseInput = (productId, overrides = {}) => ({
  title: "Ưu đãi cuối tuần",
  description: "Giảm riêng cho sản phẩm chọn lọc",
  startsAt: 1_800_000_000_000,
  endsAt: 1_800_086_400_000,
  enabled: true,
  products: [{ productId, discountPercent: 25 }],
  ...overrides,
});
const insertProduct = id => db.execute(`INSERT INTO inventory
  (id,name,category,quantity,price,fabric,care,search_text,gender)
  VALUES (?, ?, 'Áo thun', 0, 200000, 'Cotton', 'Giặt nhẹ', ?, 'Unisex')`, [id, `Sản phẩm ${id}`, id]);

before(async () => {
  await runMigrations();
  await Promise.all(Object.values(ids).map(insertProduct));
  const admin = await createManagedUser({ fullName: "Admin Event", email: `${prefix}.admin@gmail.com`, passwordHash: "fixture", role: "ADMIN", birthDate: "1990-01-01", phone: "0901234567", address: "12 Nguyễn Huệ" });
  const customer = await createUser({ fullName: "Khách Event", email: `${prefix}.customer@gmail.com`, passwordHash: "fixture" });
  adminCookie = `forme_session=${await createSession(admin.id)}`;
  customerCookie = `forme_session=${await createSession(customer.id)}`;
  const png = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#ff0000" } }).png().toBuffer();
  bannerFile = new File([png], "banner.png", { type: "image/png" });
});

after(async () => {
  await db.execute("DELETE FROM sale_events WHERE id LIKE ?", [`${prefix}%`]);
  await db.execute("DELETE FROM sale_events WHERE title LIKE ?", [`${prefix}%`]);
  await db.execute("DELETE FROM inventory WHERE id LIKE ?", [`${prefix}%`]);
  await db.execute("DELETE FROM users WHERE email IN (?, ?)", [`${prefix}.admin@gmail.com`, `${prefix}.customer@gmail.com`]);
  await db.end();
});

const eventContext = id => ({ params: Promise.resolve({ id }) });
function eventRequest(method, path = "", input, banner = bannerFile, cookie = adminCookie, requestOrigin = origin) {
  const headers = { Origin: requestOrigin, Cookie: cookie };
  if (method === "GET" || method === "DELETE") return new Request(`${origin}/api/admin/events${path}`, { method, headers });
  const form = new FormData();
  if (input !== undefined) form.set("data", typeof input === "string" ? input : JSON.stringify(input));
  if (banner !== undefined && banner !== null) form.set("banner", banner);
  return new Request(`${origin}/api/admin/events${path}`, { method, headers, body: form });
}

test("sale event domain normalizes create input and requires complete replace input", () => {
  const created = parseSaleEventInput({
    title: "  Sale  ", description: "   ", startsAt: -62_135_596_800_000,
    endsAt: -62_135_596_799_000, products: [{ productId: "p-1", discountPercent: 25 }],
    productName: "ignored", basePrice: 1,
  }, "create");
  assert.deepEqual(created, {
    title: "Sale", description: null, startsAt: -62_135_596_800_000,
    endsAt: -62_135_596_799_000, enabled: true,
    products: [{ productId: "p-1", discountPercent: 25 }],
  });
  assert.equal(parseSaleEventInput({ ...created, enabled: undefined }, "replace"), null);
  assert.equal(parseSaleEventInput({ ...created, products: undefined }, "replace"), null);
});

test("sale event domain rejects invalid text, time, products and enabled empty events", () => {
  const valid = baseInput("product");
  const invalid = [
    { ...valid, title: "x" },
    { ...valid, description: "x".repeat(501) },
    { ...valid, startsAt: 1.5 },
    { ...valid, startsAt: -62_135_596_800_001 },
    { ...valid, endsAt: 253_402_300_800_000 },
    { ...valid, startsAt: valid.endsAt },
    { ...valid, enabled: "true" },
    { ...valid, products: [] },
    { ...valid, products: [{ productId: "", discountPercent: 25 }] },
    { ...valid, products: [{ productId: "x".repeat(101), discountPercent: 25 }] },
    { ...valid, products: [{ productId: "product", discountPercent: 0 }] },
    { ...valid, products: [{ productId: "product", discountPercent: 100 }] },
    { ...valid, products: [{ productId: "product", discountPercent: 1.5 }] },
    { ...valid, products: [{ productId: "product", discountPercent: "25" }] },
    { ...valid, products: [{ productId: "product", discountPercent: 25 }, { productId: "product", discountPercent: 30 }] },
    { ...valid, products: Array.from({ length: 101 }, (_, index) => ({ productId: `p-${index}`, discountPercent: 25 })) },
  ];
  for (const input of invalid) assert.equal(parseSaleEventInput(input, "create"), null, JSON.stringify(input));
  assert.deepEqual(parseSaleEventInput({ ...valid, enabled: false, products: [] }, "replace")?.products, []);
});

test("sale event domain derives all status boundaries from one supplied time", () => {
  const event = { startsAt: 1000, endsAt: 2000, enabled: true };
  assert.equal(saleEventStatus({ ...event, enabled: false }, 1500), "DISABLED");
  assert.equal(saleEventStatus(event, 999), "UPCOMING");
  assert.equal(saleEventStatus(event, 1000), "ACTIVE");
  assert.equal(saleEventStatus(event, 1999), "ACTIVE");
  assert.equal(saleEventStatus(event, 2000), "ENDED");
});

test("sale event domain rounds whole-dong sale prices without floating point drift", () => {
  assert.equal(calculateSalePrice(200000, 25), 150000);
  assert.equal(calculateSalePrice(101, 25), 76);
  assert.equal(calculateSalePrice(1, 99), 1);
  assert.throws(() => calculateSalePrice(0, 25), RangeError);
  assert.throws(() => calculateSalePrice(100, 100), RangeError);
});

test("sale event priority picks highest discount, then later startsAt, then larger eventId", () => {
  const candidates = [
    { productId: "p1", eventId: "evt_a", discountPercent: 20, startsAt: 1000 },
    { productId: "p1", eventId: "evt_b", discountPercent: 30, startsAt: 500 },
    { productId: "p2", eventId: "evt_early", discountPercent: 25, startsAt: 1000 },
    { productId: "p2", eventId: "evt_late", discountPercent: 25, startsAt: 2000 },
    { productId: "p3", eventId: "evt_01", discountPercent: 25, startsAt: 2000 },
    { productId: "p3", eventId: "evt_02", discountPercent: 25, startsAt: 2000 },
  ];
  assert.ok(compareSaleEventPriority(candidates[1], candidates[0]) < 0);
  assert.ok(compareSaleEventPriority(candidates[3], candidates[2]) < 0);
  assert.ok(compareSaleEventPriority(candidates[5], candidates[4]) < 0);

  const winners = pickWinningSalePrices(candidates);
  assert.equal(winners.get("p1")?.eventId, "evt_b");
  assert.equal(winners.get("p2")?.eventId, "evt_late");
  assert.equal(winners.get("p3")?.eventId, "evt_02");

  const warningText = formatOverlapWarningMessage([{
    productId: "p1",
    productName: "Áo Linen",
    events: [
      { eventId: "evt_a", title: "Event A", discountPercent: 20, startsAt: 1000, endsAt: 2000 },
      { eventId: "evt_b", title: "Event B", discountPercent: 30, startsAt: 1200, endsAt: 1800 },
    ],
  }]);
  assert.ok(warningText.includes("Áo Linen"));
  assert.ok(warningText.includes("Event A"));
  assert.ok(warningText.includes("Event B"));
  assert.equal(formatOverlapWarningMessage([]), "");
});

test("sale event service injects one clock value, encodes banners, and reports missing events", async () => {
  const calls = [];
  let clocks = 0;
  const repository = {
    async list(page, now) { calls.push(["list", page, now]); return { events: [], total: 0, page, totalPages: 1, serverTime: now }; },
    async create(id, input, banner, createdAt, now) { calls.push(["create", id, input, [...banner], createdAt, now]); return { event: { id }, warnings: [] }; },
    async replace() { return null; },
    async remove() { return false; },
    async banner() { return undefined; },
  };
  const service = createSaleEventService({
    repository,
    encodeBanner: async (_file, options) => options.maxWidth === 1600 && options.maxHeight === 1600 ? new Uint8Array([7]) : null,
    generateId: () => "event-id",
    clock: () => 1000 + ++clocks,
  });
  assert.equal((await service.list(2)).serverTime, 1001);
  assert.equal((await service.create(baseInput("product"), new File(["banner"], "banner.png", { type: "image/png" }))).event.id, "event-id");
  assert.deepEqual(calls[1].slice(0, 2), ["create", "event-id"]);
  assert.equal(calls[1][4], calls[1][5]);
  await assert.rejects(service.replace("missing", baseInput("product")), SaleEventNotFoundError);
  await assert.rejects(service.remove("missing"), SaleEventNotFoundError);
  const invalid = createSaleEventService({ repository, encodeBanner: async () => null, generateId: () => "x", clock: () => 1 });
  await assert.rejects(invalid.create(baseInput("product"), new File(["x"], "x.png", { type: "image/png" })), InvalidSaleEventBannerError);
});

test("sale event banner encoding reuses image validation with a configurable bounding box", async () => {
  const png = await sharp({ create: { width: 100, height: 50, channels: 3, background: "#ffffff" } }).png().toBuffer();
  const encoded = await imageEncoder.encode(new File([png], "banner.png", { type: "image/png" }), { maxWidth: 20, maxHeight: 20 });
  assert.ok(encoded);
  const metadata = await sharp(encoded).metadata();
  assert.deepEqual([metadata.width, metadata.height, metadata.format], [20, 10, "webp"]);
});

test("sale event repository allows overlapping enabled schedules and returns non-blocking overlap warnings", async () => {
  const now = 1_700_000_000_000;
  const first = await saleEventRepository.create(`${prefix}_first`, baseInput(ids.overlap, { title: "Event Gốc" }), new Uint8Array([1]), now, now);
  assert.deepEqual(first.warnings, []);

  const adjacent = await saleEventRepository.create(`${prefix}_adjacent_ok`, baseInput(ids.overlap, {
    title: "Event Liền Kề",
    startsAt: 1_800_086_400_000, endsAt: 1_800_172_800_000,
  }), new Uint8Array([2]), now + 1, now);
  assert.deepEqual(adjacent.warnings, []);

  const overlapping = await saleEventRepository.create(`${prefix}_overlap_ok`, baseInput(ids.overlap, {
    title: "Event Trùng Lịch",
    startsAt: 1_800_000_000_001, endsAt: 1_800_086_399_999,
    products: [{ productId: ids.overlap, discountPercent: 35 }],
  }), new Uint8Array([3]), now + 2, now);
  assert.equal(overlapping.event.id, `${prefix}_overlap_ok`);
  assert.equal(overlapping.warnings.length, 1);
  assert.equal(overlapping.warnings[0].productId, ids.overlap);
  assert.equal(overlapping.warnings[0].productName, `Sản phẩm ${ids.overlap}`);
  assert.deepEqual(overlapping.warnings[0].events.map(e => [e.eventId, e.title, e.discountPercent]), [
    [`${prefix}_first`, "Event Gốc", 25],
  ]);

  const disabled = await saleEventRepository.create(`${prefix}_disabled`, baseInput(ids.overlap, { title: "Event Đang Tắt", enabled: false }), new Uint8Array([4]), now + 3, now);
  assert.deepEqual(disabled.warnings, []);

  const reenabled = await saleEventRepository.replace(`${prefix}_disabled`, baseInput(ids.overlap, { title: "Event Bật Lại", enabled: true }), undefined, now);
  assert.equal(reenabled.event.enabled, true);
  assert.equal(reenabled.warnings.length, 1);
  assert.deepEqual(reenabled.warnings[0].events.map(e => e.eventId), [`${prefix}_overlap_ok`, `${prefix}_first`]);
});

test("sale event repository rejects missing products and rolls back failed child writes", async () => {
  const now = 1_700_000_000_000;
  await assert.rejects(
    saleEventRepository.create(`${prefix}_missing`, baseInput(`${prefix}_not_found`), new Uint8Array([1]), now, now),
    error => error instanceof SaleEventProductNotFoundError && assert.deepEqual(error.productIds, [`${prefix}_not_found`]) === undefined,
  );
  const constraint = `${prefix}_write_failure`;
  await db.query(`ALTER TABLE sale_event_products ADD CONSTRAINT ${constraint} CHECK (event_id <> '${prefix}_write_failure')`);
  try {
    await assert.rejects(saleEventRepository.create(`${prefix}_write_failure`, baseInput(ids.rollback), new Uint8Array([1]), now, now));
    const [rows] = await db.execute("SELECT id FROM sale_events WHERE id = ?", [`${prefix}_write_failure`]);
    assert.equal(rows.length, 0);
  } finally {
    await db.query(`ALTER TABLE sale_event_products DROP CHECK ${constraint}`);
  }
});

test("sale event repository preserves an enabled empty event after inventory cascade", async () => {
  const now = 1_800_000_000_100;
  await saleEventRepository.create(`${prefix}_cascade_event`, baseInput(ids.cascade), new Uint8Array([1]), now, now);
  await db.execute("DELETE FROM inventory WHERE id = ?", [ids.cascade]);
  const page = await saleEventRepository.list(1, now);
  const event = page.events.find(item => item.id === `${prefix}_cascade_event`);
  assert.equal(event.status, "ACTIVE");
  assert.deepEqual(event.products, []);
});

test("sale event concurrency allows competing enabled schedules for one product without deadlock", async () => {
  const now = 1_700_000_000_000;
  const results = await Promise.allSettled([
    saleEventRepository.create(`${prefix}_race_a`, baseInput(ids.adjacent, { title: "Race A" }), new Uint8Array([1]), now, now),
    saleEventRepository.create(`${prefix}_race_b`, baseInput(ids.adjacent, { title: "Race B" }), new Uint8Array([2]), now + 1, now),
  ]);
  assert.deepEqual(results.map(result => result.status), ["fulfilled", "fulfilled"]);
  const [rows] = await db.execute("SELECT id FROM sale_events WHERE id IN (?, ?)", [`${prefix}_race_a`, `${prefix}_race_b`]);
  assert.equal(rows.length, 2);
  const warningsCount = results.reduce((sum, result) => sum + result.value.warnings.length, 0);
  assert.equal(warningsCount, 1);
});

test("sale event admin API authorizes before parsing and enforces same-origin writes", async () => {
  const input = baseInput(ids.rollback, { title: `${prefix} auth` });
  for (const [cookie, status] of [["", 401], [customerCookie, 403]]) {
    assert.equal((await listSaleEvents(eventRequest("GET", "", undefined, undefined, cookie))).status, status);
    assert.equal((await createSaleEvent(eventRequest("POST", "", "not-json", bannerFile, cookie))).status, status);
    assert.equal((await replaceSaleEvent(eventRequest("PATCH", "/missing", "not-json", bannerFile, cookie), eventContext("missing"))).status, status);
    assert.equal((await deleteSaleEvent(eventRequest("DELETE", "/missing", undefined, undefined, cookie), eventContext("missing"))).status, status);
    assert.equal((await adminSaleEventBanner(eventRequest("GET", "/missing/banner", undefined, undefined, cookie), eventContext("missing"))).status, status);
  }
  for (const [handler, method] of [[createSaleEvent, "POST"], [replaceSaleEvent, "PATCH"], [deleteSaleEvent, "DELETE"]]) {
    assert.equal((await handler(eventRequest(method, "/missing", input, bannerFile, adminCookie, "https://evil.test"), eventContext("missing"))).status, 403);
  }
});

test("sale event admin API validates list query and bounded multipart input", async () => {
  for (const query of ["?page=0", "?page=1.5", "?page=1000001", "?page=1&page=2", "?q=x"])
    assert.equal((await listSaleEvents(eventRequest("GET", query))).status, 422, query);
  const input = baseInput(ids.rollback, { title: `${prefix} limits` });
  assert.equal((await createSaleEvent(eventRequest("POST", "", input, null))).status, 422);
  assert.equal((await createSaleEvent(eventRequest("POST", "", input, new File(["not an image"], "fake.png", { type: "image/png" })))).status, 422);
  assert.equal((await createSaleEvent(eventRequest("POST", "", input, new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.png", { type: "image/png" })))).status, 422);
  const frames = await Promise.all(["#00ff00", "#0000ff"].map(background => sharp({ create: { width: 8, height: 8, channels: 3, background } }).png().toBuffer()));
  const animated = await sharp(frames, { join: { animated: true } }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
  assert.equal((await createSaleEvent(eventRequest("POST", "", input, new File([animated], "animated.webp", { type: "image/webp" })))).status, 422);
  const oversizedMetadata = JSON.stringify({ ...input, ignored: "á".repeat(16_100) });
  assert.equal((await createSaleEvent(eventRequest("POST", "", oversizedMetadata))).status, 422);
  const declaredTooLarge = new Request(`${origin}/api/admin/events`, { method: "POST", headers: {
    Origin: origin, Cookie: adminCookie, "Content-Type": "multipart/form-data; boundary=x", "Content-Length": String(6 * 1024 * 1024 + 1),
  }, body: "--x--\r\n" });
  assert.equal((await createSaleEvent(declaredTooLarge)).status, 422);
});

test("sale event admin API creates, lists, replaces, previews and deletes events", async () => {
  const input = baseInput(ids.rollback, { title: `${prefix} CRUD`, enabled: false });
  let response = await createSaleEvent(eventRequest("POST", "", input));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  let event = (await response.json()).data.event;
  assert.equal(event.bannerUrl, `/api/admin/events/${event.id}/banner`);
  assert.equal(event.products[0].productName, `Sản phẩm ${ids.rollback}`);
  assert.equal(event.products[0].basePrice, 200000);

  response = await adminSaleEventBanner(eventRequest("GET", `/${event.id}/banner`), eventContext(event.id));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const originalBanner = Buffer.from(await response.arrayBuffer());

  response = await replaceSaleEvent(eventRequest("PATCH", `/${event.id}`, { ...input, title: `${prefix} Updated` }, null), eventContext(event.id));
  assert.equal(response.status, 200);
  event = (await response.json()).data.event;
  assert.equal(event.title, `${prefix} Updated`);
  response = await adminSaleEventBanner(eventRequest("GET", `/${event.id}/banner`), eventContext(event.id));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), originalBanner);

  response = await listSaleEvents(eventRequest("GET", "?page=1"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.ok((await response.json()).data.events.some(item => item.id === event.id));
  assert.equal((await deleteSaleEvent(eventRequest("DELETE", `/${event.id}`), eventContext(event.id))).status, 200);
  assert.equal((await deleteSaleEvent(eventRequest("DELETE", `/${event.id}`), eventContext(event.id))).status, 404);
  assert.equal((await replaceSaleEvent(eventRequest("PATCH", `/${event.id}`, input, null), eventContext(event.id))).status, 404);
  assert.equal((await adminSaleEventBanner(eventRequest("GET", `/${event.id}/banner`), eventContext(event.id))).status, 404);
});

test("sale event admin API saves overlapping events with warnings and returns generic storage failures", async () => {
  const first = baseInput(ids.rollback, { title: `${prefix} overlap first`, startsAt: 2_000_000_000_000, endsAt: 2_000_000_100_000, products: [{ productId: ids.rollback, discountPercent: 20 }] });
  const second = baseInput(ids.rollback, { title: `${prefix} overlap second`, startsAt: 2_000_000_050_000, endsAt: 2_000_000_200_000, products: [{ productId: ids.rollback, discountPercent: 30 }] });
  const firstRes = await createSaleEvent(eventRequest("POST", "", first));
  assert.equal(firstRes.status, 201);
  const firstBody = await firstRes.json();
  assert.deepEqual(firstBody.data.warnings, []);

  let response = await createSaleEvent(eventRequest("POST", "", second));
  assert.equal(response.status, 201);
  const secondBody = await response.json();
  assert.equal(secondBody.data.event.title, `${prefix} overlap second`);
  assert.equal(secondBody.data.warnings.length, 1);
  assert.equal(secondBody.data.warnings[0].productId, ids.rollback);
  assert.equal(secondBody.data.warnings[0].productName, `Sản phẩm ${ids.rollback}`);
  assert.equal(secondBody.data.warnings[0].events[0].eventId, firstBody.data.event.id);
  assert.equal(secondBody.data.warnings[0].events[0].title, `${prefix} overlap first`);

  const constraint = `${prefix}_api_failure`;
  await db.query(`ALTER TABLE sale_events ADD CONSTRAINT ${constraint} CHECK (title <> '${prefix} API failure')`);
  try {
    response = await createSaleEvent(eventRequest("POST", "", baseInput(ids.adjacent, { title: `${prefix} API failure`, enabled: false })));
    assert.equal(response.status, 500);
    const serialized = JSON.stringify(await response.json());
    assert.equal(serialized.includes("CHECK"), false);
    assert.equal(serialized.includes(constraint), false);
  } finally {
    await db.query(`ALTER TABLE sale_events DROP CHECK ${constraint}`);
  }
});

test("sale event admin API pages twenty newest events with stable ordering", async () => {
  const now = 2_100_000_000_000;
  for (let index = 0; index < 21; index++) {
    const id = `${prefix}_page_${String(index).padStart(2, "0")}`;
    await saleEventRepository.create(id, baseInput(ids.adjacent, { title: `${prefix} page ${index}`, enabled: false }), new Uint8Array([index]), now + index, now);
  }
  const response = await listSaleEvents(eventRequest("GET", "?page=1"));
  const data = (await response.json()).data;
  assert.equal(data.events.length, 20);
  assert.deepEqual(data.events.map(event => event.id), Array.from({ length: 20 }, (_, index) => `${prefix}_page_${String(20 - index).padStart(2, "0")}`));
  assert.ok(data.total >= 21);
  assert.equal(data.page, 1);
  assert.ok(data.totalPages >= 2);
  assert.ok(Number.isSafeInteger(data.serverTime));
});
