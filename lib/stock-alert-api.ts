import { NextResponse } from "next/server.js";
import { authService, stockAlertService } from "./backend.ts";
import { cookieValue, error } from "./http.ts";

export async function stockAlertsGET(request: Request) {
  let response: Response;
  try {
    const user = await authService.session(cookieValue(request));
    if (!user) response = error("UNAUTHORIZED", "Vui lòng đăng nhập để xem cảnh báo kho.", 401);
    else if (user.role !== "ADMIN") response = error("FORBIDDEN", "Cảnh báo tồn kho chỉ dành cho quản trị viên.", 403);
    else {
      const data = await stockAlertService.list(new URL(request.url).searchParams);
      response = data ? NextResponse.json({ ok: true, data }) : error("VALIDATION_ERROR", "Trang không hợp lệ hoặc có tham số không được hỗ trợ.", 422);
    }
  } catch { response = error("STOCK_ALERT_FAILED", "Không thể tải cảnh báo tồn kho lúc này. Vui lòng thử lại.", 500); }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
