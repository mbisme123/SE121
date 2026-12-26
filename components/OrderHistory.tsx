"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { SiteHeader } from "./SiteHeader";
import { useCart } from "./use-cart";
import { money } from "../lib/catalog";
import type { OrderCustomer, OrderHistoryPage, OrderHistoryDetail } from "../lib/order-history";
import { nextFulfillmentStatus, orderStatusLabels, type FulfillmentStatus, type OrderUpdate } from "../lib/order-lifecycle";

const vietnamTime = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "medium" });
const emptyFilters = { from: "", to: "", customerId: "" };
const fulfillmentLabels: Record<FulfillmentStatus, string> = {
  CONFIRMED: "Xác nhận đơn",
  SHIPPING: "Xác nhận vận chuyển",
  DELIVERED: "Xác nhận đã giao",
};
type PaymentTone = "paid" | "pending" | "warning" | "failed" | "cancelled";

function paymentLabel(order: Pick<OrderHistoryDetail, "paymentMethod" | "paymentStatus" | "orderStatus">) {
  if (order.paymentMethod === "CASH") {
    return order.orderStatus === "CANCELLED"
      ? "COD · Không thu tiền"
      : order.paymentStatus === "PAID"
        ? "COD · Đã thu tiền"
        : "COD · Chờ thu tiền";
  }
  const status = { PENDING: "Chờ thanh toán", PAID: "Đã thanh toán", EXPIRED: "Hết hạn", REVIEW_REQUIRED: "Cần kiểm tra" }[order.paymentStatus];
  return `Chuyển khoản · ${status}`;
}

function paymentTone(order: Pick<OrderHistoryDetail, "paymentMethod" | "paymentStatus" | "orderStatus">): PaymentTone {
  if (order.paymentMethod === "CASH" && order.orderStatus === "CANCELLED") return "cancelled";
  if (order.paymentStatus === "PAID") return "paid";
  if (order.paymentStatus === "EXPIRED") return "failed";
  if (order.paymentStatus === "REVIEW_REQUIRED") return "warning";
  return "pending";
}

