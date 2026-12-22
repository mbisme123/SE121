"use client";

import { useRef, useState } from "react";
import { money } from "../../../lib/catalog";
import type { InventoryItem } from "../../../lib/inventory";
import { InventoryProductForm } from "./InventoryProductForm";
import { useInventoryList } from "./useInventoryList";

export default function InventoryPage() {
  const { items, search, draftSearch, setDraftSearch, page, setPage, total, totalPages, loading, error, applySearch, resetSearch, reload } = useInventoryList();
  const [editing, setEditing] = useState<{ item: InventoryItem | null } | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<InventoryItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [removalError, setRemovalError] = useState("");
  const [notice, setNotice] = useState("");
  const removal = useRef<HTMLDialogElement>(null);

  function openEditor(item: InventoryItem | null) {
    setEditing({ item });
  }

  function productSaved(name: string) {
    const action = editing?.item ? "Đã cập nhật" : "Đã thêm";
    setNotice(action + " " + name + ".");
    if (!editing?.item) resetSearch();
    reload();
  }

  async function remove() {
    if (!pendingRemoval) return;
    setBusy(true);
    setRemovalError("");
    try {
      const response = await fetch(`/api/admin/inventory/${pendingRemoval.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể xóa hàng.");
      removal.current?.close();
      setNotice(`Đã xóa ${pendingRemoval.name}.`);
      reload();
    } catch (reason) {
      setRemovalError(reason instanceof Error ? reason.message : "Không thể xóa hàng.");
    } finally { setBusy(false); }
  }

  return (
    <main className="admin-dashboard inventory-page">
      <header className="admin-page-heading">
        <div><h1>Kho hàng</h1></div>
        <button className="primary-button" onClick={() => openEditor(null)}>Thêm hàng <span aria-hidden="true">+</span></button>
      </header>
      <section className="admin-report" aria-label="Danh sách hàng trong kho">
        <form className="inventory-search" onSubmit={(event) => {
          event.preventDefault();
          applySearch();
        }}>
          <label htmlFor="inventory-search">Tìm kiếm hàng</label>
          <div><input id="inventory-search" name="q" type="search" value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} maxLength={100} placeholder="Tên hàng, loại hàng, chất liệu…" /><button type="submit">Tìm kiếm</button></div>
        </form>
        {notice && <p className="admin-create-success" role="status">{notice}</p>}
        {error ? <div role="alert"><p className="form-error">{error}</p><button onClick={reload}>Thử lại</button></div> : loading ? <p role="status">Đang tải kho hàng…</p> : (
          <>
            <p className="inventory-count">{total} mặt hàng{search ? ` phù hợp với “${search}”` : " trong kho"}</p>
            {items.length === 0 ? <p className="inventory-empty">{search ? "Không tìm thấy hàng phù hợp." : "Kho chưa có hàng. Chọn Thêm hàng để bắt đầu."}</p> : (
              <div className="inventory-table-wrap" tabIndex={0} role="region" aria-label="Bảng kho hàng, cuộn ngang khi cần">
                <table className="inventory-table">
                  <thead><tr><th scope="col">Tên hàng</th><th scope="col">Loại hàng</th><th scope="col">Số lượng</th><th scope="col">Giá hàng</th><th scope="col">Thao tác</th></tr></thead>
                  <tbody>{items.map((item) => <tr key={item.id}>
                    <td><strong>{item.name}</strong><div className="inventory-color-list">{(item.colors || []).map((color) => <span key={color.id}><img src={color.imageUrl} alt={`${item.name} — ${color.name}`} loading="lazy" /><i style={{ backgroundColor: color.hex }} aria-hidden="true" />{color.name}<small>{color.quantity} sản phẩm</small>{color.sizes.map(stock => <small key={stock.size} className={stock.quantity <= stock.warningQuantity ? "inventory-out" : ""}>Size {stock.size}: {stock.quantity === 0 ? "Hết hàng" : `${stock.quantity} sản phẩm`}{stock.quantity <= stock.warningQuantity ? ` · Cảnh báo ≤ ${stock.warningQuantity}` : ` · Ngưỡng: ${stock.warningQuantity}`}</small>)}</span>)}</div><details><summary>Vải may & lưu ý sử dụng</summary><p><b>Vải may:</b> {item.fabric}</p><p><b>Lưu ý:</b> {item.care}</p></details></td>
                    <td>{item.category}</td><td><span className={item.quantity === 0 ? "inventory-out" : ""}>{item.quantity === 0 ? "Hết hàng" : item.quantity}</span></td><td>{money(item.price)}</td>
                    <td><div className="inventory-actions"><button aria-label={`Chỉnh sửa ${item.name}`} onClick={() => openEditor(item)}>Sửa</button><button className="inventory-delete" aria-label={`Xóa ${item.name}`} onClick={() => { setPendingRemoval(item); setRemovalError(""); removal.current?.showModal(); }}>Xóa</button></div></td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
            {totalPages > 1 && <nav className="inventory-pagination" aria-label="Phân trang kho hàng"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button><span>Trang {page} / {totalPages}</span><button disabled={page === totalPages} onClick={() => setPage(page + 1)}>Trang sau</button></nav>}
          </>
        )}
      </section>
      {editing && <InventoryProductForm
        item={editing.item}
        onClose={() => setEditing(null)}
        onSaved={productSaved}
        onConflict={reload}
      />}
      <dialog className="inventory-dialog inventory-confirm" ref={removal} aria-labelledby="inventory-delete-title" onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <h2 id="inventory-delete-title">Xóa hàng khỏi kho?</h2><p>Bạn sẽ xóa <strong>{pendingRemoval?.name}</strong>. Thao tác này không thể hoàn tác.</p>
        {removalError && <p className="form-error" role="alert">{removalError}</p>}
        <div className="inventory-dialog-actions"><button disabled={busy} onClick={() => removal.current?.close()}>Hủy</button><button className="inventory-delete" disabled={busy} onClick={remove}>{busy ? "Đang xóa…" : "Xác nhận xóa"}</button></div>
      </dialog>
    </main>
  );
}
