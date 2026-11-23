import { readCart, changeQuantity, productStock, sameItem, type CartItem, type Product } from "./catalog.ts";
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
export const paymentRecoveryKey = (userId: string) => `forme-vnpay:${encodeURIComponent(userId)}`;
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
