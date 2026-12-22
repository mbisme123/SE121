import test from "node:test";
import assert from "node:assert/strict";
import { createAuthService } from "../../lib/auth-service.ts";
import { createInventoryService, createInventorySubmissionParser } from "../../lib/inventory-service.ts";
import { createCatalogService } from "../../lib/catalog-service.ts";
import { createOrderLifecycleService, OrderLifecycleForbidden } from "../../lib/order-lifecycle.ts";

test("lifecycle HTTP adapter awaits a missing-order result before returning 404", async () => {
  const { customerOrderUpdate } = await import("../../lib/order-lifecycle-api.ts");
  const { authService } = await import("../../lib/auth-server.ts");
  const { orderLifecycleService } = await import("../../lib/order-backend.ts");
  const originalSession = authService.session, originalChange = orderLifecycleService.change;
  authService.session = async () => ({ id: "buyer", fullName: "Buyer", email: "buyer@gmail.com", role: "CUSTOMER" });
  orderLifecycleService.change = async () => false;
  try {
    const response = await customerOrderUpdate(new Request("http://local.test/api/orders/missing", {
      method: "PATCH", headers: { Origin: "http://local.test", "Content-Type": "application/json" }, body: JSON.stringify({ orderStatus: "CANCELLED" }),
    }), { params: Promise.resolve({ id: "missing" }) });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.code, "NOT_FOUND");
  } finally { authService.session = originalSession; orderLifecycleService.change = originalChange; }
});

test("order lifecycle service delegates through its repository and blocks customer-only operations first", async () => {
  const calls = [];
  const storageFailure = new Error("fixture storage failure");
  const service = createOrderLifecycleService({
    async change(actor, id, update) {
      calls.push([actor, id, update]);
      if (id === "error") throw storageFailure;
      return id !== "missing";
    },
  });
  const admin = { id: "admin", fullName: "Admin", email: "admin@gmail.com", role: "ADMIN" };
  const customer = { id: "customer", fullName: "Customer", email: "customer@gmail.com", role: "CUSTOMER" };
  const confirmed = { orderStatus: "CONFIRMED" };
  const cancelled = { orderStatus: "CANCELLED" };

  assert.equal(await service.change(admin, "order", confirmed), true);
  assert.equal(await service.change(customer, "missing", cancelled), false);
  await assert.rejects(() => service.change(admin, "error", confirmed), cause => cause === storageFailure);
  await assert.rejects(() => service.change(customer, "order", confirmed), OrderLifecycleForbidden);
  await assert.rejects(() => service.change(customer, "order", { paymentStatus: "PAID" }), OrderLifecycleForbidden);
  assert.deepEqual(calls, [
    [admin, "order", confirmed],
    [customer, "missing", cancelled],
    [admin, "error", confirmed],
  ]);
});

test("auth service works with independent repositories and preserves session ownership", async () => {
  const calls = [];
  const user = { id: "customer", fullName: "Khách mẫu", email: "sample@gmail.com", role: "CUSTOMER" };
  const sessions = {
    tokens: new Map([["old-token", user]]),
    create(id) { calls.push(["session-created", id]); this.tokens.set("new-token", user); return "new-token"; },
    delete(token) { calls.push(["session-deleted", token]); this.tokens.delete(token); },
    find(token) { return this.tokens.get(token) || null; },
  };
  const service = createAuthService({
    users: { findCredentials() { return { ...user, passwordHash: "hashed", privateAddress: "must stay private" }; } },
    sessions: { find: token => sessions.find(token), delete: token => sessions.delete(token) },
    attempts: { reserve: () => 0 },
    unitOfWork: {
      run: work => work({
        users: {
          createCustomer(input) { assert.equal(input.role, undefined); assert.equal(input.password, undefined); assert.equal(input.passwordHash, "hashed"); return user; },
          createManaged() { throw new Error("Customers must not reach managed writes"); },
        },
        sessions,
        attempts: { clear: () => calls.push("cleared") },
      }),
    },
    passwords: { hash: async () => "hashed", verify: async () => true },
  });
  assert.deepEqual(await service.session("old-token"), user);
  assert.equal(await service.createManagedUser(user, { role: "ADMIN" }), null);
  const result = await service.login({ email: user.email, password: "12345678" }, "old-token");
  assert.deepEqual(result, { ok: true, user, token: "new-token" });
  assert.deepEqual(calls, ["cleared", ["session-deleted", "old-token"], ["session-created", "customer"]]);
  await service.logout("new-token");
  assert.equal(await service.session("new-token"), null);
  assert.equal((await service.register({ fullName: user.fullName, email: user.email, password: "12345678", role: "ADMIN" })).user.role, "CUSTOMER");
});

