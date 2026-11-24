import {loadVnpayConfig} from '../lib/vnpay.ts';
try {
  if (!loadVnpayConfig(process.env) || !process.env.PAYMENT_CRON_SECRET) process.exitCode=1;
} catch { process.exitCode=1; }
