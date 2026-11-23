import type { OrderReceipt } from "./orders.ts";
import type { OrderStatus } from "./order-lifecycle.ts";

export type PaymentMethod = "CASH" | "VNPAY";
export type PaymentStatus = "PENDING" | "PAID" | "EXPIRED" | "REVIEW_REQUIRED";
export type PaymentAttemptStatus = PaymentStatus;
export type PaymentRedirect = { provider: "VNPAY"; txnRef: string; paymentUrl: string; expiresAt: number };
export type OrderPlacement = { order: OrderReceipt; replayed: boolean; payment?: PaymentRedirect };
export type PaymentStatusView = { txnRef: string; orderId: string; paymentMethod: PaymentMethod; paymentStatus: PaymentStatus; orderStatus: OrderStatus; expiresAt: number; paidAt: number | null };