test("inventory service and parser work without a storage driver, HTTP handlers or Sharp", async () => {
  const input = { name: "Áo cotton", category: "Áo thun", quantity: 999, price: 249000, fabric: "Cotton", care: "Giặt nhẹ" };
  const existing = [{ id: "old", name: "Đen", hex: "#000000", quantity: 7, warningQuantity: 5, sizes: [{size:"M",quantity:7,warningQuantity:5}] }];
  const image = new Uint8Array([1, 2, 3]);
  const parse = createInventorySubmissionParser({
    colors: { version: async () => 0, colors: async () => existing, ownedImage: async (item, id) => item === "item" && id === "old" ? image : undefined },
    images: { encode: async () => image }, generateId: () => "new-image",
  });
  const retained = { ...existing[0], imageId: "old", quantity: 3, warningQuantity: 2, sizes: [{size:"M",quantity:3,warningQuantity:2}] };
  const submission = await parse({ ...input, expectedVersion: 0, colors: [retained] }, undefined, "item");
  assert.equal(submission.input.quantity, 3);
  assert.deepEqual(submission.colors[0].image, image);
  assert.equal((await parse(input, undefined, "item")).input.quantity, 7);
  assert.equal(await parse({ ...input, expectedVersion: 0, colors: [retained] }, undefined, "other"), null);
  assert.equal(await parse({ ...input, expectedVersion: 0, colors: [{ ...retained, sizes:[{size:"M",quantity:3,warningQuantity:-1}] }] }, undefined, "item"), null);
  const form = new FormData();
  form.set("image-0", new File([image], "fixture.png", { type: "image/png" }));
  assert.equal((await parse({ ...input, colors: [retained] }, form)).colors[0].id, "new-image");
  const records = new Map();
  const service = createInventoryService({
    reader: { async list(search, page) { assert.equal(search, "ao cotton"); return { items: [...records.values()], total: records.size, page, totalPages: 1 }; } },
    writer: {
      async create(id, data) { const item = { id, ...data.input, colors: data.colors }; records.set(id, item); return item; },
      async update(id, data) { if (!records.has(id)) return null; const item = { id, ...data.input, colors: data.colors }; records.set(id, item); return item; },
      async delete(id) { return records.delete(id); },
    }, generateId: () => "item",
  });
  assert.equal((await service.create(submission)).id, "item");
  assert.equal((await service.list("Áo cotton", 1)).total, 1);
  assert.equal(await service.update("missing", submission), null);
  assert.equal(await service.delete("item"), true);
});

test("catalog uses a read-only repository and does not publish internal color fields", async () => {
  const service = createCatalogService({ snapshot: async () => ({ items: [{
    id: "sample", name: "Áo cotton nữ", gender: "Nữ", version: 0, category: "Áo thun", quantity: 999, price: 249000, fabric: "Cotton", care: "Giặt nhẹ", privateNotes: "internal",
    colors: [{ id: "black", name: "Đen", hex: "#000000", quantity: 2, warningQuantity: 5, sizes:[{size:"M",quantity:2,warningQuantity:5}], imageUrl: "/admin-only" }, { id: "white", name: "Trắng", hex: "#ffffff", quantity: 4, warningQuantity: 5, sizes:[{size:"M",quantity:4,warningQuantity:5}], imageUrl: "/admin-only" }],
  }], activePrices: [], nextChangeAt: null }), publicBanner: async () => undefined }, () => 123);
  const catalog = await service.getCatalog();
  const product = catalog.products[0];
  assert.equal(product.quantity, 6);
  assert.equal(product.gender, "Nữ");
  assert.deepEqual(product.colorQuantities, { "Đen": 2, "Trắng": 4 });
  assert.equal(product.colorImages["Đen"], "/api/catalog/images/black");
  assert.equal(JSON.stringify(product).includes("warningQuantity"), false);
  assert.equal(product.privateNotes, undefined);
  assert.deepEqual({ events: catalog.events, serverTime: catalog.serverTime, nextChangeAt: catalog.nextChangeAt }, { events: [], serverTime: 123, nextChangeAt: null });
});

test("auth service throttles before credential lookup and still hashes unknown-user passwords", async () => {
  let retry = 60;
  let lookedUp = 0, hashed = 0, failed = 0;
  const service = createAuthService({
    users: { findCredentials() { lookedUp++; return undefined; } },
    sessions: { delete() {}, find() { return null; } },
    attempts: { reserve: () => { if (!retry) failed++; return retry; } },
    unitOfWork: { run() { assert.fail("Invalid login must not change sessions"); } },
    passwords: { hash: async () => { hashed++; return "hashed"; }, verify: async () => false },
  });
  const input = { email: "missing@gmail.com", password: "12345678" };
  assert.deepEqual(await service.login(input), { ok: false, reason: "TOO_MANY_ATTEMPTS", retryAfter: 60 });
  assert.equal(lookedUp, 0);
  retry = 0;
  assert.deepEqual(await service.login(input), { ok: false, reason: "INVALID_CREDENTIALS" });
  assert.equal(hashed, 1);
  assert.equal(failed, 1);
});
