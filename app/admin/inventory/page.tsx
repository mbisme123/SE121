"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { inventoryCategories, normalizeInventorySearch, type InventoryItem } from "../../../lib/inventory";
import { money } from "../../../lib/catalog";

type ColorDraft = { key: string; name: string; hex: string; imageId?: string; preview: string; file?: File };
const colorOptions = [
  { name: "Đen", hex: "#000000" }, { name: "Trắng", hex: "#ffffff" },
  { name: "Đỏ", hex: "#ef4444" }, { name: "Xanh dương", hex: "#2563eb" },
  { name: "Xanh lá", hex: "#16a34a" },
  { name: "Hồng", hex: "#ec4899" }, { name: "Vàng", hex: "#eab308" },
];

export default function InventoryPage() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [search, setSearch] = useState("");
  const [draftSearch, setDraftSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [colors, setColors] = useState<ColorDraft[]>([]);
  const [editorVersion, setEditorVersion] = useState(0);
  const editor = useRef<HTMLDialogElement>(null);
  const removal = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`/api/admin/inventory?${new URLSearchParams({ q: search, page: String(page) })}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error?.message || "Không thể tải kho hàng.");
        if (page > body.data.totalPages) { setPage(body.data.totalPages); return; }
        setItems(body.data.items);
        setTotal(body.data.total);
        setTotalPages(body.data.totalPages);
      })
      .catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Không thể tải kho hàng."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [search, page, refresh]);

  function openEditor(item: InventoryItem | null) {
    setSelected(item);
    setColors((item?.colors || []).map((color) => ({ key: color.id, imageId: color.id, name: color.name, hex: color.hex, preview: color.imageUrl })));
    setEditorVersion((value) => value + 1);
    setFormError("");
    editor.current?.showModal();
  }

  function chooseImage(key: string, file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setFormError("Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MB.");
      return;
    }
    setFormError("");
    setColors((current) => current.map((color) => color.key === key ? { ...color, file } : color));
    const reader = new FileReader();
    reader.onload = () => setColors((current) => current.map((color) => color.key === key && color.file === file ? { ...color, preview: String(reader.result) } : color));
    reader.onerror = () => setFormError("Không thể đọc ảnh. Vui lòng chọn lại tệp.");
    reader.readAsDataURL(file);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (colors.some((color) => !color.file && !color.imageId)) {
      setFormError("Vui lòng chọn ảnh tương ứng cho từng màu.");
      return;
    }
    if (new Set(colors.map((color) => normalizeInventorySearch(color.name))).size !== colors.length || new Set(colors.map((color) => color.hex)).size !== colors.length) {
      setFormError("Tên màu và mã màu không được trùng nhau.");
      return;
    }
    if (colors.reduce((size, color) => size + (color.file?.size || 0), 0) >= 25 * 1024 * 1024) {
      setFormError("Tổng dung lượng ảnh phải dưới 25 MB.");
      return;
    }
    const submission = new FormData();
    submission.append("data", JSON.stringify({ ...data, quantity: Number(data.quantity), price: Number(data.price), colors: colors.map(({ name, hex, imageId }) => ({ name, hex, imageId })) }));
    colors.forEach((color, index) => { if (color.file) submission.append(`image-${index}`, color.file); });
    setBusy(true);
    setFormError("");
    try {
      const response = await fetch(selected ? `/api/admin/inventory/${selected.id}` : "/api/admin/inventory", {
        method: selected ? "PATCH" : "POST",
        body: submission,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể lưu hàng.");
      editor.current?.close();
      setNotice(`${selected ? "Đã cập nhật" : "Đã thêm"} ${body.data.item.name}.`);
      if (!selected) { setSearch(""); setDraftSearch(""); setPage(1); }
      setRefresh((value) => value + 1);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Không thể lưu hàng.");
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!selected) return;
    setBusy(true);
    setFormError("");
    try {
      const response = await fetch(`/api/admin/inventory/${selected.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể xóa hàng.");
      removal.current?.close();
      setNotice(`Đã xóa ${selected.name}.`);
      setRefresh((value) => value + 1);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Không thể xóa hàng.");
    } finally { setBusy(false); }
  }

  return (
    <main className="admin-dashboard inventory-page">
      <header className="admin-page-heading">
        <div><p className="eyebrow">QUẢN LÝ / HÀNG HÓA</p><h1>Kho hàng.</h1></div>
        <button className="primary-button" onClick={() => openEditor(null)}>Thêm hàng <span aria-hidden="true">+</span></button>
      </header>
      <section className="admin-report" aria-label="Danh sách hàng trong kho">
        <form className="inventory-search" onSubmit={(event) => {
          event.preventDefault();
          setSearch(draftSearch.trim());
          setPage(1);
        }}>
          <label htmlFor="inventory-search">Tìm kiếm hàng</label>
          <div><input id="inventory-search" name="q" type="search" value={draftSearch} onChange={(event) => setDraftSearch(event.target.value)} maxLength={100} placeholder="Tên hàng, loại hàng, chất liệu…" /><button type="submit">Tìm kiếm</button></div>
        </form>
        {notice && <p className="admin-create-success" role="status">{notice}</p>}
        {error ? <div role="alert"><p className="form-error">{error}</p><button onClick={() => setRefresh((value) => value + 1)}>Thử lại</button></div> : loading ? <p role="status">Đang tải kho hàng…</p> : (
          <>
            <p className="inventory-count">{total} mặt hàng{search ? ` phù hợp với “${search}”` : " trong kho"}</p>
            {items.length === 0 ? <p className="inventory-empty">{search ? "Không tìm thấy hàng phù hợp." : "Kho chưa có hàng. Chọn Thêm hàng để bắt đầu."}</p> : (
              <div className="inventory-table-wrap" tabIndex={0} role="region" aria-label="Bảng kho hàng, cuộn ngang khi cần">
                <table className="inventory-table">
                  <thead><tr><th scope="col">Tên hàng</th><th scope="col">Loại hàng</th><th scope="col">Số lượng</th><th scope="col">Giá hàng</th><th scope="col">Thao tác</th></tr></thead>
                  <tbody>{items.map((item) => <tr key={item.id}>
                    <td><strong>{item.name}</strong><div className="inventory-color-list">{(item.colors || []).map((color) => <span key={color.id}><img src={color.imageUrl} alt={`${item.name} — ${color.name}`} loading="lazy" /><i style={{ backgroundColor: color.hex }} aria-hidden="true" />{color.name}</span>)}</div><details><summary>Vải may & lưu ý sử dụng</summary><p><b>Vải may:</b> {item.fabric}</p><p><b>Lưu ý:</b> {item.care}</p></details></td>
                    <td>{item.category}</td><td><span className={item.quantity === 0 ? "inventory-out" : ""}>{item.quantity === 0 ? "Hết hàng" : item.quantity}</span></td><td>{money(item.price)}</td>
                    <td><div className="inventory-actions"><button aria-label={`Chỉnh sửa ${item.name}`} onClick={() => openEditor(item)}>Sửa</button><button className="inventory-delete" aria-label={`Xóa ${item.name}`} onClick={() => { setSelected(item); setFormError(""); removal.current?.showModal(); }}>Xóa</button></div></td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
            {totalPages > 1 && <nav className="inventory-pagination" aria-label="Phân trang kho hàng"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button><span>Trang {page} / {totalPages}</span><button disabled={page === totalPages} onClick={() => setPage(page + 1)}>Trang sau</button></nav>}
          </>
        )}
      </section>
      <dialog className="inventory-dialog" ref={editor} aria-labelledby="inventory-editor-title" onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <div className="inventory-dialog-heading"><h2 id="inventory-editor-title">{selected ? "Chỉnh sửa hàng" : "Thêm hàng mới"}</h2><button type="button" aria-label="Đóng biểu mẫu" disabled={busy} onClick={() => editor.current?.close()}>×</button></div>
        <form key={editorVersion} onSubmit={save}>
          <fieldset disabled={busy} className="admin-form-grid inventory-fields">
            <label className="wide">Tên hàng<input name="name" defaultValue={selected?.name} required minLength={2} maxLength={100} placeholder="Ví dụ: Áo thun cotton" /></label>
            <label>Loại hàng<select name="category" defaultValue={selected?.category || inventoryCategories[0]} required>{inventoryCategories.map((category) => <option key={category}>{category}</option>)}</select></label>
            <label>Số lượng<input name="quantity" type="number" defaultValue={selected?.quantity ?? 0} required min={0} max={1000000} step={1} /></label>
            <label className="wide">Giá hàng (VNĐ)<input name="price" type="number" defaultValue={selected?.price} required min={1} max={1000000000} step={1} placeholder="249000" /></label>
            <label className="wide">Thông tin vải may<textarea name="fabric" defaultValue={selected?.fabric} required maxLength={500} rows={3} placeholder="Ví dụ: 100% cotton, mềm và thoáng mát" /></label>
            <fieldset className="wide inventory-color-editor">
              <legend>Màu sắc và ảnh</legend>
              <p>Chọn trong 7 màu cơ bản. Mỗi màu có một ảnh JPEG, PNG hoặc WebP tối đa 5 MB; tổng tệp dưới 25 MB.</p>
              {colors.map((color, index) => <div className="inventory-color-row" key={color.key}>
                <div className="inventory-color-row-heading"><strong>Màu {index + 1}</strong><button type="button" aria-label={`Bỏ màu ${index + 1}`} onClick={() => setColors((current) => current.filter((entry) => entry.key !== color.key))}>Bỏ màu</button></div>
                <div className="inventory-color-controls">
                  <label>Chọn màu {index + 1}<select value={color.hex} onChange={(event) => {
                    const option = colorOptions.find((entry) => entry.hex === event.target.value);
                    if (option) setColors((current) => current.map((entry) => entry.key === color.key ? { ...entry, ...option } : entry));
                  }}>{colorOptions.map((option) => <option key={option.hex} value={option.hex} disabled={colors.some((entry) => entry.key !== color.key && entry.hex === option.hex)}>{option.name}</option>)}{!colorOptions.some((option) => option.hex === color.hex) && <option value={color.hex} disabled hidden>{color.name} (màu đã lưu)</option>}</select></label>
                </div>
                <label>Ảnh màu {index + 1}<input type="file" accept="image/jpeg,image/png,image/webp" required={!color.imageId} onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file && (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) event.target.value = "";
                  chooseImage(color.key, file);
                }} /></label>
                {color.preview && <img className="inventory-color-preview" src={color.preview} alt={`Ảnh xem trước màu ${color.name || index + 1}`} />}
                {color.imageId && !color.file && <small>Ảnh hiện tại được giữ lại nếu không chọn ảnh mới.</small>}
              </div>)}
              <button className="inventory-add-color" type="button" disabled={colors.length >= colorOptions.length} onClick={() => setColors((current) => [...current, { key: crypto.randomUUID(), ...(colorOptions.find((option) => !current.some((entry) => entry.hex === option.hex)) || colorOptions[0]), preview: "" }])}>+ Thêm màu</button>
            </fieldset>
            <label className="wide">Lưu ý sử dụng<textarea name="care" defaultValue={selected?.care} required maxLength={500} rows={3} placeholder="Ví dụ: Giặt dưới 30°C, không dùng chất tẩy" /></label>
          </fieldset>
          {formError && <p className="form-error" role="alert">{formError}</p>}
          <div className="inventory-dialog-actions"><button type="button" disabled={busy} onClick={() => editor.current?.close()}>Hủy</button><button className="primary-button" type="submit" disabled={busy}>{busy ? "Đang lưu…" : "Lưu hàng"}</button></div>
        </form>
      </dialog>
      <dialog className="inventory-dialog inventory-confirm" ref={removal} aria-labelledby="inventory-delete-title" onCancel={(event) => { if (busy) event.preventDefault(); }}>
        <h2 id="inventory-delete-title">Xóa hàng khỏi kho?</h2><p>Bạn sẽ xóa <strong>{selected?.name}</strong>. Thao tác này không thể hoàn tác.</p>
        {formError && <p className="form-error" role="alert">{formError}</p>}
        <div className="inventory-dialog-actions"><button disabled={busy} onClick={() => removal.current?.close()}>Hủy</button><button className="inventory-delete" disabled={busy} onClick={remove}>{busy ? "Đang xóa…" : "Xác nhận xóa"}</button></div>
      </dialog>
    </main>
  );
}
