import { createHash, createHmac } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { authService } from '../../../../../lib/auth-server';
import { getPool } from '../../../../../lib/database';
import { cookieValue, error, noStore, readJson, sameOrigin } from '../../../../../lib/http';
import { vnpayIpnGET } from '../../../../../lib/payment-api';
import { isVnpayDemo } from '../../../../../lib/vnpay-demo';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  if (!isVnpayDemo(process.env)) return error('NOT_FOUND', 'Không tìm thấy.', 404);
  if (!sameOrigin(request)) return error('FORBIDDEN', 'Yêu cầu không hợp lệ.', 403);
  const user = await authService.session(cookieValue(request));
  if (!user || user.role !== 'CUSTOMER') return error('UNAUTHORIZED', 'Vui lòng đăng nhập.', 401);
  const input = await readJson(request) as {txnRef?: unknown; outcome?: unknown} | null;
  if (!input || typeof input.txnRef !== 'string' || !/^[A-Za-z0-9]{1,100}$/.test(input.txnRef) || (input.outcome !== 'success' && input.outcome !== 'failure')) return error('INVALID', 'Yêu cầu không hợp lệ.', 400);
  try {
    const [rows] = await getPool().execute<(RowDataPacket & {amount:string;status:string})[]>('SELECT p.amount, p.status FROM payment_attempts p JOIN orders o ON o.id=p.order_id WHERE p.txn_ref=? AND o.user_id=?', [input.txnRef,user.id]);
    const attempt = rows[0];
    if (!attempt) return error('NOT_FOUND', 'Không tìm thấy giao dịch.', 404);
    if (attempt.status !== 'PENDING') return error('CONFLICT', 'Giao dịch không còn chờ thanh toán.', 409);
    const amount = Number(attempt.amount);
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(amount * 100)) throw new Error('Invalid amount');
    const success = input.outcome === 'success';
    const number = (BigInt('0x' + createHash('sha256').update(input.txnRef).digest('hex').slice(0, 12)) + BigInt(1)).toString();
    const params = new URLSearchParams({vnp_Amount:String(amount*100),vnp_ResponseCode:success?'00':'24',vnp_TmnCode:'TEST1234',vnp_TransactionNo:number,vnp_TransactionStatus:success?'00':'02',vnp_TxnRef:input.txnRef});
    const canonical = [...params].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g,'+')}`).join('&');
    params.set('vnp_SecureHash',createHmac('sha512','test-only-secret').update(canonical).digest('hex'));
    const result = await vnpayIpnGET(new Request(`http://localhost/api/payments/vnpay/ipn?${params}`));
    if ((await result.json()).RspCode !== '00') return error('CONFLICT', 'Không thể cập nhật giao dịch.', 409);
    return Response.json({returnUrl:`/payment/vnpay/return?${params}`},{headers:noStore()});
  } catch { return error('PAYMENT_FAILED', 'Không thể xử lý giao dịch giả lập.', 500); }
}
