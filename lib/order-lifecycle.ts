import type { PublicUser } from "./auth.ts";

export const orderStatuses = ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "Chờ xác nhận", CONFIRMED: "Đã xác nhận", SHIPPING: "Đang giao", DELIVERED: "Đã giao", CANCELLED: "Đã hủy",
};
export type OrderUpdate = { orderStatus: OrderStatus } | { paymentStatus: "PAID" };
export class OrderLifecycleConflict extends Error {}
export class OrderLifecycleForbidden extends Error {}

export function parseOrderUpdate(value: unknown): OrderUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 1) return null;
  const raw = value as Record<string, unknown>;
  if (raw.paymentStatus === "PAID") return { paymentStatus: "PAID" };
  return orderStatuses.includes(raw.orderStatus as OrderStatus) ? { orderStatus: raw.orderStatus as OrderStatus } : null;
}

export function createOrderLifecycleService(repository: { change(actor: PublicUser, id: string, update: OrderUpdate): Promise<boolean> }) {
  return {
    async change(actor: PublicUser, id: string, update: OrderUpdate) {
      if (actor.role !== "ADMIN" && (!("orderStatus" in update) || update.orderStatus !== "CANCELLED"))
        throw new OrderLifecycleForbidden("Khách hàng chỉ được hủy đơn của mình khi còn chờ xác nhận.");
      return repository.change(actor, id, update);
    },
  };
}
