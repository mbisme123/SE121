import { error, noStore, readJson, sameOrigin } from '../../../../../../lib/http';
import { OrderLifecycleConflict } from '../../../../../../lib/order-lifecycle';
import { isDemoLanMode, verifyDemoScanToken } from '../../../../../../lib/vnpay-demo';
import { demoPaymentDecisions, getDemoPayment, parseDemoPaymentAction } from '../../../../../../lib/vnpay-demo-payment';

export const runtime = 'nodejs';
function claims(token: string | null) {
  return token ? verifyDemoScanToken(token, { now: Date.now(), secret: process.env.VNPAY_DEMO_SCAN_SECRET ?? '' }) : null;
}
export async function GET(request: Request) {
  if (!isDemoLanMode(process.env)) return error('NOT_FOUND', 'Không tìm thấy.', 404);
  const query = new URL(request.url).searchParams;
  const token = query.get('token');
  const verified = [...query.keys()].length === 1 ? claims(token) : null;
  if (!verified) return error('NOT_FOUND', 'Liên kết không hợp lệ hoặc đã hết hạn.', 404);
  try {
    const payment = await getDemoPayment(verified.txnRef);
    const now = Date.now();
    if (!payment || payment.status !== 'PENDING' || payment.expiresAt <= now) {
      return error('CONFLICT', 'Giao dịch không còn chờ thanh toán.', 409);
    }
    return Response.json(
      { data: { amount: payment.amount, expiresAt: payment.expiresAt, serverTime: now } },
      { headers: noStore() },
    );
  } catch {
    return error('PAYMENT_FAILED', 'Không thể đọc giao dịch.', 500);
  }
}
export async function POST(request: Request) {
  if (!isDemoLanMode(process.env)) return error('NOT_FOUND', 'Không tìm thấy.', 404);
  if (!sameOrigin(request)) return error('FORBIDDEN', 'Yêu cầu không hợp lệ.', 403);
  const input = await readJson(request) as { token?: unknown; action?: unknown; outcome?: unknown } | null;
  const verified = input && typeof input.token === 'string' ? claims(input.token) : null;
  const action = parseDemoPaymentAction(input);
  if (!verified || (action !== 'confirm' && action !== 'cancel')) {
    return error('NOT_FOUND', 'Liên kết không hợp lệ hoặc đã hết hạn.', 404);
  }
  try {
    const result = await demoPaymentDecisions.resolve({ txnRef: verified.txnRef, action });
    if (result.kind !== 'completed' || !result.changed) {
      return Response.json(
        {
          ok: false,
          error: { code: 'CONFLICT', message: 'Giao dịch không còn chờ thanh toán.' },
          data: result.kind === 'completed' ? result.status : undefined,
        },
        { status: 409, headers: noStore() },
      );
    }
    if (action === 'confirm' && result.status.paymentStatus !== 'PAID') {
      return Response.json(
        {
          ok: false,
          error: { code: 'PAYMENT_EXPIRED', message: 'Đã hết thời gian thanh toán.' },
          data: result.status,
        },
        { status: 409, headers: noStore() },
      );
    }
    return Response.json({ ok: true, data: result.status }, { headers: noStore() });
  } catch (cause) {
    if (cause instanceof OrderLifecycleConflict) {
      return error('ORDER_STATE_CONFLICT', cause.message, 409);
    }
    return error('PAYMENT_FAILED', 'Không thể xử lý giao dịch giả lập.', 500);
  }
}
