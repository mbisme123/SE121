import { randomBytes } from 'node:crypto';
import { DEMO_PAYMENT_WINDOW_MS, demoPaymentPath, type CreatePaymentRedirect } from './payment.ts';

/**
 * `VNPAY_DEMO=1`: isolated demo server on a local `_test` database.
 * `VNPAY_DEMO=dev`: opt-in for `next dev` on a local `_dev` database, never in a production build.
 */
export function isVnpayDemo(env: NodeJS.ProcessEnv) {
  let databaseName: RegExp;
  if (env.VNPAY_DEMO === '1') databaseName = /_test$/;
  else if (env.VNPAY_DEMO === 'dev' && env.NODE_ENV === 'development') databaseName = /_dev$/;
  else return false;
  try {
    const db = new URL(env.DATABASE_URL ?? '');
    return db.protocol === 'mysql:' && ['localhost', '127.0.0.1', '[::1]'].includes(db.hostname) && databaseName.test(decodeURIComponent(db.pathname.slice(1)));
  } catch { return false; }
}

export const createDemoPaymentRedirect: CreatePaymentRedirect = ({ now }) => {
  const txnRef = randomBytes(16).toString('hex');
  return { provider: 'VNPAY', txnRef, paymentUrl: demoPaymentPath(txnRef), expiresAt: now + DEMO_PAYMENT_WINDOW_MS };
};
