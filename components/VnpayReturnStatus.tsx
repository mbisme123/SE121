"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PaymentStatusView } from "../lib/payment";
import type { OrderHistoryDetail } from "../lib/order-history";
import { rebuildCartFromOrder, settleBrowserPaymentCart } from "../lib/cart-recovery";
import { useCart } from "./use-cart";

type CartAccess = Pick<ReturnType<typeof useCart>, "setCart" | "products" | "loading" | "error" | "pricingFresh" | "userId">;
const REDIRECT_DELAY_MS = 5_000;

export function VnpayReturnStatus(props: { txnRef: string; autoRedirect?: boolean }) {
  const cart = useCart();
  return <VnpayReturnStatusView {...props} autoRedirect={props.autoRedirect ?? true} cartAccess={cart} />;
}

export function VnpayReturnStatusView({
  txnRef,
  autoRedirect = false,
  cartAccess,
}: {
  txnRef: string;
  autoRedirect?: boolean;
  cartAccess: CartAccess;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<PaymentStatusView | null>(null);
  const [problem, setProblem] = useState(false);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState("");
  const [addedBack, setAddedBack] = useState(false);
  const [redirectSeconds, setRedirectSeconds] = useState(5);
  const adding = useRef(false);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { setCart, products, loading, error, pricingFresh, userId } = cartAccess;

  useEffect(() => {
    const abort = new AbortController();
    let timer = 0;
    const deadline = Date.now() + 60000;
    setProblem(false);
    async function check() {
      try {
        const response = await fetch(`/api/payments/vnpay/status?txnRef=${encodeURIComponent(txnRef)}`, {
          cache: "no-store",
          signal: abort.signal,
        });
        if (!response.ok) throw new Error("unavailable");
        const body = await response.json();
        if (abort.signal.aborted) return;
        setStatus(body.data);
        if (body.data.paymentStatus === "PENDING" && Date.now() < deadline) {
          timer = window.setTimeout(check, 3000);
        }
      } catch {
        if (!abort.signal.aborted) {
          setStatus(null);
          setProblem(true);
        }
      }
    }
    void check();
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [txnRef, reload]);

  useEffect(() => {
    if (!userId || !status) return;
    if (status.paymentStatus !== "PAID" && status.paymentStatus !== "EXPIRED") return;
    let active = true;
    const outcome = status.paymentStatus === "PAID" ? "PAID" : "FAILED";
    void settleBrowserPaymentCart(userId, status.txnRef, outcome, status.orderId).catch(() => {
      if (active) setMessage("Kết quả đã được ghi nhận. Hãy tải lại nếu giỏ hàng chưa cập nhật.");
    });
    return () => { active = false; };
  }, [userId, status?.txnRef, status?.orderId, status?.paymentStatus]);

  const finalResultKey =
    autoRedirect && status && (status.paymentStatus === "PAID" || (status.paymentStatus === "EXPIRED" && status.failureReason))
      ? `${status.txnRef}:${status.paymentStatus}`
      : null;

  useEffect(() => {
    if (!finalResultKey) return;
    const startedAt = Date.now();
    setRedirectSeconds(5);
    const countdown = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      setRedirectSeconds(Math.max(0, Math.ceil((REDIRECT_DELAY_MS - elapsed) / 1000)));
    }, 250);
    const timer = window.setTimeout(() => {
      router.replace("/");
    }, REDIRECT_DELAY_MS);
    return () => {
      window.clearInterval(countdown);
      window.clearTimeout(timer);
    };
  }, [finalResultKey, router]);

  useEffect(() => {
    heading.current?.focus();
  }, [status?.paymentStatus, problem]);

  const canAddBack = status?.paymentStatus === "EXPIRED" && !status.failureReason;

  async function addBack() {
    if (adding.current || addedBack || !status || !canAddBack || loading || error || !pricingFresh) return;
    adding.current = true;
    setBusy(true);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(status.orderId)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      const body = await response.json();
      const order: OrderHistoryDetail = body.data.order;
      if (order.paymentStatus !== "EXPIRED" || order.orderStatus !== "CANCELLED") throw new Error("unavailable");
      setCart(current => {
        const result = rebuildCartFromOrder(current, order.items, products);
        setMessage(
          `Đã thêm ${result.added} sản phẩm vào giỏ.${result.skipped ? ` Không thể thêm ${result.skipped} sản phẩm.` : ""}${result.changedPrice ? " Giá hiện tại đã thay đổi." : ""}`,
        );
        return result.cart;
      });
      setAddedBack(true);
    } catch {
      setMessage("Chưa thể thêm lại sản phẩm. Vui lòng thử lại.");
    } finally {
      adding.current = false;
      setBusy(false);
    }
  }

  const title = problem
    ? "Không thể xác minh giao dịch"
    : !status
      ? "Đang kiểm tra giao dịch"
      : status.paymentStatus === "PAID"
        ? "Thanh toán thành công"
        : status.paymentStatus === "EXPIRED"
          ? "Thanh toán thất bại"
          : status.paymentStatus === "REVIEW_REQUIRED"
            ? "Giao dịch cần được kiểm tra"
            : "Đang chờ xác nhận thanh toán";

  const expiredByTimeout = status?.paymentStatus === "EXPIRED" && status.failureReason !== "cancelled";
  const badgeTone = problem
    ? "failed"
    : !status
      ? "pending"
      : status.paymentStatus === "PAID"
        ? "paid"
        : status.paymentStatus === "EXPIRED"
          ? "failed"
          : status.paymentStatus === "REVIEW_REQUIRED"
            ? "warning"
            : "pending";
  const badgeText = problem
    ? "Không thể xác minh"
    : !status
      ? "Đang kiểm tra"
      : status.paymentStatus === "PAID"
        ? "Chuyển khoản · Đã thanh toán"
        : status.paymentStatus === "EXPIRED"
          ? expiredByTimeout
            ? "Chuyển khoản · Hết hạn"
            : "Chuyển khoản · Đã hủy"
          : status.paymentStatus === "REVIEW_REQUIRED"
            ? "Chuyển khoản · Cần kiểm tra"
            : "Chuyển khoản · Chờ thanh toán";

  return (
    <div className="payment-return-body">
      <span className="status-badge" data-payment-tone={badgeTone}>{badgeText}</span>
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      {!status && !problem && <p role="status" className="payment-loading">Đang tải trạng thái…</p>}
      {status?.paymentStatus === "PENDING" && <p role="status" className="payment-summary-copy">Đơn hàng vẫn đang chờ xác nhận thanh toán.</p>}
      {status?.paymentStatus === "REVIEW_REQUIRED" && <p className="payment-summary-copy">Vui lòng liên hệ cửa hàng để kiểm tra giao dịch.</p>}
      {status?.paymentStatus === "EXPIRED" && (
        <p className="payment-summary-copy">
          {expiredByTimeout
            ? "Đã hết thời gian thanh toán. Giao dịch đã kết thúc và tồn kho đã được hoàn lại."
            : "Giao dịch đã bị hủy và tồn kho đã được hoàn lại."}
        </p>
      )}
      {status && <p className="history-detail-id">Mã đơn: {status.orderId}</p>}
      {finalResultKey && <p role="status" className="payment-redirect-notice" data-testid="redirect-notice">Tự động quay về trang chủ sau {redirectSeconds} giây.</p>}
      {(canAddBack || problem || status?.paymentStatus === "PENDING") && (
        <div className="demo-payment-actions">
          {canAddBack && (
            <button type="button" className="primary-button" disabled={busy || addedBack || loading || !!error || !pricingFresh} onClick={addBack}>
              Thêm lại vào giỏ
            </button>
          )}
          {(problem || status?.paymentStatus === "PENDING") && (
            <button type="button" className="secondary-button" onClick={() => setReload(n => n + 1)}>Tải lại</button>
          )}
        </div>
      )}
      {message && <p role="status" className="history-note">{message}</p>}
      <p className="demo-payment-links">
        <Link href="/">Trang chủ</Link>
        <span aria-hidden="true">·</span>
        <Link href="/account/orders">Xem lịch sử mua hàng</Link>
        <span aria-hidden="true">·</span>
        <Link href="/cart">Xem giỏ hàng</Link>
      </p>
    </div>
  );
}
