import { paymentRepository } from "./payment-repository.ts";
import { authService } from "./auth-server.ts";
import { cookieValue, error, noStore } from "./http.ts";
import { isDemoLanMode, isVnpayDemo } from "./vnpay-demo.ts";

export async function paymentStatusGET(request: Request) {
  const user = await authService.session(cookieValue(request));
  if (!user) return error("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
  if (user.role !== "CUSTOMER") return error("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  const query = new URL(request.url).searchParams;
  const ref = query.get("txnRef");
  if ([...query.keys()].length !== 1 || !ref || !/^[A-Za-z0-9]{1,100}$/.test(ref)) return error("NOT_FOUND", "Không tìm thấy giao dịch.", 404);
  try {
    const status = await paymentRepository.ownedStatus(user.id, ref);
    return status ? Response.json({ok:true,data:status}, {headers:noStore()}) : error("NOT_FOUND", "Không tìm thấy giao dịch.", 404);
  } catch { return error("PAYMENT_FAILED", "Không thể xem trạng thái giao dịch.", 500); }
}
export function vnpayAvailabilityGET() {
  const available = isVnpayDemo(process.env);
  return Response.json({ available, demo: available, mode: isDemoLanMode(process.env) ? "lan" : "localhost" }, { headers: noStore() });
}
