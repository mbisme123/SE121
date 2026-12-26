import type { OrderReceipt } from "./orders.ts";
import type { OrderStatus } from "./order-lifecycle.ts";

export const DEMO_PAYMENT_WINDOW_MS = 300_000;
export const DEMO_RESPONSE_CODES = {
  PAID: "DEMO_PAID",
  CANCELLED: "DEMO_CANCELLED",
  EXPIRED: "DEMO_EXPIRED",
} as const;

export type PaymentMethod = "CASH" | "VNPAY";
export type PaymentStatus = "PENDING" | "PAID" | "EXPIRED" | "REVIEW_REQUIRED";
export type PaymentAttemptStatus = PaymentStatus;
export type PaymentRedirect = { provider: "VNPAY"; txnRef: string; paymentUrl: string; expiresAt: number };
export type OrderPlacement = { order: OrderReceipt; replayed: boolean; payment?: PaymentRedirect };
export type CreatePaymentRedirect = (input: { amount: number; now: number }) => PaymentRedirect;
export type OrderPlacementContext = { now: number; createPaymentRedirect?: CreatePaymentRedirect };
export type DemoPaymentOutcome = "success" | "failure";
export type DemoPaymentAction = "confirm" | "cancel" | "expire";
export type DemoPaymentFailureReason = "cancelled" | "expired";
export type DemoPaymentConfirmation = { txnRef: string; outcome: DemoPaymentOutcome; ownerId?: string };
export type DemoPaymentCommand = { txnRef: string; action: DemoPaymentAction; ownerId?: string };

export function demoPaymentPath(txnRef: string) {
  return `/payment/vnpay/demo?${new URLSearchParams({ txnRef })}`;
}

export function failureReasonFromResponseCode(
  paymentStatus: PaymentStatus,
  responseCode: string | null | undefined,
): DemoPaymentFailureReason | null {
  if (paymentStatus !== "EXPIRED") return null;
  if (responseCode === DEMO_RESPONSE_CODES.CANCELLED) return "cancelled";
  return responseCode === DEMO_RESPONSE_CODES.EXPIRED ? "expired" : null;
}

export type PaymentStatusView = {
  txnRef: string;
  orderId: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  expiresAt: number;
  paidAt: number | null;
  serverTime: number;
  failureReason: DemoPaymentFailureReason | null;
};

export type DemoPaymentResolution =
  | { kind: "missing" }
  | { kind: "not_expired"; changed: false; status: PaymentStatusView }
  | { kind: "completed"; changed: boolean; status: PaymentStatusView };
