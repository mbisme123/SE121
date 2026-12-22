import type { PublicUser } from "./auth.ts";
import type { PaymentMethod, PaymentStatus } from "./payment.ts";

export const orderStatuses = ["PENDING", "CONFIRMED", "SHIPPING", "DELIVERED", "CANCELLED"] as const;
export type OrderStatus = (typeof orderStatuses)[number];
export type FulfillmentStatus = "CONFIRMED" | "SHIPPING" | "DELIVERED";
export const orderStatusLabels: Record<OrderStatus, string> = {
  PENDING: "Chờ xác nhận", CONFIRMED: "Đã xác nhận", SHIPPING: "Đang vận chuyển", DELIVERED: "Đã giao", CANCELLED: "Đã hủy",
};
export type OrderUpdate = { orderStatus: OrderStatus } | { paymentStatus: "PAID" };
export class OrderLifecycleConflict extends Error {}
export class OrderLifecycleForbidden extends Error {}

type OrderLifecycleState = {
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paidAt: number | null;
};

type OrderLifecycleDecision =
  | { kind: "unchanged" }
  | { kind: "recordPayment"; status: "DELIVERED" }
  | { kind: "changeStatus"; status: OrderStatus; restoreStock: boolean };

const nextOrderStatus: Partial<Record<OrderStatus, FulfillmentStatus>> = {
  PENDING: "CONFIRMED",
  CONFIRMED: "SHIPPING",
  SHIPPING: "DELIVERED",
};

export function nextFulfillmentStatus(status: OrderStatus, paymentMethod: PaymentMethod, paymentStatus: PaymentStatus): FulfillmentStatus | undefined {
  if (paymentMethod === "VNPAY") {
    if (paymentStatus !== "PAID") return undefined;
    if (status === "PENDING") return "SHIPPING";
  }
  return nextOrderStatus[status];
}

function assertOrderUpdateRole(role: PublicUser["role"], update: OrderUpdate) {
  if (role !== "ADMIN" && (!("orderStatus" in update) || update.orderStatus !== "CANCELLED")) {
    throw new OrderLifecycleForbidden("Khách hàng chỉ được hủy đơn của mình khi còn chờ xác nhận.");
  }
}

export function decideOrderLifecycle(state: OrderLifecycleState, role: PublicUser["role"], update: OrderUpdate): OrderLifecycleDecision {
  assertOrderUpdateRole(role, update);
  const { status, paymentMethod, paymentStatus, paidAt } = state;
  if (paymentMethod === "VNPAY" && ("paymentStatus" in update || update.orderStatus === "CANCELLED" || paymentStatus !== "PAID")) {
    throw new OrderLifecycleConflict("Đơn VNPay chưa thể thực hiện thao tác này. Vui lòng liên hệ quản trị viên.");
  }

  if ("paymentStatus" in update) {
    if (status !== "DELIVERED") throw new OrderLifecycleConflict("Chỉ xác nhận thu tiền sau khi đơn đã giao.");
    return paidAt === null ? { kind: "recordPayment", status } : { kind: "unchanged" };
  }

  const target = update.orderStatus;
  if (target === status) return { kind: "unchanged" };
  const canCancel = target === "CANCELLED" && (status === "PENDING" || (role === "ADMIN" && status === "CONFIRMED"));
  if (!canCancel && (role !== "ADMIN" || nextFulfillmentStatus(status, paymentMethod, paymentStatus) !== target)) {
    throw new OrderLifecycleConflict("Trạng thái đơn đã thay đổi hoặc không cho phép thao tác này. Vui lòng tải lại đơn.");
  }
  return { kind: "changeStatus", status: target, restoreStock: canCancel };
}

export function parseOrderUpdate(value: unknown): OrderUpdate | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 1) return null;
  const raw = value as Record<string, unknown>;
  if (raw.paymentStatus === "PAID") return { paymentStatus: "PAID" };
  return orderStatuses.includes(raw.orderStatus as OrderStatus) ? { orderStatus: raw.orderStatus as OrderStatus } : null;
}

export function createOrderLifecycleService(repository: { change(actor: PublicUser, id: string, update: OrderUpdate): Promise<boolean> }) {
  return {
    async change(actor: PublicUser, id: string, update: OrderUpdate) {
      assertOrderUpdateRole(actor.role, update);
      return repository.change(actor, id, update);
    },
  };
}
