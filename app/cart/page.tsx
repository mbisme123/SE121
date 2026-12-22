"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  loadPending,
  paymentRecoveryKey,
  readLatestPaymentRecoveryRef,
  savePendingPaymentSnapshot,
  settleBrowserPaymentCart,
} from "../../lib/cart-recovery";
import { Icon } from "../../components/Icon";
import { SiteHeader } from "../../components/SiteHeader";
import { useCart } from "../../components/use-cart";
import { CheckoutForm } from "../../components/CheckoutForm";
import { VnpayReturnStatusView } from "../../components/VnpayReturnStatus";
import type { OrderReceipt } from "../../lib/orders";
import { changeQuantity, money, productImage, productStock, sameItem } from "../../lib/catalog";

export default function CartPage() {
  const { cart, setCart, products, pricingFresh, loading, error, retry, invalidatePricing, userId } = useCart();
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [checkoutDone, setCheckoutDone] = useState<OrderReceipt | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [onlineRef, setOnlineRef] = useState<string | null>(null);
  useEffect(() => {
    setCheckoutDone(null);
    let recovery = false;
    if (userId) {
      try { recovery = loadPending(window.sessionStorage, userId).status !== "none"; }
      catch { recovery = true; }
      try {
        setOnlineRef(readLatestPaymentRecoveryRef(window.localStorage, window.sessionStorage, userId));
      } catch { setOnlineRef(null); }
    } else {
      setOnlineRef(null);
    }
    setCheckoutVisible(recovery);
  }, [userId]);
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = cart.reduce(
    (sum, item) =>
      sum +
      products.find((product) => product.id === item.productId)!.price *
        item.quantity,
    0,
  );
  const shipping = subtotal === 0 || subtotal >= 699000 ? 0 : 30000;

  return (
    <>
      <SiteHeader cartCount={count} />
      <main className="cart-page">
        <div className="page-heading">
          <h1>
            Giỏ hàng <span>({count})</span>
          </h1>
        </div>

        {onlineRef && <section className="checkout payment-card cart-recovery-card" aria-label="Trạng thái chuyển khoản">
          <VnpayReturnStatusView
            txnRef={onlineRef}
            autoRedirect={false}
            cartAccess={{setCart,products,loading,error,pricingFresh,userId}}
          />
          <button type="button" className="text-button cart-recovery-close" onClick={() => { if (userId) window.sessionStorage.removeItem(paymentRecoveryKey(userId)); setOnlineRef(null); }}>Đóng trạng thái</button>
        </section>}

        {error && <div role="alert"><p className="form-error">{error}</p><button className="text-button" onClick={retry}>Thử lại</button></div>}
        {loading && <p role="status">Đang cập nhật giỏ hàng từ kho…</p>}
        {!loading && !error && cart.length === 0 && !checkoutVisible ? (
          <div className="empty-state cart-empty">
            <Icon name="bag" size={45} />
            <h2>Giỏ hàng đang chờ bạn</h2>
            <p>Thêm một chút chất riêng vào tủ đồ nhé.</p>
            <Link className="primary-button" href="/#collection">
              Tiếp tục khám phá <Icon name="arrow" />
            </Link>
          </div>
        ) : cart.length > 0 && (
          <div className="cart-layout">
            <section aria-label="Sản phẩm trong giỏ">
              <p className="shipping-hint">
                {subtotal >= 699000
                  ? "Đơn hàng của bạn được miễn phí giao hàng!"
                  : `Thêm ${money(699000 - subtotal)} để được miễn phí giao hàng.`}
              </p>
              <div className="cart-items">
                {cart.map((item) => {
                  const product = products.find(
                    (entry) => entry.id === item.productId,
                  )!;
                  return (
                    <article
                      className="cart-item"
                      key={`${item.productId}-${item.size}-${item.color}`}
                    >
                      <img src={productImage(product, item.color)} alt={`${product.name} — ${item.color}`} />
                      <div>
                        <h2>{product.name}</h2>
                        <p>
                          {item.color} / Size {item.size}
                        </p>
                        <strong>{money(product.price)} {product.original && <del>{money(product.original)}</del>}</strong>
                        <div className="quantity-control">
                          <button
                            disabled={checkoutBusy}
                            aria-label={`Giảm số lượng ${product.name} ${item.size} ${item.color}`}
                            onClick={() =>
                              setCart((current) =>
                                changeQuantity(current, item, -1),
                              )
                            }
                          >
                            <Icon name="minus" size={14} />
                          </button>
                          <span aria-label="Số lượng">{item.quantity}</span>
                          <button
                            disabled={checkoutBusy || item.quantity >= 10 || item.quantity >= productStock(product, item.color, item.size) || loading || !!error}
                            aria-label={`Tăng số lượng ${product.name} ${item.size} ${item.color}`}
                            onClick={() =>
                              setCart((current) =>
                                changeQuantity(current, item, 1, productStock(product, item.color, item.size)),
                              )
                            }
                          >
                            <Icon name="plus" size={14} />
                          </button>
                        </div>
                      </div>
                      <button
                        disabled={checkoutBusy}
                        className="icon-button remove-item"
                        aria-label={`Xóa ${product.name} ${item.size} ${item.color}`}
                        onClick={() =>
                          setCart((current) =>
                            current.filter((entry) => !sameItem(entry, item)),
                          )
                        }
                      >
                        <Icon name="close" size={17} />
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>

            <aside className="cart-summary" aria-label="Tổng đơn hàng">
              <h2>Tóm tắt đơn hàng</h2>
              <div>
                <span>Tạm tính</span>
                <span>{money(subtotal)}</span>
              </div>
              <div>
                <span>Phí giao hàng dự kiến</span>
                <span>{shipping === 0 ? "Miễn phí" : money(shipping)}</span>
              </div>
              <div className="total">
                <strong>Tổng cộng</strong>
                <strong>{money(subtotal + shipping)}</strong>
              </div>
              <button
                className="primary-button full-width"
                disabled={checkoutBusy || loading || !!error || !pricingFresh}
                onClick={() => {
                  setCheckoutDone(null);
                  setCheckoutVisible(true);
                }}
              >
                Tiếp tục đặt hàng <Icon name="arrow" />
              </button>
              <p className="demo-note">
                Hỗ trợ thanh toán tiền mặt (COD) hoặc chuyển khoản.
              </p>
            </aside>
          </div>
        )}

        {checkoutVisible && (
          <section
            className="checkout cart-checkout"
            aria-labelledby="checkout-title"
          >
            <button
              disabled={checkoutBusy}
              className="icon-button checkout-close"
              aria-label="Đóng thông tin giao hàng"
              onClick={() => setCheckoutVisible(false)}
            >
              <Icon name="close" />
            </button>
            <h2 id="checkout-title">
              {checkoutDone
                ? checkoutDone.paymentMethod === "VNPAY" ? "Trạng thái chuyển khoản" : "Đặt hàng thành công!"
                : "Thông tin giao hàng"}
            </h2>
            {checkoutDone ? (
              <div className="checkout-success" role="status">
                <Icon name="check" size={42} />
                <p>
                  Mã đơn: {checkoutDone.id}
                </p>
                {checkoutDone.paymentMethod !== "VNPAY" ? <p>Bạn sẽ thanh toán <strong>{money(checkoutDone.total)}</strong> bằng tiền mặt khi nhận hàng.</p> : <p>Vui lòng kiểm tra trạng thái thanh toán trong lịch sử mua hàng.</p>}
                <Link className="primary-button" href="/#collection">
                  Tiếp tục khám phá <Icon name="arrow" />
                </Link>
              </div>
            ) : (
              <CheckoutForm key={userId ?? "guest"} userId={userId} cart={cart} products={products} total={subtotal + shipping} disabled={loading || !!error || !pricingFresh} onBusyChange={setCheckoutBusy} onStockConflict={retry} onPriceChanged={invalidatePricing} onPayment={async (order, payment, items) => {
                if (!userId) throw new Error("Missing customer");
                const snapshotItems = items.map(({ productId, color, size, quantity }) => ({ productId, color, size, quantity }));
                if (payment) {
                  savePendingPaymentSnapshot(
                    window.localStorage,
                    userId,
                    { txnRef: payment.txnRef, orderId: order.id, items: snapshotItems, expiresAt: payment.expiresAt, createdAt: Date.now() },
                    window.sessionStorage,
                  );
                  setOnlineRef(payment.txnRef);
                } else {
                  if (order.paymentStatus === "PAID") {
                    const replayRef = order.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 100);
                    if (replayRef) {
                      savePendingPaymentSnapshot(window.localStorage, userId, {
                        txnRef: replayRef,
                        orderId: order.id,
                        items: snapshotItems,
                        expiresAt: Date.now(),
                        createdAt: Date.now(),
                      });
                      await settleBrowserPaymentCart(userId, replayRef, "PAID", order.id);
                    }
                  }
                  setCheckoutDone(order);
                }
              }} onSuccess={(order) => {
                setCheckoutDone(order);
                setCart([]);
                retry();
              }} />
            )}
          </section>
        )}
      </main>
    </>
  );
}
