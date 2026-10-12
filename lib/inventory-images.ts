import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { DatabaseSync } from "node:sqlite";
import { readJson } from "./auth-api.ts";
import { getDatabase } from "./auth-server.ts";
import { normalizeInventorySearch, parseInventoryInput } from "./inventory.ts";

type StoredColor = { id: string; name: string; hex: string; image: Uint8Array };
const formats: Record<string, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };
const maxBody = 25 * 1024 * 1024;

export function getInventoryColors(itemId: string) {
  return (getDatabase().prepare("SELECT id, name, hex FROM inventory_colors WHERE inventory_id = ? ORDER BY rowid").all(itemId) as Omit<StoredColor, "image">[])
    .map((color) => ({ ...color, imageUrl: `/api/admin/inventory/images/${color.id}` }));
}

export function replaceInventoryColors(db: DatabaseSync, itemId: string, colors: StoredColor[]) {
  db.prepare("DELETE FROM inventory_colors WHERE inventory_id = ?").run(itemId);
  const insert = db.prepare("INSERT INTO inventory_colors (id, inventory_id, name, hex, image) VALUES (?, ?, ?, ?, ?)");
  for (const color of colors) insert.run(color.id, itemId, color.name, color.hex, color.image);
}

export async function readInventorySubmission(request: Request, itemId?: string) {
  try {
    let raw: unknown;
    let form: FormData | undefined;
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (Number(request.headers.get("content-length")) > maxBody) return null;
      const reader = request.body?.getReader();
      if (!reader) return null;
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBody) { await reader.cancel(); return null; }
        chunks.push(value);
      }
      form = await new Request(request.url, {
        method: "POST", headers: { "Content-Type": request.headers.get("content-type")! },
        body: new Uint8Array(Buffer.concat(chunks)),
      }).formData();
      const metadata = form.get("data");
      if (typeof metadata !== "string" || metadata.length > 12000) return null;
      raw = JSON.parse(metadata);
    } else raw = await readJson(request, 12000);
    const input = parseInventoryInput(raw);
    if (!input) return null;
    const rawColors = (raw as Record<string, unknown>).colors;
    if (rawColors === undefined) return { input, colors: undefined };
    if (!Array.isArray(rawColors) || rawColors.length > 10) return null;
    const colors: StoredColor[] = [];
    const names = new Set<string>();
    const codes = new Set<string>();
    for (let index = 0; index < rawColors.length; index++) {
      const color = rawColors[index];
      if (!color || typeof color !== "object" || Array.isArray(color)) return null;
      const name = typeof color.name === "string" ? color.name.trim() : "";
      const hex = typeof color.hex === "string" ? color.hex.toLowerCase() : "";
      const nameKey = normalizeInventorySearch(name);
      if (!name || name.length > 40 || !/^#[0-9a-f]{6}$/.test(hex) || names.has(nameKey) || codes.has(hex)) return null;
      names.add(nameKey);
      codes.add(hex);
      const file = form?.get(`image-${index}`);
      if (file instanceof File && file.size > 0) {
        if (!formats[file.type] || file.size > 5 * 1024 * 1024) return null;
        const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 20000000, failOn: "warning" });
        const details = await image.metadata();
        if (details.format !== formats[file.type] || (details.pages || 1) > 1) return null;
        const encoded = await image.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
        colors.push({ id: randomUUID(), name, hex, image: encoded });
      } else {
        if (!itemId || typeof color.imageId !== "string") return null;
        if (colors.some((existing) => existing.id === color.imageId)) return null;
        const original = getDatabase().prepare("SELECT image FROM inventory_colors WHERE id = ? AND inventory_id = ?").get(color.imageId, itemId) as { image: Uint8Array } | undefined;
        if (!original) return null;
        colors.push({ id: color.imageId, name, hex, image: original.image });
      }
    }
    return { input, colors };
  } catch { return null; }
}
