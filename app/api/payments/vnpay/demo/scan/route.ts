import { error, noStore, readJson, sameOrigin } from '../../../../../../lib/http';
import { isVnpayDemo, verifyDemoScanToken } from '../../../../../../lib/vnpay-demo';
import { completeDemoPayment, getDemoPayment } from '../../../../../../lib/vnpay-demo-payment';

export const runtime='nodejs';
function claims(token:string|null) {
  return token ? verifyDemoScanToken(token,{now:Date.now(),secret:process.env.VNPAY_DEMO_SCAN_SECRET??''}) : null;
}
export async function GET(request:Request) {
  if (!isVnpayDemo(process.env)) return error('NOT_FOUND','Không tìm thấy.',404);
  const query=new URL(request.url).searchParams, token=query.get('token'), verified=[...query.keys()].length===1?claims(token):null;
  if (!verified) return error('NOT_FOUND','Liên kết không hợp lệ hoặc đã hết hạn.',404);
  try {
    const payment=await getDemoPayment(verified.txnRef);
    if (!payment||payment.status!=='PENDING') return error('CONFLICT','Giao dịch không còn chờ thanh toán.',409);
    return Response.json({data:{amount:payment.amount,expiresAt:verified.expiresAt}},{headers:noStore()});
  } catch { return error('PAYMENT_FAILED','Không thể đọc giao dịch.',500); }
}
export async function POST(request:Request) {
  if (!isVnpayDemo(process.env)) return error('NOT_FOUND','Không tìm thấy.',404);
  if (!sameOrigin(request)) return error('FORBIDDEN','Yêu cầu không hợp lệ.',403);
  const input=await readJson(request) as {token?:unknown;outcome?:unknown}|null;
  const verified=input&&typeof input.token==='string'?claims(input.token):null;
  if (!verified||(input?.outcome!=='success'&&input?.outcome!=='failure')) return error('NOT_FOUND','Liên kết không hợp lệ hoặc đã hết hạn.',404);
  try {
    const result=await completeDemoPayment({txnRef:verified.txnRef,outcome:input.outcome});
    if (result.kind!=='completed') return error('CONFLICT','Giao dịch không còn chờ thanh toán.',409);
    return Response.json({ok:true},{headers:noStore()});
  } catch { return error('PAYMENT_FAILED','Không thể xử lý giao dịch giả lập.',500); }
}
