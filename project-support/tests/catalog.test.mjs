import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { getPool } = await import("../../lib/database.ts");
const pool = getPool();
after(() => pool.end());
await pool.execute("DELETE FROM inventory WHERE id IN ('sku-one','sku-no-image')");
const { catalogGET, catalogImageGET } = await import("../../lib/store-catalog.ts");
const { readCart, productImage } = await import("../../lib/catalog.ts");
const runCatalogSeed = (env = {}) => spawnSync(process.execPath, ["--experimental-strip-types", "scripts/seed-catalog.mjs"], {
  env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL, NODE_ENV: "test", ...env },
  encoding: "utf8",
  timeout: 15000,
  windowsHide: true,
});

test("catalog seed refuses production and unsafe database names before opening a pool", () => {
  const production = runCatalogSeed({ NODE_ENV: "production" });
  assert.notEqual(production.status, 0);
  assert.equal(production.error, undefined);
  assert.match(production.stderr, /only available in development or test/);

  const unsafe = new URL(process.env.TEST_DATABASE_URL);
  unsafe.pathname = "/forme";
  const unsafeDatabase = runCatalogSeed({ DATABASE_URL: unsafe.toString() });
  assert.notEqual(unsafeDatabase.status, 0);
  assert.equal(unsafeDatabase.error, undefined);
  assert.match(unsafeDatabase.stderr, /database name must end in _dev or _test/);
});

test("public storefront reflects inventory and color images without exposing protected data", async () => {
  const db = pool;
  await db.execute("INSERT INTO inventory (id,name,category,quantity,price,fabric,care,search_text,gender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", ["sku-one", "Áo cotton nam", "Áo thun", 3, 249000, "Cotton", "Giặt nhẹ", "ao cotton nam", "Nam"]);
  await db.execute("INSERT INTO inventory (id,name,category,quantity,price,fabric,care,search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", ["sku-no-image", "Chưa có ảnh", "Áo", 5, 99000, "Cotton", "Giặt nhẹ", "chua co anh"]);
  const sharp = (await import("sharp")).default;
  const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: "blue" } }).webp().toBuffer();
  await db.execute("INSERT INTO inventory_colors (id, inventory_id, name, hex, image, quantity, position) VALUES (?, ?, ?, ?, ?, ?, ?)", ["color-blue", "sku-one", "Xanh dương", "#2563eb", photo, 1, 0]);
  await db.execute("INSERT INTO inventory_colors (id, inventory_id, name, hex, image, quantity, position) VALUES (?, ?, ?, ?, ?, ?, ?)", ["color-white", "sku-one", "Trắng", "#ffffff", photo, 2, 1]);
  await db.execute("INSERT INTO inventory_color_sizes (color_id,size,quantity,warning_quantity) VALUES ('color-blue','M',1,5),('color-white','M',2,5)");
  let response = await catalogGET();
  assert.equal(response.headers.get("cache-control"), "no-store");
  let products = (await response.json()).data.products.filter(p=>p.id==="sku-one" || p.id==="sku-no-image");
  assert.equal(products.length, 1);
  assert.equal(products[0].id, "sku-one");
  assert.equal(products[0].gender, "Nam");
  assert.equal(products[0].quantity, 3);
  assert.deepEqual(products[0].colorQuantities, { "Xanh dương": 1, "Trắng": 2 });
  assert.equal(JSON.stringify(products).includes("warningQuantity"), false);
  assert.notEqual(productImage(products[0], "Trắng"), productImage(products[0], "Xanh dương"));
  const img = await catalogImageGET(new Request("http://local.test/api/catalog/images/color-blue"), { params: Promise.resolve({ id: "color-blue" }) });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/webp");
  assert.equal(img.headers.get("cache-control"), "no-store");
  assert.equal(img.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), photo);
  assert.equal(JSON.stringify(products).includes("password"), false);
  await db.execute("UPDATE inventory SET price = 299000, quantity = 0 WHERE id = ?", ["sku-one"]);
  await db.execute("UPDATE inventory_colors SET quantity = 0 WHERE inventory_id = ?", ["sku-one"]);
  await db.execute("UPDATE inventory_color_sizes SET quantity = 0 WHERE color_id IN (?, ?)", ["color-blue", "color-white"]);
  products = (await (await catalogGET()).json()).data.products.filter(p=>p.id==="sku-one");
  assert.equal(products[0].price, 299000);
  assert.equal(products[0].quantity, 0);
  const item = { productId: "sku-one", size: "M", color: "Trắng", quantity: 2 };
  assert.deepEqual(readCart(JSON.stringify([item]), products), []);
  await db.execute("DELETE FROM inventory WHERE id = ?", ["sku-one"]);
  assert.equal((await (await catalogGET()).json()).data.products.some(p=>p.id==="sku-one"), false);
  assert.equal((await catalogImageGET(new Request("http://local.test"), { params: Promise.resolve({ id: "color-blue" }) })).status, 404);
});

