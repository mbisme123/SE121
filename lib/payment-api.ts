import { loadVnpayConfig, verifyVnpayCallback } from "./vnpay.ts";
import { paymentRepository } from "./payment-repository.ts";
import { authService } from "./auth-server.ts";
import { cookieValue, error, noStore } from "./http.ts";
import { createHash, timingSafeEqual } from "node:crypto";
import { runPaymentReconciliation } from "./payment-operations.ts";
import { createVnpayGateway } from "./payment-gateway.ts";
import { isVnpayDemo } from "./vnpay-demo.ts";

const messages = {"00":"Confirm Success", "01":"Order not found", "02":"Order already confirmed", "04":"Invalid amount", "97":"Invalid signature", "99":"Unknown error"} as const;
function response(code: keyof typeof messages) {
  return Response.json({ RspCode: code, Message: messages[code] }, { headers: { "Cache-Control": "no-store" } });
}
export async function vnpayIpnGET(request: Request) {
  let callback: ReturnType<typeof verifyVnpayCallback>;
  let config;
  try { config = loadVnpayConfig(process.env); } catch { return response("99"); }
  if (!config) return response("99");
  try {
    if (request.url.length > 8192) return response("97");
    callback = verifyVnpayCallback(config, new URL(request.url).searchParams);
  } catch { return response("97"); }
  try { return response(await paymentRepository.applyIpn(callback, Date.now())); }
  catch { return response("99"); }
}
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
  try { return Response.json({available:!!loadVnpayConfig(process.env) && !!process.env.PAYMENT_CRON_SECRET,demo:isVnpayDemo(process.env)}, {headers:noStore()}); }
  catch { return Response.json({available:false}, {headers:noStore()}); }
}
export async function reconcilePaymentsPOST(request: Request) {
  const secret = process.env.PAYMENT_CRON_SECRET;
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") && header.length <= 512 ? header.slice(7) : "";
  const digest = (value:string) => createHash("sha256").update(value).digest();
  if (!secret || !provided || !timingSafeEqual(digest(secret),digest(provided))) return error("UNAUTHORIZED", "Yêu cầu không hợp lệ.", 401);
  try {
    const config = loadVnpayConfig(process.env);
    if (!config) return error("PAYMENT_UNAVAILABLE", "Thanh toán chưa khả dụng.", 503);
    const run = await runPaymentReconciliation({now:Date.now(),triggerSource:"HTTP",limit:100,leaseMs:60000,gateway:createVnpayGateway(config)});
    return Response.json({ok:true,data:{paid:run.paid,expired:run.expired,review:run.review,errors:run.errors}},{headers:noStore()});
  } catch { return error("PAYMENT_FAILED", "Không thể đối soát giao dịch.", 500); }
}
