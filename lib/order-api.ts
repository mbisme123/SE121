import { NextResponse } from "next/server.js";
import { authService } from "./auth-server.ts";
import { getCheckoutPaymentRedirect, orderService } from "./order-backend.ts";
import { cookieValue, error, noStore, readJson, sameOrigin } from "./http.ts";
import { OrderConflict, PriceChangedError } from "./orders.ts";
import { demoPaymentPath, type OrderPlacementContext } from "./payment.ts";

export async function placeOrder(request: Request) {
  if (!sameOrigin(request)) return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const user = await authService.session(cookieValue(request));
  if (!user) return error("UNAUTHORIZED", "Vui lòng đăng nhập tài khoản khách hàng để đặt hàng.", 401);
  if (user.role !== "CUSTOMER") return error("FORBIDDEN", "Vui lòng dùng tài khoản khách hàng để đặt hàng.", 403);
  const expectedCustomer = request.headers.get("X-Checkout-Customer-Id");
  if (expectedCustomer !== null && expectedCustomer !== user.id)
    return error("CHECKOUT_ACCOUNT_CHANGED", "Tài khoản đã thay đổi. Vui lòng đăng nhập lại tài khoản đang xác nhận đơn.", 409);
  try {
    const input = await readJson(request, 20000);
    let context: OrderPlacementContext | undefined;
    if (input && typeof input === "object" && (input as Record<string, unknown>).paymentMethod === "VNPAY") {
      const createPaymentRedirect = getCheckoutPaymentRedirect();
      if (!createPaymentRedirect) return error("PAYMENT_UNAVAILABLE", "Chuyển khoản giả lập hiện chưa khả dụng.", 503);
      context = { now: Date.now(), createPaymentRedirect };
    }
    const result = await orderService.place(user, input, context);
    if (!result) return error("VALIDATION_ERROR", "Kiểm tra thông tin giao hàng, màu, size và số lượng (1–10 mỗi lựa chọn, tối đa 50 lựa chọn).", 422);
    const payment = result.payment;
    const data = payment ? { ...result, payment: { ...payment, paymentUrl: demoPaymentPath(payment.txnRef) } } : result;
    return NextResponse.json({ ok: true, data }, { status: result.replayed ? 200 : 201, headers: noStore() });
  } catch (cause) {
    if (cause instanceof PriceChangedError) return error("PRICE_CHANGED", cause.message, 409);
    if (cause instanceof OrderConflict) return error(cause.code, cause.message, 409);
    return error("ORDER_FAILED", "Chưa thể xác nhận đơn hàng. Vui lòng thử lại.", 500);
  }
}
