import { authService } from '../../../../../lib/auth-server';
import { cookieValue, error, noStore, readJson, sameOrigin } from '../../../../../lib/http';
import { OrderLifecycleConflict } from '../../../../../lib/order-lifecycle';
import { isVnpayDemo } from '../../../../../lib/vnpay-demo';
import { demoPaymentDecisions, parseDemoPaymentAction } from '../../../../../lib/vnpay-demo-payment';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!isVnpayDemo(process.env)) return error('NOT_FOUND', 'Không tìm thấy.', 404);
  if (!sameOrigin(request)) return error('FORBIDDEN', 'Yêu cầu không hợp lệ.', 403);
  const user = await authService.session(cookieValue(request));
  if (!user || user.role !== 'CUSTOMER') return error('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401);
  const input = await readJson(request) as { txnRef?: unknown; action?: unknown; outcome?: unknown } | null;
  const action = parseDemoPaymentAction(input);
  if (!input || typeof input.txnRef !== 'string' || !/^[A-Za-z0-9]{1,100}$/.test(input.txnRef) || !action) {
    return error('INVALID', 'Yêu cầu không hợp lệ.', 400);
  }
  try {
    const result = await demoPaymentDecisions.resolve({ txnRef: input.txnRef, action, ownerId: user.id });
    if (result.kind === 'missing') return error('NOT_FOUND', 'Không tìm thấy giao dịch.', 404);
    if (result.kind === 'not_expired') {
      return Response.json(
        { ok: false, error: { code: 'NOT_EXPIRED', message: 'Giao dịch vẫn còn thời hạn thanh toán.' }, data: result.status },
        { status: 409, headers: noStore() },
      );
    }
    const { status, changed, returnUrl } = result;
    const matchesRequestedAction =
      (action === 'confirm' && status.paymentStatus === 'PAID') ||
      (action === 'cancel' && status.paymentStatus === 'EXPIRED' && status.failureReason === 'cancelled') ||
      (action === 'expire' && status.paymentStatus === 'EXPIRED');
    if (!matchesRequestedAction) {
      const expired = status.paymentStatus === 'EXPIRED' && status.failureReason === 'expired';
      return Response.json(
        {
          ok: false,
          error: {
            code: expired ? 'PAYMENT_EXPIRED' : 'CONFLICT',
            message: expired ? 'Đã hết thời gian thanh toán.' : 'Giao dịch không còn chờ thanh toán.',
          },
          data: status,
          returnUrl,
        },
        { status: 409, headers: noStore() },
      );
    }
    return Response.json({ ok: true, data: status, changed, returnUrl }, { headers: noStore() });
  } catch (cause) {
    if (cause instanceof OrderLifecycleConflict) {
      return error('ORDER_STATE_CONFLICT', cause.message, 409);
    }
    return error('PAYMENT_FAILED', 'Không thể xử lý giao dịch giả lập.', 500);
  }
}
