import QRCode from 'qrcode';
import { isDemoLanOrigin } from './vnpay-demo.ts';

export function createDemoScanUrl(input:{origin:string;token:string}) {
  if (!/^[A-Za-z0-9_.-]{1,512}$/.test(input.token)) throw new Error('Invalid demo scan token');
  let origin:URL;
  try { origin=new URL(input.origin); } catch { throw new Error('Invalid demo origin'); }
  if (!isDemoLanOrigin(input.origin)) throw new Error('Invalid demo origin');
  const target=new URL('/payment/vnpay/demo/scan',origin);
  target.searchParams.set('token',input.token);
  return target.toString();
}

export function createDemoLocalQrPayload(input:{orderId:string;txnRef:string;amount:number}) {
  if (!input.orderId || input.orderId.length > 100 || !/^[A-Za-z0-9]{1,100}$/.test(input.txnRef) || !Number.isSafeInteger(input.amount) || input.amount < 1) {
    throw new Error('Invalid demo local QR payload input');
  }
  const code = input.txnRef.slice(0, 12).toUpperCase();
  const orderCode = input.orderId.replace(/[^A-Za-z0-9-]/g, '').slice(0, 16).toUpperCase();
  return `FORME-DEMO|ORDER:${orderCode}|CODE:${code}|AMOUNT:${input.amount}|VND|NO-REAL-TRANSFER`;
}

export async function createDemoQrDataUrl(content:string) {
  const svg=await QRCode.toString(content,{type:'svg',errorCorrectionLevel:'M',margin:2,width:320,color:{dark:'#111111',light:'#ffffff'}});
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}
