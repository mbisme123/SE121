import test, { after } from "node:test";
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
if (!new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")) throw new Error("Tests require a dedicated _test database");
if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === new URL(process.env.TEST_DATABASE_URL).pathname) throw new Error("Test and development databases must differ");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { customerOrderUpdate, adminOrderUpdate } = await import('../../lib/order-lifecycle-api.ts');
const { placeOrder } = await import('../../lib/order-api.ts');
const { getPool } = await import('../../lib/database.ts');
const { createUser, createManagedUser, createSession } = await import('../../lib/auth-repository.ts');
const { inventoryWriter } = await import('../../lib/inventory-repository.ts');
const db = getPool();
async function row(sql, ...values) { const [rows] = await db.execute(sql, values); return rows[0]; }
const prefix = "taskfive-order-lifecycle-";
async function clean() {
  await db.execute("DELETE FROM order_lifecycle WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?))", [prefix + "%"]);
  await db.execute("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?))", [prefix + "%"]);
  await db.execute("DELETE FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE ?)", [prefix + "%"]);
  await db.execute("DELETE FROM users WHERE email LIKE ?", [prefix + "%"]);
  await db.execute("DELETE FROM inventory WHERE id LIKE ?", [prefix + "%"]);
}
await clean();
after(async () => { await clean(); await db.end(); });
const buyer = await createUser({ fullName: 'Lifecycle Buyer', email: 'taskfive-order-lifecycle-lifecycle@gmail.com', passwordHash: 'fixture' });
const other = await createUser({ fullName: 'Other Buyer', email: 'taskfive-order-lifecycle-lifecycleother@gmail.com', passwordHash: 'fixture' });
const admin = await createManagedUser({ fullName: 'Lifecycle Admin', email: 'taskfive-order-lifecycle-lifecycleadmin@gmail.com', passwordHash: 'fixture', role: 'ADMIN', birthDate: '1990-01-01', phone: '0901234567', address: 'Fixture address' });
const cookies = new Map(await Promise.all([buyer, other, admin].map(async user => [user.id, `forme_session=${await createSession(user.id)}`])));
const origin = 'http://local.test';
const context = id => ({ params: Promise.resolve({ id }) });
async function order(multiLine = false) {
  const id = prefix + randomUUID();
  const colors = [{ id: `${id}-black`, name: 'Black', hex: '#000000', image: new Uint8Array([1]), quantity: 10, warningQuantity: 1, sizes: multiLine ? [{ size: 'M', quantity: 6, warningQuantity: 1 }, { size: 'L', quantity: 4, warningQuantity: 1 }] : [{ size: 'M', quantity: 10, warningQuantity: 1 }] }];
  if (multiLine) colors.push({ id: `${id}-white`, name: 'White', hex: '#ffffff', image: new Uint8Array([2]), quantity: 5, warningQuantity: 1, sizes: [{ size: 'M', quantity: 5, warningQuantity: 1 }] });
  await inventoryWriter.create(id, { input: { name: 'Lifecycle shirt', category: 'Áo', gender: 'Unisex', quantity: multiLine ? 15 : 10, price: 100000, fabric: 'Cotton', care: 'Wash' }, colors });
  const items = [{ productId: id, color: 'Black', size: 'M', quantity: 2 }];
  if (multiLine) items.push({ productId: id, color: 'Black', size: 'L', quantity: 1 }, { productId: id, color: 'White', size: 'M', quantity: 2 });
  const input = { idempotencyKey: randomUUID(), paymentMethod: 'CASH', fullName: 'Buyer Name', phone: '0901234567', address: 'Fixture address', items };
  const response = await placeOrder(new Request(`${origin}/api/orders`, { method: 'POST', headers: { Origin: origin, Cookie: cookies.get(buyer.id), 'Content-Type': 'application/json' }, body: JSON.stringify(input) }));
  assert.equal(response.status, 201);
  return { productId: id, id: (await response.json()).data.order.id, input };
}
function change(id, input, actor = admin, source = origin) {
  const isAdmin = actor?.role === 'ADMIN';
  const request = new Request(`${origin}/api/${isAdmin ? 'admin/' : ''}orders/${id}`, { method: 'PATCH', headers: { Origin: source, Cookie: actor ? cookies.get(actor.id) : '', 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  return (isAdmin ? adminOrderUpdate : customerOrderUpdate)(request, context(id));
}
const stock = async productId => (await row('SELECT quantity FROM inventory WHERE id = ?', productId)).quantity;

test('lifecycle guards role, origin, ownership and input before changing orders', async () => {
  const saved = await order();
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' }, null)).status, 401);
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' }, other)).status, 404);
  assert.equal((await change(saved.id, { orderStatus: 'CONFIRMED' }, buyer)).status, 403);
  assert.equal((await change(saved.id, { orderStatus: 'CONFIRMED' }, admin, 'https://evil.test')).status, 403);
  assert.equal((await change(saved.id, { orderStatus: 'INVALID' })).status, 422);
  assert.equal((await change(saved.id, { orderStatus: 'CONFIRMED', paymentStatus: 'PAID' })).status, 422);
  assert.equal(await stock(saved.productId), 8);
});

test('COD follows allowed transitions, confirms cash only after delivery, and retries safely', async () => {
  const saved = await order();
  assert.equal((await change(saved.id, { paymentStatus: 'PAID' })).status, 409);
  assert.equal((await change(saved.id, { orderStatus: 'DELIVERED' })).status, 409);
  for (const status of ['CONFIRMED', 'SHIPPING', 'DELIVERED']) {
    const response = await change(saved.id, { orderStatus: status });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.order.orderStatus, status);
    assert.equal((await change(saved.id, { orderStatus: status })).status, 200);
  }
  const paid = await change(saved.id, { paymentStatus: 'PAID' });
  assert.equal(paid.status, 200);
  assert.equal((await paid.json()).data.order.paymentStatus, 'PAID');
  const paidAt = (await row('SELECT paid_at FROM order_lifecycle WHERE order_id = ?', saved.id)).paid_at;
  assert.equal((await change(saved.id, { paymentStatus: 'PAID' })).status, 200);
  assert.equal((await row('SELECT paid_at FROM order_lifecycle WHERE order_id = ?', saved.id)).paid_at, paidAt);
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' })).status, 409);
  assert.equal(await stock(saved.productId), 8);
});

test('customer cancellation restores exact stock once while retaining history', async () => {
  const saved = await order();
  assert.equal((await row('SELECT count(*) AS n FROM orders WHERE id = ?', saved.id)).n, '1');
  const results = await Promise.all([change(saved.id, { orderStatus: 'CANCELLED' }, buyer), change(saved.id, { orderStatus: 'CANCELLED' }, buyer)]);
  assert.deepEqual(results.map(response => response.status), [200, 200]);
  assert.equal(await stock(saved.productId), 10);
  assert.equal((await row('SELECT status FROM order_lifecycle WHERE order_id = ?', saved.id)).status, 'CANCELLED');
  assert.equal(Number((await row('SELECT count(*) AS n FROM order_items WHERE order_id = ?', saved.id)).n), 1);
  assert.equal((await change(saved.id, { orderStatus: 'CONFIRMED' })).status, 409);
});

test('only admin cancels confirmed orders and nobody cancels orders already shipping', async () => {
  const saved = await order();
  await change(saved.id, { orderStatus: 'CONFIRMED' });
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' }, buyer)).status, 409);
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' })).status, 200);
  assert.equal(await stock(saved.productId), 10);
  const shipping = await order();
  await change(shipping.id, { orderStatus: 'CONFIRMED' });
  await change(shipping.id, { orderStatus: 'SHIPPING' });
  assert.equal((await change(shipping.id, { orderStatus: 'CANCELLED' })).status, 409);
  assert.equal(await stock(shipping.productId), 8);
});

test('cancellation tolerates deleted variants, records a note and never recreates inventory', async () => {
  const saved = await order();
  await inventoryWriter.delete(saved.productId);
  const response = await change(saved.id, { orderStatus: 'CANCELLED' }, buyer);
  assert.equal(response.status, 200);
  assert.ok((await response.json()).data.order.cancellationNote);
  assert.equal(Number((await row('SELECT count(*) AS n FROM inventory WHERE id = ?', saved.productId)).n), 0);
});

test('failed cancellation rolls back stock and state, then a retry restores only once', async () => {
  const saved = await order();
  await db.query(`ALTER TABLE order_lifecycle ADD CONSTRAINT taskfive_cancel_failure CHECK (order_id <> '${saved.id}' OR status <> 'CANCELLED')`);
  try {
    const response = await change(saved.id, { orderStatus: 'CANCELLED' }, buyer);
    assert.equal(response.status, 500);
    assert.equal(await stock(saved.productId), 8);
    assert.equal((await row('SELECT count(*) AS n FROM order_lifecycle WHERE order_id = ?', saved.id)).n, '0');
    assert.equal((await row('SELECT quantity FROM inventory_colors WHERE inventory_id = ?', saved.productId)).quantity, 8);
    assert.equal((await row('SELECT quantity FROM inventory_color_sizes WHERE color_id = ?', saved.productId + '-black')).quantity, 8);
    assert.ok(!JSON.stringify(await response.json()).includes('fixture failure'));
  } finally { await db.query('ALTER TABLE order_lifecycle DROP CHECK taskfive_cancel_failure'); }
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' }, buyer)).status, 200);
  assert.equal(await stock(saved.productId), 10);
});

test('checkout account binding blocks a request created under a different customer', async () => {
  const saved = await order();
  const response = await placeOrder(new Request(`${origin}/api/orders`, { method: 'POST', headers: { Origin: origin, Cookie: cookies.get(other.id), 'Content-Type': 'application/json', 'X-Checkout-Customer-Id': buyer.id }, body: JSON.stringify(saved.input) }));
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'CHECKOUT_ACCOUNT_CHANGED');
  assert.equal(await stock(saved.productId), 8);
});


test('missing orders remain 404 and repeated cancellations preserve exact size and color totals', async () => {
  assert.equal((await change('missing-order', { orderStatus: 'CANCELLED' })).status, 404);
  const saved = await order();
  const responses = await Promise.all(Array.from({ length: 6 }, () => change(saved.id, { orderStatus: 'CANCELLED' }, buyer)));
  assert.deepEqual(responses.map(response => response.status), [200, 200, 200, 200, 200, 200]);
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' }, buyer)).status, 200);
  assert.equal(await stock(saved.productId), 10);
  assert.equal((await row('SELECT quantity FROM inventory_colors WHERE inventory_id = ?', saved.productId)).quantity, 10);
  assert.equal((await row('SELECT quantity FROM inventory_color_sizes WHERE color_id = ?', saved.productId + '-black')).quantity, 10);
  assert.equal((await row('SELECT count(*) AS n FROM order_lifecycle WHERE order_id = ?', saved.id)).n, '1');
  assert.equal((await row('SELECT status, paid_at FROM order_lifecycle WHERE order_id = ?', saved.id)).status, 'CANCELLED');
});

test('restoration beyond aggregate inventory limit rolls back state and all stock', async () => {
  const saved = await order();
  await db.execute('UPDATE inventory_color_sizes SET quantity = 1000000 WHERE color_id = ?', [saved.productId + '-black']);
  await db.execute('UPDATE inventory_colors SET quantity = 1000000 WHERE inventory_id = ?', [saved.productId]);
  await db.execute('UPDATE inventory SET quantity = 1000000 WHERE id = ?', [saved.productId]);
  const response = await change(saved.id, { orderStatus: 'CANCELLED' }, buyer);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'ORDER_STATE_CONFLICT');
  assert.equal(await stock(saved.productId), 1000000);
  assert.equal((await row('SELECT quantity FROM inventory_color_sizes WHERE color_id = ?', saved.productId + '-black')).quantity, 1000000);
  assert.equal((await row('SELECT count(*) AS n FROM order_lifecycle WHERE order_id = ?', saved.id)).n, '0');
});


