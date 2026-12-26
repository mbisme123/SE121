import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cartKey,
  createCartStore,
  deductOrderItemsFromCart,
  paymentRecoveryKey,
  pendingKey,
  loadPending,
  savePending,
  clearPending,
  recoverPriceChange,
  readLatestPaymentRecoveryRef,
  savePendingPaymentSnapshot,
  settlePaymentCartOutcome,
  rebuildCartFromOrder,
} from '../../lib/cart-recovery.ts';

const storage = () => {
  const data = new Map();
  return {
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: k => data.delete(k),
  };
};

const product = { id: 'sku', name: 'Shirt', category: 'Áo', gender: 'Nam', price: 100, image: '', colors: ['Blue'], sizes: ['S'], quantity: 7 };
const variantProduct = {
  id: 'sku-var',
  name: 'Jacket',
  category: 'Áo',
  gender: 'Nam',
  price: 200,
  image: '',
  colors: ['Đen', 'Trắng'],
  sizes: ['S', 'M', 'L'],
  quantity: 2,
  colorQuantities: { 'Đen': 2, 'Trắng': 0 },
  colorSizeQuantities: { 'Đen': { S: 0, M: 2, L: 0 }, 'Trắng': { S: 0, M: 0, L: 0 } },
};
const item = { productId: 'sku', color: 'Blue', size: 'S', quantity: 2 };
const input = {
  idempotencyKey: '12345678-1234-1234-1234-123456789abc',
  paymentMethod: 'CASH',
  fullName: 'An Nguyen',
  phone: '0901234567',
  address: '123 Street',
  items: [item],
};

test('guest legacy migrates once, merges with limits, and never transfers account A cart to B', () => {
  const disk = storage();
  disk.setItem('forme-cart', JSON.stringify([item]));
  const store = createCartStore(disk);
  assert.deepEqual(store.load(null, [product]), [item]);
  store.write('A', [{ ...item, quantity: 6 }]);
  assert.equal(store.load('A', [product])[0].quantity, 7);
  assert.deepEqual(store.load(null, [product]), []);
  assert.deepEqual(store.load('B', [product]), []);
  assert.equal(store.load('A', [product])[0].quantity, 7);
  assert.equal(disk.getItem('forme-cart'), null);
});

test('corrupt carts are ignored and unavailable storage retains separate in-memory scopes', () => {
  const disk = storage();
  disk.setItem('forme-cart:guest', '{bad');
  const store = createCartStore(disk);
  assert.deepEqual(store.load(null, [product]), []);
  const unavailable = { getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } };
  const memory = createCartStore(unavailable);
  memory.write('A', [item]);
  assert.deepEqual(memory.load('B', [product]), []);
  assert.deepEqual(memory.load('A', [product]), [item]);
});

test('pending reload restores exact payload despite sold-out catalog, stays isolated, and clears only explicitly', () => {
  const disk = storage();
  savePending(disk, 'A', input);
  assert.deepEqual(loadPending(disk, 'A'), { status: 'pending', input });
  assert.deepEqual(loadPending(disk, 'B'), { status: 'none' });
  // Catalog reconciliation has no role in restoring a request that might already have committed.
  assert.deepEqual(loadPending(disk, 'A').input.items, [item]);
  clearPending(disk, 'A');
  assert.deepEqual(loadPending(disk, 'A'), { status: 'none' });
});

test('pending checkout preserves expected unit prices while legacy payloads remain unchanged', () => {
  const disk = storage();
  const priced = { ...input, items: [{ ...item, expectedUnitPrice: 75000 }] };
  savePending(disk, 'A', priced);
  assert.deepEqual(loadPending(disk, 'A'), { status: 'pending', input: priced });
  savePending(disk, 'A', input);
  const legacy = loadPending(disk, 'A').input;
  assert.equal(Object.hasOwn(legacy.items[0], 'expectedUnitPrice'), false);
});

test('corrupt, malformed or foreign pending data blocks new checkout instead of silently permitting a new key', () => {
  for (const raw of ['{bad', JSON.stringify({ userId: 'B', input }), JSON.stringify({ userId: 'A', input: { ...input, items: [{ ...item, quantity: 999 }] } })]) {
    const disk = storage();
    disk.setItem(pendingKey('A'), raw);
    assert.equal(loadPending(disk, 'A').status, 'blocked');
  }
});

test('pending persistence failure prevents sending an unrecoverable request', () => {
  assert.throws(() => savePending({ setItem() { throw Error('blocked'); } }, 'A', input));
});

test('a failed storage write does not replace the current session cart with stale disk data', () => {
  const disk = storage();
  disk.setItem('forme-cart:user:A', JSON.stringify([item]));
  let fail = false;
  const unreliable = { ...disk, setItem(k, v) { if (fail) throw Error('quota'); disk.setItem(k, v); } };
  const store = createCartStore(unreliable);
  store.load('A', [product]);
  fail = true;
  store.write('A', [{ ...item, quantity: 3 }]);
  assert.equal(store.load('A', [product])[0].quantity, 3);
});

test('guest catalog reconciliation persists removals so restocking does not resurrect discarded items', () => {
  const disk = storage();
  const store = createCartStore(disk);
  store.write(null, [item]);
  assert.deepEqual(store.load(null, [{ ...product, quantity: 0 }]), []);
  assert.deepEqual(store.load(null, [product]), []);
});

test('price change recovery clears the old request so confirmation uses a new key', () => {
  const disk = storage();
  savePending(disk, 'A', input);
  const next = recoverPriceChange(disk, 'A');
  assert.equal(next.status, 'none');
  assert.equal(loadPending(disk, 'A').status, 'none');
});

