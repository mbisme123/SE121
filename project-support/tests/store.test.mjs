import { test } from "node:test";
import assert from "node:assert/strict";
import { changeQuantity, readCart, products, parseCatalogFilters, serializeCatalogFilters, chooseSaleFilters, chooseGenderFilters, filterCatalogProducts, catalogTimerDelay, withoutStaleSalePrices } from "../../lib/catalog.ts";

test("cart keeps variants separate, merges quantities, caps at 10 and removes at zero", () => {
  const item = { productId: 1, size: "M", color: "Trắng", quantity: 1 };
  let cart = changeQuantity([], item, 1);
  cart = changeQuantity(cart, item, 2);
  assert.equal(cart[0].quantity, 3);
  cart = changeQuantity(cart, { ...item, size: "L" }, 1);
  assert.equal(cart.length, 2);
  cart = changeQuantity(cart, item, 20);
  assert.equal(cart[0].quantity, 10);
  cart = changeQuantity(cart, item, -10);
  assert.equal(cart.length, 1);
  assert.equal(cart[0].size, "L");
  assert.equal(cart[0].quantity * products[0].price, 249000);
});

test("persisted cart rejects invalid input and merges duplicate variants", () => {
  for (const value of [
    "bad JSON",
    "{}",
    "null",
    "[null]",
    '[{"productId":999}]',
  ])
    assert.deepEqual(readCart(value), []);
  const item = { productId: 1, size: "M", color: "Trắng", quantity: 2 };
  assert.equal(readCart(JSON.stringify([item, item]))[0].quantity, 4);
  assert.deepEqual(
    readCart(
      JSON.stringify([
        { ...item, quantity: -1 },
        { ...item, size: "invalid" },
      ]),
    ),
    [],
  );
});

test("sale filters parse and serialize all URL-backed catalog state", () => {
  const parsed = parseCatalogFilters("sale=1&eventId=event-a&gender=N%E1%BB%AF&category=%C3%81o&query=cotton&sort=low");
  assert.deepEqual(parsed, { sale: true, eventId: "event-a", gender: "Nữ", category: "Áo", query: "cotton", sort: "low" });
  assert.equal(serializeCatalogFilters(parsed), "sale=1&eventId=event-a&gender=N%E1%BB%AF&category=%C3%81o&query=cotton&sort=low");
  assert.deepEqual(parseCatalogFilters("sale=no&gender=x&sort=x&query="), { sale: false, eventId: null, gender: "Tất cả", category: "Tất cả", query: "", sort: "featured" });
});

test("sale and gender navigation clear mutually exclusive URL filters", () => {
  const current = parseCatalogFilters("eventId=e&gender=Nam&category=Qu%E1%BA%A7n&query=x&sort=high");
  assert.deepEqual(chooseSaleFilters(current), { sale: true, eventId: null, gender: "Tất cả", category: "Tất cả", query: "", sort: "high" });
  assert.deepEqual(chooseGenderFilters({ ...current, sale: true }, "Nữ"), { ...current, sale: false, eventId: null, gender: "Nữ" });
});

test("invalid event filter is empty while sale prices drive filtering and sorting", () => {
  const catalog = [
    { ...products[0], id: "a", price: 200, saleEvent: { id: "event-a", title: "A", discountPercent: 20, endsAt: 2 } },
    { ...products[1], id: "b", price: 100 },
  ];
  assert.deepEqual(filterCatalogProducts(catalog, parseCatalogFilters("eventId=missing")), []);
  assert.deepEqual(filterCatalogProducts(catalog, parseCatalogFilters("sale=1&sort=low")).map(item => item.id), ["a"]);
  assert.deepEqual(filterCatalogProducts([{ ...catalog[0], name: "Áo cotton" }], parseCatalogFilters("query=ao")).map(item => item.id), ["a"]);
});
test("catalog freshness chunks long deadlines and strips stale sale metadata", () => {
  assert.equal(catalogTimerDelay(3_000_000_000, 0), 2_147_483_647);
  assert.equal(catalogTimerDelay(100, 150), 0);
  const source = [{ ...products[0], price: 75, original: 100, saleEvent: { id: "e", title: "E", discountPercent: 25, endsAt: 1 } }];
  const stale = withoutStaleSalePrices(source);
  assert.equal(stale[0].price, 100); assert.equal(stale[0].original, undefined); assert.equal(stale[0].saleEvent, undefined);
  assert.equal(source[0].price, 75);
});
