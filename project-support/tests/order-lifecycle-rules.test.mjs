import test from "node:test";
import assert from "node:assert/strict";
import { decideOrderLifecycle, nextFulfillmentStatus, OrderLifecycleConflict, OrderLifecycleForbidden } from "../../lib/order-lifecycle.ts";

const cash = { paymentMethod: "CASH", paymentStatus: "PENDING", paidAt: null };
const unchanged = { kind: "unchanged" };
const change = (status, restoreStock = false) => ({ kind: "changeStatus", status, restoreStock });

test("COD transitions enforce role, allowed steps, and idempotent retries", () => {
  const cases = [
    ["ADMIN", "PENDING", "CONFIRMED", change("CONFIRMED")],
    ["ADMIN", "CONFIRMED", "SHIPPING", change("SHIPPING")],
    ["ADMIN", "SHIPPING", "DELIVERED", change("DELIVERED")],
    ["ADMIN", "PENDING", "SHIPPING", OrderLifecycleConflict],
    ["ADMIN", "PENDING", "DELIVERED", OrderLifecycleConflict],
    ["ADMIN", "SHIPPING", "CONFIRMED", OrderLifecycleConflict],
    ["CUSTOMER", "PENDING", "CONFIRMED", OrderLifecycleForbidden],
    ["CUSTOMER", "PENDING", "CANCELLED", change("CANCELLED", true)],
    ["ADMIN", "PENDING", "CANCELLED", change("CANCELLED", true)],
    ["ADMIN", "CONFIRMED", "CANCELLED", change("CANCELLED", true)],
    ["CUSTOMER", "CONFIRMED", "CANCELLED", OrderLifecycleConflict],
    ["ADMIN", "SHIPPING", "CANCELLED", OrderLifecycleConflict],
    ["ADMIN", "DELIVERED", "CANCELLED", OrderLifecycleConflict],
    ["ADMIN", "CANCELLED", "CONFIRMED", OrderLifecycleConflict],
    ["ADMIN", "CONFIRMED", "CONFIRMED", unchanged],
    ["CUSTOMER", "CANCELLED", "CANCELLED", unchanged],
  ];
  for (const [role, status, target, expected] of cases) {
    const decide = () => decideOrderLifecycle({ ...cash, status }, role, { orderStatus: target });
    const label = `${role}: ${status} → ${target}`;
    if (typeof expected === "function") assert.throws(decide, expected, label);
    else assert.deepEqual(decide(), expected, label);
  }
});

test("recording COD payment requires admin and delivery and preserves prior confirmation", () => {
  const update = { paymentStatus: "PAID" };
  const delivered = { ...cash, status: "DELIVERED" };
  assert.throws(() => decideOrderLifecycle(delivered, "CUSTOMER", update), OrderLifecycleForbidden);
  for (const status of ["PENDING", "CONFIRMED", "SHIPPING", "CANCELLED"]) {
    assert.throws(() => decideOrderLifecycle({ ...cash, status }, "ADMIN", update), OrderLifecycleConflict);
  }
  assert.deepEqual(decideOrderLifecycle(delivered, "ADMIN", update), { kind: "recordPayment", status: "DELIVERED" });
  assert.deepEqual(decideOrderLifecycle({ ...delivered, paymentStatus: "PAID", paidAt: 1000 }, "ADMIN", update), unchanged);
});

test("nextFulfillmentStatus resolves transfer direct shipping, legacy confirmed, and two-step COD", () => {
  for (const paymentStatus of ["PENDING", "EXPIRED", "REVIEW_REQUIRED"]) {
    assert.equal(nextFulfillmentStatus("PENDING", "VNPAY", paymentStatus), undefined);
    assert.equal(nextFulfillmentStatus("CONFIRMED", "VNPAY", paymentStatus), undefined);
  }
  assert.equal(nextFulfillmentStatus("PENDING", "VNPAY", "PAID"), "SHIPPING");
  assert.equal(nextFulfillmentStatus("CONFIRMED", "VNPAY", "PAID"), "SHIPPING");
  assert.equal(nextFulfillmentStatus("SHIPPING", "VNPAY", "PAID"), "DELIVERED");
  assert.equal(nextFulfillmentStatus("DELIVERED", "VNPAY", "PAID"), undefined);
  assert.equal(nextFulfillmentStatus("CANCELLED", "VNPAY", "PAID"), undefined);

  assert.equal(nextFulfillmentStatus("PENDING", "CASH", "PENDING"), "CONFIRMED");
  assert.equal(nextFulfillmentStatus("CONFIRMED", "CASH", "PENDING"), "SHIPPING");
  assert.equal(nextFulfillmentStatus("SHIPPING", "CASH", "PENDING"), "DELIVERED");
  assert.equal(nextFulfillmentStatus("DELIVERED", "CASH", "PENDING"), undefined);
  assert.equal(nextFulfillmentStatus("CANCELLED", "CASH", "PENDING"), undefined);
});

