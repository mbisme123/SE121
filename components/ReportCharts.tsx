import { money } from "../lib/catalog";

export function ReportBarChart({ title, points, currency = false }: { title: string; points: { label: string; value: number }[]; currency?: boolean }) {
  const max = Math.max(1, ...points.map(point => point.value));
  const display = (value: number) => currency ? money(value) : `${value.toLocaleString("vi-VN")} sản phẩm`;
  return <figure className="admin-report report-chart">
    <figcaption><h2>{title}</h2><p>{currency ? "Đơn vị: VNĐ" : "Đơn vị: sản phẩm đã bán"}</p></figcaption>
    {!points.length ? <p className="report-message">Không có dữ liệu để vẽ biểu đồ.</p> : <div className="report-chart-scroll" tabIndex={0} role="region" aria-label={`${title}, cuộn ngang khi cần`}>
      <ol className="report-columns" style={{ minWidth: `${points.length * 100}px`, gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
        {points.map((point, index) => <li key={index} title={`${point.label}: ${display(point.value)}`}>
          <div className="report-column-track"><span className="report-column" style={{ height: `${point.value / max * 100}%` }}><strong>{display(point.value)}</strong></span></div>
          <span className="report-column-label">{point.label}</span>
        </li>)}
      </ol>
    </div>}
  </figure>;
}

export function ProfitPieChart({ revenue, cost, profit }: { revenue: number; cost: number; profit: number }) {
  const percentage = revenue > 0 ? profit / revenue * 100 : 0;
  const percent = (value: number) => `${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(value)}%`;
  return <figure className="admin-report report-chart">
    <figcaption><h2>Cơ cấu doanh thu hàng hóa</h2><p>Lợi nhuận gộp ước tính và giá vốn quy ước; không gồm phí giao hàng.</p></figcaption>
    {revenue === 0 ? <p className="report-message">Không có doanh thu để vẽ biểu đồ lợi nhuận.</p> : <div className="report-pie-layout">
      <svg className="report-pie" viewBox="0 0 120 120" role="img" aria-label={`Lợi nhuận ước tính ${percent(percentage)}, ${money(profit)}; giá vốn quy ước ${percent(100 - percentage)}, ${money(cost)}`}>
        <circle cx="60" cy="60" r="48" fill="none" stroke="var(--chart-muted)" strokeWidth="12" />
        <circle cx="60" cy="60" r="48" fill="none" stroke="var(--chart)" strokeWidth="12" pathLength="100" strokeDasharray={`${percentage} ${100 - percentage}`} transform="rotate(-90 60 60)" />
      </svg>
      <dl className="report-pie-legend"><div><dt><i className="profit-dot" aria-hidden="true" />Lợi nhuận gộp ước tính</dt><dd>{money(profit)} <span>{percent(percentage)}</span></dd></div><div><dt><i className="cost-dot" aria-hidden="true" />Giá vốn quy ước 60%</dt><dd>{money(cost)} <span>{percent(100 - percentage)}</span></dd></div></dl>
    </div>}
  </figure>;
}
