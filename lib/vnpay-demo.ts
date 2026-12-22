import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { DEMO_PAYMENT_WINDOW_MS, demoPaymentPath, type CreatePaymentRedirect } from './payment.ts';

export function isVnpayDemo(env: NodeJS.ProcessEnv) {
  if (env.VNPAY_DEMO !== '1' || !env.VNPAY_DEMO_SCAN_SECRET || env.VNPAY_DEMO_SCAN_SECRET.length < 32) return false;
  try {
    const db = new URL(env.DATABASE_URL ?? '');
    return db.protocol === 'mysql:' && ['localhost', '127.0.0.1', '[::1]'].includes(db.hostname) && /_test$/.test(decodeURIComponent(db.pathname.slice(1)));
  } catch { return false; }
}

export function isDemoLanMode(env: NodeJS.ProcessEnv) {
  return isVnpayDemo(env) && isDemoLanOrigin(env.VNPAY_DEMO_PUBLIC_ORIGIN);
}

export const createDemoPaymentRedirect: CreatePaymentRedirect = ({ now }) => {
  const txnRef = randomBytes(16).toString('hex');
  return { provider: 'VNPAY', txnRef, paymentUrl: demoPaymentPath(txnRef), expiresAt: now + DEMO_PAYMENT_WINDOW_MS };
};

type ScanClaims = { txnRef:string; expiresAt:number; purpose:'scan' };
const sign = (value:string, secret:string) => createHmac('sha256',secret).update(value).digest('base64url');
export function createDemoScanToken(input:{txnRef:string;expiresAt:number;now:number;secret:string}) {
  if (!/^[A-Za-z0-9]{1,100}$/.test(input.txnRef) || !Number.isSafeInteger(input.now) || !Number.isSafeInteger(input.expiresAt) || input.expiresAt <= input.now || input.expiresAt-input.now > 900_000 || input.secret.length < 8) throw new Error('Invalid demo scan token input');
  const payload=Buffer.from(JSON.stringify({txnRef:input.txnRef,expiresAt:input.expiresAt,purpose:'scan'} satisfies ScanClaims)).toString('base64url');
  return `${payload}.${sign(payload,input.secret)}`;
}

export function verifyDemoScanToken(token:string,input:{now:number;secret:string}):Omit<ScanClaims,'purpose'>|null {
  try {
    if (token.length > 512 || input.secret.length < 8) return null;
    const [payload,signature,...extra]=token.split('.');
    if (!payload || !signature || extra.length || !/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
    const expected=sign(payload,input.secret);
    if (!timingSafeEqual(Buffer.from(signature),Buffer.from(expected))) return null;
    const claims=JSON.parse(Buffer.from(payload,'base64url').toString('utf8')) as Partial<ScanClaims>;
    if (claims.purpose !== 'scan' || typeof claims.txnRef !== 'string' || !/^[A-Za-z0-9]{1,100}$/.test(claims.txnRef) || !Number.isSafeInteger(claims.expiresAt) || claims.expiresAt! <= input.now) return null;
    return {txnRef:claims.txnRef,expiresAt:claims.expiresAt!};
  } catch { return null; }
}

export function getDemoPublicOrigin(address:string|undefined) {
  if (!address) return null;
  const octets=address.split('.').map(Number);
  if (octets.length !== 4 || octets.some(part=>!Number.isInteger(part)||part<0||part>255)) return null;
  const privateAddress=octets[0]===10 || (octets[0]===172 && octets[1]>=16 && octets[1]<=31) || (octets[0]===192 && octets[1]===168);
  return privateAddress ? `http://${address}:3100` : null;
}

export function isDemoLanOrigin(value:string|undefined) {
  try {
    const origin=new URL(value??'');
    return origin.protocol==='http:' && !origin.username && !origin.password && origin.pathname==='/' && !origin.search && !origin.hash && origin.port==='3100' && getDemoPublicOrigin(origin.hostname)===origin.origin;
  } catch { return false; }
}

export function selectDemoLanAddress(addresses:string[],override?:string) {
  const candidates=[...new Set(addresses.filter(address=>getDemoPublicOrigin(address)!==null))];
  if (override) {
    if (!candidates.includes(override)) throw new Error('VNPAY_DEMO_LAN_ADDRESS must be an active private IPv4 address');
    return override;
  }
  return candidates[0];
}
