"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon } from "../components/Icon";
import { SiteHeader } from "../components/SiteHeader";
import { useCart } from "../components/use-cart";
import {
  categories,
  chooseGenderFilters,
  chooseSaleFilters,
  changeQuantity,
  filterCatalogProducts,
  money,
  parseCatalogFilters,
  productImage,
  productStock,
  productSizes,
  swatches,
  serializeCatalogFilters,
  type CatalogFilters,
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

function StorefrontContent() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const filters = parseCatalogFilters(searchParams);
  const { category, gender, query, sort } = filters;
  const [searchOpen, setSearchOpen] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);
  const [size, setSize] = useState("M");
  const [color, setColor] = useState("");
  const { cart, setCart, products, events, serverTime, pricingFresh, loading, error, retry } = useCart();
  const [notice, setNotice] = useState("");
  const [eventNow, setEventNow] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const revealed = useRef(new WeakSet<Element>());

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (preference.matches) return;
    const animations: Animation[] = [];
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || revealed.current.has(entry.target)) continue;
        revealed.current.add(entry.target);
        observer.unobserve(entry.target);
        animations.push(entry.target.animate([
          { opacity: 0, transform: "translateY(18px)" },
          { opacity: 1, transform: "translateY(0)" },
        ], { duration: 480, delay: Number((entry.target as HTMLElement).dataset.reveal || 0), easing: "cubic-bezier(0.23, 1, 0.32, 1)" }));
      }
    }, { threshold: 0.12 });
    document.querySelectorAll("[data-reveal]").forEach(element => observer.observe(element));
    const reduceMotion = () => { if (preference.matches) { observer.disconnect(); animations.forEach(animation => animation.cancel()); } };
    preference.addEventListener("change", reduceMotion);
    return () => { observer.disconnect(); animations.forEach(animation => animation.cancel()); preference.removeEventListener("change", reduceMotion); };
  }, [products]);

  useEffect(() => {
    setSelected((current) => current ? products.find((product) => product.id === current.id) || null : null);
  }, [products]);
  useEffect(() => {
    if (selected && (!selected.colors.includes(color) || !productSizes(selected, color).includes(size)))
      chooseColor(selected, selected.colors.includes(color) ? color : selected.colors[0]);
  }, [selected, color, size]);

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(""), 3200);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  useEffect(() => {
    if (!serverTime) return;
    const offset = serverTime - Date.now();
    const update = () => setEventNow(Date.now() + offset);
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [serverTime]);

  const visible = filterCatalogProducts(products, filters);
  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const stockInCart = selected ? cart.filter((item) => item.productId === selected.id && item.color === color && item.size === size).reduce((sum, item) => sum + item.quantity, 0) : 0;
  const selectedStock = selected ? productStock(selected, color, size) : 0;
  const outOfStock = selected && stockInCart >= selectedStock;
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
    chooseColor(product, product.colors.find((entry) => productStock(product, entry) > 0) || product.colors[0]);
  }

  function chooseColor(product: Product, nextColor: string) {
    const available = productSizes(product, nextColor);
    setColor(nextColor);
    setSize(available.includes("M") && productStock(product, nextColor, "M") > 0 ? "M" : available.find(entry => productStock(product, nextColor, entry) > 0) || available[0] || "");
  }
  function navigate(next: CatalogFilters, mode: "push" | "replace" = "push") {
    const queryString = serializeCatalogFilters(next);
    window.history[`${mode}State`](null, "", `${pathname}${queryString ? `?${queryString}` : ""}#collection`);
  }
  function navigateCollection(nextGender: string) {
    navigate(chooseGenderFilters(filters, nextGender === "Nam" || nextGender === "Nữ" ? nextGender : "Tất cả"));
  }
  function resetFilters() {
    navigate({ ...filters, sale: false, eventId: null, gender: "Tất cả", category: "Tất cả", query: "", sort: "featured" }, "replace");
  }

  const heroLooks: { name: string; image: string; product?: Product }[] = products.length
    ? products.slice(0, 3).map(product => ({ name: product.name, image: product.image, product }))
    : [
      { name: "Những món đồ cơ bản", image: "/images/forme-white.webp" },
      { name: "Một chút sắc màu", image: "/images/forme-pink.webp" },
      { name: "Thoải mái mỗi ngày", image: "/images/forme-green.webp" },
    ];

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
        saleActive={filters.sale || Boolean(filters.eventId)}
        saleHref={`/?${serializeCatalogFilters(chooseSaleFilters(filters))}#collection`}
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
            onChange={(e) => navigate({ ...filters, query: e.target.value }, "replace")}
          />
          <button className="text-button" type="submit">
            Tìm kiếm <span aria-hidden="true">↗</span>
          </button>
        </form>
      )}

      <main className="storefront">
        {events.length > 0 && <section className="sale-events" aria-label="Event giảm giá">
          {events.map(event => {
            const remaining = Math.max(0, event.endsAt - eventNow);
            const hours = Math.floor(remaining / 3_600_000);
            const minutes = Math.floor(remaining % 3_600_000 / 60_000);
            const seconds = Math.floor(remaining % 60_000 / 1000);
            return <article className="sale-event-banner" data-event-id={event.id} key={event.id}>
              <img src={event.bannerUrl} alt={`Banner ${event.title}`} />
              <div><p>Event giảm giá</p><h2>{event.title}</h2>{event.description && <p>{event.description}</p>}
                <time dateTime={new Date(event.endsAt).toISOString()} aria-label={`Còn ${hours} giờ ${minutes} phút ${seconds} giây`}>{hours}:{String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}</time>
                <Link className="primary-button" href={`/?sale=1&eventId=${encodeURIComponent(event.id)}#collection`}>Xem sản phẩm giảm giá <Icon name="arrow" /></Link>
              </div>
            </article>;
          })}
          <Link className="underlined-link" href="/?sale=1#collection">Xem mọi ưu đãi</Link>
        </section>}
        {!pricingFresh && <div className="pricing-stale" role="alert"><p>Giá khuyến mãi cần được cập nhật trước khi đặt hàng.</p><button className="text-button" onClick={retry}>Cập nhật giá</button></div>}
        <section className="hero" aria-labelledby="hero-title">
          <Link
            className="hero-banner"
            href="/#collection"
            data-reveal="0"
          >
            <Image
              src="/forme-tet-rang-ro.png"
              alt="FORME Tết Rạng Rỡ — Bộ sưu tập áo dài Tết tối giản"
              width={2172}
              height={724}
              sizes="(max-width: 1600px) 90vw, 1440px"
              preload
            />
          </Link>
          <div className="hero-copy">
            <h1 id="hero-title" data-reveal="0">
              Chất riêng.
              <br />
              Mỗi ngày.
            </h1>
            <p className="hero-description" data-reveal="60">
              Trang phục tối giản cho nam và nữ. Dễ mặc, dễ phối, thoải mái theo cách của bạn.
            </p>
            <a
              className="primary-button"
              href="/#collection"
              onClick={resetFilters}
              data-reveal="120"
            >
              Khám phá bộ sưu tập <Icon name="arrow" />
            </a>
            <p className="hero-note" data-reveal="180">Chọn màu. Chọn size. Là chính mình.</p>
          </div>
          <div className="hero-image" aria-label="Trang phục FORME">
            {heroLooks.map((look, index) => <button className="hero-look" key={look.image} data-reveal={String(index * 60)}
              aria-label={`Khám phá ${look.name}`} onClick={() => {
                if (look.product) openProduct(look.product);
                else { resetFilters(); document.getElementById("collection")?.scrollIntoView(); }
              }}>
              <img src={look.image} alt={look.name} fetchPriority={index === 0 ? "high" : "auto"} />
              <span>{look.name}<Icon name="arrow" size={18} /></span>
            </button>)}
          </div>
        </section>

        <div className="brand-strip" aria-label="Cam kết FORME">
          <span>Thoải mái mỗi ngày</span>
          <span>Chất liệu chọn lọc</span>
          <span>Phong cách của bạn</span>
        </div>

        <section
          id="collection"
          className="collection"
          aria-labelledby="collection-title"
        >
          <div className="section-heading" data-reveal="0">
            <div>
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
                  onClick={() => navigate({ ...filters, category: item })}
                >
                  {item}
                </button>
              ))}
            </div>
            <label className="sort-label">
              <span className="sr-only">Sắp xếp sản phẩm</span>
              <select value={sort} onChange={(e) => navigate({ ...filters, sort: e.target.value as CatalogFilters["sort"] })}>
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
            {(filters.sale || filters.eventId || gender !== "Tất cả" || category !== "Tất cả" || query) && (
              <button className="text-button" onClick={resetFilters}>
                Xóa bộ lọc <Icon name="close" size={14} />
              </button>
            )}
          </div>
          {loading && <p role="status">Đang tải sản phẩm từ kho…</p>}
          {error && <div role="alert"><p className="form-error">{error}</p><button className="text-button" onClick={retry}>Thử lại</button></div>}
          <div className="product-grid" aria-busy={loading}>
            {visible.map((product, index) => (
              <article className="product-card" key={product.id} data-reveal={String(index % 3 * 60)}>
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
              <h3>{filters.sale || filters.eventId ? "Hiện chưa có sản phẩm giảm giá" : "Chưa tìm thấy món đồ phù hợp"}</h3>
              <p>{filters.sale || filters.eventId ? "Ưu đãi này đã kết thúc hoặc chưa có sản phẩm phù hợp." : "Thử tên khác hoặc bỏ bớt bộ lọc nhé."}</p>
              {filters.eventId ? <Link className="primary-button" href="/?sale=1#collection">Xem mọi ưu đãi <Icon name="arrow" /></Link> : <button className="primary-button" onClick={resetFilters}>Khám phá tất cả <Icon name="arrow" /></button>}
            </div>
          )}
        </section>

        <section id="story" className="story" aria-labelledby="story-title">
          <div className="story-visual" data-reveal="0">
            <img
              src="/images/forme-pink.webp"
              alt="Áo thun FORME màu hồng, thiết kế dễ phối cho mỗi ngày"
              loading="lazy"
            />
          </div>
          <div className="story-copy" data-reveal="60">
            <h2 id="story-title">
              Tủ đồ gọn.
              <br />
              Ngày nhẹ hơn.
            </h2>
            <p>
              Chúng tôi tin một tủ đồ tốt bắt đầu từ những món đồ đơn giản. Phom
              dáng thoải mái, màu sắc dễ phối và những chi tiết vừa đủ — để bạn
              dành thời gian cho điều mình yêu.
            </p>
            <a
              className="underlined-link"
              href="/#collection"
              onClick={resetFilters}
            >
              Tìm món đồ của bạn <Icon name="arrow" />
            </a>
          </div>
        </section>

        <section className="benefits" aria-label="Thông tin mua sắm">
          <div>
            <h3>Chọn ít, mặc nhiều</h3>
            <p>Những thiết kế cơ bản, dễ phối mỗi ngày.</p>
          </div>
          <div>
            <h3>Thoải mái là ưu tiên</h3>
            <p>Phom dáng tự nhiên, chuyển động tự do.</p>
          </div>
          <div>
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
            href="/#collection"
            className="underlined-link"
            onClick={resetFilters}
          >
            Khám phá bộ sưu tập <Icon name="arrow" />
          </a>
        </div>
        <div className="footer-bottom">
          <span>© 2026 FORME. Một chút tối giản, rất nhiều bạn.</span>
          <span>Thanh toán tiền mặt khi nhận hàng</span>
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
              key={`${selected.id}-${color}`}
              className="detail-photo"
              src={productImage(selected, color)}
              alt={`${selected.name} — ${color}`}
            />
            <div className="detail-copy">
              <p className="detail-category">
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
                <br />{selectedStock === 0 ? `Màu ${color}, size ${size} đã hết hàng` : `Màu ${color}, size ${size}: còn ${selectedStock} sản phẩm trong kho`}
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
                      onClick={() => chooseColor(selected, entry)}
                    >
                      <span style={{ background: selected.colorHexes?.[entry] || swatches[entry] }} />
                      {entry}{productStock(selected, entry) === 0 && " (hết hàng)"}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>
                  Kích cỡ: <strong>{size}</strong>
                </legend>
                <div className="size-options">
                  {productSizes(selected, color).map((entry) => (
                    <button
                      key={entry}
                      className={size === entry ? "chosen" : ""}
                      aria-pressed={size === entry}
                      disabled={productStock(selected, color, entry) === 0}
                      title={productStock(selected, color, entry) === 0 ? `Size ${entry} hết hàng` : `Size ${entry}`}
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
                disabled={!!variantAtLimit || !!outOfStock || loading || !!error || !selected.colors.includes(color) || !productSizes(selected, color).includes(size)}
                onClick={() => {
                  setCart((current) =>
                    changeQuantity(
                      current,
                      { productId: selected.id, size, color, quantity: 1 },
                      1,
                      selectedStock,
                    ),
                  );
                  setNotice(`Đã thêm ${selected.name} vào giỏ hàng`);
                  setSelected(null);
                }}
              >
                {selectedStock === 0 ? "Size này đã hết hàng" : outOfStock ? "Đã đạt số lượng size này" : variantAtLimit ? "Đã đạt tối đa 10 món" : "Thêm vào giỏ hàng"}{" "}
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

export default function Storefront() {
  return <Suspense fallback={<p role="status">Đang tải cửa hàng…</p>}><StorefrontContent /></Suspense>;
}
