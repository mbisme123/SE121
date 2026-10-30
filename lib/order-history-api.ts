import { NextResponse } from "next/server.js";
import { authService } from "./auth-server.ts";
import { orderHistoryService } from "./order-backend.ts";
import { cookieValue, error, noStore } from "./http.ts";

async function authorize(request: Request, admin: boolean) {
  const user = await authService.session(cookieValue(request));
  if (!user) return error("UNAUTHORIZED", "Vui lòng đăng nhập để xem lịch sử mua hàng.", 401);
  if (user.role !== (admin ? "ADMIN" : "CUSTOMER")) return error("FORBIDDEN", "Bạn không có quyền xem lịch sử này.", 403);
  return user;
}
function success(data: unknown) { return NextResponse.json({ ok: true, data }, { headers: noStore() }); }
function failed() { return error("ORDER_HISTORY_FAILED", "Không thể tải lịch sử mua hàng lúc này.", 500); }

async function list(request: Request, admin: boolean) {
  try {
    const user = await authorize(request, admin);
    if (user instanceof Response) return user;
    const result = await orderHistoryService.list(user, new URL(request.url).searchParams);
    return result ? success(result) : error("VALIDATION_ERROR", "Kiểm tra ngày, trang và bộ lọc. Không lặp hoặc thêm tham số không được hỗ trợ.", 422);
  } catch { return failed(); }
}

type Context = { params: Promise<{ id: string }> };
async function detail(request: Request, context: Context, admin: boolean) {
  try {
    const user = await authorize(request, admin);
    if (user instanceof Response) return user;
    if (new URL(request.url).searchParams.size) return error("VALIDATION_ERROR", "Chi tiết đơn không nhận bộ lọc.", 422);
    const { id } = await context.params;
    const order = await orderHistoryService.detail(user, id);
    return order ? success({ order }) : error("NOT_FOUND", "Không tìm thấy đơn hàng.", 404);
  } catch { return failed(); }
}

export function listCustomerOrders(request: Request) { return list(request, false); }
export function listAdminOrders(request: Request) { return list(request, true); }
export function customerOrderDetail(request: Request, context: Context) { return detail(request, context, false); }
export function adminOrderDetail(request: Request, context: Context) { return detail(request, context, true); }
