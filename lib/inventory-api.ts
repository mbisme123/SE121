import { NextResponse } from "next/server.js";
import { cookieValue, error, sameOrigin } from "./http.ts";
import { authService } from "./auth-server.ts";
import { inventoryService, inventoryImages } from "./inventory-backend.ts";
import { readInventorySubmission } from "./inventory-images.ts";
import { InventoryChangedError, InventoryReviewHoldError } from "./inventory.ts";

async function authorize(request: Request) {
  if (request.method !== "GET" && !sameOrigin(request))
    return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const user = await authService.session(cookieValue(request));
  if (!user) return error("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
  if (user.role !== "ADMIN") return error("FORBIDDEN", "Bạn không có quyền quản lý kho.", 403);
  return null;
}

function success(data: unknown, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function listInventory(request: Request) {
  const denied = await authorize(request);
  if (denied) return denied;
  const query = new URL(request.url).searchParams;
  const search = query.get("q") || "";
  const page = Number(query.get("page") || 1);
  if (search.length > 100 || !Number.isSafeInteger(page) || page < 1 || page > 1000000)
    return error("VALIDATION_ERROR", "Thông tin tìm kiếm không hợp lệ.", 422);
  try {
    return success(await inventoryService.list(search, page));
  } catch {
    return error("INVENTORY_FAILED", "Không thể tải kho hàng lúc này.", 500);
  }
}

export async function addInventory(request: Request) {
  const denied = await authorize(request);
  if (denied) return denied;
  const submission = await readInventorySubmission(request);
  if (!submission) return error("VALIDATION_ERROR", "Mỗi màu cần ít nhất một size S/M/L/XL, không trùng size. Số lượng và ngưỡng cảnh báo của từng size phải là số nguyên từ 0 đến 1.000.000, tổng tồn không quá 1.000.000. Mỗi màu cần ảnh JPEG/PNG/WebP tối đa 5 MB, tổng tệp dưới 25 MB.", 422);
  try {
    return success({ item: await inventoryService.create(submission) }, 201);
  } catch {
    return error("INVENTORY_FAILED", "Không thể thêm hàng lúc này.", 500);
  }
}

type ItemContext = { params: Promise<{ id: string }> };

export async function updateInventory(request: Request, context: ItemContext) {
  const denied = await authorize(request);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    const submission = await readInventorySubmission(request, id);
    if (!submission) return error("VALIDATION_ERROR", "Mỗi màu cần ít nhất một size S/M/L/XL, không trùng size. Số lượng và ngưỡng cảnh báo của từng size phải là số nguyên từ 0 đến 1.000.000, tổng tồn không quá 1.000.000; ảnh JPEG/PNG/WebP tối đa 5 MB.", 422);
    const item = await inventoryService.update(id, submission);
    if (!item) return error("NOT_FOUND", "Hàng không còn trong kho.", 404);
    return success({ item });
  } catch (cause) {
    if (cause instanceof InventoryReviewHoldError) return error("INVENTORY_REVIEW_HOLD", cause.message, 409);
    if (cause instanceof InventoryChangedError) return error("INVENTORY_CHANGED", "Hàng đã thay đổi kể từ khi mở biểu mẫu. Vui lòng đóng và mở lại để chỉnh sửa dữ liệu mới nhất.", 409);
    return error("INVENTORY_FAILED", "Không thể cập nhật hàng lúc này.", 500);
  }
}

export async function deleteInventory(request: Request, context: ItemContext) {
  const denied = await authorize(request);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    if (!await inventoryService.delete(id)) return error("NOT_FOUND", "Hàng không còn trong kho.", 404);
    return success({ id });
  } catch (cause) {
    if (cause instanceof InventoryReviewHoldError) return error("INVENTORY_REVIEW_HOLD", cause.message, 409);
    return error("INVENTORY_FAILED", "Không thể xóa hàng lúc này.", 500);
  }
}

export async function inventoryImage(request: Request, context: ItemContext) {
  const denied = await authorize(request);
  if (denied) return denied;
  const { id } = await context.params;
  const image = await inventoryImages.image(id);
  if (!image) return error("NOT_FOUND", "Ảnh không tồn tại.", 404);
  return new Response(new Uint8Array(image), { headers: {
    "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
}
