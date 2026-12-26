import { readCart, changeQuantity, productStock, sameItem, type CartItem, type Product } from "./catalog.ts";
import { inventorySizes } from "./inventory.ts";
import { parseOrderInput, type OrderInput } from "./orders.ts";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type PendingPaymentItem = { productId: string; color: string; size: string; quantity: number };
export type PendingPaymentSnapshot = {
  txnRef: string;
  orderId: string;
  items: PendingPaymentItem[];
  expiresAt: number;
  createdAt: number;
};
type UserPaymentSnapshotState = {
  pending: PendingPaymentSnapshot[];
  appliedTxnRefs: string[];
  appliedOrderIds: string[];
};

const MAX_PENDING_SNAPSHOTS = 20;
const MAX_APPLIED_RECORDS = 50;

export const cartKey = (userId: string | null) => userId === null ? "forme-cart:guest" : `forme-cart:user:${encodeURIComponent(userId)}`;
export const pendingKey = (userId: string) => `forme-checkout:${encodeURIComponent(userId)}`;
export const paymentRecoveryKey = (userId: string) => `forme-vnpay:${encodeURIComponent(userId)}`;
export const paymentSnapshotKey = (userId: string) => `forme-vnpay-snapshots:user:${encodeURIComponent(userId)}`;

function validTxnRef(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9]{1,100}$/.test(value);
}

function validOrderId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 100;
}

function parsePendingItems(value: unknown): PendingPaymentItem[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50) return null;
  const items: PendingPaymentItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const item = raw as Record<string, unknown>;
    if (
      typeof item.productId !== "string" || !item.productId.length || item.productId.length > 100 ||
      typeof item.color !== "string" || !item.color.length || item.color.length > 40 ||
      typeof item.size !== "string" || !inventorySizes.includes(item.size as (typeof inventorySizes)[number]) ||
      typeof item.quantity !== "number" || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10
    ) return null;
    items.push({ productId: item.productId, color: item.color, size: item.size, quantity: item.quantity });
  }
  return items;
}

function parsePaymentSnapshotState(raw: string | null): UserPaymentSnapshotState {
  if (!raw) return { pending: [], appliedTxnRefs: [], appliedOrderIds: [] };
  try {
    const parsed = JSON.parse(raw) as { pending?: unknown; appliedTxnRefs?: unknown; appliedOrderIds?: unknown };
    const appliedTxnRefs = Array.isArray(parsed?.appliedTxnRefs)
      ? [...new Set(parsed.appliedTxnRefs.filter(validTxnRef))].slice(-MAX_APPLIED_RECORDS)
      : [];
    const appliedOrderIds = Array.isArray(parsed?.appliedOrderIds)
      ? [...new Set(parsed.appliedOrderIds.filter(validOrderId))].slice(-MAX_APPLIED_RECORDS)
      : [];
    const appliedTxnSet = new Set(appliedTxnRefs);
    const appliedOrderSet = new Set(appliedOrderIds);
    const pending: PendingPaymentSnapshot[] = [];
    const seen = new Set<string>();
    if (Array.isArray(parsed?.pending)) {
      for (const entry of parsed.pending) {
        if (!entry || typeof entry !== "object") continue;
        const rawEntry = entry as Record<string, unknown>;
        const items = parsePendingItems(rawEntry.items);
        if (
          !validTxnRef(rawEntry.txnRef) ||
          seen.has(rawEntry.txnRef) ||
          appliedTxnSet.has(rawEntry.txnRef) ||
          !validOrderId(rawEntry.orderId) ||
          appliedOrderSet.has(rawEntry.orderId) ||
          !items ||
          typeof rawEntry.expiresAt !== "number" || !Number.isSafeInteger(rawEntry.expiresAt) || rawEntry.expiresAt < 0 ||
          typeof rawEntry.createdAt !== "number" || !Number.isSafeInteger(rawEntry.createdAt) || rawEntry.createdAt < 0
        ) continue;
        seen.add(rawEntry.txnRef);
        pending.push({
          txnRef: rawEntry.txnRef,
          orderId: rawEntry.orderId,
          items,
          expiresAt: rawEntry.expiresAt,
          createdAt: rawEntry.createdAt,
        });
      }
    }
    return { pending: pending.slice(-MAX_PENDING_SNAPSHOTS), appliedTxnRefs, appliedOrderIds };
  } catch {
    return { pending: [], appliedTxnRefs: [], appliedOrderIds: [] };
  }
}

export function readPendingPaymentSnapshots(storage: Pick<Storage, "getItem">, userId: string): PendingPaymentSnapshot[] {
  try {
    return parsePaymentSnapshotState(storage.getItem(paymentSnapshotKey(userId))).pending;
  } catch {
    return [];
  }
}

