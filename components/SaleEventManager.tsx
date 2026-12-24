"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SaleEventEditor } from "./SaleEventEditor";
import { formatOverlapWarningMessage, type AdminSaleEvent, type SaleEventPage, type SaleEventStatus } from "../lib/sale-events";

const statusLabels: Record<SaleEventStatus, string> = { DISABLED: "Đã tắt", UPCOMING: "Sắp diễn ra", ACTIVE: "Đang diễn ra", ENDED: "Đã kết thúc" };

function vietnamDate(epoch: number) {
  return new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(epoch);
}

function eventSubmission(event: AdminSaleEvent, enabled: boolean) {
  return {
    title: event.title, description: event.description, startsAt: event.startsAt, endsAt: event.endsAt, enabled,
    products: event.products.map(({ productId, discountPercent }) => ({ productId, discountPercent })),
  };
}

export function SaleEventManager() {
  const [data, setData] = useState<SaleEventPage>();
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [warning, setWarning] = useState("");
  const [editor, setEditor] = useState<AdminSaleEvent | null | undefined>();
  const [removing, setRemoving] = useState<AdminSaleEvent>();
  const [busyId, setBusyId] = useState("");
  const editorOpener = useRef<HTMLElement | null>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);

  const load = useCallback(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`/api/admin/events?page=${page}`, { signal: controller.signal })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải Event.");
        if (page > body.data.totalPages) { setPage(body.data.totalPages); return; }
        setData(body.data);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải Event."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [page, refresh]);

  useEffect(load, [load]);
  useEffect(() => { if (removing) deleteDialog.current?.showModal(); }, [removing]);

  function closeEditor() {
    setEditor(undefined);
    setTimeout(() => editorOpener.current?.focus(), 0);
  }

  async function toggle(event: AdminSaleEvent) {
    const enabled = !event.enabled;
    const submission = new FormData();
    submission.append("data", JSON.stringify(eventSubmission(event, enabled)));
    setBusyId(event.id);
    setError("");
    try {
      const response = await fetch(`/api/admin/events/${event.id}`, { method: "PATCH", body: submission });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể đổi trạng thái Event.");
      setNotice(`Đã ${enabled ? "bật" : "tắt"} ${event.title}.`);
      setWarning(formatOverlapWarningMessage(Array.isArray(body.data.warnings) ? body.data.warnings : []));
      setRefresh(value => value + 1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không thể đổi trạng thái Event."); }
    finally { setBusyId(""); }
  }

  async function remove() {
    if (!removing) return;
    setBusyId(removing.id);
    setError("");
    try {
      const response = await fetch(`/api/admin/events/${removing.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể xóa Event.");
      deleteDialog.current?.close();
      setNotice(`Đã xóa ${removing.title}.`);
      setWarning("");
      setRefresh(value => value + 1);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Không thể xóa Event."); }
    finally { setBusyId(""); }
  }

  return (
    <main className="admin-dashboard event-page">
      <header className="admin-page-heading"><div><h1>Event giảm giá</h1><p>Lịch hiển thị theo giờ Việt Nam (UTC+7)</p></div><button className="primary-button" onClick={clickEvent => { editorOpener.current = clickEvent.currentTarget; setNotice(""); setWarning(""); setEditor(null); }}>Tạo Event <span aria-hidden="true">+</span></button></header>
      {notice && <p className="admin-create-success" role="status">{notice}</p>}
      {warning && <p className="event-overlap-warning" role="status">{warning}</p>}
      {error ? <div className="event-load-error" role="alert"><p className="form-error">{error}</p><button onClick={() => setRefresh(value => value + 1)}>Thử lại</button></div> : null}
      <section className="admin-report" aria-label="Danh sách Event giảm giá">
        {loading ? <p role="status">Đang tải Event…</p> : !data?.events.length ? <div className="event-empty"><h2>Chưa có Event giảm giá</h2><p>Tạo Event đầu tiên để lên lịch banner và giá khuyến mãi.</p></div> : <div className="event-grid">{data.events.map(event => <article className="event-card" key={event.id}>
          <img src={event.bannerUrl} alt={`Banner ${event.title}`} />
          <div className="event-card-body"><div className="event-card-heading"><h2>{event.title}</h2><span data-status={event.status}>{statusLabels[event.status]}</span></div>
            {event.description && <p>{event.description}</p>}
            <dl><div><dt>Bắt đầu</dt><dd>{vietnamDate(event.startsAt)}</dd></div><div><dt>Kết thúc</dt><dd>{vietnamDate(event.endsAt)}</dd></div><div><dt>Sản phẩm</dt><dd>{event.products.length}</dd></div></dl>
            <div className="event-actions"><button disabled={busyId === event.id} onClick={clickEvent => { editorOpener.current = clickEvent.currentTarget; setEditor(event); }}>Sửa</button><button disabled={busyId === event.id || (!event.enabled && event.products.length === 0)} onClick={() => toggle(event)}>{event.enabled ? `Tắt ${event.title}` : `Bật ${event.title}`}</button><button className="inventory-delete" disabled={busyId === event.id} onClick={() => setRemoving(event)}>Xóa {event.title}</button></div>
          </div>
        </article>)}</div>}
        {(data?.totalPages || 1) > 1 && <nav className="inventory-pagination" aria-label="Phân trang Event"><button disabled={page === 1} onClick={() => setPage(value => value - 1)}>Trang trước</button><span>Trang {page} / {data?.totalPages}</span><button disabled={page === data?.totalPages} onClick={() => setPage(value => value + 1)}>Trang sau</button></nav>}
      </section>
      {editor !== undefined && <SaleEventEditor event={editor} onClose={closeEditor} onSaved={(message, warnings) => { setNotice(message); setWarning(formatOverlapWarningMessage(warnings)); setRefresh(value => value + 1); setEditor(undefined); }} />}
      <dialog ref={deleteDialog} className="inventory-dialog inventory-confirm" aria-labelledby="event-delete-title" onClose={() => setRemoving(undefined)} onCancel={cancelEvent => { if (busyId) cancelEvent.preventDefault(); }}>
        <h2 id="event-delete-title">Xóa Event giảm giá?</h2><p>Bạn sẽ xóa <strong>{removing?.title}</strong>. Thao tác này không thể hoàn tác.</p>
        <div className="inventory-dialog-actions"><button disabled={Boolean(busyId)} onClick={() => deleteDialog.current?.close()}>Hủy</button><button className="inventory-delete" disabled={Boolean(busyId)} onClick={remove}>{busyId ? "Đang xóa…" : "Xác nhận xóa"}</button></div>
      </dialog>
    </main>
  );
}
