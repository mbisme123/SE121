import type {RowDataPacket} from "mysql2/promise";
import {getPool} from "./database.ts";
import {orderInteger} from "./orders.ts";
import type {PaymentReviewResolution,StoredPaymentReviewResolution} from "./payment.ts";
import {paymentOperationsRepository} from "./payment-operations-repository.ts";
export type PaymentReviewFilters={page:number;state:'OPEN'|'RESOLVED'|'ALL';resolution?:PaymentReviewResolution;from?:number;toExclusive?:number};
type Summary=RowDataPacket & {txnRef:string;orderId:string;amount:string;paymentStatus:string;orderStatus:string;updatedAt:string;resolvedAt:string|null;resolution:StoredPaymentReviewResolution|null;resolutionRef:string|null};
const fields="p.txn_ref AS txnRef,o.id AS orderId,p.amount,o.payment_status AS paymentStatus,COALESCE(l.status,'PENDING') AS orderStatus,p.updated_at AS updatedAt,p.review_resolved_at AS resolvedAt,p.review_resolution_kind AS resolution,p.review_resolution_ref AS resolutionRef";
const source="FROM payment_attempts p JOIN orders o ON o.id=p.order_id LEFT JOIN order_lifecycle l ON l.order_id=o.id";
function normalize(row:Summary){return {txnRef:row.txnRef,orderId:row.orderId,amount:orderInteger(row.amount),paymentStatus:row.paymentStatus,orderStatus:row.orderStatus,updatedAt:orderInteger(row.updatedAt),resolvedAt:row.resolvedAt===null?null:orderInteger(row.resolvedAt),resolution:row.resolution,resolutionRef:row.resolutionRef};}
export async function listPaymentReviews(filters:PaymentReviewFilters){
 if(!Number.isSafeInteger(filters.page)||filters.page<1||filters.page>1000000||!['OPEN','RESOLVED','ALL'].includes(filters.state)|| (filters.resolution && (filters.state==='OPEN'||!['NO_CHARGE_CONFIRMED','SANDBOX_REFUND_RECORDED'].includes(filters.resolution)))) throw new Error('Invalid filters');
 const clauses=["p.status='REVIEW_REQUIRED'"]; const args:(string|number)[]=[];
 if(filters.state==='OPEN')clauses.push('p.review_resolved_at IS NULL');
 if(filters.state==='RESOLVED')clauses.push('p.review_resolved_at IS NOT NULL');
 if(filters.resolution){clauses.push('p.review_resolution_kind=?');args.push(filters.resolution);}
 if(filters.from!==undefined){clauses.push('p.updated_at>=?');args.push(filters.from);}
 if(filters.toExclusive!==undefined){clauses.push('p.updated_at<?');args.push(filters.toExclusive);}
 const where=clauses.join(' AND '),db=getPool();
 const [counts]=await db.execute<(RowDataPacket & {total:string})[]>(`SELECT COUNT(*) AS total ${source} WHERE ${where}`,args);
 const total=orderInteger(counts[0].total);
 const [rows]=await db.query<Summary[]>(`SELECT ${fields} ${source} WHERE ${where} ORDER BY (p.review_resolved_at IS NULL) DESC,p.updated_at DESC,p.id DESC LIMIT 20 OFFSET ?`,[...args,(filters.page-1)*20]);
 return {reviews:rows.map(normalize),total,page:filters.page,totalPages:Math.max(1,Math.ceil(total/20))};
}
export async function getPaymentReview(txnRef:string){
 if(!/^[A-Za-z0-9]{1,100}$/.test(txnRef))return null;
 const db=getPool();
 const [rows]=await db.execute<(Summary & {attemptId:string;responseCode:string|null;transactionStatus:string|null;transactionNo:string|null;createdAt:string;expiresAt:string;resolvedBy:string|null})[]>(`SELECT ${fields},p.id AS attemptId,p.response_code AS responseCode,p.transaction_status AS transactionStatus,COALESCE(p.review_transaction_no,p.transaction_no) AS transactionNo,p.created_at AS createdAt,p.expires_at AS expiresAt,p.review_resolved_by AS resolvedBy ${source} WHERE p.txn_ref=? AND p.status='REVIEW_REQUIRED'`,[txnRef]);
 const row=rows[0];if(!row)return null;
 const [products]=await db.execute<(RowDataPacket & {id:string;name:string;paymentReviewHold:number})[]>(`SELECT DISTINCT i.product_id AS id,i.product_name AS name,COALESCE(v.payment_review_hold,0) AS paymentReviewHold FROM order_items i LEFT JOIN inventory v ON v.id=i.product_id WHERE i.order_id=? ORDER BY i.product_id,i.product_name`,[row.orderId]);
 const [events]=await db.execute<(RowDataPacket & {resolution:StoredPaymentReviewResolution;reference:string;actor:string;resolvedAt:string})[]>(`SELECT resolution_kind AS resolution,resolution_ref AS reference,resolved_by AS actor,resolved_at AS resolvedAt FROM payment_review_resolution_events WHERE attempt_id=? ORDER BY resolved_at DESC,id DESC`,[row.attemptId]);
 return {...normalize(row),responseCode:row.responseCode,transactionStatus:row.transactionStatus,transactionNo:row.transactionNo,createdAt:orderInteger(row.createdAt),expiresAt:orderInteger(row.expiresAt),resolvedBy:row.resolvedBy,products:products.map(p=>({id:p.id,name:p.name,paymentReviewHold:!!p.paymentReviewHold})),history:events.map(e=>({resolution:e.resolution,reference:e.reference,actor:e.actor,resolvedAt:orderInteger(e.resolvedAt)}))};
}
export async function listPaymentReconcileRuns(limit:number){if(!Number.isInteger(limit)||limit<1||limit>50)throw new Error('Invalid limit');return paymentOperationsRepository.listRuns(limit);}
