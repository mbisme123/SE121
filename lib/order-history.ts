import type { PublicUser } from "./auth.ts";
import type { OrderHistoryReader } from "./backend-contracts.ts";
import type { OrderStatus } from "./order-lifecycle.ts";
import type { PaymentMethod, PaymentStatus } from "./payment.ts";

export type OrderCustomer = Pick<PublicUser, "id" | "fullName" | "email">;
export type OrderHistorySummary = {
  id: string; createdAt: number; itemQuantity: number;
  subtotal: number; shipping: number; total: number;
  paymentMethod: PaymentMethod; paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  paidAt: number | null;
  paymentExpiresAt?: number | null;
  cancellationNote: string | null;
  customer?: OrderCustomer;
};
export type OrderHistoryDetail = OrderHistorySummary & {
  recipient: { fullName: string; phone: string; address: string };
  items: { productId: string; productName: string; color: string; size: string; quantity: number; unitPrice: number; lineTotal: number }[];
};
export type OrderHistoryPage = { orders: OrderHistorySummary[]; total: number; page: number; totalPages: number };
export type HistoryScope = { role: "ADMIN" } | { role: "CUSTOMER"; customerId: string };
export type HistoryFilters = { page: number; from?: number; toExclusive?: number; customerId?: string };

function vietnamMidnight(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000-")) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date.getTime() - 7 * 60 * 60 * 1000;
}

export function parseHistoryFilters(query: URLSearchParams, admin: boolean): HistoryFilters | null {
  const allowed = new Set(admin ? ["from", "to", "page", "customerId"] : ["from", "to", "page"]);
  for (const key of query.keys()) if (!allowed.has(key) || query.getAll(key).length !== 1) return null;
  const text = query.get("page") ?? "1";
  const page = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(page) || page < 1 || page > 1000000) return null;
  const from = query.has("from") ? vietnamMidnight(query.get("from")!) : undefined;
  const to = query.has("to") ? vietnamMidnight(query.get("to")!) : undefined;
  if (from === null || to === null || (from !== undefined && to !== undefined && from > to)) return null;
  const customerId = query.has("customerId") ? query.get("customerId")!.trim() : undefined;
  if (customerId !== undefined && (!customerId || customerId.length > 100)) return null;
  return { page, from, toExclusive: to === undefined ? undefined : to + 86400000, customerId };
}

function scope(user: PublicUser): HistoryScope {
  return user.role === "ADMIN" ? { role: "ADMIN" } : { role: "CUSTOMER", customerId: user.id };
}

export function createOrderHistoryService(reader: OrderHistoryReader) {
  return {
    async list(user: PublicUser, query: URLSearchParams) {
      const filters = parseHistoryFilters(query, user.role === "ADMIN");
      return filters ? reader.list(scope(user), filters) : null;
    },
    async detail(user: PublicUser, id: string) {
      return id.length > 0 && id.length <= 100 ? reader.detail(scope(user), id) : null;
    },
    async customers(user: PublicUser) { return user.role === "ADMIN" ? reader.customers() : []; },
  };
}
