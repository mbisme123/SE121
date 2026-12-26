"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createBrowserUuid } from "../../../lib/browser-id";
import { inventoryCategories, inventoryGenders, inventorySizes, normalizeInventorySearch, type InventoryItem, type InventorySizeStock } from "../../../lib/inventory";

type SizeDraft = { key: string; size: InventorySizeStock["size"]; quantity: string; warningQuantity: string };
type ColorDraft = { key: string; name: string; hex: string; imageId?: string; preview: string; file?: File; sizes: SizeDraft[] };
const colorOptions = [
  { name: "Đen", hex: "#000000" }, { name: "Trắng", hex: "#ffffff" },
  { name: "Đỏ", hex: "#ef4444" }, { name: "Xanh dương", hex: "#2563eb" },
  { name: "Xanh lá", hex: "#16a34a" },
  { name: "Hồng", hex: "#ec4899" }, { name: "Vàng", hex: "#eab308" },
];

type Props = {
  item: InventoryItem | null;
  onClose(): void;
  onSaved(name: string): void;
  onConflict(): void;
};

export function InventoryProductForm({ item, onClose, onSaved, onConflict }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [colors, setColors] = useState<ColorDraft[]>(() => (item?.colors ?? []).map(color => ({
    key: color.id,
    imageId: color.id,
    name: color.name,
    hex: color.hex,
    preview: color.imageUrl,
    sizes: color.sizes.map(stock => ({
      key: stock.size,
      size: stock.size,
      quantity: String(stock.quantity),
      warningQuantity: String(stock.warningQuantity),
    })),
  })));

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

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
    submission.append("data", JSON.stringify({ ...data, expectedVersion: item?.version, price: Number(data.price), colors: colors.map(({ name, hex, imageId, sizes }) => ({ name, hex, imageId, sizes: sizes.map(({ size, quantity, warningQuantity }) => ({size, quantity: Number(quantity), warningQuantity: Number(warningQuantity)})) })) }));
    colors.forEach((color, index) => { if (color.file) submission.append(`image-${index}`, color.file); });
    setBusy(true);
    setFormError("");
    try {
      const response = await fetch(item ? `/api/admin/inventory/${item.id}` : "/api/admin/inventory", {
        method: item ? "PATCH" : "POST",
        body: submission,
      });
      const body = await response.json();
      if (body.error?.code === "INVENTORY_CHANGED") onConflict();
      if (!response.ok) throw new Error(body.error?.message || "Không thể lưu hàng.");
      dialog.current?.close();
      onSaved(body.data.item.name);
    } catch (reason) {
      setFormError(reason instanceof Error ? reason.message : "Không thể lưu hàng.");
    } finally { setBusy(false); }
  }

  return (
    <dialog className="inventory-dialog" ref={dialog} onClose={onClose} aria-labelledby="inventory-editor-title" onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <div className="inventory-dialog-heading"><h2 id="inventory-editor-title">{item ? "Chỉnh sửa hàng" : "Thêm hàng mới"}</h2><button type="button" aria-label="Đóng biểu mẫu" disabled={busy} onClick={() => dialog.current?.close()}>×</button></div>
      <form onSubmit={save}>
        <fieldset disabled={busy} className="admin-form-grid inventory-fields">
          <label className="wide">Tên hàng<input name="name" defaultValue={item?.name} required minLength={2} maxLength={100} placeholder="Ví dụ: Áo thun cotton" /></label>
          <label className="wide">Loại hàng<select name="category" defaultValue={item?.category || inventoryCategories[0]} required>{inventoryCategories.map((category) => <option key={category}>{category}</option>)}</select></label>
          <label className="wide">Giới tính<select name="gender" defaultValue={item?.gender || "Unisex"} required>{inventoryGenders.map(gender => <option key={gender}>{gender}</option>)}</select></label>
          <label className="wide">Giá hàng (VNĐ)<input name="price" type="number" defaultValue={item?.price} required min={1} max={1000000000} step={1} placeholder="249000" /></label>
          <label className="wide">Thông tin vải may<textarea name="fabric" defaultValue={item?.fabric} required maxLength={500} rows={3} placeholder="Ví dụ: 100% cotton, mềm và thoáng mát" /></label>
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
                <button className="inventory-add-color" type="button" disabled={color.sizes.length >= inventorySizes.length} onClick={() => updateSizes(color.key, sizes => [...sizes, {key: createBrowserUuid(crypto), size: inventorySizes.find(size => !sizes.some(entry => entry.size === size))!, quantity: "0", warningQuantity: "5"}])}>+ Thêm size màu {color.name}</button>
              </fieldset>
              {color.preview && <img className="inventory-color-preview" src={color.preview} alt={`Ảnh xem trước màu ${color.name || index + 1}`} />}
              {color.imageId && !color.file && <small>Ảnh hiện tại được giữ lại nếu không chọn ảnh mới.</small>}
            </div>)}
            <button className="inventory-add-color" type="button" disabled={colors.length >= colorOptions.length} onClick={() => setColors((current) => [...current, { key: createBrowserUuid(crypto), ...(colorOptions.find((option) => !current.some((entry) => entry.hex === option.hex)) || colorOptions[0]), preview: "", sizes: [{key: createBrowserUuid(crypto),size:"M",quantity: String(!current.length && !item?.colors.length ? item?.quantity || 0 : 0),warningQuantity:"5"}] }])}>+ Thêm màu</button>
          </fieldset>
          <label className="wide">Lưu ý sử dụng<textarea name="care" defaultValue={item?.care} required maxLength={500} rows={3} placeholder="Ví dụ: Giặt dưới 30°C, không dùng chất tẩy" /></label>
        </fieldset>
        {formError && <p className="form-error" role="alert">{formError}</p>}
        <div className="inventory-dialog-actions"><button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button><button className="primary-button" type="submit" disabled={busy}>{busy ? "Đang lưu…" : "Lưu hàng"}</button></div>
      </form>
    </dialog>
  );
}
