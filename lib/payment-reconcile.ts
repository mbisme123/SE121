import type { RowDataPacket } from "mysql2/promise";
import { withTransaction } from "./database.ts";
import { restoreOrderStock } from "./order-stock.ts";

type Due = RowDataPacket & { id:string;orderId:string;txnRef:string;createdAt:string;amount:string };
type Gateway = { query(attempt: {txnRef:string;createdAt:number;amount:number}): Promise<{kind:'EXPIRED'|'REVIEW'}> };
export async function reconcileDuePayments({now,limit,leaseMs,gateway}:{now:number;limit:number;leaseMs:number;gateway:Gateway}) {
  const count = Math.max(0,Math.min(100,Math.floor(limit)));
  const attempts = await withTransaction(async db => {
    const [rows] = await db.query<Due[]>(`SELECT id,order_id AS orderId,txn_ref AS txnRef,created_at AS createdAt,amount FROM payment_attempts
      WHERE status='PENDING' AND expires_at<=? AND (reconcile_lease_until IS NULL OR reconcile_lease_until<=?) ORDER BY expires_at,id LIMIT ? FOR UPDATE SKIP LOCKED`, [now,now,count]);
    for (const row of rows) await db.execute("UPDATE payment_attempts SET reconcile_lease_until=?,reconcile_attempts=reconcile_attempts+1 WHERE id=?", [now+leaseMs,row.id]);
    return rows;
  });
  const summary = {paid:0,expired:0,review:0,errors:0};
  for (const attempt of attempts) {
    let kind: 'EXPIRED'|'REVIEW' = 'REVIEW';
    try { kind = (await gateway.query({txnRef:attempt.txnRef,createdAt:Number(attempt.createdAt),amount:Number(attempt.amount)})).kind; } catch { /* uncertainty keeps inventory reserved */ }
    try {
      const outcome = await withTransaction(async db => {
        const [rows] = await db.execute<(RowDataPacket & {status:string; lease:string|null})[]>("SELECT status,reconcile_lease_until AS lease FROM payment_attempts WHERE id=? FOR UPDATE", [attempt.id]);
        const [orders] = await db.execute<(RowDataPacket & {paymentStatus:string})[]>("SELECT payment_status AS paymentStatus FROM orders WHERE id=? FOR UPDATE", [attempt.orderId]);
        if (!rows[0] || !orders[0]) throw new Error("Missing payment state");
        if (rows[0].status === 'PAID' && orders[0].paymentStatus === 'PAID') return 'paid';
        if (rows[0].status !== 'PENDING' || orders[0].paymentStatus !== 'PENDING' || Number(rows[0].lease) !== now + leaseMs) return 'unchanged';
        if (kind === 'EXPIRED') {
          const restored = await restoreOrderStock(db,attempt.orderId);
          await db.execute("UPDATE order_lifecycle SET status='CANCELLED',updated_at=?,updated_by=NULL,updated_source='SYSTEM',cancellation_note=? WHERE order_id=?", [now,restored.note,attempt.orderId]);
          await db.execute("UPDATE orders SET payment_status='EXPIRED' WHERE id=?", [attempt.orderId]);
          await db.execute("UPDATE payment_attempts SET status='EXPIRED',updated_at=?,reconcile_lease_until=NULL WHERE id=?", [now,attempt.id]);
          return 'expired';
        }
        await db.execute("UPDATE orders SET payment_status='REVIEW_REQUIRED' WHERE id=?", [attempt.orderId]);
        await db.execute("UPDATE payment_attempts SET status='REVIEW_REQUIRED',updated_at=?,reconcile_lease_until=NULL WHERE id=?", [now,attempt.id]);
        return 'review';
      });
      if (outcome === 'expired') summary.expired++; else if (outcome === 'review') summary.review++; else if (outcome === 'paid') summary.paid++;
    } catch {
      summary.errors++;
      try {
        const marked = await withTransaction(async db => {
          const [rows] = await db.execute<(RowDataPacket & {status:string; lease:string|null})[]>("SELECT status,reconcile_lease_until AS lease FROM payment_attempts WHERE id=? FOR UPDATE", [attempt.id]);
          await db.execute("SELECT id FROM orders WHERE id=? FOR UPDATE", [attempt.orderId]);
          if (rows[0]?.status === 'PENDING' && Number(rows[0].lease) === now + leaseMs) {
            await db.execute("UPDATE orders SET payment_status='REVIEW_REQUIRED' WHERE id=? AND payment_status='PENDING'", [attempt.orderId]);
            await db.execute("UPDATE payment_attempts SET status='REVIEW_REQUIRED',updated_at=?,reconcile_lease_until=NULL WHERE id=?", [now,attempt.id]);
            return true;
          }
          return false;
        });
        if (marked) summary.review++;
      } catch { /* a later worker can reclaim the lease */ }
    }
  }
  return summary;
}