export function savePendingPaymentSnapshot(
  storage: StorageLike,
  userId: string,
  snapshot: PendingPaymentSnapshot,
  legacySession?: Pick<Storage, "setItem">,
) {
  const items = parsePendingItems(snapshot.items);
  if (!validTxnRef(snapshot.txnRef) || !validOrderId(snapshot.orderId) || !items) {
    throw new Error("Invalid pending payment snapshot");
  }
  const state = parsePaymentSnapshotState(storage.getItem(paymentSnapshotKey(userId)));
  if (!state.appliedTxnRefs.includes(snapshot.txnRef) && !state.appliedOrderIds.includes(snapshot.orderId)) {
    const nextPending = [
      ...state.pending.filter(entry => entry.txnRef !== snapshot.txnRef && entry.orderId !== snapshot.orderId),
      { ...snapshot, items },
    ].slice(-MAX_PENDING_SNAPSHOTS);
    storage.setItem(
      paymentSnapshotKey(userId),
      JSON.stringify({ pending: nextPending, appliedTxnRefs: state.appliedTxnRefs, appliedOrderIds: state.appliedOrderIds }),
    );
  }
  if (legacySession) {
    try { legacySession.setItem(paymentRecoveryKey(userId), snapshot.txnRef); } catch { /* Best-effort legacy key sync. */ }
  }
}

export function readLatestPaymentRecoveryRef(
  local: Pick<Storage, "getItem">,
  session: Pick<Storage, "getItem"> | null,
  userId: string,
): string | null {
  const pending = readPendingPaymentSnapshots(local, userId);
  if (pending.length > 0) return pending[pending.length - 1].txnRef;
  try {
    const legacy = session?.getItem(paymentRecoveryKey(userId));
    return validTxnRef(legacy) ? legacy : null;
  } catch {
    return null;
  }
}

export function activeReservedItems(storage: Pick<Storage, "getItem">, userId: string | null): PendingPaymentItem[] {
  if (userId === null) return [];
  const pending = readPendingPaymentSnapshots(storage, userId);
  if (!pending.length) return [];
  const merged = new Map<string, PendingPaymentItem>();
  for (const snapshot of pending) {
    for (const item of snapshot.items) {
      const key = JSON.stringify([item.productId, item.color, item.size]);
      const existing = merged.get(key);
      if (existing) existing.quantity = Math.min(10, existing.quantity + item.quantity);
      else merged.set(key, { ...item });
    }
  }
  return [...merged.values()];
}

export function productsWithReservedStock(products: Product[], reserved: PendingPaymentItem[]): Product[] {
  if (!reserved.length) return products;
  const byProduct = new Map<string, PendingPaymentItem[]>();
  for (const item of reserved) {
    const list = byProduct.get(item.productId) ?? [];
    list.push(item);
    byProduct.set(item.productId, list);
  }
  return products.map(product => {
    const holds = byProduct.get(String(product.id));
    if (!holds || !holds.length) return product;
    const colorSizeQuantities = product.colorSizeQuantities
      ? Object.fromEntries(Object.entries(product.colorSizeQuantities).map(([color, sizes]) => [color, { ...sizes }]))
      : undefined;
    const colorQuantities = product.colorQuantities ? { ...product.colorQuantities } : undefined;
    let totalAdded = 0;
    for (const hold of holds) {
      if (!product.colors.includes(hold.color) || !product.sizes.includes(hold.size)) continue;
      if (colorSizeQuantities && colorSizeQuantities[hold.color] && Object.hasOwn(colorSizeQuantities[hold.color], hold.size)) {
        colorSizeQuantities[hold.color][hold.size] = (colorSizeQuantities[hold.color][hold.size] ?? 0) + hold.quantity;
      }
      if (colorQuantities && Object.hasOwn(colorQuantities, hold.color)) {
        colorQuantities[hold.color] = (colorQuantities[hold.color] ?? 0) + hold.quantity;
      }
      totalAdded += hold.quantity;
    }
    return {
      ...product,
      ...(product.quantity !== undefined ? { quantity: product.quantity + totalAdded } : {}),
      ...(colorQuantities ? { colorQuantities } : {}),
      ...(colorSizeQuantities ? { colorSizeQuantities } : {}),
    };
  });
}

