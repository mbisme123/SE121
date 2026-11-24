import { authService } from '../../../../../lib/auth-server';
import { cookieValue, error, noStore, readJson, sameOrigin } from '../../../../../lib/http';
import { isVnpayDemo } from '../../../../../lib/vnpay-demo';
import { completeDemoPayment } from '../../../../../lib/vnpay-demo-payment';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!isVnpayDemo(process.env)) return error('NOT_FOUND', 'Không tìm thấy.', 404);
  if (!sameOrigin(request)) return error('FORBIDDEN', 'Yêu cầu không hợp lệ.', 403);
  const user = await authService.session(cookieValue(request));
  if (!user || user.role !== 'CUSTOMER') return error('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401);
  const input = await readJson(request) as {txnRef?: unknown; outcome?: unknown} | null;
  if (!input || typeof input.txnRef !== 'string' || !/^[A-Za-z0-9]{1,100}$/.test(input.txnRef) || (input.outcome !== 'success' && input.outcome !== 'failure')) return error('INVALID', 'Yêu cầu không hợp lệ.', 400);
  try {
    const result=await completeDemoPayment({txnRef:input.txnRef,outcome:input.outcome,ownerId:user.id});
    if (result.kind==='missing') return error('NOT_FOUND','Không tìm thấy giao dịch.',404);
    if (result.kind==='conflict') return error('CONFLICT','Giao dịch không còn chờ thanh toán.',409);
    return Response.json({returnUrl:result.returnUrl},{headers:noStore()});
  } catch { return error('PAYMENT_FAILED', 'Không thể xử lý giao dịch giả lập.', 500); }
}
