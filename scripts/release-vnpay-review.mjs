import { resolvePaymentReview } from "../lib/payment-review.ts";
import { getPool } from "../lib/database.ts";
const [txnRef,confirmation,flag]=process.argv.slice(2);
const actor=process.env.PAYMENT_REVIEW_ACTOR, reference=process.env.PAYMENT_REVIEW_REFERENCE;
const resolution=flag==='--resolution=no-charge'?'NO_CHARGE_CONFIRMED':flag==='--resolution=sandbox-refund'?'SANDBOX_REFUND_RECORDED':null;
if (!txnRef || confirmation!=='--verified' || !actor || !reference || !resolution) throw new Error('External reconciliation, operator code, review reference and explicit resolution are required');
try {
  const result=await resolvePaymentReview({txnRef,now:Date.now(),actor,reference,resolution});
  console.log(result.kind==='RESOLVED'||result.kind==='REPLAY'?'Review recorded':'Review not recorded');
  if (result.kind!=='RESOLVED'&&result.kind!=='REPLAY') process.exitCode=1;
} finally { await getPool().end(); }
