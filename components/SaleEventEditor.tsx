"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { money } from "../lib/catalog";
import { calculateSalePrice, type AdminSaleEvent, type AdminSaleEventProduct, type SaleEventOverlapWarning } from "../lib/sale-events";
import type { InventoryItem } from "../lib/inventory";

type Props = {
  event: AdminSaleEvent | null;
  onClose: () => void;
  onSaved: (message: string, warnings: SaleEventOverlapWarning[]) => void;
};

function vietnamInput(epoch: number) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(epoch);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}T${value.hour}:${value.minute}`;
}

function vietnamEpoch(value: FormDataEntryValue | null) {
  return Date.parse(`${String(value)}:00+07:00`);
}

export function SaleEventEditor({ event, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const [products, setProducts] = useState<AdminSaleEventProduct[]>(event?.products || []);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<InventoryItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [banner, setBanner] = useState<File>();
  const [preview, setPreview] = useState(event?.bannerUrl || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    queueMicrotask(() => title.current?.focus());
  }, []);

  useEffect(() => {
    if (!banner) return;
    const url = URL.createObjectURL(banner);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [banner]);

  async function searchProducts() {
    setSearching(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/inventory?${new URLSearchParams({ q: query.trim(), page: "1" })}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể tìm sản phẩm.");
      setResults(body.data.items);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể tìm sản phẩm.");
    } finally { setSearching(false); }
  }

  function addProduct(item: InventoryItem) {
    if (products.length >= 100 || products.some(product => product.productId === item.id)) return;
    setProducts(current => [...current, { productId: item.id, productName: item.name, basePrice: item.price, discountPercent: 10 }]);
  }

  async function save(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    const values = new FormData(submitEvent.currentTarget);
    const enabled = values.get("enabled") === "on";
    if (enabled && products.length === 0) {
      setError("Event đang bật cần ít nhất một sản phẩm.");
      return;
    }
    if (!event && !banner) {
      setError("Vui lòng chọn banner Event.");
      return;
    }
    const startsAt = vietnamEpoch(values.get("startsAt"));
    const endsAt = vietnamEpoch(values.get("endsAt"));
    if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || startsAt >= endsAt) {
      setError("Thời gian kết thúc phải sau thời gian bắt đầu.");
      return;
    }
    const data = {
      title: String(values.get("title") || ""),
      description: String(values.get("description") || "") || null,
      startsAt, endsAt, enabled,
      products: products.map(({ productId, discountPercent }) => ({ productId, discountPercent })),
    };
    const submission = new FormData();
    submission.append("data", JSON.stringify(data));
    if (banner) submission.append("banner", banner);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(event ? `/api/admin/events/${event.id}` : "/api/admin/events", {
        method: event ? "PATCH" : "POST", body: submission,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể lưu Event.");
      dialog.current?.close();
      onSaved(`${event ? "Đã cập nhật" : "Đã tạo"} ${body.data.event.title}.`, Array.isArray(body.data.warnings) ? body.data.warnings : []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể lưu Event.");
    } finally { setBusy(false); }
  }

  const now = Date.now();
  function salePreview(product: AdminSaleEventProduct) {
    return Number.isInteger(product.discountPercent) && product.discountPercent >= 1 && product.discountPercent <= 99
      ? money(calculateSalePrice(product.basePrice, product.discountPercent))
      : "—";
  }
  return (
    <dialog ref={dialog} className="inventory-dialog event-dialog" aria-labelledby="event-editor-title"
      onClose={onClose} onCancel={cancelEvent => { if (busy) cancelEvent.preventDefault(); }}>
      <div className="inventory-dialog-heading">
        <h2 id="event-editor-title">{event ? "Chỉnh sửa Event giảm giá" : "Tạo Event giảm giá"}</h2>
        <button type="button" aria-label="Đóng biểu mẫu" disabled={busy} onClick={() => dialog.current?.close()}>×</button>
      </div>
      <form onSubmit={save}>
        <fieldset className="admin-form-grid event-fields" disabled={busy}>
          <label className="wide">Tên Event<input ref={title} name="title" defaultValue={event?.title} required minLength={2} maxLength={100} /></label>
          <label className="wide">Mô tả<textarea name="description" defaultValue={event?.description || ""} maxLength={500} rows={3} /></label>
          <label>Bắt đầu<input name="startsAt" type="datetime-local" defaultValue={vietnamInput(event?.startsAt || now + 3_600_000)} required /></label>
          <label>Kết thúc<input name="endsAt" type="datetime-local" defaultValue={vietnamInput(event?.endsAt || now + 90_000_000)} required /></label>
          <label className="wide event-enabled"><input name="enabled" type="checkbox" defaultChecked={event?.enabled ?? true} /> Bật Event sau khi lưu</label>
          <label className="wide">Banner Event<input type="file" accept="image/jpeg,image/png,image/webp" required={!event} onChange={changeEvent => {
            const file = changeEvent.target.files?.[0];
            if (file && (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
              changeEvent.target.value = "";
              setError("Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MB.");
              return;
            }
            setError("");
            setBanner(file);
          }} /></label>
          {preview && <img className="event-banner-preview wide" src={preview} alt="Xem trước banner Event" />}
        </fieldset>

        <section className="event-picker" aria-labelledby="event-products-title">
          <div className="event-picker-heading"><h3 id="event-products-title">Sản phẩm giảm giá</h3><span>{products.length}/100</span></div>
          <div className="inventory-search">
            <label htmlFor="event-product-search">Tìm sản phẩm</label>
            <div><input id="event-product-search" type="search" value={query} maxLength={100} onChange={changeEvent => setQuery(changeEvent.target.value)} onKeyDown={keyEvent => { if (keyEvent.key === "Enter") { keyEvent.preventDefault(); void searchProducts(); } }} /><button type="button" disabled={searching} onClick={() => void searchProducts()}>{searching ? "Đang tìm…" : "Tìm sản phẩm"}</button></div>
          </div>
          {results.length > 0 && <ul className="event-search-results">{results.map(item => {
            const selected = products.some(product => product.productId === item.id);
            return <li key={item.id}><span><strong>{item.name}</strong><small>{money(item.price)}</small></span><button type="button" disabled={selected || products.length >= 100} onClick={() => addProduct(item)}>{selected ? "Đã thêm" : `Thêm ${item.name}`}</button></li>;
          })}</ul>}
          {products.length === 0 ? <p className="event-products-empty">Chưa chọn sản phẩm.</p> : <ul className="event-selected-products">{products.map(product => <li key={product.productId}>
            <span><strong>{product.productName}</strong><small>{money(product.basePrice)}</small></span>
            <label>Giảm giá cho {product.productName} (%)<input type="number" min={1} max={99} step={1} value={product.discountPercent} onChange={changeEvent => setProducts(current => current.map(entry => entry.productId === product.productId ? { ...entry, discountPercent: Number(changeEvent.target.value) } : entry))} /></label>
            <span className="event-sale-preview">Giá sau giảm: <strong>{salePreview(product)}</strong></span>
            <button type="button" aria-label={`Bỏ ${product.productName}`} onClick={() => setProducts(current => current.filter(entry => entry.productId !== product.productId))}>Bỏ</button>
          </li>)}</ul>}
        </section>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="inventory-dialog-actions"><button type="button" disabled={busy} onClick={() => dialog.current?.close()}>Hủy</button><button className="primary-button" type="submit" disabled={busy}>{busy ? "Đang lưu…" : "Lưu Event"}</button></div>
      </form>
    </dialog>
  );
}