test('different customers can cancel concurrent orders sharing stock without duplicate restoration', async () => {
  const saved = await order();
  const input = { ...saved.input, idempotencyKey: randomUUID() };
  const response = await placeOrder(new Request(origin + '/api/orders', { method: 'POST', headers: { Origin: origin, Cookie: cookies.get(other.id), 'Content-Type': 'application/json' }, body: JSON.stringify(input) }));
  assert.equal(response.status, 201);
  const second = (await response.json()).data.order.id;
  assert.equal(await stock(saved.productId), 6);
  const results = await Promise.all([
    change(saved.id, { orderStatus: 'CANCELLED' }, buyer),
    change(second, { orderStatus: 'CANCELLED' }, other),
    change(saved.id, { orderStatus: 'CANCELLED' }, admin),
    change(second, { orderStatus: 'CANCELLED' }, admin),
  ]);
  assert.deepEqual(results.map(result => result.status), [200, 200, 200, 200]);
  assert.equal(await stock(saved.productId), 10);
  assert.equal((await row('SELECT quantity FROM inventory_colors WHERE inventory_id = ?', saved.productId)).quantity, 10);
  assert.equal((await row('SELECT quantity FROM inventory_color_sizes WHERE color_id = ?', saved.productId + '-black')).quantity, 10);
  assert.equal((await row("SELECT count(*) AS n FROM order_lifecycle WHERE order_id IN (?, ?) AND status = 'CANCELLED'", saved.id, second)).n, '2');
  assert.equal((await row('SELECT count(*) AS n FROM order_items WHERE order_id IN (?, ?)', saved.id, second)).n, '2');
});

