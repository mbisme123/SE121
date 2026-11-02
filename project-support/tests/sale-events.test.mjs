import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import sharp from "sharp";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
if (!new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")) throw new Error("Tests require a dedicated _test database");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const {
  EventOverlapError,
  InvalidSaleEventBannerError,
  SaleEventNotFoundError,
  SaleEventProductNotFoundError,
  calculateSalePrice,
  parseSaleEventInput,
  saleEventStatus,
} = await import("../../lib/sale-events.ts");
const { createSaleEventService } = await import("../../lib/sale-event-service.ts");
const { saleEventRepository } = await import("../../lib/sale-event-repository.ts");
const { getPool, runMigrations } = await import("../../lib/database.ts");
const { imageEncoder } = await import("../../lib/image-encoder.ts");

const db = getPool();
const prefix = `sale_${randomBytes(5).toString("hex")}`;
const ids = {
  overlap: `${prefix}_overlap`,
  adjacent: `${prefix}_adjacent`,
  cascade: `${prefix}_cascade`,
  rollback: `${prefix}_rollback`,
};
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
});

after(async () => {
  await db.execute("DELETE FROM sale_events WHERE id LIKE ?", [`${prefix}%`]);
  await db.execute("DELETE FROM inventory WHERE id LIKE ?", [`${prefix}%`]);
  await db.end();
});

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

test("sale event service injects one clock value, encodes banners, and reports missing events", async () => {
  const calls = [];
  let clocks = 0;
  const repository = {
    async list(page, now) { calls.push(["list", page, now]); return { events: [], total: 0, page, totalPages: 1, serverTime: now }; },
    async create(id, input, banner, createdAt, now) { calls.push(["create", id, input, [...banner], createdAt, now]); return { id }; },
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
  assert.equal((await service.create(baseInput("product"), new File(["banner"], "banner.png", { type: "image/png" }))).id, "event-id");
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

test("sale event repository allows adjacent schedules and rejects stable overlap IDs", async () => {
  const now = 1_700_000_000_000;
  await saleEventRepository.create(`${prefix}_first`, baseInput(ids.overlap), new Uint8Array([1]), now, now);
  await saleEventRepository.create(`${prefix}_adjacent_ok`, baseInput(ids.overlap, {
    startsAt: 1_800_086_400_000, endsAt: 1_800_172_800_000,
  }), new Uint8Array([2]), now + 1, now);
  await assert.rejects(
    saleEventRepository.create(`${prefix}_overlap_bad`, baseInput(ids.overlap, {
      startsAt: 1_800_000_000_001, endsAt: 1_800_086_399_999,
    }), new Uint8Array([3]), now + 2, now),
    error => error instanceof EventOverlapError && assert.deepEqual(error.productIds, [ids.overlap]) === undefined,
  );
  await saleEventRepository.create(`${prefix}_disabled`, baseInput(ids.overlap, { enabled: false }), new Uint8Array([4]), now + 3, now);
  await assert.rejects(
    saleEventRepository.replace(`${prefix}_disabled`, baseInput(ids.overlap), undefined, now),
    error => error instanceof EventOverlapError && assert.deepEqual(error.productIds, [ids.overlap]) === undefined,
  );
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

test("sale event concurrency serializes competing enabled schedules for one product", async () => {
  const now = 1_700_000_000_000;
  const results = await Promise.allSettled([
    saleEventRepository.create(`${prefix}_race_a`, baseInput(ids.adjacent), new Uint8Array([1]), now, now),
    saleEventRepository.create(`${prefix}_race_b`, baseInput(ids.adjacent), new Uint8Array([2]), now + 1, now),
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), ["fulfilled", "rejected"]);
  const failure = results.find(result => result.status === "rejected").reason;
  assert.ok(failure instanceof EventOverlapError);
  assert.deepEqual(failure.productIds, [ids.adjacent]);
  const [rows] = await db.execute("SELECT id FROM sale_events WHERE id IN (?, ?)", [`${prefix}_race_a`, `${prefix}_race_b`]);
  assert.equal(rows.length, 1);
});
