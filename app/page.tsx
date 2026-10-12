"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "../components/Icon";
import { SiteHeader } from "../components/SiteHeader";
import { useCart } from "../components/use-cart";
import {
  categories,
  changeQuantity,
  money,
  productImage,
  swatches,
  type Product,
} from "../lib/catalog";

function Modal({
  children,
  onClose,
  label,
}: {
  children: React.ReactNode;
  onClose: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={label}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-inner">
        <button
          className="icon-button modal-close"
          aria-label="Đóng"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
        {children}
      </div>
    </dialog>
  );
}

export default function Storefront() {
  const [category, setCategory] = useState("Tất cả");
  const [gender, setGender] = useState("Tất cả");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = useState("featured");
  const [selected, setSelected] = useState<Product | null>(null);
  const [size, setSize] = useState("M");
  const [color, setColor] = useState("");
  const { cart, setCart, products, loading, error, retry } = useCart();
  const [notice, setNotice] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelected((current) => current ? products.find((product) => product.id === current.id) || null : null);
  }, [products]);

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(""), 3200);
      return () => clearTimeout(timer);
    }
  }, [notice]);

  const visible = products
    .filter(
      (p) =>
        (category === "Tất cả" || p.category === category) &&
        (gender === "Tất cả" || p.gender === "Unisex" || p.gender === gender) &&
        p.name
          .toLocaleLowerCase("vi")
          .includes(query.trim().toLocaleLowerCase("vi")),
    )
    .sort((a, b) =>
      sort === "low"
        ? a.price - b.price
        : sort === "high"
          ? b.price - a.price
          : 0,
    );
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const stockInCart = selected ? cart.filter((item) => item.productId === selected.id).reduce((sum, item) => sum + item.quantity, 0) : 0;
  const outOfStock = selected && stockInCart >= (selected.quantity ?? 10);
  const variantAtLimit =
    selected &&
    cart.some(
      (item) =>
        item.productId === selected.id &&
        item.size === size &&
        item.color === color &&
        item.quantity >= 10,
    );

  function openProduct(product: Product) {
    setSelected(product);
    setSize(product.sizes.includes("M") ? "M" : product.sizes[0]);
    setColor(product.colors[0]);
  }
  function navigateCollection(nextGender: string) {
    setGender(nextGender);
    setCategory("Tất cả");
    setQuery("");
  }
  function resetFilters() {
    navigateCollection("Tất cả");
  }

  return (
    <>
      <a className="skip-link" href="#collection">
        Đến danh sách sản phẩm
      </a>
      <SiteHeader
        cartCount={count}
        activeGender={gender}
        onGenderChange={navigateCollection}
        onSearch={() => setSearchOpen(!searchOpen)}
        searchExpanded={searchOpen}
      />
      {searchOpen && (
        <form
          className="search-bar"
          onSubmit={(e) => {
            e.preventDefault();
            document
              .getElementById("collection")
              ?.scrollIntoView({ behavior: "smooth" });
          }}
        >
          <Icon name="search" />
          <input
            ref={searchRef}
            type="search"
            aria-label="Tìm sản phẩm"
            placeholder="Bạn đang tìm món đồ nào?"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button className="text-button" type="submit">
            Tìm kiếm <span aria-hidden="true">↗</span>
          </button>
        </form>
      )}

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">
              <span className="dot" /> THE EVERYDAY COLLECTION / 2026
            </p>
            <h1 id="hero-title">
              Ít cầu kỳ.
              <br />
              Nhiều chất riêng.
            </h1>
            <p className="hero-description">
              Những món đồ bạn muốn mặc mỗi ngày.
              <br />
              Tối giản trong thiết kế, thoải mái theo cách của bạn.
            </p>
            <a
              className="primary-button"
              href="#collection"
              onClick={resetFilters}
            >
              Khám phá bộ sưu tập <Icon name="arrow" />
            </a>
            <div className="hero-note">
              <span className="small-star" aria-hidden="true">
                ✳
              </span>
              <span>
                Made for real life.
                <br />
                <strong>Styled by you.</strong>
              </span>
            </div>
          </div>
          <div className="hero-image">
            <img
              src="https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=1400&q=90"
              alt="Phong cách thời trang thoải mái cho những ngày dạo phố"
              fetchPriority="high"
            />
            <span className="image-caption">YOUR EVERYDAY, REDEFINED.</span>
            <div className="collection-stamp">
              NEW
              <br />
              SEASON<span>01 / 26</span>
            </div>
          </div>
        </section>

        <div className="brand-strip" aria-label="Cam kết FORME">
          <span>THOẢI MÁI MỖI NGÀY</span>
          <span aria-hidden="true">✳</span>
          <span>CHẤT LIỆU ĐƯỢC CHỌN LỌC</span>
          <span aria-hidden="true">✳</span>
          <span>PHONG CÁCH LÀ CHÍNH BẠN</span>
          <span aria-hidden="true">✳</span>
          <span>LESS, BUT BETTER.</span>
        </div>

        <section
          id="collection"
          className="collection"
          aria-labelledby="collection-title"
        >
          <div className="section-heading">
            <div>
              <p className="eyebrow">THE GOOD STUFF</p>
              <h2 id="collection-title">
                {gender !== "Tất cả"
                  ? `Dành cho ${gender.toLowerCase()}.`
                  : "Tủ đồ của mỗi ngày."}
              </h2>
            </div>
            <p>Dễ mặc. Dễ phối. Dễ là chính mình.</p>
          </div>
          <div className="collection-toolbar">
            <div className="categories" aria-label="Lọc loại sản phẩm">
              {categories.map((item) => (
                <button
                  key={item}
                  className={
                    category === item ? "category selected" : "category"
                  }
                  aria-pressed={category === item}
                  onClick={() => setCategory(item)}
                >
                  {item}
                </button>
              ))}
            </div>
            <label className="sort-label">
              <span className="sr-only">Sắp xếp sản phẩm</span>
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="featured">Đề xuất cho bạn</option>
                <option value="low">Giá: thấp đến cao</option>
                <option value="high">Giá: cao đến thấp</option>
              </select>
            </label>
          </div>
          <div className="results-line">
            <span aria-live="polite">
              {visible.length} sản phẩm{query && ` cho “${query}”`}
            </span>
            {(gender !== "Tất cả" || query) && (
              <button className="text-button" onClick={resetFilters}>
                Xóa bộ lọc <Icon name="close" size={14} />
              </button>
            )}
          </div>
          {loading && <p role="status">Đang tải sản phẩm từ kho…</p>}
          {error && <div role="alert"><p className="form-error">{error}</p><button className="text-button" onClick={retry}>Thử lại</button></div>}
          <div className="product-grid" aria-busy={loading}>
            {visible.map((product) => (
              <article className="product-card" key={product.id}>
                <div className="product-image">
                  <button
                    className="product-photo-button"
                    onClick={() => openProduct(product)}
                    aria-label={`Xem ${product.name}`}
                  >
                    <img
                      src={product.image}
                      alt={product.name}
                      loading="lazy"
                    />
                  </button>
                  {product.tag && (
                    <span
                      className={`product-tag ${product.tag === "MỚI" ? "new-tag" : ""}`}
                    >
                      {product.tag}
                    </span>
                  )}
                  <button
                    className="quick-add"
                    onClick={() => openProduct(product)}
                  >
                    Chọn kích cỡ <Icon name="plus" size={16} />
                  </button>
                </div>
                <div className="product-meta">
                  <span>
                    {product.category} / {product.gender}
                  </span>
                  <div
                    className="swatches"
                    aria-label={`Màu có sẵn: ${product.colors.join(", ")}`}
                  >
                    {product.colors.map((entry) => (
                      <span
                        key={entry}
                        style={{ background: product.colorHexes?.[entry] || swatches[entry] }}
                      />
                    ))}
                  </div>
                </div>
                <h3>
                  <button onClick={() => openProduct(product)}>
                    {product.name}
                  </button>
                </h3>
                <p className="price">
                  {money(product.price)}
                  {product.original && <del>{money(product.original)}</del>}
                </p>
                {product.quantity === 0 && <p className="inventory-out">Hết hàng</p>}
              </article>
            ))}
          </div>
          {!loading && !error && visible.length === 0 && (
            <div className="empty-state">
              <Icon name="search" size={36} />
              <h3>Chưa tìm thấy món đồ phù hợp</h3>
              <p>Thử tên khác hoặc bỏ bớt bộ lọc nhé.</p>
              <button className="primary-button" onClick={resetFilters}>
                Khám phá tất cả <Icon name="arrow" />
              </button>
            </div>
          )}
        </section>

        <section id="story" className="story">
          <div className="story-visual">
            <img
              src="https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=1000&q=85"
              alt="Những trang phục cơ bản được chọn lọc trong tủ đồ"
              loading="lazy"
            />
            <span>
              FEWER PIECES.
              <br />
              MORE POSSIBILITIES.
            </span>
          </div>
          <div className="story-copy">
            <p className="eyebrow">THE FORME PHILOSOPHY</p>
            <h2>
              Không cần nhiều.
              <br />
              Chỉ cần <em>đúng bạn.</em>
            </h2>
            <p>
              Chúng tôi tin một tủ đồ tốt bắt đầu từ những món đồ đơn giản. Phom
              dáng thoải mái, màu sắc dễ phối và những chi tiết vừa đủ — để bạn
              dành thời gian cho điều mình yêu.
            </p>
            <a
              className="underlined-link"
              href="#collection"
              onClick={resetFilters}
            >
              Tìm món đồ của bạn <Icon name="arrow" />
            </a>
          </div>
        </section>

        <section className="benefits" aria-label="Thông tin mua sắm">
          <div>
            <span className="benefit-number">01</span>
            <h3>Chọn ít, mặc nhiều</h3>
            <p>Những thiết kế cơ bản, dễ phối mỗi ngày.</p>
          </div>
          <div>
            <span className="benefit-number">02</span>
            <h3>Thoải mái là ưu tiên</h3>
            <p>Phom dáng tự nhiên, chuyển động tự do.</p>
          </div>
          <div>
            <span className="benefit-number">03</span>
            <h3>Giao hàng miễn phí</h3>
            <p>Áp dụng cho đơn hàng từ 699.000đ.</p>
          </div>
        </section>
      </main>
      <footer>
        <div className="footer-top">
          <a href="#" className="wordmark">
            forme<span>®</span>
          </a>
          <p>Everyday, your way.</p>
          <a
            href="#collection"
            className="underlined-link"
            onClick={resetFilters}
          >
            Khám phá bộ sưu tập <Icon name="arrow" />
          </a>
        </div>
        <div className="footer-bottom">
          <span>© 2026 FORME. Một chút tối giản, rất nhiều bạn.</span>
          <span>Giao diện demo · Chưa hỗ trợ mua hàng thật</span>
          <a href="#">Về đầu trang ↑</a>
        </div>
      </footer>

      {selected && (
        <Modal
          label={`Chi tiết ${selected.name}`}
          onClose={() => setSelected(null)}
        >
          <div className="product-detail">
            <img
              className="detail-photo"
              src={productImage(selected, color)}
              alt={`${selected.name} — ${color}`}
            />
            <div className="detail-copy">
              <p className="eyebrow">
                {selected.category} / {selected.gender}
              </p>
              <h2>{selected.name}</h2>
              <p className="detail-price">
                {money(selected.price)}
                {selected.original && <del>{money(selected.original)}</del>}
              </p>
              <p className="detail-description">
                <strong>Vải may:</strong> {selected.fabric}
                <br /><strong>Lưu ý sử dụng:</strong> {selected.care}
                <br />{selected.quantity === 0 ? "Hết hàng" : `Còn ${selected.quantity} sản phẩm trong kho`}
              </p>
              <fieldset>
                <legend>
                  Màu sắc: <strong>{color}</strong>
                </legend>
                <div className="color-options">
                  {selected.colors.map((entry) => (
                    <button
                      key={entry}
                      aria-label={`Màu ${entry}`}
                      aria-pressed={color === entry}
                      className={
                        color === entry ? "color-option chosen" : "color-option"
                      }
                      onClick={() => setColor(entry)}
                    >
                      <span style={{ background: selected.colorHexes?.[entry] || swatches[entry] }} />
                      {entry}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>
                  Kích cỡ: <strong>{size}</strong>
                </legend>
                <div className="size-options">
                  {selected.sizes.map((entry) => (
                    <button
                      key={entry}
                      className={size === entry ? "chosen" : ""}
                      aria-pressed={size === entry}
                      onClick={() => setSize(entry)}
                    >
                      {entry}
                    </button>
                  ))}
                </div>
              </fieldset>
              <p className="size-help">
                S: 45–55kg · M: 55–65kg · L: 65–75kg · XL: 75–85kg
                <br />
                Thông tin kích cỡ tham khảo cho dữ liệu mẫu.
              </p>
              <button
                className="primary-button full-width"
                disabled={!!variantAtLimit || !!outOfStock || loading || !!error || !selected.colors.includes(color)}
                onClick={() => {
                  setCart((current) =>
                    changeQuantity(
                      current,
                      { productId: selected.id, size, color, quantity: 1 },
                      1,
                      Math.max(0, (selected.quantity ?? 10) - stockInCart + (cart.find((item) => item.productId === selected.id && item.size === size && item.color === color)?.quantity || 0)),
                    ),
                  );
                  setNotice(`Đã thêm ${selected.name} vào giỏ hàng`);
                  setSelected(null);
                }}
              >
                {selected.quantity === 0 ? "Hết hàng" : outOfStock ? "Đã đạt số lượng trong kho" : variantAtLimit ? "Đã đạt tối đa 10 món" : "Thêm vào giỏ hàng"}{" "}
                <Icon name="plus" />
              </button>
              <p className="detail-note">
                Miễn phí giao hàng từ 699K · Tối đa 10 món mỗi biến thể
              </p>
            </div>
          </div>
        </Modal>
      )}

      <div
        className={`toast ${notice ? "toast-visible" : ""}`}
        role="status"
        aria-live="polite"
      >
        {notice && (
          <>
            <Icon name="check" size={18} />
            {notice}
            <Link className="text-button" href="/cart">
              Xem giỏ
            </Link>
          </>
        )}
      </div>
    </>
  );
}
