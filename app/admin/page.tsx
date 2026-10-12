import { money, products } from "../../lib/catalog";

const revenue = [
  { day: "T2", value: 7200000 },
  { day: "T3", value: 9400000 },
  { day: "T4", value: 8100000 },
  { day: "T5", value: 11800000 },
  { day: "T6", value: 10300000 },
  { day: "T7", value: 15200000 },
  { day: "CN", value: 12480000 },
];

const topProducts = [
  { product: products[0], sold: 84 },
  { product: products[2], sold: 61 },
  { product: products[3], sold: 47 },
];

export default function AdminPage() {
  const maxRevenue = Math.max(...revenue.map((item) => item.value));
  const today = new Intl.DateTimeFormat("vi-VN", { dateStyle: "long" }).format(new Date());

  return (
    <main className="admin-dashboard">
      <header className="admin-page-heading">
        <div>
          <p className="eyebrow">TỔNG QUAN / {today.toUpperCase()}</p>
          <h1>Chào buổi sáng.</h1>
        </div>
        <p>Dữ liệu minh họa</p>
      </header>

      <section className="admin-metrics" aria-label="Chỉ số hôm nay">
        <article className="admin-metric featured">
          <p>Doanh thu hôm nay</p>
          <strong>{money(12480000)}</strong>
          <span>↑ 18,4% so với hôm qua</span>
        </article>
        <article className="admin-metric">
          <p>Đơn hàng</p>
          <strong>42</strong>
          <span>36 đơn đã xác nhận</span>
        </article>
        <article className="admin-metric">
          <p>Giá trị đơn trung bình</p>
          <strong>{money(297000)}</strong>
          <span>↑ 6,2% trong tuần này</span>
        </article>
      </section>

      <div className="admin-report-grid">
        <section className="admin-report" aria-labelledby="revenue-title">
          <div className="admin-section-heading">
            <div>
              <p className="eyebrow">7 NGÀY GẦN NHẤT</p>
              <h2 id="revenue-title">Báo cáo doanh thu</h2>
            </div>
            <strong>{money(revenue.reduce((sum, item) => sum + item.value, 0))}</strong>
          </div>
          <div className="revenue-chart" aria-label="Biểu đồ doanh thu bảy ngày">
            {revenue.map((item) => (
              <div className="revenue-column" key={item.day}>
                <span>{money(item.value)}</span>
                <div style={{ height: `${(item.value / maxRevenue) * 100}%` }} />
                <small>{item.day}</small>
              </div>
            ))}
          </div>
        </section>

        <section className="admin-report" aria-labelledby="products-title">
          <div className="admin-section-heading">
            <div>
              <p className="eyebrow">HIỆU SUẤT SẢN PHẨM</p>
              <h2 id="products-title">Sản phẩm bán chạy</h2>
            </div>
          </div>
          <ol className="top-products">
            {topProducts.map(({ product, sold }, index) => (
              <li key={product.id}>
                <span className="product-rank">0{index + 1}</span>
                <img src={product.image} alt="" />
                <div>
                  <strong>{product.name}</strong>
                  <span>{product.category} / {product.gender}</span>
                </div>
                <p><strong>{sold}</strong> đã bán</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </main>
  );
}
