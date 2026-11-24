import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { getPool, withTransaction } from "./database.ts";
import { orderInteger } from "./orders.ts";
import type { verifyVnpayCallback } from "./vnpay.ts";

type Callback = ReturnType<typeof verifyVnpayCallback>;
type Attempt = RowDataPacket & { id:string; orderId:string; amount:string; status:string; transactionNo:string|null; reviewTransactionNo:string|null };
async function quarantineLatePayment(db: PoolConnection, attempt: Attempt, input: Callback, now: number, storeNumber: boolean) {
  const [products] = await db.execute<(RowDataPacket & {productId:string})[]>("SELECT DISTINCT product_id AS productId FROM order_items WHERE order_id=? ORDER BY product_id", [attempt.orderId]);
  for (const product of products) await db.execute("UPDATE inventory SET version=version+IF(payment_review_hold=FALSE,1,0), payment_review_hold=TRUE WHERE id=?", [product.productId]);
  await db.execute("UPDATE payment_attempts SET status='REVIEW_REQUIRED', updated_at=?,response_code=?,transaction_status=?,transaction_no=COALESCE(?,transaction_no),review_transaction_no=?,review_resolved_at=NULL,review_resolved_by=NULL,review_resolution_ref=NULL,review_resolution_kind=NULL,bank_code=?,card_type=?,pay_date=? WHERE id=?", [now,input.responseCode,input.transactionStatus,storeNumber ? input.transactionNo : null,input.transactionNo,input.bankCode,input.cardType,input.payDate,attempt.id]);
  await db.execute("UPDATE orders SET payment_status='REVIEW_REQUIRED' WHERE id=?", [attempt.orderId]);
  await db.execute("UPDATE order_lifecycle SET cancellation_note=CONCAT_WS(' ',NULLIF(cancellation_note,''),'Thanh toán đến sau khi đơn hết hạn. Sản phẩm tạm ngừng bán để kiểm tra.') WHERE order_id=?", [attempt.orderId]);
}
export const paymentRepository = {
  async ownedStatus(customerId: string, txnRef: string) {
    const [rows] = await getPool().execute<(RowDataPacket & {txnRef:string;orderId:string;paymentMethod:string;paymentStatus:string;orderStatus:string;expiresAt:string;paidAt:string|null})[]>(`SELECT p.txn_ref AS txnRef,o.id AS orderId,o.payment_method AS paymentMethod,o.payment_status AS paymentStatus,
      COALESCE(l.status,'PENDING') AS orderStatus,p.expires_at AS expiresAt,o.paid_at AS paidAt
      FROM payment_attempts p JOIN orders o ON o.id=p.order_id LEFT JOIN order_lifecycle l ON l.order_id=o.id
      WHERE p.txn_ref=? AND o.user_id=?`, [txnRef,customerId]);
    const row = rows[0];
    return row ? { ...row, expiresAt:orderInteger(row.expiresAt), paidAt:row.paidAt === null ? null : orderInteger(row.paidAt) } : null;
  },
  async applyIpn(input: Callback, now: number): Promise<"00" | "01" | "02" | "04"> {
    try {
      return await withTransaction(async db => {
        const [attempts] = await db.execute<Attempt[]>("SELECT id,order_id AS orderId,amount,status,transaction_no AS transactionNo,review_transaction_no AS reviewTransactionNo FROM payment_attempts WHERE txn_ref=? FOR UPDATE", [input.txnRef]);
        const attempt = attempts[0];
        if (!attempt) return "01";
        const [orders] = await db.execute<(RowDataPacket & {paymentStatus:string; orderStatus:string})[]>("SELECT o.payment_status AS paymentStatus, COALESCE(l.status,'PENDING') AS orderStatus FROM orders o LEFT JOIN order_lifecycle l ON l.order_id=o.id WHERE o.id=? FOR UPDATE", [attempt.orderId]);
        if (!orders[0]) return "01";
        if (Number(attempt.amount) !== input.amount) return "04";
        const success = input.responseCode === "00" && input.transactionStatus === "00";
        if (attempt.status === "PAID") return success && attempt.transactionNo === input.transactionNo ? "00" : "02";
        if (!success) return attempt.status === "PENDING" ? "00" : "02";
        if (!input.transactionNo || !/^\d{1,15}$/.test(input.transactionNo)) return "02";
        if (attempt.status === "REVIEW_REQUIRED" && orders[0].orderStatus === "CANCELLED" && attempt.reviewTransactionNo === input.transactionNo) return "02";
        if (attempt.status === "EXPIRED" || orders[0].orderStatus === "CANCELLED") {
          await quarantineLatePayment(db,attempt,input,now,true);
          return "02";
        }
        if (attempt.status !== "PENDING" && attempt.status !== "REVIEW_REQUIRED") return "02";
        await db.execute("UPDATE payment_attempts SET status='PAID',paid_at=?,updated_at=?,response_code=?,transaction_status=?,transaction_no=?,bank_code=?,card_type=?,pay_date=? WHERE id=?", [now,now,input.responseCode,input.transactionStatus,input.transactionNo,input.bankCode,input.cardType,input.payDate,attempt.id]);
        await db.execute("UPDATE orders SET payment_status='PAID',paid_at=? WHERE id=?", [now,attempt.orderId]);
        return "00";
      });
    } catch (cause) {
      if (cause && typeof cause === "object" && "code" in cause && cause.code === "ER_DUP_ENTRY") {
        await withTransaction(async db => {
          const [attempts] = await db.execute<Attempt[]>("SELECT id,order_id AS orderId,amount,status,transaction_no AS transactionNo,review_transaction_no AS reviewTransactionNo FROM payment_attempts WHERE txn_ref=? FOR UPDATE", [input.txnRef]);
          const attempt = attempts[0];
          if (!attempt || Number(attempt.amount) !== input.amount) return;
          const [orders] = await db.execute<(RowDataPacket & {orderStatus:string})[]>("SELECT COALESCE(l.status,'PENDING') AS orderStatus FROM orders o LEFT JOIN order_lifecycle l ON l.order_id=o.id WHERE o.id=? FOR UPDATE", [attempt.orderId]);
          if (attempt.status === "EXPIRED" || orders[0]?.orderStatus === "CANCELLED") await quarantineLatePayment(db,attempt,input,now,false);
        });
        return "02";
      }
      throw cause;
    }
  },
};
