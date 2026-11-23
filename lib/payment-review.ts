import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "./database.ts";

// Only an operator who has completed external reconciliation should invoke this.
export async function releaseReviewedStock(txnRef: string, now: number, actor: string, reference: string): Promise<boolean> {
  if (!/^[A-Za-z0-9]{1,100}$/.test(txnRef) || !Number.isSafeInteger(now) || now < 0 || !/^[A-Za-z0-9_-]{1,64}$/.test(actor) || !/^[A-Za-z0-9_-]{1,100}$/.test(reference)) return false;
  const db = await getPool().getConnection();
  try {
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    await db.beginTransaction();
    const result = await (async () => {
    const [attempts]=await db.execute<(RowDataPacket & {id:string;orderId:string;status:string;resolvedAt:string|null})[]>("SELECT id,order_id AS orderId,status,review_resolved_at AS resolvedAt FROM payment_attempts WHERE txn_ref=? FOR UPDATE",[txnRef]);
    const attempt=attempts[0];
    if (!attempt || attempt.status !== 'REVIEW_REQUIRED') return false;
    const [orders]=await db.execute<(RowDataPacket & {status:string})[]>("SELECT COALESCE(l.status,'PENDING') AS status FROM orders o LEFT JOIN order_lifecycle l ON l.order_id=o.id WHERE o.id=? FOR UPDATE",[attempt.orderId]);
    if (orders[0]?.status !== 'CANCELLED') return false;
    if (attempt.resolvedAt !== null) return true;
    const [products]=await db.execute<(RowDataPacket & {id:string})[]>("SELECT DISTINCT product_id AS id FROM order_items WHERE order_id=? ORDER BY product_id",[attempt.orderId]);
    for (const product of products) await db.execute("SELECT id FROM inventory WHERE id=? FOR UPDATE",[product.id]);
    await db.execute("UPDATE payment_attempts SET review_resolved_at=?,review_resolved_by=?,review_resolution_ref=?,updated_at=? WHERE id=?",[now,actor,reference,now,attempt.id]);
    await db.execute("UPDATE order_lifecycle SET cancellation_note=CONCAT_WS(' ',NULLIF(cancellation_note,''),'Đã ghi nhận kết quả đối soát thủ công.') WHERE order_id=?",[attempt.orderId]);
    for (const product of products) {
      const [unresolved]=await db.execute<RowDataPacket[]>(`SELECT p.id FROM payment_attempts p JOIN order_lifecycle l ON l.order_id=p.order_id
        JOIN order_items i ON i.order_id=p.order_id WHERE p.status='REVIEW_REQUIRED' AND p.review_resolved_at IS NULL
        AND l.status='CANCELLED' AND i.product_id=? LIMIT 1`,[product.id]);
      if (!unresolved.length) await db.execute("UPDATE inventory SET version=version+IF(payment_review_hold=TRUE,1,0),payment_review_hold=FALSE WHERE id=?",[product.id]);
    }
    return true;
    })();
    await db.commit();
    return result;
  } catch (cause) { await db.rollback(); throw cause; }
  finally { db.release(); }
}