test('cumulative multi-line restoration exceeding the product cap rolls back every size and aggregate', async () => {
  const saved = await order(true);
  const black = saved.productId + '-black', white = saved.productId + '-white';
  await db.execute("UPDATE inventory_color_sizes SET quantity = CASE WHEN color_id = ? THEN 299997 WHEN size = 'L' THEN 300000 ELSE 400000 END WHERE color_id IN (?, ?)", [white, black, white]);
  await db.execute('UPDATE inventory_colors SET quantity = CASE WHEN id = ? THEN 700000 ELSE 299997 END WHERE inventory_id = ?', [black, saved.productId]);
  await db.execute('UPDATE inventory SET quantity = 999997 WHERE id = ?', [saved.productId]);
  const response = await change(saved.id, { orderStatus: 'CANCELLED' }, buyer);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'ORDER_STATE_CONFLICT');
  assert.equal(await stock(saved.productId), 999997);
  const [colors] = await db.execute('SELECT id, quantity FROM inventory_colors WHERE inventory_id = ? ORDER BY id', [saved.productId]);
  assert.deepEqual(colors, [{ id: black, quantity: 700000 }, { id: white, quantity: 299997 }]);
  const [sizes] = await db.execute('SELECT color_id, size, quantity FROM inventory_color_sizes WHERE color_id IN (?, ?) ORDER BY color_id, size', [black, white]);
  assert.deepEqual(sizes, [{ color_id: black, size: 'L', quantity: 300000 }, { color_id: black, size: 'M', quantity: 400000 }, { color_id: white, size: 'M', quantity: 299997 }]);
  assert.equal((await row('SELECT count(*) AS n FROM order_lifecycle WHERE order_id = ?', saved.id)).n, '0');
  assert.equal((await row('SELECT count(*) AS n FROM order_items WHERE order_id = ?', saved.id)).n, '3');
});

