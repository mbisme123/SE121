import { NextResponse } from "next/server.js";
import { authService } from "./auth-server.ts";
import { orderHistoryService, orderLifecycleService } from "./order-backend.ts";
import { OrderLifecycleConflict, OrderLifecycleForbidden, parseOrderUpdate } from "./order-lifecycle.ts";
import { cookieValue, error, noStore, readJson, sameOrigin } from "./http.ts";

type Context = { params: Promise<{ id: string }> };
async function update(request: Request, context: Context, admin: boolean) {
  try {
    if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
    const actor = await authService.session(cookieValue(request));
    if (!actor) return error("UNAUTHORIZED", "Vui lòng đăng nhập để cập nhật đơn.", 401);
    if (actor.role !== (admin ? "ADMIN" : "CUSTOMER")) return error("FORBIDDEN", "Bạn không có quyền cập nhật đơn này.", 403);
    const { id } = await context.params;
    const input = parseOrderUpdate(await readJson(request));
    if (!input || !id || id.length > 100 || new URL(request.url).searchParams.size)
      return error("VALIDATION_ERROR", "Chỉ gửi một trạng thái đơn hoặc xác nhận thu tiền hợp lệ.", 422);
    if (!await orderLifecycleService.change(actor, id, input)) return error("NOT_FOUND", "Không tìm thấy đơn hàng.", 404);
    return NextResponse.json({ ok: true, data: { order: await orderHistoryService.detail(actor, id) } }, { headers: noStore() });
  } catch (cause) {
    if (cause instanceof OrderLifecycleConflict) return error("ORDER_STATE_CONFLICT", cause.message, 409);
    if (cause instanceof OrderLifecycleForbidden) return error("FORBIDDEN", cause.message, 403);
    return error("ORDER_UPDATE_FAILED", "Chưa thể cập nhật đơn. Vui lòng thử lại cùng thao tác.", 500);
  }
}
export function customerOrderUpdate(request: Request, context: Context) { return update(request, context, false); }
export function adminOrderUpdate(request: Request, context: Context) { return update(request, context, true); }
