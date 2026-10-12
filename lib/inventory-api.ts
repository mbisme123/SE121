import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server.js";
import { cookieValue, error, sameOrigin } from "./auth-api.ts";
import { findUserBySession, getDatabase } from "./auth-server.ts";
import { normalizeInventorySearch, type InventoryItem } from "./inventory.ts";
import { getInventoryColors, readInventorySubmission, replaceInventoryColors } from "./inventory-images.ts";

function authorize(request: Request) {
  if (request.method !== "GET" && !sameOrigin(request))
    return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const user = findUserBySession(cookieValue(request));
  if (!user) return error("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
  if (user.role !== "ADMIN") return error("FORBIDDEN", "Bạn không có quyền quản lý kho.", 403);
  return null;
}

function success(data: unknown, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: { "Cache-Control": "no-store" } });
}

export function listInventory(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const query = new URL(request.url).searchParams;
  const search = query.get("q") || "";
  const page = Number(query.get("page") || 1);
  if (search.length > 100 || !Number.isSafeInteger(page) || page < 1 || page > 1000000)
    return error("VALIDATION_ERROR", "Thông tin tìm kiếm không hợp lệ.", 422);
  try {
    const db = getDatabase();
    const term = normalizeInventorySearch(search);
    const total = (db.prepare("SELECT count(*) AS total FROM inventory WHERE instr(search_text, ?) > 0").get(term) as { total: number }).total;
    const items = db.prepare("SELECT id, name, category, quantity, price, fabric, care FROM inventory WHERE instr(search_text, ?) > 0 ORDER BY rowid DESC LIMIT 20 OFFSET ?")
      .all(term, (page - 1) * 20) as Omit<InventoryItem, "colors">[];
    return success({ items: items.map((item) => ({ ...item, colors: getInventoryColors(item.id) })), total, page, totalPages: Math.max(1, Math.ceil(total / 20)) });
  } catch {
    return error("INVENTORY_FAILED", "Không thể tải kho hàng lúc này.", 500);
  }
}

export async function addInventory(request: Request) {
  const denied = authorize(request);
  if (denied) return denied;
  const submission = await readInventorySubmission(request);
  if (!submission) return error("VALIDATION_ERROR", "Thông tin hàng hoặc màu/ảnh không hợp lệ. Mỗi màu cần một ảnh JPEG, PNG hoặc WebP tối đa 5 MB; tối đa 10 màu, tổng tệp dưới 25 MB.", 422);
  const { input, colors } = submission;
  const item = { id: randomUUID(), ...input };
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO inventory (id, name, category, quantity, price, fabric, care, search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(item.id, item.name, item.category, item.quantity, item.price, item.fabric, item.care,
        normalizeInventorySearch(`${item.name} ${item.category} ${item.fabric} ${item.care}`));
    if (colors) replaceInventoryColors(db, item.id, colors);
    const savedColors = getInventoryColors(item.id);
    db.exec("COMMIT");
    return success({ item: { ...item, colors: savedColors } }, 201);
  } catch {
    db.exec("ROLLBACK");
    return error("INVENTORY_FAILED", "Không thể thêm hàng lúc này.", 500);
  }
}

type ItemContext = { params: Promise<{ id: string }> };

export async function updateInventory(request: Request, context: ItemContext) {
  const denied = authorize(request);
  if (denied) return denied;
  const { id } = await context.params;
  const submission = await readInventorySubmission(request, id);
  if (!submission) return error("VALIDATION_ERROR", "Thông tin màu/ảnh không hợp lệ. Kiểm tra tên màu, ảnh JPEG/PNG/WebP tối đa 5 MB và các trường thông tin hàng.", 422);
  const { input, colors } = submission;
  const db = getDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = db.prepare("UPDATE inventory SET name = ?, category = ?, quantity = ?, price = ?, fabric = ?, care = ?, search_text = ? WHERE id = ?")
      .run(input.name, input.category, input.quantity, input.price, input.fabric, input.care,
        normalizeInventorySearch(`${input.name} ${input.category} ${input.fabric} ${input.care}`), id);
    if (!result.changes) { db.exec("ROLLBACK"); return error("NOT_FOUND", "Hàng không còn trong kho.", 404); }
    if (colors) replaceInventoryColors(db, id, colors);
    const savedColors = getInventoryColors(id);
    db.exec("COMMIT");
    return success({ item: { id, ...input, colors: savedColors } });
  } catch {
    db.exec("ROLLBACK");
    return error("INVENTORY_FAILED", "Không thể cập nhật hàng lúc này.", 500);
  }
}

export async function deleteInventory(request: Request, context: ItemContext) {
  const denied = authorize(request);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    const result = getDatabase().prepare("DELETE FROM inventory WHERE id = ?").run(id);
    if (!result.changes) return error("NOT_FOUND", "Hàng không còn trong kho.", 404);
    return success({ id });
  } catch {
    return error("INVENTORY_FAILED", "Không thể xóa hàng lúc này.", 500);
  }
}

export async function inventoryImage(request: Request, context: ItemContext) {
  const denied = authorize(request);
  if (denied) return denied;
  const { id } = await context.params;
  const row = getDatabase().prepare("SELECT image FROM inventory_colors WHERE id = ?").get(id) as { image: Uint8Array } | undefined;
  if (!row) return error("NOT_FOUND", "Ảnh không tồn tại.", 404);
  return new Response(new Uint8Array(row.image), { headers: {
    "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
}
