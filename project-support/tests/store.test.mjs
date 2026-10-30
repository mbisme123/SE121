import { test } from "node:test";
import assert from "node:assert/strict";
import { changeQuantity, readCart, products } from "../../lib/catalog.ts";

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
