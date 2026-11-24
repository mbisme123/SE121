"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { money, type CartItem, type Product } from "../lib/catalog";
import { parseOrderInput, type OrderInput, type OrderReceipt } from "../lib/orders";
import { clearPending, loadPending, recoverPriceChange, savePending, type PendingState } from "../lib/cart-recovery";
import type { PaymentRedirect } from "../lib/payment";
import { createBrowserUuid } from "../lib/browser-id";

type Props = {
  cart: CartItem[]; total: number; disabled: boolean; userId: string | null | undefined;
  products: Product[];
  onBusyChange(busy: boolean): void;
  onSuccess(order: OrderReceipt): void;
  onPayment(order: OrderReceipt, payment: PaymentRedirect | undefined): void;
  onStockConflict(): void;
  onPriceChanged(): void;
};
const recoveryMessage = "Đơn trước chưa có kết quả xác nhận. Thử lại để kiểm tra bằng đúng mã đã gửi, tránh đặt trùng.";

export function CheckoutForm({ cart, total, disabled, userId, products, onBusyChange, onSuccess, onPayment, onStockConflict, onPriceChanged }: Props) {
  const [submitting, setSubmitting] = useState(false);
  const [pending, setPending] = useState<PendingState>({ status: "none" });
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  const [vnpayAvailable, setVnpayAvailable] = useState(false);
  const [vnpayDemo, setVnpayDemo] = useState(false);
  const [method, setMethod] = useState<"CASH" | "VNPAY">("CASH");
  const attempt = useRef<OrderInput | null>(null);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const uncertain = pending.status === "pending";
  const blocked = pending.status === "blocked";

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/payments/vnpay/availability", {signal:controller.signal,cache:"no-store"})
      .then(response => response.ok ? response.json() : {available:false})
      .then(body => { if (!controller.signal.aborted) { setVnpayAvailable(body.available === true); setVnpayDemo(body.demo === true); } })
      .catch(() => { if (!controller.signal.aborted) setVnpayAvailable(false); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    generation.current += 1;
    inFlight.current = false;
    setSubmitting(false);
    setMessage("");
    setNeedsLogin(false);
    let recovered: PendingState = { status: "none" };
    if (userId) {
      try { recovered = loadPending(window.sessionStorage, userId); }
      catch { recovered = { status: "blocked" }; }
    }
    attempt.current = recovered.status === "pending" ? recovered.input : null;
    setPending(recovered);
    setReady(true);
    return () => { generation.current += 1; };
  }, [userId]);
  useEffect(() => {
    onBusyChange(submitting || pending.status !== "none");
    return () => onBusyChange(false);
  }, [submitting, pending.status, onBusyChange]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !ready || blocked || (!uncertain && (disabled || !cart.length))) return;
    const form = new FormData(event.currentTarget);
    const submittedGeneration = generation.current;
    const isCurrent = () => generation.current === submittedGeneration;
    inFlight.current = true;
    setSubmitting(true);
    setMessage("");
    setNeedsLogin(false);
    let sent = false;
    try {
      const sessionResponse = await fetch("/api/auth/session", { cache: "no-store" });
      if (!sessionResponse.ok) throw new Error("Không thể kiểm tra tài khoản. Vui lòng thử lại.");
      const session = await sessionResponse.json();
      if (!isCurrent()) return;
      const currentUser = session.data?.user;
      if (!userId || currentUser?.id !== userId || currentUser.role !== "CUSTOMER") {
        setNeedsLogin(true);
        setMessage("Vui lòng đăng nhập đúng tài khoản đã mở giỏ hàng rồi quay lại trang này.");
        return;
      }
      // Read again immediately before sending so a mounted form cannot replace an older pending request.
      const saved = loadPending(window.sessionStorage, userId);
      if (saved.status === "blocked") {
        setPending(saved);
        return;
      }
      const freshAttempt = saved.status === "none" && attempt.current === null;
      const input = saved.status === "pending" ? saved.input : attempt.current ?? parseOrderInput({
        idempotencyKey: createBrowserUuid(crypto), paymentMethod: method,
        fullName: String(form.get("name") || ""), phone: String(form.get("phone") || ""), address: String(form.get("address") || ""),
        items: cart.map(item => ({ ...item, productId: String(item.productId), expectedUnitPrice: products.find(product => product.id === item.productId)!.price })),
      });
      if (!input) { setMessage("Vui lòng kiểm tra thông tin giao hàng."); return; }
      // A durable write is required before fetch: otherwise a lost response cannot be retried after reload.
      savePending(window.sessionStorage, userId, input);
      attempt.current = input;
      setPending({ status: "pending", input });
      sent = true;
      const response = await fetch("/api/orders", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Checkout-Customer-Id": userId }, body: JSON.stringify(input),
      });
      const body = await response.json();
      if (!isCurrent()) return;
      if (response.status === 503 && body.error?.code === "PAYMENT_UNAVAILABLE" && freshAttempt) {
        clearPending(window.sessionStorage, userId);
        attempt.current = null;
        setPending({status:"none"});
        setMethod("CASH");
        setVnpayAvailable(false);
        setMessage("Thanh toán VNPay hiện chưa khả dụng. Bạn có thể chọn COD.");
        return;
      }
      if (response.status >= 500) throw new Error(recoveryMessage);
      if ([401, 403].includes(response.status) || body.error?.code === "CHECKOUT_ACCOUNT_CHANGED") {
        setNeedsLogin(true);
        setMessage("Phiên đăng nhập đã thay đổi. Đăng nhập lại đúng tài khoản để xác nhận đơn cũ.");
        return;
      }
      if (body.error?.code === "IDEMPOTENCY_CONFLICT") {
        setPending({ status: "blocked" });
        setMessage("Mã đơn đã có dữ liệu khác. Cần xác minh đơn trong lịch sử mua hàng hoặc với cửa hàng trước khi đặt tiếp.");
        return;
      }
      if (body.error?.code === "PRICE_CHANGED") {
        attempt.current = null;
        setPending(recoverPriceChange(window.sessionStorage, userId));
        setMessage("Giá sản phẩm đã thay đổi. Giá mới đang được cập nhật; vui lòng kiểm tra và xác nhận lại.");
        onPriceChanged();
        return;
      }
      if (response.ok && !body.data?.order?.id) throw new Error(recoveryMessage);
      if (response.ok && ((input.paymentMethod === "VNPAY" && body.data.order.paymentMethod !== "VNPAY") || (input.paymentMethod === "CASH" && body.data.order.paymentMethod === "VNPAY"))) throw new Error(recoveryMessage);
      if (response.ok && body.data.order.paymentMethod === "VNPAY") {
        const payment = body.data.payment as PaymentRedirect | undefined;
        if (body.data.order.paymentStatus === "PENDING" && !payment) throw new Error(recoveryMessage);
        if (payment) {
          if (payment.provider !== "VNPAY" || !/^[A-Za-z0-9]{1,100}$/.test(payment.txnRef)) throw new Error(recoveryMessage);
          const target = new URL(payment.paymentUrl);
          if (target.origin !== "https://sandbox.vnpayment.vn" || target.pathname !== "/paymentv2/vpcpay.html" || target.username || target.password) throw new Error(recoveryMessage);
        }
        onPayment(body.data.order, payment);
        clearPending(window.sessionStorage, userId);
        attempt.current = null;
        setPending({status:"none"});
        if (payment) window.location.assign(vnpayDemo ? `/payment/vnpay/demo?txnRef=${encodeURIComponent(payment.txnRef)}` : payment.paymentUrl);
        return;
      }
      clearPending(window.sessionStorage, userId);
      attempt.current = null;
      setPending({ status: "none" });
      if (!response.ok) {
        setMessage(body.error?.message || "Không thể đặt hàng.");
        if (body.error?.code === "OUT_OF_STOCK") onStockConflict();
        return;
      }
      onSuccess(body.data.order);
    } catch {
      if (isCurrent()) setMessage(sent ? recoveryMessage : "Chưa thể xác nhận tài khoản hoặc lưu thông tin đơn. Hãy kiểm tra kết nối, cho phép lưu trữ phiên rồi thử lại.");
    } finally {
      if (isCurrent()) {
        inFlight.current = false;
        setSubmitting(false);
      }
    }
  }

  return (
    <form onSubmit={submit} aria-busy={submitting}>
      {uncertain && <p role="status">{recoveryMessage}</p>}
      {blocked && <p className="form-error" role="alert">Không thể xác minh thông tin đơn đang chờ xác nhận. Kiểm tra <Link href="/account/orders">lịch sử mua hàng</Link> hoặc liên hệ cửa hàng để xác minh trước khi đặt tiếp. Không xóa dữ liệu phiên để đặt lại.</p>}
      <fieldset className="checkout-fields" disabled={submitting || uncertain || blocked || disabled || !ready}>
        <legend className="sr-only">Thông tin giao hàng và thanh toán</legend>
        <label>Họ và tên<input name="name" autoComplete="name" placeholder="Nguyễn Minh An" required minLength={2} maxLength={100} /></label>
        <label>Số điện thoại<input name="phone" type="tel" autoComplete="tel" placeholder="0901234567" pattern={"[0-9+ \\(\\)\\-]{9,25}"} required maxLength={25} /></label>
        <label>Địa chỉ giao hàng<input name="address" autoComplete="street-address" placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố" required minLength={5} maxLength={250} /></label>
        <fieldset><legend>Phương thức thanh toán</legend>
          <label className="cash-payment"><input type="radio" name="paymentMethod" value="CASH" checked={method === "CASH"} onChange={()=>setMethod("CASH")} /><span><strong>Thanh toán bằng tiền mặt</strong><small>Trả tiền khi nhận hàng (COD).</small></span></label>
          <label className="cash-payment"><input type="radio" name="paymentMethod" value="VNPAY" checked={method === "VNPAY"} disabled={!vnpayAvailable} onChange={()=>setMethod("VNPAY")} /><span><strong>{vnpayDemo ? 'VNPay giả lập' : 'VNPay Sandbox'}</strong><small>{vnpayDemo ? 'Chỉ trình diễn, không chuyển tiền thật.' : 'Bạn sẽ được chuyển tới môi trường thử nghiệm VNPay.'}</small></span></label>
          {!vnpayAvailable && <p>Thanh toán VNPay hiện chưa khả dụng.</p>}
        </fieldset>
      </fieldset>
      {message && <div className="form-error" role="alert">{message} {needsLogin && <Link href="/account">Đăng nhập</Link>}</div>}
      {!uncertain && !blocked && <div className="checkout-total"><span>Tổng cộng dự kiến</span><strong>{money(total)}</strong></div>}
      <button className="primary-button full-width" type="submit" disabled={!ready || submitting || blocked || (!uncertain && (disabled || !cart.length))}>
        {submitting ? "Đang xác nhận…" : uncertain ? "Thử lại xác nhận đơn" : method === "VNPAY" ? "Thanh toán qua VNPay" : "Xác nhận đặt hàng"} <Icon name="arrow" />
      </button>
    </form>
  );
}
