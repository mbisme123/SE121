import { authService } from '../../../../../../lib/auth-server';
import { cookieValue, error, noStore } from '../../../../../../lib/http';
import { createDemoScanToken, isVnpayDemo } from '../../../../../../lib/vnpay-demo';
import { getDemoPayment } from '../../../../../../lib/vnpay-demo-payment';
import { createDemoQrDataUrl, createDemoScanUrl } from '../../../../../../lib/vnpay-demo-qr';

export const runtime='nodejs';
export async function GET(request:Request) {
  if (!isVnpayDemo(process.env)) return error('NOT_FOUND','Không tìm thấy.',404);
  const user=await authService.session(cookieValue(request));
  if (!user||user.role!=='CUSTOMER') return error('UNAUTHORIZED','Vui lòng đăng nhập.',401);
  const query=new URL(request.url).searchParams, txnRef=query.get('txnRef');
  if ([...query.keys()].length!==1||!txnRef||!/^[A-Za-z0-9]{1,100}$/.test(txnRef)) return error('NOT_FOUND','Không tìm thấy giao dịch.',404);
  try {
    const payment=await getDemoPayment(txnRef,user.id);
    if (!payment||payment.status!=='PENDING') return error('NOT_FOUND','Không tìm thấy giao dịch.',404);
    const origin=process.env.VNPAY_DEMO_PUBLIC_ORIGIN;
    if (!origin) return error('LAN_UNAVAILABLE','Không tìm thấy địa chỉ mạng nội bộ.',503);
    const now=Date.now(), expiresAt=Math.min(payment.expiresAt,now+900_000);
    if (expiresAt<=now) return error('EXPIRED','Giao dịch đã hết hạn.',409);
    const token=createDemoScanToken({txnRef,expiresAt,now,secret:process.env.VNPAY_DEMO_SCAN_SECRET!});
    const scanUrl=createDemoScanUrl({origin,token});
    return Response.json({data:{qrDataUrl:await createDemoQrDataUrl(scanUrl),scanUrl,expiresAt}},{headers:noStore()});
  } catch { return error('PAYMENT_FAILED','Không thể tạo mã QR.',500); }
}
