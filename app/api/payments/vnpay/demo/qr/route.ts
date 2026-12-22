import { authService } from '../../../../../../lib/auth-server';
import { cookieValue, error, noStore } from '../../../../../../lib/http';
import { createDemoScanToken, isDemoLanMode, isVnpayDemo } from '../../../../../../lib/vnpay-demo';
import { getDemoPayment } from '../../../../../../lib/vnpay-demo-payment';
import { createDemoLocalQrPayload, createDemoQrDataUrl, createDemoScanUrl } from '../../../../../../lib/vnpay-demo-qr';

export const runtime = 'nodejs';
export async function GET(request: Request) {
  if (!isVnpayDemo(process.env)) return error('NOT_FOUND', 'Không tìm thấy.', 404);
  const user = await authService.session(cookieValue(request));
  if (!user || user.role !== 'CUSTOMER') return error('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401);
  const query = new URL(request.url).searchParams;
  const txnRef = query.get('txnRef');
  if ([...query.keys()].length !== 1 || !txnRef || !/^[A-Za-z0-9]{1,100}$/.test(txnRef)) {
    return error('NOT_FOUND', 'Không tìm thấy giao dịch.', 404);
  }
  try {
    const payment = await getDemoPayment(txnRef, user.id);
    if (!payment) return error('NOT_FOUND', 'Không tìm thấy giao dịch.', 404);
    const now = Date.now();
    if (payment.status !== 'PENDING') {
      return Response.json(
        {
          ok: false,
          error: { code: 'CONFLICT', message: 'Giao dịch không còn chờ thanh toán.' },
          data: {
            orderId: payment.orderId,
            txnRef: payment.txnRef,
            amount: payment.amount,
            paymentStatus: payment.status,
            orderStatus: payment.orderStatus,
            expiresAt: payment.expiresAt,
            paidAt: payment.paidAt,
            failureReason: payment.failureReason,
            serverTime: now,
          },
        },
        { status: 409, headers: noStore() },
      );
    }
    if (payment.expiresAt <= now) {
      return Response.json(
        {
          ok: false,
          error: { code: 'EXPIRED', message: 'Đã hết thời gian thanh toán.' },
          data: {
            orderId: payment.orderId,
            txnRef: payment.txnRef,
            amount: payment.amount,
            paymentStatus: payment.status,
            orderStatus: payment.orderStatus,
            expiresAt: payment.expiresAt,
            paidAt: payment.paidAt,
            failureReason: null,
            serverTime: now,
          },
        },
        { status: 409, headers: noStore() },
      );
    }

    if (isDemoLanMode(process.env)) {
      const origin = process.env.VNPAY_DEMO_PUBLIC_ORIGIN!;
      const tokenExpiry = Math.min(payment.expiresAt, now + 900_000);
      const token = createDemoScanToken({
        txnRef,
        expiresAt: tokenExpiry,
        now,
        secret: process.env.VNPAY_DEMO_SCAN_SECRET!,
      });
      const scanUrl = createDemoScanUrl({ origin, token });
      return Response.json(
        {
          data: {
            mode: 'lan',
            orderId: payment.orderId,
            txnRef: payment.txnRef,
            amount: payment.amount,
            qrDataUrl: await createDemoQrDataUrl(scanUrl),
            scanUrl,
            expiresAt: payment.expiresAt,
            serverTime: now,
          },
        },
        { headers: noStore() },
      );
    }

    const qrPayload = createDemoLocalQrPayload({
      orderId: payment.orderId,
      txnRef: payment.txnRef,
      amount: payment.amount,
    });
    return Response.json(
      {
        data: {
          mode: 'localhost',
          orderId: payment.orderId,
          txnRef: payment.txnRef,
          amount: payment.amount,
          qrDataUrl: await createDemoQrDataUrl(qrPayload),
          qrPayload,
          expiresAt: payment.expiresAt,
          serverTime: now,
        },
      },
      { headers: noStore() },
    );
  } catch {
    return error('PAYMENT_FAILED', 'Không thể tạo mã QR.', 500);
  }
}
