import { releaseReviewedStock } from "../lib/payment-review.ts";
import { getPool } from "../lib/database.ts";
const [txnRef,confirmation]=process.argv.slice(2);
const actor=process.env.PAYMENT_REVIEW_ACTOR, reference=process.env.PAYMENT_REVIEW_REFERENCE;
if (!txnRef || confirmation !== "--verified" || !actor || !reference) throw new Error("External reconciliation, operator code and review reference are required");
try {
  const released=await releaseReviewedStock(txnRef,Date.now(),actor,reference);
  console.log(released ? "Review recorded" : "No eligible review found");
  if (!released) process.exitCode=1;
} finally { await getPool().end(); }
