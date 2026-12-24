import { randomBytes } from 'node:crypto';
import { DEMO_PAYMENT_WINDOW_MS, demoPaymentPath, type CreatePaymentRedirect } from './payment.ts';

export function isVnpayDemo(env: NodeJS.ProcessEnv) {
  if (env.VNPAY_DEMO !== '1') return false;
  try {
    const db = new URL(env.DATABASE_URL ?? '');
    return db.protocol === 'mysql:' && ['localhost', '127.0.0.1', '[::1]'].includes(db.hostname) && /_test$/.test(decodeURIComponent(db.pathname.slice(1)));
  } catch { return false; }
}

export const createDemoPaymentRedirect: CreatePaymentRedirect = ({ now }) => {
  const txnRef = randomBytes(16).toString('hex');
  return { provider: 'VNPAY', txnRef, paymentUrl: demoPaymentPath(txnRef), expiresAt: now + DEMO_PAYMENT_WINDOW_MS };
};
