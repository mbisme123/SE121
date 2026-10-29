"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { StockAlertPage } from "../lib/stock-alerts";
import { ReportTable } from "./ReportTable";

export function StockAlerts() {
  const [data, setData] = useState<StockAlertPage | null>(null);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    fetch(`/api/admin/reports/stock-alerts?page=${page}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải cảnh báo tồn kho.");
        if (page > body.data.totalPages) { setPage(body.data.totalPages); return; }
        setData(body.data);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải cảnh báo tồn kho."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, refresh]);
  return <section className="admin-report">
    <h2>Sản phẩm ở tình trạng cảnh báo</h2>
    <p className="report-table-note">Tồn kho hiện tại theo từng màu/size, không phụ thuộc bộ lọc ngày bán hàng. Cảnh báo khi số lượng còn lại nhỏ hơn hoặc bằng ngưỡng đã đặt.</p>
    <Link className="underlined-link" href="/admin/inventory">Mở kho hàng ↗</Link>
    {loading ? <p className="report-message" role="status">Đang tải cảnh báo tồn kho…</p> : error ? <div className="report-message" role="alert"><p className="form-error">{error}</p><button className="text-button" onClick={() => { setLoading(true); setRefresh(value => value + 1); }}>Thử lại</button></div> : data && <>
      <p className="report-table-note" role="status">{data.total} màu/size cần chú ý · {new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(data.generatedAt)}</p>
      {data.items.length ? <ReportTable label="Cảnh báo tồn kho" headings={["Tên / ID sản phẩm", "Màu", "Size", "Tồn hiện tại", "Ngưỡng cảnh báo", "Tình trạng"]} rows={data.items.map(item => [`${item.productName}\n${item.productId}`, item.color, item.size, item.quantity, item.warningQuantity, item.quantity === 0 ? "Hết hàng" : "Cần nhập thêm"])} /> : <p className="report-message">Không có màu/size ở ngưỡng cảnh báo.</p>}
      {data.totalPages > 1 && <nav className="inventory-pagination" aria-label="Phân trang cảnh báo tồn kho"><button disabled={page === 1} onClick={() => { setLoading(true); setPage(value => value - 1); }}>Trang trước</button><span>Trang {page} / {data.totalPages}</span><button disabled={page === data.totalPages} onClick={() => { setLoading(true); setPage(value => value + 1); }}>Trang sau</button></nav>}
    </>}
  </section>;
}
