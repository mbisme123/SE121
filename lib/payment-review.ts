import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "./database.ts";
import { restoreOrderStock } from "./order-stock.ts";
import { randomUUID } from "node:crypto";
import type { PaymentReviewResolution, StoredPaymentReviewResolution } from "./payment.ts";

type ResolveInput={txnRef:string;resolution:PaymentReviewResolution;reference:string;actor:string;now:number};
export async function resolvePaymentReview(input:ResolveInput):Promise<{kind:'RESOLVED'|'REPLAY'|'CONFLICT'|'NOT_FOUND'}> {
  const {txnRef,now,actor,reference,resolution}=input;
  if (!/^[A-Za-z0-9]{1,100}$/.test(txnRef) || !Number.isSafeInteger(now) || now<0 || !/^[A-Za-z0-9_-]{1,191}$/.test(actor) || !/^[A-Za-z0-9_-]{1,100}$/.test(reference) || !['NO_CHARGE_CONFIRMED','SANDBOX_REFUND_RECORDED'].includes(resolution)) return {kind:'NOT_FOUND'};
  const db=await getPool().getConnection();
  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED'); await db.beginTransaction();
    const result=await (async()=>{
      const [attempts]=await db.execute<(RowDataPacket & {id:string;orderId:string;status:string;resolvedAt:string|null;resolution:StoredPaymentReviewResolution|null;reference:string|null})[]>(`SELECT id,order_id AS orderId,status,review_resolved_at AS resolvedAt,review_resolution_kind AS resolution,review_resolution_ref AS reference FROM payment_attempts WHERE txn_ref=? FOR UPDATE`,[txnRef]);
      const attempt=attempts[0];
      if (!attempt || attempt.status!=='REVIEW_REQUIRED') return {kind:'NOT_FOUND' as const};
      if (attempt.resolvedAt!==null) return {kind:attempt.resolution===resolution && attempt.reference===reference ? 'REPLAY' as const : 'CONFLICT' as const};
      const [orders]=await db.execute<(RowDataPacket & {status:string;paymentStatus:string})[]>("SELECT COALESCE(l.status,'PENDING') AS status,o.payment_status AS paymentStatus FROM orders o LEFT JOIN order_lifecycle l ON l.order_id=o.id WHERE o.id=? FOR UPDATE",[attempt.orderId]);
      if (!orders[0] || orders[0].paymentStatus!=='REVIEW_REQUIRED') return {kind:'CONFLICT' as const};
      const [products]=await db.execute<(RowDataPacket & {id:string})[]>("SELECT DISTINCT product_id AS id FROM order_items WHERE order_id=? ORDER BY product_id",[attempt.orderId]);
      for (const product of products) await db.execute('SELECT id FROM inventory WHERE id=? FOR UPDATE',[product.id]);
      if (orders[0].status!=='CANCELLED') {
        if (orders[0].status!=='PENDING') return {kind:'CONFLICT' as const};
        const restored=await restoreOrderStock(db,attempt.orderId);
        await db.execute("INSERT INTO order_lifecycle (order_id,status,updated_at,updated_by,updated_source,cancellation_note) VALUES (?, 'CANCELLED', ?, NULL, 'SYSTEM', ?) ON DUPLICATE KEY UPDATE status='CANCELLED',updated_at=VALUES(updated_at),updated_by=NULL,updated_source='SYSTEM',cancellation_note=VALUES(cancellation_note)",[attempt.orderId,now,restored.note]);
        await db.execute("UPDATE orders SET payment_status='EXPIRED' WHERE id=?",[attempt.orderId]);
      }
      await db.execute('UPDATE payment_attempts SET review_resolved_at=?,review_resolved_by=?,review_resolution_ref=?,review_resolution_kind=?,updated_at=? WHERE id=?',[now,actor,reference,resolution,now,attempt.id]);
      await db.execute('INSERT INTO payment_review_resolution_events (id,attempt_id,resolution_kind,resolution_ref,resolved_by,resolved_at) VALUES (?,?,?,?,?,?)',[randomUUID(),attempt.id,resolution,reference,actor,now]);
      await db.execute("UPDATE order_lifecycle SET cancellation_note=CONCAT_WS(' ',NULLIF(cancellation_note,''),'Đã ghi nhận kết quả đối soát Sandbox.') WHERE order_id=?",[attempt.orderId]);
      for (const product of products) {
        const [unresolved]=await db.execute<RowDataPacket[]>(`SELECT p.id FROM payment_attempts p JOIN order_items i ON i.order_id=p.order_id WHERE p.status='REVIEW_REQUIRED' AND p.review_resolved_at IS NULL AND i.product_id=? LIMIT 1`,[product.id]);
        if (!unresolved.length) await db.execute('UPDATE inventory SET version=version+IF(payment_review_hold=TRUE,1,0),payment_review_hold=FALSE WHERE id=?',[product.id]);
      }
      return {kind:'RESOLVED' as const};
    })();
    await db.commit(); return result;
  } catch(cause){await db.rollback();throw cause;} finally{db.release();}
}
export async function releaseReviewedStock(txnRef:string,now:number,actor:string,reference:string,resolution:PaymentReviewResolution):Promise<boolean> {
  const result=await resolvePaymentReview({txnRef,now,actor,reference,resolution});
  return result.kind==='RESOLVED' || result.kind==='REPLAY';
}
