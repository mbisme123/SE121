"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "../../components/Icon";
import { SiteHeader } from "../../components/SiteHeader";
import { useCart } from "../../components/use-cart";
import { changeQuantity, money, productImage, sameItem } from "../../lib/catalog";

export default function CartPage() {
  const { cart, setCart, products, loading, error, retry } = useCart();
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [checkoutDone, setCheckoutDone] = useState(false);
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
          <p className="eyebrow">YOUR GOOD PICKS</p>
          <h1>
            Giỏ hàng <span>({count})</span>
          </h1>
        </div>

        {error && <div role="alert"><p className="form-error">{error}</p><button className="text-button" onClick={retry}>Thử lại</button></div>}
        {loading && <p role="status">Đang cập nhật giỏ hàng từ kho…</p>}
        {!loading && !error && cart.length === 0 ? (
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
                  const stockInCart = cart.filter((entry) => entry.productId === product.id).reduce((sum, entry) => sum + entry.quantity, 0);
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
                        <strong>{money(product.price)}</strong>
                        <div className="quantity-control">
                          <button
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
                            disabled={item.quantity >= 10 || stockInCart >= (product.quantity ?? 10) || loading || !!error}
                            aria-label={`Tăng số lượng ${product.name} ${item.size} ${item.color}`}
                            onClick={() =>
                              setCart((current) =>
                                changeQuantity(current, item, 1, Math.max(0, (product.quantity ?? 10) - stockInCart + item.quantity)),
                              )
                            }
                          >
                            <Icon name="plus" size={14} />
                          </button>
                        </div>
                      </div>
                      <button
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
                disabled={loading || !!error}
                onClick={() => {
                  setCheckoutDone(false);
                  setCheckoutVisible(true);
                }}
              >
                Tiếp tục đặt hàng <Icon name="arrow" />
              </button>
              <p className="demo-note">
                Bản demo giao diện, chưa tạo đơn hay thu tiền.
              </p>
            </aside>
          </div>
        )}

        {checkoutVisible && cart.length > 0 && (
          <section
            className="checkout cart-checkout"
            aria-labelledby="checkout-title"
          >
            <button
              className="icon-button checkout-close"
              aria-label="Đóng thông tin giao hàng"
              onClick={() => setCheckoutVisible(false)}
            >
              <Icon name="close" />
            </button>
            <p className="eyebrow">ONE MORE STEP</p>
            <h2 id="checkout-title">
              {checkoutDone
                ? "Bạn đã xem hết luồng mua hàng!"
                : "Thông tin giao hàng"}
            </h2>
            {checkoutDone ? (
              <div className="checkout-success" role="status">
                <Icon name="check" size={42} />
                <p>
                  Đây là bản xem trước. Không có đơn hàng được tạo, thông tin
                  không được gửi đi và bạn chưa thanh toán.
                </p>
                <Link className="primary-button" href="/#collection">
                  Tiếp tục khám phá <Icon name="arrow" />
                </Link>
              </div>
            ) : (
              <>
                <p className="demo-note">
                  Bản xem trước — vui lòng dùng thông tin mẫu.
                </p>
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    setCheckoutDone(true);
                  }}
                >
                  <label>
                    Họ và tên
                    <input
                      name="name"
                      autoComplete="name"
                      placeholder="Nguyễn Minh An"
                      required
                      maxLength={100}
                    />
                  </label>
                  <label>
                    Số điện thoại
                    <input
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      placeholder="0901234567"
                      pattern="[0-9+ ()-]{9,15}"
                      required
                    />
                  </label>
                  <label>
                    Địa chỉ giao hàng
                    <input
                      name="address"
                      autoComplete="street-address"
                      placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
                      required
                      maxLength={250}
                    />
                  </label>
                  <div className="preview-payment">
                    <Icon name="bag" />
                    <div>
                      <strong>Chuyển khoản ngân hàng</strong>
                      <p>
                        Sẽ được tích hợp khi có backend. Chưa có QR thanh toán
                        thật.
                      </p>
                    </div>
                  </div>
                  <div className="checkout-total">
                    <span>Tổng cộng dự kiến</span>
                    <strong>{money(subtotal + shipping)}</strong>
                  </div>
                  <button className="primary-button full-width" type="submit">
                    Hoàn tất bản xem trước <Icon name="arrow" />
                  </button>
                </form>
              </>
            )}
          </section>
        )}
      </main>
    </>
  );
}
