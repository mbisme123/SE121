import { randomUUID } from "node:crypto";
import { reconcileDuePayments } from "./payment-reconcile.ts";
import { paymentOperationsRepository } from "./payment-operations-repository.ts";
import type { PaymentReconcileTrigger } from "./payment.ts";
type Work = Parameters<typeof reconcileDuePayments>[0];
export async function runPaymentReconciliation(input: Work & {triggerSource:PaymentReconcileTrigger;id?:string;reconcile?:typeof reconcileDuePayments}) {
  const id=input.id ?? randomUUID();
  try { await paymentOperationsRepository.startRun(id,input.triggerSource,input.now); }
  catch { throw new Error("RECONCILE_FAILED"); }
  try {
    const result=await (input.reconcile ?? reconcileDuePayments)({now:input.now,limit:input.limit,leaseMs:input.leaseMs,gateway:input.gateway});
    const finishedAt=Math.max(input.now,Date.now());
    await paymentOperationsRepository.succeedRun(id,finishedAt,result);
    return {id,triggerSource:input.triggerSource,startedAt:input.now,finishedAt,status:"SUCCEEDED" as const,...result,failureCode:null};
  } catch {
    try { await paymentOperationsRepository.failRun(id,Math.max(input.now,Date.now())); } catch { /* A storage failure cannot be safely reported in detail. */ }
    throw new Error("RECONCILE_FAILED");
  }
}
