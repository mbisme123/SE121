import { createHash, createHmac } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { getPool } from './database.ts';
import { vnpayIpnGET } from './payment-api.ts';

type Attempt = { amount:number; status:string; expiresAt:number };
export async function getDemoPayment(txnRef:string,ownerId?:string):Promise<Attempt|null> {
  const sql=`SELECT p.amount,p.status,p.expires_at AS expiresAt FROM payment_attempts p JOIN orders o ON o.id=p.order_id WHERE p.txn_ref=?${ownerId?' AND o.user_id=?':''}`;
  const [rows]=await getPool().execute<(RowDataPacket & {amount:string;status:string;expiresAt:string})[]>(sql,ownerId?[txnRef,ownerId]:[txnRef]);
  const row=rows[0];
  if (!row) return null;
  const amount=Number(row.amount), expiresAt=Number(row.expiresAt);
  if (!Number.isSafeInteger(amount)||!Number.isSafeInteger(expiresAt)) throw new Error('Invalid demo payment');
  return {amount,status:row.status,expiresAt};
}

export async function completeDemoPayment(input:{txnRef:string;outcome:'success'|'failure';ownerId?:string}) {
  const attempt=await getDemoPayment(input.txnRef,input.ownerId);
  if (!attempt) return {kind:'missing'} as const;
  if (attempt.status !== 'PENDING') return {kind:'conflict'} as const;
  if (!Number.isSafeInteger(attempt.amount*100)) throw new Error('Invalid amount');
  const success=input.outcome==='success';
  const number=(BigInt('0x'+createHash('sha256').update(input.txnRef).digest('hex').slice(0,12))+BigInt(1)).toString();
  const params=new URLSearchParams({vnp_Amount:String(attempt.amount*100),vnp_ResponseCode:success?'00':'24',vnp_TmnCode:'TEST1234',vnp_TransactionNo:number,vnp_TransactionStatus:success?'00':'02',vnp_TxnRef:input.txnRef});
  const canonical=[...params].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g,'+')}`).join('&');
  params.set('vnp_SecureHash',createHmac('sha512','test-only-secret').update(canonical).digest('hex'));
  const result=await vnpayIpnGET(new Request(`http://localhost/api/payments/vnpay/ipn?${params}`));
  if ((await result.json()).RspCode !== '00') return {kind:'conflict'} as const;
  return {kind:'completed',returnUrl:`/payment/vnpay/return?${params}`} as const;
}