test("legacy catalogs with only color totals still cap stock across sizes", () => {
  const product = { id: "color-stock", sizes: ["M", "L"], colors: ["Đen", "Trắng"], quantity: 5, colorQuantities: { "Đen": 2, "Trắng": 3 } };
  const black = { productId: product.id, size: "M", color: "Đen", quantity: 2 };
  const cart = readCart(JSON.stringify([black, { ...black, size: "L" }, { ...black, color: "Trắng", quantity: 3 }]), [product]);
  assert.equal(cart.filter(item => item.color === "Đen").reduce((sum, item) => sum + item.quantity, 0), 2);
  assert.equal(cart.filter(item => item.color === "Trắng").reduce((sum, item) => sum + item.quantity, 0), 3);
  const reduced = readCart(JSON.stringify(cart), [{ ...product, colorQuantities: { "Đen": 0, "Trắng": 1 } }]);
  assert.deepEqual(reduced, [{ ...black, color: "Trắng", quantity: 1 }]);
});

test("live catalog cart restores string IDs, rejects removed colors, and caps aggregate inventory", () => {
  const product = { id: "new-sku", price: 200000, sizes: ["M", "L"], colors: ["Đen", "Trắng"], quantity: 3 };
  const first = { productId: "new-sku", size: "M", color: "Đen", quantity: 2 };
  const second = { ...first, size: "L", color: "Trắng" };
  const cart = readCart(JSON.stringify([first, second]), [product]);
  assert.equal(cart.reduce((sum, item) => sum + item.quantity, 0), 3);
  assert.deepEqual(readCart(JSON.stringify([first]), [{ ...product, colors: ["Trắng"] }]), []);
  assert.deepEqual(readCart(JSON.stringify([first]), []), []);
});

test("catalog seed twice preserves existing samples without duplicate items, colors or sizes", async () => {
  const { promisify } = await import("node:util");
  const { execFile } = await import("node:child_process");
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile(new URL("../../assets/catalog/manifest.json",import.meta.url),"utf8"));
  const ids = manifest.map(item=>item.id);
  const placeholders = ids.map(()=>"?").join(",");
  await pool.execute("DELETE FROM inventory WHERE id IN ("+placeholders+")",ids);
  const seed = () => promisify(execFile)(process.execPath,["--experimental-strip-types","scripts/seed-catalog.mjs"],{env:process.env});
  const first = await seed();
  assert.match(first.stdout,new RegExp("Added "+ids.length+" products"));
  const snapshot = async () => {
    const [rows] = await pool.query("SELECT i.id,i.name,i.version,c.id AS colorId,c.position,s.size,s.quantity FROM inventory i JOIN inventory_colors c ON c.inventory_id=i.id JOIN inventory_color_sizes s ON s.color_id=c.id WHERE i.id IN ("+placeholders+") ORDER BY i.sort_order,c.position,s.size",ids);
    return rows;
  };
  const before = await snapshot();
  assert.equal(new Set(before.map(row=>row.id)).size,ids.length);
  assert.equal(before.length,manifest.reduce((n,item)=>n+item.colors.length*4,0));
  const second = await seed();
  assert.match(second.stdout,/Added 0 products/);
  assert.deepEqual(await snapshot(),before);
});