test('simultaneous multi-line cancellations restore every size, color and product exactly once', async () => {
  const saved = await order(true);
  const black = saved.productId + '-black', white = saved.productId + '-white';
  assert.equal(await stock(saved.productId), 10);
  const [deducted] = await db.execute('SELECT color_id, size, quantity FROM inventory_color_sizes WHERE color_id IN (?, ?) ORDER BY color_id, size', [black, white]);
  assert.deepEqual(deducted, [{ color_id: black, size: 'L', quantity: 3 }, { color_id: black, size: 'M', quantity: 4 }, { color_id: white, size: 'M', quantity: 3 }]);
  const responses = await Promise.all(Array.from({ length: 6 }, (_, index) => change(saved.id, { orderStatus: 'CANCELLED' }, index % 2 ? admin : buyer)));
  assert.deepEqual(responses.map(response => response.status), [200, 200, 200, 200, 200, 200]);
  assert.equal((await change(saved.id, { orderStatus: 'CANCELLED' }, buyer)).status, 200);
  assert.equal(await stock(saved.productId), 15);
  const [colors] = await db.execute('SELECT id, quantity FROM inventory_colors WHERE inventory_id = ? ORDER BY id', [saved.productId]);
  assert.deepEqual(colors, [{ id: black, quantity: 10 }, { id: white, quantity: 5 }]);
  const [sizes] = await db.execute('SELECT color_id, size, quantity FROM inventory_color_sizes WHERE color_id IN (?, ?) ORDER BY color_id, size', [black, white]);
  assert.deepEqual(sizes, [{ color_id: black, size: 'L', quantity: 4 }, { color_id: black, size: 'M', quantity: 6 }, { color_id: white, size: 'M', quantity: 5 }]);
  assert.equal((await row("SELECT count(*) AS n FROM order_lifecycle WHERE order_id = ? AND status = 'CANCELLED'", saved.id)).n, '1');
  assert.equal((await row('SELECT count(*) AS n FROM order_items WHERE order_id = ?', saved.id)).n, '3');
});
