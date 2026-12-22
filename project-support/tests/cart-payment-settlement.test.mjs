import assert from "node:assert/strict";
import test from "node:test";
import { cartKey, paymentSnapshotKey, savePendingPaymentSnapshot, settlePaymentCartOutcome } from "../../lib/cart-recovery.ts";

test("failed settlement marker write preserves the cart so a retry deducts only once", () => {
  const items = [{ productId: "shirt", color: "Đen", size: "M", quantity: 1 }];
  const existingCart = [{ ...items[0], quantity: 3 }];
  const entries = new Map([[cartKey("buyer"), JSON.stringify(existingCart)]]);
  let failMarkerWrite = false;
  const storage = {
    getItem: key => entries.get(key) ?? null,
    setItem(key, value) {
      if (failMarkerWrite && key === paymentSnapshotKey("buyer")) throw new Error("Storage unavailable");
      entries.set(key, value);
    },
    removeItem: key => entries.delete(key),
  };
  savePendingPaymentSnapshot(storage, "buyer", {
    txnRef: "demo123",
    orderId: "order-1",
    items,
    createdAt: 1000,
    expiresAt: 301000,
  });

  failMarkerWrite = true;
  assert.throws(() => settlePaymentCartOutcome(storage, "buyer", "demo123", "PAID"), /Storage unavailable/);
  assert.deepEqual(JSON.parse(storage.getItem(cartKey("buyer"))), existingCart);

  failMarkerWrite = false;
  assert.equal(settlePaymentCartOutcome(storage, "buyer", "demo123", "PAID").applied, true);
  assert.equal(settlePaymentCartOutcome(storage, "buyer", "demo123", "PAID").applied, false);
  assert.deepEqual(JSON.parse(storage.getItem(cartKey("buyer"))), [{ ...items[0], quantity: 2 }]);
});