test('expired order add-back merges without overwriting, respecting live stock and changed prices', () => {
  const result = rebuildCartFromOrder(
    [{ ...item, quantity: 5 }],
    [{ productId: 'sku', color: 'Blue', size: 'S', quantity: 4, unitPrice: 90 }, { productId: 'deleted', color: 'Blue', size: 'S', quantity: 1, unitPrice: 10 }],
    [product],
  );
  assert.deepEqual(result.cart, [{ ...item, quantity: 7 }]);
  assert.equal(result.added, 2);
  assert.equal(result.skipped, 3);
  assert.equal(result.changedPrice, true);
});

test('pending payment snapshot keeps reserved items during sold-out catalog normalization only for owner', () => {
  const local = storage();
  const session = storage();
  const store = createCartStore(local);
  const reservedItem = { productId: 'sku-var', color: 'Đen', size: 'M', quantity: 2 };
  store.write('A', [reservedItem]);
  store.write('B', [reservedItem]);

  savePendingPaymentSnapshot(
    local,
    'A',
    { txnRef: 'ref001', orderId: 'order-1', items: [reservedItem], expiresAt: 500_000, createdAt: 200_000 },
    session,
  );
  assert.equal(readLatestPaymentRecoveryRef(local, session, 'A'), 'ref001');
  assert.equal(session.getItem(paymentRecoveryKey('A')), 'ref001');

  // Stock drops to 0 on the server because A's pending order holds both units.
  const soldOutCatalog = [{
    ...variantProduct,
    quantity: 0,
    colorQuantities: { 'Đen': 0, 'Trắng': 0 },
    colorSizeQuantities: { 'Đen': { S: 0, M: 0, L: 0 }, 'Trắng': { S: 0, M: 0, L: 0 } },
  }];
  // Customer A keeps their reserved items while awaiting payment; Customer B sees 0 stock.
  assert.deepEqual(store.load('A', soldOutCatalog), [reservedItem]);
  assert.deepEqual(store.load('B', soldOutCatalog), []);

  // Cancel / timeout releases reservation without touching Customer A's cart.
  const failed = settlePaymentCartOutcome(local, 'A', 'ref001', 'FAILED', session, 'order-1');
  assert.deepEqual(failed, { applied: true, cartChanged: false, nextCart: null });
  assert.equal(session.getItem(paymentRecoveryKey('A')), null);
  // Once server restores stock to 2, loading catalog preserves Customer A's exact cart quantity.
  assert.deepEqual(store.load('A', [variantProduct]), [reservedItem]);
});

test('PAID settlement deducts only purchased quantities once, preserves later additions, and isolates accounts', () => {
  const local = storage();
  const session = storage();
  const bought = { productId: 'sku', color: 'Blue', size: 'S', quantity: 2 };
  const addedLater = { productId: 'sku-var', color: 'Đen', size: 'M', quantity: 1 };

  local.setItem(cartKey('A'), JSON.stringify([{ ...bought, quantity: 3 }, addedLater]));
  local.setItem(cartKey('B'), JSON.stringify([bought]));

  savePendingPaymentSnapshot(
    local,
    'A',
    { txnRef: 'paidref1', orderId: 'order-paid-1', items: [bought], expiresAt: 500_000, createdAt: 200_000 },
    session,
  );

  // Account B settling the same txnRef cannot touch Account A's cart.
  const foreign = settlePaymentCartOutcome(local, 'B', 'paidref1', 'PAID', session, 'order-paid-1');
  assert.equal(foreign.cartChanged, false);
  assert.deepEqual(JSON.parse(local.getItem(cartKey('A'))), [{ ...bought, quantity: 3 }, addedLater]);
  assert.deepEqual(JSON.parse(local.getItem(cartKey('B'))), [bought]);

  // First PAID settlement for A deducts 2 from 3, leaving 1 + addedLater.
  const first = settlePaymentCartOutcome(local, 'A', 'paidref1', 'PAID', session, 'order-paid-1');
  assert.equal(first.applied, true);
  assert.equal(first.cartChanged, true);
  assert.deepEqual(JSON.parse(local.getItem(cartKey('A'))), [{ ...bought, quantity: 1 }, addedLater]);
  assert.equal(session.getItem(paymentRecoveryKey('A')), null);

  // Reload / repeat settlement by txnRef or by orderId must never deduct a second time.
  const second = settlePaymentCartOutcome(local, 'A', 'paidref1', 'PAID', session, 'order-paid-1');
  assert.deepEqual(second, { applied: false, cartChanged: false, nextCart: null });
  assert.deepEqual(JSON.parse(local.getItem(cartKey('A'))), [{ ...bought, quantity: 1 }, addedLater]);

  // Re-saving snapshot for an already-applied orderId is ignored.
  savePendingPaymentSnapshot(
    local,
    'A',
    { txnRef: 'paidref2', orderId: 'order-paid-1', items: [bought], expiresAt: 500_000, createdAt: 200_000 },
    session,
  );
  const third = settlePaymentCartOutcome(local, 'A', 'paidref2', 'PAID', session, 'order-paid-1');
  assert.deepEqual(third, { applied: false, cartChanged: false, nextCart: null });
  assert.deepEqual(JSON.parse(local.getItem(cartKey('A'))), [{ ...bought, quantity: 1 }, addedLater]);
});

test('legacy session recovery key remains readable when no local snapshot exists', () => {
  const local = storage();
  const session = storage();
  session.setItem(paymentRecoveryKey('A'), 'legacyref99');
  assert.equal(readLatestPaymentRecoveryRef(local, session, 'A'), 'legacyref99');
  assert.deepEqual(deductOrderItemsFromCart([item], [{ ...item, quantity: 2 }]), []);
});
