import type { OrderReceipt } from "./orders.ts";
import type { OrderStatus } from "./order-lifecycle.ts";
import type { VnpayConfig } from "./vnpay.ts";

export type PaymentMethod = "CASH" | "VNPAY";
export type PaymentStatus = "PENDING" | "PAID" | "EXPIRED" | "REVIEW_REQUIRED";
export type PaymentAttemptStatus = PaymentStatus;
export type PaymentReviewResolution = "NO_CHARGE_CONFIRMED" | "SANDBOX_REFUND_RECORDED";
export type StoredPaymentReviewResolution = PaymentReviewResolution | "LEGACY_MANUAL_REVIEW";
export type PaymentReconcileTrigger = "CLI" | "HTTP";
export type PaymentReconcileRunStatus = "RUNNING" | "SUCCEEDED" | "FAILED";
export type PaymentReconcileRun = { id:string; triggerSource:PaymentReconcileTrigger; startedAt:number; finishedAt:number|null; status:PaymentReconcileRunStatus; paid:number; expired:number; review:number; errors:number; failureCode:"RECONCILE_FAILED"|null };
export type PaymentRedirect = { provider: "VNPAY"; txnRef: string; paymentUrl: string; expiresAt: number };
export type OrderPlacement = { order: OrderReceipt; replayed: boolean; payment?: PaymentRedirect };
export type OrderPlacementContext = { now: number; clientIp: string; vnpay: VnpayConfig | null };
export type PaymentStatusView = { txnRef: string; orderId: string; paymentMethod: PaymentMethod; paymentStatus: PaymentStatus; orderStatus: OrderStatus; expiresAt: number; paidAt: number | null };
