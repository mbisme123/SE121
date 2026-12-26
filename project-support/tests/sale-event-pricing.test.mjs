import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
if (!new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")) throw new Error("Tests require a dedicated _test database");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { getPool, runMigrations } = await import("../../lib/database.ts");
const { saleEventRepository, saleEventCatalogReader } = await import("../../lib/sale-event-repository.ts");
const { createCatalogService } = await import("../../lib/catalog-service.ts");
const { filterCatalogProducts, defaultCatalogFilters } = await import("../../lib/catalog.ts");
const { catalogGET, publicSaleEventBanner, publicSaleEventBannerGET } = await import("../../lib/store-catalog.ts");

const db = getPool();
const prefix = `pricing_${randomBytes(5).toString("hex")}`;
const origin = "http://local.test";
const product = suffix => `${prefix}_${suffix}`;
const event = suffix => `${prefix}_event_${suffix}`;
const products = {
  a: product("a"),
  b: product("b"),
  one: product("one"),
  unpublished: product("unpublished"),
};

async function insertProduct(id, price, published = true) {
  await db.execute(`INSERT INTO inventory (id,name,category,quantity,price,fabric,care,search_text,gender)
    VALUES (?, ?, 'Áo thun', ?, ?, 'Cotton', 'Giặt nhẹ', ?, 'Unisex')`, [id, `Sản phẩm ${id}`, published ? 1 : 0, price, id]);
  if (!published) return;
  await db.execute(`INSERT INTO inventory_colors (id,inventory_id,name,hex,image,quantity,position)
    VALUES (?, ?, 'Đen', '#000000', ?, 1, 0)`, [`${id}_color`, id, Buffer.from([1])]);
  await db.execute("INSERT INTO inventory_color_sizes (color_id,size,quantity,warning_quantity) VALUES (?, 'M', 1, 0)", [`${id}_color`]);
}

const input = (productId, discountPercent, startsAt, endsAt, overrides = {}) => ({
  title: `Event ${productId}`,
  description: `Giới thiệu ${productId}`,
  startsAt,
  endsAt,
  enabled: true,
  products: productId ? [{ productId, discountPercent }] : [],
  ...overrides,
});

before(async () => {
  await runMigrations();
  await insertProduct(products.a, 200000);
  await insertProduct(products.b, 101);
  await insertProduct(products.one, 1);
  await insertProduct(products.unpublished, 300000, false);
  await saleEventRepository.create(event("a"), input(products.a, 25, 900, 2000, { title: "Ưu đãi A" }), new Uint8Array([11]), 10, 1000);
  await saleEventRepository.create(event("b"), input(products.b, 25, 1000, 2000, { title: "Ưu đãi B" }), new Uint8Array([12]), 11, 1000);
  await saleEventRepository.create(event("one"), input(products.one, 99, 1000, 2000, { title: "Không giảm thật" }), new Uint8Array([13]), 12, 1000);
  await saleEventRepository.create(event("unpublished"), input(products.unpublished, 20, 1100, 2100, { title: "Chưa công khai" }), new Uint8Array([14]), 13, 1000);
  await saleEventRepository.create(event("empty"), input(null, 20, 1200, 2200, { title: "Event rỗng" }), new Uint8Array([15]), 14, 1000);
  await saleEventRepository.create(event("disabled"), input(products.a, 50, 800, 2300, { title: "Đã tắt", enabled: false }), new Uint8Array([16]), 15, 1000);
});

after(async () => {
  await db.execute("DELETE FROM sale_events WHERE id LIKE ?", [`${prefix}%`]);
  await db.execute("DELETE FROM inventory WHERE id LIKE ?", [`${prefix}%`]);
  await db.end();
});

const catalogAt = now => createCatalogService(saleEventCatalogReader, () => now).getCatalog();

test("sale event pricing uses half-open clock boundaries and per-product discounts", async () => {
  let data = await catalogAt(899);
  assert.equal(data.products.find(item => item.id === products.a).price, 200000);
  assert.equal(data.products.find(item => item.id === products.a).saleEvent, undefined);

  data = await catalogAt(1000);
  const a = data.products.find(item => item.id === products.a);
  const b = data.products.find(item => item.id === products.b);
  const one = data.products.find(item => item.id === products.one);
  assert.deepEqual([a.price, a.original, a.saleEvent.discountPercent], [150000, 200000, 25]);
  assert.deepEqual([b.price, b.original, b.saleEvent.discountPercent], [76, 101, 25]);
  assert.equal(one.price, 1);
  assert.equal(one.original, undefined);
  assert.equal(one.saleEvent, undefined);

  data = await catalogAt(2000);
  assert.equal(data.products.find(item => item.id === products.a).price, 200000);
  assert.equal(data.products.find(item => item.id === products.a).original, undefined);
});

test("sale event catalog exposes only public real discounts in stable banner order", async () => {
  const data = await catalogAt(1500);
  assert.deepEqual(data.events.map(item => item.id), [event("b"), event("a")]);
  assert.deepEqual(data.events.map(item => item.bannerUrl), [
    `/api/events/${encodeURIComponent(event("b"))}/banner`,
    `/api/events/${encodeURIComponent(event("a"))}/banner`,
  ]);
  assert.equal(data.events.some(item => item.id === event("one")), false);
  assert.equal(data.events.some(item => item.id === event("unpublished")), false);
  assert.equal(data.events.some(item => item.id === event("empty")), false);
  assert.equal(data.events.some(item => item.id === event("disabled")), false);
  assert.equal(data.serverTime, 1500);
  assert.equal(data.nextChangeAt, 2000);
});

test("sale event catalog nextChangeAt includes enabled empty and unpublished events", async () => {
  assert.equal((await catalogAt(1000)).nextChangeAt, 1100);
  assert.equal((await catalogAt(1100)).nextChangeAt, 1200);
  assert.equal((await catalogAt(2000)).nextChangeAt, 2100);
  assert.equal((await catalogAt(2200)).nextChangeAt, null);
});

test("public sale event banner is available only while the event has a published real discount", async () => {
  assert.deepEqual(Buffer.from(await publicSaleEventBanner(event("a"), 1500)), Buffer.from([11]));
  for (const id of [event("one"), event("unpublished"), event("empty"), event("disabled"), "missing"])
    assert.equal(await publicSaleEventBanner(id, 1500), undefined, id);
  assert.equal(await publicSaleEventBanner(event("a"), 2000), undefined);
  const originalNow = Date.now;
  Date.now = () => 1500;
  try {
    const response = await publicSaleEventBannerGET(new Request(`${origin}/api/events/${event("a")}/banner`), { params: Promise.resolve({ id: event("a") }) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal((await publicSaleEventBannerGET(new Request(`${origin}/api/events/missing/banner`), { params: Promise.resolve({ id: "missing" }) })).status, 404);
  } finally {
    Date.now = originalNow;
  }
});

test("sale event catalog hides an enabled event after its final product cascades", async () => {
  await db.execute("DELETE FROM inventory WHERE id = ?", [products.b]);
  const data = await catalogAt(1500);
  assert.equal(data.events.some(item => item.id === event("b")), false);
  assert.equal(data.products.some(item => item.id === products.b), false);
  assert.equal(await publicSaleEventBanner(event("b"), 1500), undefined);
  const [rows] = await db.execute("SELECT enabled FROM sale_events WHERE id = ?", [event("b")]);
  assert.equal(rows[0].enabled, 1);
});

test("overlapping events apply highest discount, tie-break by startsAt DESC then id DESC, hide eclipsed banners, and fallback on end/disable/delete", async () => {
  const shared = product("shared");
  const tieProduct = product("tie");
  const extraProduct = product("extra");
  await insertProduct(shared, 200000);
  await insertProduct(tieProduct, 200000);
  await insertProduct(extraProduct, 300000);

  // User example: 200k shirt; Event A 20% [8000, 18000), Event B 30% [10000, 12000) -> 160k / 140k / 160k / 200k
  const evtA = event("ov_a");
  const evtB = event("ov_b");
  await saleEventRepository.create(evtA, input(shared, 20, 8000, 18000, { title: "Event A 20%" }), new Uint8Array([21]), 100, 8000);
  await saleEventRepository.create(evtB, input(shared, 30, 10000, 12000, { title: "Event B 30%" }), new Uint8Array([22]), 101, 8000);

  // Before 8000 -> original 200k
  let data = await catalogAt(7999);
  assert.equal(data.products.find(p => p.id === shared).price, 200000);
  assert.equal(data.products.find(p => p.id === shared).saleEvent, undefined);

  // [8000, 10000): Event A wins -> 160k, banner A visible, banner B hidden
  data = await catalogAt(8000);
  assert.equal(data.nextChangeAt, 10000);
  let item = data.products.find(p => p.id === shared);
  assert.deepEqual([item.price, item.original, item.saleEvent.id, item.saleEvent.discountPercent], [160000, 200000, evtA, 20]);
  assert.equal(data.events.some(e => e.id === evtA), true);
  assert.equal(data.events.some(e => e.id === evtB), false);
  assert.deepEqual(Buffer.from(await publicSaleEventBanner(evtA, 8000)), Buffer.from([21]));
  assert.equal(await publicSaleEventBanner(evtB, 8000), undefined);

  // [10000, 12000): Event B wins (30% > 20%) -> 140k; product only in Event B filter; Event A banner HIDDEN because it wins 0 products!
  data = await catalogAt(10000);
  assert.equal(data.nextChangeAt, 12000);
  item = data.products.find(p => p.id === shared);
  assert.deepEqual([item.price, item.original, item.saleEvent.id, item.saleEvent.discountPercent], [140000, 200000, evtB, 30]);
  assert.deepEqual(filterCatalogProducts(data.products, { ...defaultCatalogFilters, sale: true, eventId: evtB }).map(p => p.id), [shared]);
  assert.deepEqual(filterCatalogProducts(data.products, { ...defaultCatalogFilters, sale: true, eventId: evtA }).map(p => p.id), []);
  assert.equal(data.events.some(e => e.id === evtB), true);
  assert.equal(data.events.some(e => e.id === evtA), false);
  assert.deepEqual(Buffer.from(await publicSaleEventBanner(evtB, 10000)), Buffer.from([22]));
  assert.equal(await publicSaleEventBanner(evtA, 10000), undefined);

  // [12000, 18000): Event B ends -> automatically reverts to Event A 160k and Event A banner reappears!
  data = await catalogAt(12000);
  assert.equal(data.nextChangeAt, 18000);
  item = data.products.find(p => p.id === shared);
  assert.deepEqual([item.price, item.original, item.saleEvent.id, item.saleEvent.discountPercent], [160000, 200000, evtA, 20]);
  assert.equal(data.events.some(e => e.id === evtA), true);
  assert.equal(data.events.some(e => e.id === evtB), false);
  assert.deepEqual(Buffer.from(await publicSaleEventBanner(evtA, 12000)), Buffer.from([21]));

  // At 18000: Event A ends -> reverts to original 200k
  data = await catalogAt(18000);
  item = data.products.find(p => p.id === shared);
  assert.equal(item.price, 200000);
  assert.equal(item.saleEvent, undefined);
  assert.equal(await publicSaleEventBanner(evtA, 18000), undefined);

  // Disable winning Event B during [10000, 12000) -> falls back to Event A 160k & restores Event A banner
  await saleEventRepository.replace(evtB, input(shared, 30, 10000, 12000, { title: "Event B 30%", enabled: false }), undefined, 10500);
  data = await catalogAt(10500);
  item = data.products.find(p => p.id === shared);
  assert.deepEqual([item.price, item.saleEvent.id], [160000, evtA]);
  assert.equal(data.events.some(e => e.id === evtA), true);
  assert.equal(data.events.some(e => e.id === evtB), false);

  // Re-enable B, then delete B -> falls back to Event A 160k; delete A -> falls back to original 200k
  await saleEventRepository.replace(evtB, input(shared, 30, 10000, 12000, { title: "Event B 30%", enabled: true }), undefined, 10600);
  assert.equal((await catalogAt(10600)).products.find(p => p.id === shared).saleEvent.id, evtB);
  await saleEventRepository.remove(evtB);
  assert.equal((await catalogAt(10600)).products.find(p => p.id === shared).saleEvent.id, evtA);
  await saleEventRepository.remove(evtA);
  assert.equal((await catalogAt(10600)).products.find(p => p.id === shared).price, 200000);

  // Tie-breakers: equal discount -> later startsAt wins; equal discount & startsAt -> larger id wins
  const tieEarly = event("tie_01");
  const tieLateA = event("tie_02_a");
  const tieLateZ = event("tie_02_z");
  await saleEventRepository.create(tieEarly, input(tieProduct, 25, 20000, 30000, { title: "Tie Early" }), new Uint8Array([31]), 200, 20000);
  await saleEventRepository.create(tieLateA, input(tieProduct, 25, 22000, 28000, { title: "Tie Late A" }), new Uint8Array([32]), 201, 20000);
  await saleEventRepository.create(tieLateZ, input(tieProduct, 25, 22000, 28000, { title: "Tie Late Z" }), new Uint8Array([33]), 202, 20000);
  assert.equal((await catalogAt(21000)).products.find(p => p.id === tieProduct).saleEvent.id, tieEarly);
  assert.equal((await catalogAt(23000)).products.find(p => p.id === tieProduct).saleEvent.id, tieLateZ);
  await saleEventRepository.remove(tieLateZ);
  assert.equal((await catalogAt(23000)).products.find(p => p.id === tieProduct).saleEvent.id, tieLateA);

  // When Event A also has another exclusive product, BOTH banners A and B stay visible while shared product belongs only to B
  const evtMultiA = event("multi_a");
  const evtMultiB = event("multi_b");
  await saleEventRepository.create(evtMultiA, {
    title: "Multi A 20%", description: null, startsAt: 40000, endsAt: 50000, enabled: true,
    products: [{ productId: extraProduct, discountPercent: 20 }, { productId: shared, discountPercent: 20 }],
  }, new Uint8Array([41]), 300, 40000);
  await saleEventRepository.create(evtMultiB, input(shared, 30, 41000, 49000, { title: "Multi B 30%" }), new Uint8Array([42]), 301, 40000);
  data = await catalogAt(42000);
  assert.equal(data.events.some(e => e.id === evtMultiA), true);
  assert.equal(data.events.some(e => e.id === evtMultiB), true);
  assert.deepEqual(filterCatalogProducts(data.products, { ...defaultCatalogFilters, sale: true, eventId: evtMultiA }).map(p => p.id), [extraProduct]);
  assert.deepEqual(filterCatalogProducts(data.products, { ...defaultCatalogFilters, sale: true, eventId: evtMultiB }).map(p => p.id), [shared]);
});

test("sale event catalog keeps data.products compatible when no events exist", async () => {
  await db.execute("DELETE FROM sale_events WHERE id LIKE ?", [`${prefix}%`]);
  const response = await catalogGET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const data = (await response.json()).data;
  assert.ok(Array.isArray(data.products));
  assert.deepEqual(data.events, []);
  assert.ok(Number.isSafeInteger(data.serverTime));
  assert.equal(data.nextChangeAt, null);
});