export function deductOrderItemsFromCart(cart: CartItem[], purchasedItems: PendingPaymentItem[]): CartItem[] {
  const remaining = new Map<string, number>();
  for (const item of purchasedItems) {
    const key = JSON.stringify([String(item.productId), item.color, item.size]);
    remaining.set(key, (remaining.get(key) ?? 0) + item.quantity);
  }
  const next: CartItem[] = [];
  for (const entry of cart) {
    const key = JSON.stringify([String(entry.productId), entry.color, entry.size]);
    const toDeduct = remaining.get(key) ?? 0;
    if (toDeduct <= 0) {
      next.push(entry);
      continue;
    }
    const deducted = Math.min(entry.quantity, toDeduct);
    remaining.set(key, toDeduct - deducted);
    const left = entry.quantity - deducted;
    if (left > 0) next.push({ ...entry, quantity: left });
  }
  return next;
}

function parseRawCart(raw: string | null): CartItem[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is CartItem =>
      Boolean(
        item &&
        typeof item === "object" &&
        (typeof item.productId === "string" || typeof item.productId === "number") &&
        typeof item.color === "string" &&
        typeof item.size === "string" &&
        Number.isInteger(item.quantity) &&
        item.quantity >= 1 &&
        item.quantity <= 10,
      ),
    );
  } catch {
    return [];
  }
}

export function settlePaymentCartOutcome(
  storage: StorageLike,
  userId: string,
  txnRef: string,
  outcome: "PAID" | "FAILED",
  legacySession?: Pick<Storage, "getItem" | "removeItem">,
  orderId?: string,
): { applied: boolean; cartChanged: boolean; nextCart: CartItem[] | null } {
  if (!userId || !validTxnRef(txnRef)) return { applied: false, cartChanged: false, nextCart: null };
  const key = paymentSnapshotKey(userId);
  const state = parsePaymentSnapshotState(storage.getItem(key));
  const clearLegacyIfMatch = () => {
    if (!legacySession) return;
    try {
      if (legacySession.getItem(paymentRecoveryKey(userId)) === txnRef) {
        legacySession.removeItem(paymentRecoveryKey(userId));
      }
    } catch { /* Ignore unavailable session storage. */ }
  };

  const snapshot = state.pending.find(entry => entry.txnRef === txnRef || (orderId && entry.orderId === orderId)) ?? null;
  const resolvedOrderId = orderId ?? snapshot?.orderId;

  if (state.appliedTxnRefs.includes(txnRef) || (resolvedOrderId && state.appliedOrderIds.includes(resolvedOrderId))) {
    const trimmedPending = state.pending.filter(entry => entry.txnRef !== txnRef && (!resolvedOrderId || entry.orderId !== resolvedOrderId));
    if (trimmedPending.length !== state.pending.length) {
      storage.setItem(key, JSON.stringify({
        pending: trimmedPending,
        appliedTxnRefs: state.appliedTxnRefs,
        appliedOrderIds: state.appliedOrderIds,
      }));
    }
    clearLegacyIfMatch();
    return { applied: false, cartChanged: false, nextCart: null };
  }

  const nextPending = state.pending.filter(entry => entry.txnRef !== txnRef && (!resolvedOrderId || entry.orderId !== resolvedOrderId));
  const nextAppliedTxnRefs = [...new Set([...state.appliedTxnRefs, txnRef])].slice(-MAX_APPLIED_RECORDS);
  const nextAppliedOrderIds = resolvedOrderId && validOrderId(resolvedOrderId)
    ? [...new Set([...state.appliedOrderIds, resolvedOrderId])].slice(-MAX_APPLIED_RECORDS)
    : state.appliedOrderIds;

  let cartChanged = false;
  let nextCart: CartItem[] | null = null;
  const nextState = JSON.stringify({ pending: nextPending, appliedTxnRefs: nextAppliedTxnRefs, appliedOrderIds: nextAppliedOrderIds });
  const userCartKey = cartKey(userId);
  if (outcome === "PAID" && snapshot) {
    const rawCart = storage.getItem(userCartKey);
    nextCart = deductOrderItemsFromCart(parseRawCart(rawCart), snapshot.items);
    const updatedCart = JSON.stringify(nextCart);
    storage.setItem(userCartKey, updatedCart);
    try {
      storage.setItem(key, nextState);
    } catch (cause) {
      if (storage.getItem(userCartKey) === updatedCart) {
        if (rawCart === null) storage.removeItem(userCartKey);
        else storage.setItem(userCartKey, rawCart);
      }
      throw cause;
    }
    cartChanged = true;
  } else {
    storage.setItem(key, nextState);
  }

  clearLegacyIfMatch();
  return { applied: true, cartChanged, nextCart };
}

