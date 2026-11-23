import type { PublicUser } from "./auth.ts";
import type { OrderRepository } from "./backend-contracts.ts";
import { inventorySizes } from "./inventory.ts";
import type { PaymentMethod, PaymentStatus } from "./payment.ts";
import type { OrderPlacementContext } from "./payment.ts";

export type OrderLine = { productId: string; color: string; size: string; quantity: number; expectedUnitPrice?: number };
export type OrderInput = {
  idempotencyKey: string; paymentMethod: PaymentMethod;
  fullName: string; phone: string; address: string; items: OrderLine[];
};
export type OrderReceipt = {
  id: string; subtotal: number; shipping: number; total: number;
  paymentMethod: PaymentMethod; paymentStatus: PaymentStatus;
};
export class OrderConflict extends Error {
  code: "OUT_OF_STOCK" | "IDEMPOTENCY_CONFLICT";
  constructor(code: OrderConflict["code"], message: string) { super(message); this.code = code; }
}
export class PriceChangedError extends Error {}

export function orderInteger(value: string | number): number {
  const integer = Number(value);
  if (!Number.isSafeInteger(integer) || integer < 0) throw new RangeError("Order value must be a nonnegative safe integer");
  return integer;
}

const orderLineCollator = new Intl.Collator("vi", { usage: "sort", sensitivity: "variant", ignorePunctuation: false, numeric: false, caseFirst: "false" });
export function compareOrderLines(a: Pick<OrderLine, "productId" | "color" | "size">, b: Pick<OrderLine, "productId" | "color" | "size">): number {
  const left = JSON.stringify([a.productId, a.color, a.size]), right = JSON.stringify([b.productId, b.color, b.size]);
  // Unicode collation ties need a binary order so input order cannot change request hashes.
  return orderLineCollator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0);
}

export function parseOrderInput(value: unknown): OrderInput | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.idempotencyKey !== "string" || !/^[a-f0-9-]{36}$/i.test(raw.idempotencyKey) || (raw.paymentMethod !== "CASH" && raw.paymentMethod !== "VNPAY")) return null;
  if (typeof raw.fullName !== "string" || typeof raw.phone !== "string" || typeof raw.address !== "string") return null;
  const fullName = raw.fullName.trim(), phone = raw.phone.trim(), address = raw.address.trim();
  if (fullName.length < 2 || fullName.length > 100 || address.length < 5 || address.length > 250 || !/^[0-9+ ()-]{9,25}$/.test(phone) || !/^\d{9,15}$/.test(phone.replace(/\D/g, ""))) return null;
  if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 50) return null;
  const items: OrderLine[] = [];
  const seen = new Set<string>();
  for (const line of raw.items) {
    if (!line || typeof line !== "object" || typeof line.productId !== "string" || !line.productId.length || line.productId.length > 100 || typeof line.color !== "string" || !line.color.length || line.color.length > 40 || !inventorySizes.includes(line.size) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 10) return null;
    const hasExpectedUnitPrice = Object.hasOwn(line, "expectedUnitPrice");
    if (hasExpectedUnitPrice && (typeof line.expectedUnitPrice !== "number" || !Number.isSafeInteger(line.expectedUnitPrice) || line.expectedUnitPrice < 1 || line.expectedUnitPrice > 1_000_000_000)) return null;
    const item: OrderLine = { productId: line.productId, color: line.color, size: line.size, quantity: line.quantity,
      ...(hasExpectedUnitPrice ? { expectedUnitPrice: line.expectedUnitPrice as number } : {}) };
    const key = JSON.stringify([item.productId, item.color, item.size]);
    if (seen.has(key)) return null;
    seen.add(key);
    items.push(item);
  }
  items.sort(compareOrderLines);
  return { idempotencyKey: raw.idempotencyKey, paymentMethod: raw.paymentMethod, fullName, phone, address, items };
}

export function createOrderService(repository: OrderRepository) {
  return {
    async place(customer: PublicUser, value: unknown, context?: OrderPlacementContext) {
      if (customer.role !== "CUSTOMER") return null;
      const input = parseOrderInput(value);
      return input ? repository.place(customer.id, input, context) : null;
    },
  };
}