export function OrderHistory({ admin = false, customers = [] }: { admin?: boolean; customers?: OrderCustomer[] }) {
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<OrderHistoryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrderHistoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [detailRefresh, setDetailRefresh] = useState(0);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const endpoint = admin ? "/api/admin/orders" : "/api/orders";
  const filtered = !!(filters.from || filters.to || filters.customerId);
  const nextStatus = admin && detail ? nextFulfillmentStatus(detail.orderStatus, detail.paymentMethod, detail.paymentStatus) : undefined;
  const nextLabel = nextStatus
    ? nextStatus === "SHIPPING" && detail?.paymentMethod === "CASH"
      ? "Bắt đầu giao"
      : fulfillmentLabels[nextStatus]
    : undefined;

  async function updateOrder(input: OrderUpdate) {
    if (!selectedId || updating) return;
    if ("orderStatus" in input && input.orderStatus === "CANCELLED" && !window.confirm("Hủy đơn này? Tồn của các biến thể còn trong kho sẽ được hoàn lại.")) return;
    if ("paymentStatus" in input && !window.confirm("Bạn xác nhận đã nhận đủ tiền COD của đơn này?")) return;
    setUpdating(true);
    setUpdateError("");
    try {
      const response = await fetch(`${endpoint}/${encodeURIComponent(selectedId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Chưa thể cập nhật đơn.");
      setRefresh(value => value + 1);
      setDetailRefresh(value => value + 1);
    } catch (cause) {
      setUpdateError(cause instanceof Error ? cause.message : "Chưa nhận được kết quả. Tải lại đơn hoặc thử lại cùng thao tác.");
      setDetailRefresh(value => value + 1);
    } finally { setUpdating(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page) });
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value);
    setLoading(true);
    setError("");
    fetch(`${endpoint}?${query}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải lịch sử mua hàng.");
        const result: OrderHistoryPage = body.data;
        if (page > result.totalPages) { setPage(result.totalPages); return; }
        setData(result);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải lịch sử mua hàng."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, filters, page, refresh]);

  useEffect(() => {
    setUpdateError("");
    if (!selectedId) { dialog.current?.close(); return; }
    dialog.current?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; dialog.current?.close(); };
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    fetch(`${endpoint}/${encodeURIComponent(selectedId)}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải chi tiết đơn hàng.");
        setDetail(body.data.order);
      })
      .catch(reason => { if (!controller.signal.aborted) setDetailError(reason instanceof Error ? reason.message : "Không thể tải chi tiết đơn hàng."); })
      .finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [endpoint, selectedId, detailRefresh]);

  return (
    <main className={`${admin ? "admin-dashboard" : "cart-page"} history-page`}>
      <header className="page-heading">
        <h1>Lịch sử mua hàng</h1>
        <p className="history-intro">{admin ? "Các đơn của khách hàng trong cửa hàng." : "Theo dõi những đơn hàng bạn đã đặt."} Thời gian hiển thị theo giờ Việt Nam.</p>
      </header>

      <form className="history-filters" onSubmit={event => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const from = String(values.get("from") || ""), to = String(values.get("to") || "");
        if (from && to && from > to) { setError("Ngày bắt đầu phải trước hoặc bằng ngày kết thúc."); return; }
        setFilters({ from, to, customerId: admin ? String(values.get("customerId") || "") : "" });
        setPage(1);
      }}>
        <label>Từ ngày<input name="from" type="date" min="0001-01-01" max="9999-12-31" /></label>
        <label>Đến ngày<input name="to" type="date" min="0001-01-01" max="9999-12-31" /></label>
        {admin && <label className="history-customer-filter">Khách hàng<select name="customerId" defaultValue="">
          <option value="">Tất cả khách hàng</option>
          {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.fullName} — {customer.email}</option>)}
        </select></label>}
        <div className="history-filter-actions">
          <button className="primary-button" type="submit" disabled={loading}>Lọc đơn hàng</button>
          <button className="text-button" type="button" disabled={loading} onClick={event => { event.currentTarget.form?.reset(); setFilters(emptyFilters); setPage(1); }}>Xóa bộ lọc</button>
        </div>
      </form>

      {loading ? <p className="history-message" role="status">Đang tải lịch sử mua hàng…</p> : error ? (
        <div className="history-message" role="alert"><p className="form-error">{error}</p><button className="text-button" onClick={() => setRefresh(value => value + 1)}>Thử lại</button></div>
      ) : data && (
        <>
          <p className="history-count" role="status">{data.total} đơn hàng{filtered ? " phù hợp với bộ lọc" : ""}</p>
          {!data.orders.length ? <div className="empty-state history-message">
            <Icon name="bag" size={40} />
            <h2>{filtered ? "Không có đơn phù hợp" : "Chưa có đơn hàng"}</h2>
            <p>{filtered ? "Thử thay đổi ngày hoặc xóa bộ lọc." : admin ? "Đơn hàng sẽ xuất hiện khi khách đặt hàng thành công." : "Đơn hàng sẽ xuất hiện tại đây sau khi bạn đặt hàng thành công."}</p>
            {!admin && !filtered && <Link className="primary-button" href="/#collection">Khám phá cửa hàng <Icon name="arrow" /></Link>}
          </div> : <ol className="history-list">
            {data.orders.map(order => <li className="history-card" key={order.id}>
              <div className="history-card-heading">
                <button className="history-order-link" aria-label={`Xem chi tiết đơn ${order.id}`} onClick={() => { setDetail(null); setDetailError(""); setDetailLoading(true); setSelectedId(order.id); }}>
                  <span>Mã đơn</span><strong>{order.id}</strong><Icon name="arrow" size={17} />
                </button>
                <div className="order-status-group" role="group" aria-label="Trạng thái đơn hàng và thanh toán">
                  <span className="status-badge" data-order-status={order.orderStatus}>{orderStatusLabels[order.orderStatus]}</span>
                  <span className="status-badge" data-payment-tone={paymentTone(order)}>{paymentLabel(order)}</span>
                </div>
              </div>
              <div className="history-meta">
                <span className="history-date">{vietnamTime.format(order.createdAt)}</span>
                <span>Phương thức: {order.paymentMethod === "CASH" ? "COD" : "Chuyển khoản"}</span>
                {order.paymentMethod === "VNPAY" && order.paymentStatus === "PENDING" && order.paymentExpiresAt != null && <span>Hạn thanh toán: {vietnamTime.format(order.paymentExpiresAt)}</span>}
              </div>
              {admin && order.customer && <p className="history-buyer"><strong>{order.customer.fullName}</strong><span>{order.customer.email}</span></p>}
              <dl className="history-totals">
                <div><dt>Số lượng sản phẩm</dt><dd>{order.itemQuantity}</dd></div>
                <div><dt>Tiền hàng</dt><dd>{money(order.subtotal)}</dd></div>
                <div><dt>Phí giao hàng</dt><dd>{order.shipping ? money(order.shipping) : "Miễn phí"}</dd></div>
                <div className="history-total"><dt>Tổng tiền</dt><dd>{money(order.total)}</dd></div>
              </dl>
            </li>)}
          </ol>}
          {data.totalPages > 1 && <nav className="inventory-pagination history-pagination" aria-label="Phân trang lịch sử mua hàng">
            <button disabled={page === 1} onClick={() => setPage(value => value - 1)}>Trang trước</button>
            <span>Trang {page} / {data.totalPages}</span>
            <button disabled={page === data.totalPages} onClick={() => setPage(value => value + 1)}>Trang sau</button>
          </nav>}
        </>
      )}

      <dialog ref={dialog} className="inventory-dialog order-detail-dialog" aria-labelledby="order-detail-title" onClose={() => setSelectedId(null)}
        onKeyDown={event => {
          if (event.key !== "Tab") return;
          const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], [tabindex='0']");
          const first = controls[0], last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.current?.close();
        }}>
        <div className="inventory-dialog-heading"><h2 id="order-detail-title">Chi tiết đơn hàng</h2><button aria-label="Đóng chi tiết đơn hàng" onClick={() => dialog.current?.close()}>×</button></div>
        <p className="history-detail-id">Mã đơn: {selectedId}</p>
        {detailLoading ? <p role="status">Đang tải chi tiết đơn hàng…</p> : detailError ? <div role="alert"><p className="form-error">{detailError}</p><button className="text-button" onClick={() => setDetailRefresh(value => value + 1)}>Thử lại</button></div> : detail && <>
          <div className="order-status-group order-detail-statuses" role="group" aria-label="Trạng thái đơn hàng và thanh toán">
            <span className="status-badge" data-order-status={detail.orderStatus}>{orderStatusLabels[detail.orderStatus]}</span>
            <span className="status-badge" data-payment-tone={paymentTone(detail)}>{paymentLabel(detail)}</span>
          </div>
          <div className="history-meta">
            <span className="history-date">{vietnamTime.format(detail.createdAt)}</span>
            <span>Phương thức: {detail.paymentMethod === "CASH" ? "COD" : "Chuyển khoản"}</span>
            {detail.paymentMethod === "VNPAY" && detail.paymentStatus === "PENDING" && detail.paymentExpiresAt != null && <span>Hạn thanh toán: {vietnamTime.format(detail.paymentExpiresAt)}</span>}
            {detail.paidAt !== null && <span>{detail.paymentMethod === "CASH" ? "Đã thu tiền lúc" : "Đã thanh toán lúc"} {vietnamTime.format(detail.paidAt)}</span>}
          </div>
          {detail.cancellationNote && <p className="history-note" role="status">{detail.cancellationNote}</p>}
          <fieldset disabled={updating} className="order-actions">
            <legend>Thao tác đơn hàng</legend>
            <div className="order-actions-row">
              {nextStatus && nextLabel && <button className="primary-button" type="button" onClick={() => updateOrder({ orderStatus: nextStatus })}>{nextLabel}</button>}
              {detail.paymentMethod === "CASH" && (detail.orderStatus === "PENDING" || (admin && detail.orderStatus === "CONFIRMED")) && <button className="secondary-button order-cancel-button" type="button" onClick={() => updateOrder({ orderStatus: "CANCELLED" })}>Hủy đơn</button>}
              {admin && detail.paymentMethod === "CASH" && detail.orderStatus === "DELIVERED" && detail.paymentStatus === "PENDING" && <button className="primary-button" type="button" onClick={() => updateOrder({ paymentStatus: "PAID" })}>Xác nhận đã thu tiền</button>}
              <button className="secondary-button order-reload-button" type="button" onClick={() => { setDetailRefresh(value => value + 1); setRefresh(value => value + 1); }}>Tải lại đơn</button>
            </div>
            {detail.paymentMethod === "VNPAY" && detail.orderStatus !== "CANCELLED" && <p className="order-actions-note">Để được hỗ trợ hủy đơn chuyển khoản, vui lòng liên hệ quản trị viên.</p>}
          </fieldset>
          <div className="history-addresses">
            {admin && detail.customer && <section><h3>Tài khoản người đặt</h3><p>{detail.customer.fullName}</p><p>{detail.customer.email}</p></section>}
            <section><h3>Thông tin nhận hàng</h3><p>{detail.recipient.fullName}</p><p>{detail.recipient.phone}</p><p>{detail.recipient.address}</p></section>
          </div>
          <div className="history-items-wrap" tabIndex={0} role="region" aria-label="Sản phẩm trong đơn, cuộn ngang khi cần">
            <table className="history-items"><thead><tr><th scope="col">Sản phẩm</th><th scope="col">Số lượng</th><th scope="col">Đơn giá</th><th scope="col">Thành tiền</th></tr></thead>
              <tbody>{detail.items.map((item, index) => <tr key={index}><td><strong>{item.productName}</strong><small>{item.color} / Size {item.size}</small></td><td>{item.quantity}</td><td>{money(item.unitPrice)}</td><td>{money(item.lineTotal)}</td></tr>)}</tbody>
            </table>
          </div>
          <dl className="history-totals history-detail-totals"><div><dt>Số lượng sản phẩm</dt><dd>{detail.itemQuantity}</dd></div><div><dt>Tiền hàng</dt><dd>{money(detail.subtotal)}</dd></div><div><dt>Phí giao hàng</dt><dd>{detail.shipping ? money(detail.shipping) : "Miễn phí"}</dd></div><div className="history-total"><dt>Tổng tiền</dt><dd>{money(detail.total)}</dd></div></dl>
        </>}
        {updating && <p role="status">Đang cập nhật đơn…</p>}
        {updateError && <p className="form-error" role="alert">{updateError}</p>}
      </dialog>
    </main>
  );
}

export function CustomerOrderHistory() {
  const { cart } = useCart();
  return <><SiteHeader cartCount={cart.reduce((sum, item) => sum + item.quantity, 0)} /><OrderHistory /></>;
}