export async function settleBrowserPaymentCart(
  userId: string,
  txnRef: string,
  outcome: "PAID" | "FAILED",
  orderId: string,
) {
  const apply = () => settlePaymentCartOutcome(window.localStorage, userId, txnRef, outcome, window.sessionStorage, orderId);
  const result = navigator.locks
    ? await navigator.locks.request(paymentSnapshotKey(userId), apply)
    : apply();
  if (result.cartChanged || result.applied) window.dispatchEvent(new Event("forme-cart-change"));
  return result;
}

export function createCartStore(storage: StorageLike) {
  const memory = new Map<string, string>();
  const unsaved = new Set<string>();
  function get(key: string) {
    if (unsaved.has(key)) return memory.get(key) ?? null;
    try { const raw = storage.getItem(key); if (raw !== null) return raw; } catch { /* Use the session memory when storage is unavailable. */ }
    return memory.get(key) ?? null;
  }
  function put(key: string, raw: string) {
    memory.set(key, raw);
    try { storage.setItem(key, raw); unsaved.delete(key); } catch { unsaved.add(key); }
  }
  function effectiveProducts(userId: string | null, products: Product[]) {
    if (userId === null) return products;
    return productsWithReservedStock(products, activeReservedItems({ getItem: get }, userId));
  }
  return {
    effectiveProducts,
    load(userId: string | null, products: Product[]) {
      const guestKey = cartKey(null);
      // The unscoped legacy cart has no trustworthy owner; migrate it only to guest.
      if (get(guestKey) === null) {
        put(guestKey, JSON.stringify(readCart(get("forme-cart"), products)));
        try { storage.removeItem("forme-cart"); } catch { /* Guest marker prevents migration twice. */ }
      }
      const key = cartKey(userId);
      const normalizationCatalog = effectiveProducts(userId, products);
      let cart = readCart(get(key), normalizationCatalog);
      if (userId !== null) {
        const guest = readCart(get(guestKey), products);
        cart = readCart(JSON.stringify([...cart, ...guest]), normalizationCatalog);
        put(key, JSON.stringify(cart));
        put(guestKey, "[]");
      }
      if (userId === null) put(key, JSON.stringify(cart));
      return cart;
    },
    write(userId: string | null, cart: CartItem[]) { put(cartKey(userId), JSON.stringify(cart)); },
  };
}
export type PendingState = { status: "none" } | { status: "pending"; input: OrderInput } | { status: "blocked" };
export function loadPending(storage: Pick<Storage, "getItem">, userId: string): PendingState {
  try {
    const raw = storage.getItem(pendingKey(userId));
    if (raw === null) return { status: "none" };
    const value = JSON.parse(raw);
    const input = value?.userId === userId ? parseOrderInput(value.input) : null;
    return input ? { status: "pending", input } : { status: "blocked" };
  } catch { return { status: "blocked" }; }
}
export function savePending(storage: Pick<Storage, "setItem">, userId: string, input: OrderInput) {
  storage.setItem(pendingKey(userId), JSON.stringify({ userId, input }));
}
export function clearPending(storage: Pick<Storage, "removeItem">, userId: string) {
  storage.removeItem(pendingKey(userId));
}
export function recoverPriceChange(storage: Pick<Storage, "removeItem">, userId: string): PendingState {
  clearPending(storage, userId);
  return { status: "none" };
}
export function rebuildCartFromOrder(currentCart: CartItem[], orderItems: {productId:string;color:string;size:string;quantity:number;unitPrice:number}[], products: Product[]) {
  let cart = [...currentCart], added = 0, skipped = 0, changedPrice = false;
  for (const line of orderItems) {
    const product = products.find(p => p.id === line.productId);
    if (!product || !product.colors.includes(line.color) || !product.sizes.includes(line.size) || !Number.isInteger(line.quantity) || line.quantity < 1) { skipped += line.quantity; continue; }
    const item: CartItem = {productId:line.productId,color:line.color,size:line.size,quantity:line.quantity};
    const existing = cart.find(entry => sameItem(entry,item))?.quantity ?? 0;
    const others = product.colorSizeQuantities ? 0 : cart.filter(entry => entry.productId === product.id && (!product.colorQuantities || entry.color === line.color) && !sameItem(entry,item)).reduce((sum,entry) => sum+entry.quantity,0);
    const available = Math.max(0, Math.min(10,productStock(product,line.color,line.size)-others)-existing);
    const quantity = Math.min(line.quantity,available);
    if (quantity > 0) cart = changeQuantity(cart,item,quantity,existing+available);
    added += quantity; skipped += line.quantity-quantity;
    if (product.price !== line.unitPrice) changedPrice = true;
  }
  return {cart,added,skipped,changedPrice};
}
