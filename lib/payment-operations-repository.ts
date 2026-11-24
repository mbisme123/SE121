import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "./database.ts";
import { orderInteger } from "./orders.ts";
import type { PaymentReconcileRun, PaymentReconcileRunStatus, PaymentReconcileTrigger } from "./payment.ts";
type RunRow=RowDataPacket & {id:string;triggerSource:PaymentReconcileTrigger;startedAt:string;finishedAt:string|null;status:PaymentReconcileRunStatus;paid:string;expired:string;review:string;errors:string;failureCode:"RECONCILE_FAILED"|null};
const fields="id,trigger_source AS triggerSource,started_at AS startedAt,finished_at AS finishedAt,status,paid_count AS paid,expired_count AS expired,review_count AS review,error_count AS errors,failure_code AS failureCode";
function normalize(row:RunRow):PaymentReconcileRun {return {...row,startedAt:orderInteger(row.startedAt),finishedAt:row.finishedAt===null?null:orderInteger(row.finishedAt),paid:orderInteger(row.paid),expired:orderInteger(row.expired),review:orderInteger(row.review),errors:orderInteger(row.errors)};}
export const paymentOperationsRepository={
 async startRun(id:string,source:PaymentReconcileTrigger,now:number){await getPool().execute("INSERT INTO payment_reconcile_runs (id,trigger_source,started_at,status) VALUES (?,?,?,'RUNNING')",[id,source,now]);},
 async succeedRun(id:string,now:number,summary:{paid:number;expired:number;review:number;errors:number}){await getPool().execute("UPDATE payment_reconcile_runs SET status='SUCCEEDED',finished_at=?,paid_count=?,expired_count=?,review_count=?,error_count=? WHERE id=? AND status='RUNNING'",[now,summary.paid,summary.expired,summary.review,summary.errors,id]);},
 async failRun(id:string,now:number){await getPool().execute("UPDATE payment_reconcile_runs SET status='FAILED',finished_at=?,failure_code='RECONCILE_FAILED' WHERE id=? AND status='RUNNING'",[now,id]);},
 async getRun(id:string){const [rows]=await getPool().execute<RunRow[]>(`SELECT ${fields} FROM payment_reconcile_runs WHERE id=?`,[id]);return rows[0]?normalize(rows[0]):null;},
 async listRuns(limit:number){const [rows]=await getPool().query<RunRow[]>(`SELECT ${fields} FROM payment_reconcile_runs ORDER BY started_at DESC,id DESC LIMIT ?`,[limit]);return rows.map(normalize);},
};