test("simulated transfers advance only when paid and reject cancellation and manual payment", () => {
  const paid = { status: "PENDING", paymentMethod: "VNPAY", paymentStatus: "PAID", paidAt: 1000 };
  for (const paymentStatus of ["PENDING", "EXPIRED", "REVIEW_REQUIRED"]) {
    for (const currentStatus of ["PENDING", "CONFIRMED"]) {
      const unpaid = { ...paid, status: currentStatus, paymentStatus, paidAt: null };
      for (const orderStatus of ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED"]) {
        assert.throws(() => decideOrderLifecycle(unpaid, "ADMIN", { orderStatus }), OrderLifecycleConflict, `ADMIN ${paymentStatus} ${currentStatus} -> ${orderStatus}`);
      }
      assert.throws(() => decideOrderLifecycle(unpaid, "CUSTOMER", { orderStatus: "SHIPPING" }), OrderLifecycleForbidden);
      assert.throws(() => decideOrderLifecycle(unpaid, "CUSTOMER", { orderStatus: "CANCELLED" }), OrderLifecycleConflict);
    }
  }

  // New paid transfer: PENDING -> SHIPPING directly
  assert.deepEqual(decideOrderLifecycle(paid, "ADMIN", { orderStatus: "SHIPPING" }), change("SHIPPING"));
  assert.throws(() => decideOrderLifecycle(paid, "ADMIN", { orderStatus: "CONFIRMED" }), OrderLifecycleConflict);
  assert.throws(() => decideOrderLifecycle(paid, "ADMIN", { orderStatus: "DELIVERED" }), OrderLifecycleConflict);
  assert.deepEqual(decideOrderLifecycle(paid, "ADMIN", { orderStatus: "PENDING" }), unchanged);
  assert.throws(() => decideOrderLifecycle(paid, "CUSTOMER", { orderStatus: "SHIPPING" }), OrderLifecycleForbidden);
  assert.throws(() => decideOrderLifecycle(paid, "ADMIN", { orderStatus: "CANCELLED" }), OrderLifecycleConflict);
  assert.throws(() => decideOrderLifecycle(paid, "CUSTOMER", { orderStatus: "CANCELLED" }), OrderLifecycleConflict);

  // Legacy paid transfer: CONFIRMED -> SHIPPING
  const legacy = { ...paid, status: "CONFIRMED" };
  assert.deepEqual(decideOrderLifecycle(legacy, "ADMIN", { orderStatus: "SHIPPING" }), change("SHIPPING"));
  assert.deepEqual(decideOrderLifecycle(legacy, "ADMIN", { orderStatus: "CONFIRMED" }), unchanged);
  assert.throws(() => decideOrderLifecycle(legacy, "ADMIN", { orderStatus: "PENDING" }), OrderLifecycleConflict);
  assert.throws(() => decideOrderLifecycle(legacy, "ADMIN", { orderStatus: "DELIVERED" }), OrderLifecycleConflict);
  assert.throws(() => decideOrderLifecycle(legacy, "CUSTOMER", { orderStatus: "SHIPPING" }), OrderLifecycleForbidden);

  // Shipping & Delivered transitions
  const shipping = { ...paid, status: "SHIPPING" };
  assert.deepEqual(decideOrderLifecycle(shipping, "ADMIN", { orderStatus: "SHIPPING" }), unchanged);
  assert.deepEqual(decideOrderLifecycle(shipping, "ADMIN", { orderStatus: "DELIVERED" }), change("DELIVERED"));
  for (const orderStatus of ["PENDING", "CONFIRMED", "CANCELLED"]) {
    assert.throws(() => decideOrderLifecycle(shipping, "ADMIN", { orderStatus }), OrderLifecycleConflict);
  }

  const delivered = { ...paid, status: "DELIVERED" };
  assert.throws(() => decideOrderLifecycle(delivered, "ADMIN", { orderStatus: "SHIPPING" }), OrderLifecycleConflict);
  assert.throws(() => decideOrderLifecycle(delivered, "ADMIN", { orderStatus: "PENDING" }), OrderLifecycleConflict);
  assert.throws(() => decideOrderLifecycle(delivered, "ADMIN", { paymentStatus: "PAID" }), OrderLifecycleConflict);
});
