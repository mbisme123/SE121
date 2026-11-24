export function isVnpayDemo(env: NodeJS.ProcessEnv) {
  if (env.VNPAY_DEMO !== '1' || env.VNPAY_TMN_CODE !== 'TEST1234' || env.VNPAY_HASH_SECRET !== 'test-only-secret') return false;
  try {
    const db = new URL(env.DATABASE_URL ?? '');
    return db.protocol === 'mysql:' && ['localhost', '127.0.0.1', '[::1]'].includes(db.hostname) && /_test$/.test(decodeURIComponent(db.pathname.slice(1)));
  } catch { return false; }
}
