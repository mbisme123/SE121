import { loadVnpayConfig } from "../lib/vnpay.ts";
import { createVnpayGateway } from "../lib/payment-gateway.ts";
import { reconcileDuePayments } from "../lib/payment-reconcile.ts";
import { getPool } from "../lib/database.ts";
const config=loadVnpayConfig(process.env);
if (!config || !process.env.PAYMENT_CRON_SECRET) throw new Error("VNPay unavailable");
try {
  const result=await reconcileDuePayments({now:Date.now(),limit:100,leaseMs:60000,gateway:createVnpayGateway(config)});
  console.log(JSON.stringify(result));
} finally { await getPool().end(); }
