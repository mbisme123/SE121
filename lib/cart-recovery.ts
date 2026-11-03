import { readCart, type CartItem, type Product } from "./catalog.ts";
import { parseOrderInput, type OrderInput } from "./orders.ts";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export const cartKey = (userId: string | null) => userId === null ? "forme-cart:guest" : `forme-cart:user:${encodeURIComponent(userId)}`;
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
  return {
    load(userId: string | null, products: Product[]) {
      const guestKey = cartKey(null);
      // The unscoped legacy cart has no trustworthy owner; migrate it only to guest.
      if (get(guestKey) === null) {
        put(guestKey, JSON.stringify(readCart(get("forme-cart"), products)));
        try { storage.removeItem("forme-cart"); } catch { /* Guest marker prevents migration twice. */ }
      }
      const key = cartKey(userId);
      let cart = readCart(get(key), products);
      if (userId !== null) {
        const guest = readCart(get(guestKey), products);
        cart = readCart(JSON.stringify([...cart, ...guest]), products);
        put(key, JSON.stringify(cart));
        put(guestKey, "[]");
      }
      if (userId === null) put(key, JSON.stringify(cart));
      return cart;
    },
    write(userId: string | null, cart: CartItem[]) { put(cartKey(userId), JSON.stringify(cart)); },
  };
}
export const pendingKey = (userId: string) => `forme-checkout:${encodeURIComponent(userId)}`;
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
