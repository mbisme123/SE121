import { loadVnpayConfig } from "../lib/vnpay.ts";
import { createVnpayGateway } from "../lib/payment-gateway.ts";
import { runPaymentReconciliation } from "../lib/payment-operations.ts";
import { getPool } from "../lib/database.ts";
const config=loadVnpayConfig(process.env);
if (!config || !process.env.PAYMENT_CRON_SECRET) throw new Error("VNPay unavailable");
try {
  const result=await runPaymentReconciliation({now:Date.now(),triggerSource:'CLI',limit:100,leaseMs:60000,gateway:createVnpayGateway(config)});
  console.log(JSON.stringify({paid:result.paid,expired:result.expired,review:result.review,errors:result.errors}));
} finally { await getPool().end(); }
