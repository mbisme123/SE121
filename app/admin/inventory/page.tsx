"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { inventoryCategories, inventoryGenders, inventorySizes, normalizeInventorySearch, type InventoryItem, type InventorySizeStock } from "../../../lib/inventory";
import { money } from "../../../lib/catalog";

type SizeDraft = { key: string; size: InventorySizeStock["size"]; quantity: string; warningQuantity: string };
type ColorDraft = { key: string; name: string; hex: string; imageId?: string; preview: string; file?: File; sizes: SizeDraft[] };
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
    setColors((item?.colors || []).map((color) => ({ key: color.id, imageId: color.id, name: color.name, hex: color.hex, preview: color.imageUrl, sizes: color.sizes.map(stock => ({key: crypto.randomUUID(), size: stock.size, quantity: String(stock.quantity), warningQuantity: String(stock.warningQuantity)})) })));
    setEditorVersion((value) => value + 1);
    setFormError("");
    editor.current?.showModal();
  }

  function updateSizes(colorKey: string, update: (sizes: SizeDraft[]) => SizeDraft[]) {
    setColors(current => current.map(color => color.key === colorKey ? { ...color, sizes: update(color.sizes) } : color));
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
    if (!colors.length) {
      setFormError("Vui lòng thêm ít nhất một màu và ảnh tương ứng.");
      return;
    }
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
    submission.append("data", JSON.stringify({ ...data, expectedVersion: selected?.version, price: Number(data.price), colors: colors.map(({ name, hex, imageId, sizes }) => ({ name, hex, imageId, sizes: sizes.map(({ size, quantity, warningQuantity }) => ({size, quantity: Number(quantity), warningQuantity: Number(warningQuantity)})) })) }));
    colors.forEach((color, index) => { if (color.file) submission.append(`image-${index}`, color.file); });
    setBusy(true);
    setFormError("");
    try {
      const response = await fetch(selected ? `/api/admin/inventory/${selected.id}` : "/api/admin/inventory", {
        method: selected ? "PATCH" : "POST",
        body: submission,
      });
      const body = await response.json();
      if (body.error?.code === "INVENTORY_CHANGED") setRefresh(value => value + 1);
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
        <div><h1>Kho hàng</h1></div>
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
                    <td><strong>{item.name}</strong><div className="inventory-color-list">{(item.colors || []).map((color) => <span key={color.id}><img src={color.imageUrl} alt={`${item.name} — ${color.name}`} loading="lazy" /><i style={{ backgroundColor: color.hex }} aria-hidden="true" />{color.name}<small>{color.quantity} sản phẩm</small>{color.sizes.map(stock => <small key={stock.size} className={stock.quantity <= stock.warningQuantity ? "inventory-out" : ""}>Size {stock.size}: {stock.quantity === 0 ? "Hết hàng" : `${stock.quantity} sản phẩm`}{stock.quantity <= stock.warningQuantity ? ` · Cảnh báo ≤ ${stock.warningQuantity}` : ` · Ngưỡng: ${stock.warningQuantity}`}</small>)}</span>)}</div><details><summary>Vải may & lưu ý sử dụng</summary><p><b>Vải may:</b> {item.fabric}</p><p><b>Lưu ý:</b> {item.care}</p></details></td>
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
            <label className="wide">Loại hàng<select name="category" defaultValue={selected?.category || inventoryCategories[0]} required>{inventoryCategories.map((category) => <option key={category}>{category}</option>)}</select></label>
            <label className="wide">Giới tính<select name="gender" defaultValue={selected?.gender || "Unisex"} required>{inventoryGenders.map(gender => <option key={gender}>{gender}</option>)}</select></label>
            <label className="wide">Giá hàng (VNĐ)<input name="price" type="number" defaultValue={selected?.price} required min={1} max={1000000000} step={1} placeholder="249000" /></label>
            <label className="wide">Thông tin vải may<textarea name="fabric" defaultValue={selected?.fabric} required maxLength={500} rows={3} placeholder="Ví dụ: 100% cotton, mềm và thoáng mát" /></label>
            <fieldset className="wide inventory-color-editor">
              <legend>Màu sắc, ảnh và size</legend>
              <p>Chọn trong 7 màu cơ bản. Mỗi màu có một ảnh JPEG, PNG hoặc WebP tối đa 5 MB; tổng tệp dưới 25 MB.</p>
              <p>Mỗi size có số lượng và ngưỡng cảnh báo riêng. Cảnh báo khi tồn size nhỏ hơn hoặc bằng ngưỡng. Tổng tồn: {colors.reduce((sum, color) => sum + color.sizes.reduce((count, stock) => count + Number(stock.quantity || 0), 0), 0)} sản phẩm (tối đa 1.000.000).</p>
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
                <fieldset className="inventory-size-editor">
                  <legend>Size của màu {color.name}</legend>
                  {color.sizes.map((stock, sizeIndex) => <div className="inventory-size-row" key={stock.key}>
                    <label>Size đồ<select aria-label={`Size đồ màu ${color.name} dòng ${sizeIndex + 1}`} value={stock.size} onChange={event => updateSizes(color.key, sizes => sizes.map(entry => entry.key === stock.key ? { ...entry, size: event.target.value as SizeDraft["size"] } : entry))}>
                      {inventorySizes.map(size => <option key={size} disabled={color.sizes.some(entry => entry.key !== stock.key && entry.size === size)}>{size}</option>)}
                    </select></label>
                    <label>Số lượng<input aria-label={`Số lượng size ${stock.size} màu ${color.name}`} type="number" value={stock.quantity} required min={0} max={1000000} step={1} onChange={event => updateSizes(color.key, sizes => sizes.map(entry => entry.key === stock.key ? {...entry, quantity: event.target.value} : entry))} /></label>
                    <label>Ngưỡng cảnh báo<input aria-label={`Ngưỡng cảnh báo size ${stock.size} màu ${color.name}`} type="number" value={stock.warningQuantity} required min={0} max={1000000} step={1} onChange={event => updateSizes(color.key, sizes => sizes.map(entry => entry.key === stock.key ? {...entry, warningQuantity: event.target.value} : entry))} /></label>
                    <button type="button" disabled={color.sizes.length === 1} aria-label={`Bỏ size ${stock.size} màu ${color.name}`} onClick={() => updateSizes(color.key, sizes => sizes.filter(entry => entry.key !== stock.key))}>Bỏ size</button>
                  </div>)}
                  <button className="inventory-add-color" type="button" disabled={color.sizes.length >= inventorySizes.length} onClick={() => updateSizes(color.key, sizes => [...sizes, {key: crypto.randomUUID(), size: inventorySizes.find(size => !sizes.some(entry => entry.size === size))!, quantity: "0", warningQuantity: "5"}])}>+ Thêm size màu {color.name}</button>
                </fieldset>
                {color.preview && <img className="inventory-color-preview" src={color.preview} alt={`Ảnh xem trước màu ${color.name || index + 1}`} />}
                {color.imageId && !color.file && <small>Ảnh hiện tại được giữ lại nếu không chọn ảnh mới.</small>}
              </div>)}
              <button className="inventory-add-color" type="button" disabled={colors.length >= colorOptions.length} onClick={() => setColors((current) => [...current, { key: crypto.randomUUID(), ...(colorOptions.find((option) => !current.some((entry) => entry.hex === option.hex)) || colorOptions[0]), preview: "", sizes: [{key: crypto.randomUUID(),size:"M",quantity: String(!current.length && !selected?.colors.length ? selected?.quantity || 0 : 0),warningQuantity:"5"}] }])}>+ Thêm màu</button>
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
