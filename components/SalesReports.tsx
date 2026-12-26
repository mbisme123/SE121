"use client";

import { useEffect, useState } from "react";
import { money } from "../lib/catalog";
import { recognitionNote, costNote, salesDateRange, type GroupBy, type SalesReport, type SalesTotals } from "../lib/sales-reports";
import { ReportTable } from "./ReportTable";
import { ReportBarChart, ProfitPieChart } from "./ReportCharts";
import { StockAlerts } from "./StockAlerts";

const metrics: [keyof SalesTotals, string][] = [["orderCount", "Số đơn"], ["unitsSold", "Số sản phẩm bán"], ["revenue", "Doanh thu hàng hóa"], ["estimatedCost", "Giá vốn quy ước 60%"], ["estimatedProfit", "Lợi nhuận gộp ước tính"]];
const generatedTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "medium", timeStyle: "medium" });
const format = (key: keyof SalesTotals, value: number) => key === "orderCount" || key === "unitsSold" ? new Intl.NumberFormat("vi-VN").format(value) : money(value);
type Mode = "day" | "month" | "year" | "range";

export function SalesReports() {
  const [section, setSection] = useState<"revenue" | "profit" | "products">("revenue");
  const [productView, setProductView] = useState<"selling" | "alerts">("selling");
  const stockView = section === "products" && productView === "alerts";
  const visibleMetrics = metrics.filter(([key]) => section === "revenue" ? key === "orderCount" || key === "revenue" : section === "profit" ? key === "revenue" || key === "estimatedCost" || key === "estimatedProfit" : key === "orderCount" || key === "unitsSold");
  const [today, setToday] = useState("");
  const [mode, setMode] = useState<Mode>("day");
  const [filters, setFilters] = useState<{ from: string; to: string; groupBy: GroupBy } | null>(null);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    setToday(date); setFilters({ from: date, to: date, groupBy: "day" });
  }, []);
  useEffect(() => {
    if (!filters || stockView) return;
    const controller = new AbortController();
    setLoading(true); setError(""); setExportError("");
    fetch(`/api/admin/reports/sales?${new URLSearchParams({ ...filters, page: String(page) })}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải báo cáo.");
        if (page > body.data.products.totalPages) { setPage(body.data.products.totalPages); return; }
        setData(body.data);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải báo cáo."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, page, refresh, stockView]);

  async function exportPdf() {
    if (!filters || loading || error || exporting || !data) return;
    setExporting(true); setExportError("");
    try {
      const response = await fetch(`/api/admin/reports/sales/pdf?${new URLSearchParams(filters)}`, { cache: "no-store" });
      if (!response.ok) { const body = await response.json(); throw new Error(body.error?.message || "Không thể xuất PDF."); }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url; link.download = `forme-sales-${filters.from}-${filters.to}-${filters.groupBy}.pdf`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setLoading(true); setRefresh(value => value + 1);
    } catch (reason) { setExportError(reason instanceof Error ? reason.message : "Không thể xuất PDF."); }
    finally { setExporting(false); }
  }

  return <main className="admin-dashboard sales-reports">
    <header className="admin-page-heading"><div><h1>Báo cáo bán hàng</h1></div>
      {!stockView && <button className="primary-button" disabled={loading || !!error || exporting || !data} onClick={exportPdf}>{exporting ? "Đang xuất PDF…" : "Xuất PDF tổng hợp"}</button>}
    </header>
    <nav className="report-switcher" aria-label="Chọn hạng mục báo cáo">
      {([['revenue', 'Doanh thu'], ['profit', 'Lợi nhuận'], ['products', 'Sản phẩm']] as const).map(([value, label]) => <button key={value} aria-pressed={section === value} disabled={exporting} onClick={() => setSection(value)}>{label}</button>)}
    </nav>
    {section === "products" && <div className="report-product-switcher" role="group" aria-label="Chọn báo cáo sản phẩm"><button aria-pressed={productView === "selling"} disabled={exporting} onClick={() => setProductView("selling")}>Bán chạy</button><button aria-pressed={productView === "alerts"} disabled={exporting} onClick={() => setProductView("alerts")}>Cảnh báo tồn kho</button></div>}
    {!stockView && <div className="report-notes"><p>{recognitionNote}</p>{section !== "revenue" && <p>{costNote}</p>}<p>PDF tổng hợp gồm doanh thu, lợi nhuận và sản phẩm bán trong khoảng đã áp dụng.</p></div>}
    {today && !stockView && <form className="report-filters" onSubmit={event => {
      event.preventDefault(); setFormError("");
      const values = new FormData(event.currentTarget);
      try {
        const range = mode === "range" ? { from: String(values.get("from")), to: String(values.get("to")) } : salesDateRange(mode, String(values.get("period")));
        if (range.from > range.to) { setFormError("Từ ngày phải trước hoặc bằng đến ngày."); return; }
        setLoading(true); setPage(1); setFilters({ ...range, groupBy: String(values.get("groupBy")) as GroupBy });
      } catch { setFormError("Vui lòng chọn thời gian hợp lệ."); }
    }}>
      <fieldset disabled={loading || exporting}>
        <label>Khoảng xem<select value={mode} onChange={event => setMode(event.currentTarget.value as Mode)}><option value="day">Một ngày</option><option value="month">Một tháng</option><option value="year">Một năm</option><option value="range">Khoảng ngày</option></select></label>
        {mode === "range" ? <><label>Từ ngày<input name="from" type="date" min="0001-01-01" max="9999-12-31" defaultValue={today} required /></label><label>Đến ngày<input name="to" type="date" min="0001-01-01" max="9999-12-31" defaultValue={today} required /></label></> :
          <label>{mode === "day" ? "Ngày" : mode === "month" ? "Tháng" : "Năm"}<input key={mode} name="period" type={mode === "day" ? "date" : mode === "month" ? "month" : "number"} min={mode === "day" ? "0001-01-01" : mode === "month" ? "0001-01" : "1"} max={mode === "day" ? "9999-12-31" : mode === "month" ? "9999-12" : "9999"} step={1} defaultValue={mode === "day" ? today : mode === "month" ? today.slice(0, 7) : today.slice(0, 4)} required /></label>}
        <label>Nhóm theo<select key={mode} name="groupBy" defaultValue={mode === "year" ? "month" : "day"}><option value="day">Ngày</option><option value="month">Tháng</option><option value="year">Năm</option></select></label>
        <button className="primary-button" type="submit">Xem báo cáo</button>
      </fieldset>
      {formError && <p className="form-error" role="alert">{formError}</p>}
    </form>}
    {exporting && <p role="status">Đang tạo PDF với toàn bộ sản phẩm và bảng thời gian…</p>}
    {exportError && <div className="report-message" role="alert"><p className="form-error">{exportError}</p><button className="text-button" disabled={loading || exporting || !!error} onClick={exportPdf}>Thử xuất lại</button></div>}
    {stockView ? <StockAlerts /> : loading ? <p className="report-message" role="status">Đang tải báo cáo…</p> : error ? <div className="report-message" role="alert"><p className="form-error">{error}</p><button className="text-button" onClick={() => { setLoading(true); setRefresh(value => value + 1); }}>Thử lại</button></div> : data && <>
      <p className="report-applied" role="status">Đã áp dụng: {data.filters.from} — {data.filters.to} · Nhóm theo {data.filters.groupBy === "day" ? "ngày" : data.filters.groupBy === "month" ? "tháng" : "năm"} · Giờ Việt Nam (UTC+7)</p>
      <section className="admin-metrics report-metrics report-view-metrics" aria-label="Tổng số liệu">{visibleMetrics.map(([key, label]) => <article key={key} className={`admin-metric ${key === "revenue" || key === "estimatedProfit" ? "featured" : ""}`}><p>{label}</p><strong>{format(key, data.totals[key])}</strong></article>)}</section>
      {section === "revenue" && <div className="report-reconciliation"><p>Phí giao hàng <strong>{money(data.totals.shipping)}</strong></p><p>Tổng giá trị đơn <strong>{money(data.totals.orderTotal)}</strong></p></div>}
      {!data.totals.orderCount && <p className="report-message" role="status">Không có đơn hàng trong khoảng đã chọn.</p>}
      {section !== "products" && <div className="report-analysis-grid">
        <div>
          {section === "revenue" ? <ReportBarChart title="Doanh thu theo thời gian" currency points={data.periods.slice(-30).map(row => ({ label: row.key, value: row.revenue }))} /> : <ProfitPieChart revenue={data.totals.revenue} cost={data.totals.estimatedCost} profit={data.totals.estimatedProfit} />}
          {section === "revenue" && data.periods.length > 30 && <p className="report-table-note">Biểu đồ hiển thị 30 kỳ gần nhất; bảng có đầy đủ các kỳ.</p>}
        </div>
        <section className="admin-report"><h2>{section === "revenue" ? "Doanh thu theo kỳ" : "Lợi nhuận theo kỳ"}</h2>{data.periods.length ? <ReportTable label="Báo cáo theo thời gian" headings={["Kỳ", ...visibleMetrics.map(([, label]) => label), ...(section === "revenue" ? ["Phí giao hàng", "Tổng giá trị đơn"] : [])]} rows={data.periods.map(row => [row.key, ...visibleMetrics.map(([key]) => format(key, row[key])), ...(section === "revenue" ? [money(row.shipping), money(row.orderTotal)] : [])])} /> : <p className="report-message">Chưa có dữ liệu theo thời gian.</p>}</section>
      </div>}
      {section === "products" && <div className="report-analysis-grid"><div><ReportBarChart title="Top sản phẩm bán chạy" points={data.topProducts.map(row => ({ label: row.productName, value: row.unitsSold }))} /><p className="report-table-note">Biểu đồ lấy tối đa 10 sản phẩm bán nhiều nhất trong toàn bộ khoảng đã chọn, không phụ thuộc trang bảng.</p></div>
      <section className="admin-report"><h2>Sản phẩm bán chạy</h2><p className="report-table-note">{data.products.total} sản phẩm · Sắp theo số lượng bán giảm dần, sau đó doanh thu. PDF tính toàn bộ kết quả lọc.</p>
        {data.products.items.length ? <ReportTable label="Sản phẩm đã bán" headings={["Tên / ID sản phẩm", "Số lượng", "Doanh thu", "Giá vốn quy ước", "Lợi nhuận ước tính"]} rows={data.products.items.map(row => [`${row.productName}\n${row.productId}`, row.unitsSold, money(row.revenue), money(row.estimatedCost), money(row.estimatedProfit)])} /> : <p className="report-message">Chưa có sản phẩm bán trong khoảng này.</p>}
        {data.products.totalPages > 1 && <nav className="inventory-pagination" aria-label="Phân trang sản phẩm báo cáo"><button disabled={page === 1 || exporting} onClick={() => { setLoading(true); setPage(value => value - 1); }}>Trang trước</button><span>Trang {page} / {data.products.totalPages}</span><button disabled={page === data.products.totalPages || exporting} onClick={() => { setLoading(true); setPage(value => value + 1); }}>Trang sau</button></nav>}
      </section></div>}
      <p className="report-table-note">Cập nhật {generatedTime.format(data.generatedAt)} (Asia/Ho_Chi_Minh). PDF dùng dữ liệu tại lúc xuất; số liệu màn hình được tải lại sau khi xuất.</p>
    </>}
  </main>;
}
