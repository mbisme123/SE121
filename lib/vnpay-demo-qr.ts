import QRCode from 'qrcode';
import { getDemoPublicOrigin } from './vnpay-demo.ts';

export function createDemoScanUrl(input:{origin:string;token:string}) {
  if (!/^[A-Za-z0-9_.-]{1,512}$/.test(input.token)) throw new Error('Invalid demo scan token');
  let origin:URL;
  try { origin=new URL(input.origin); } catch { throw new Error('Invalid demo origin'); }
  if (origin.protocol !== 'http:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || origin.port !== '3100' || getDemoPublicOrigin(origin.hostname) !== origin.origin) throw new Error('Invalid demo origin');
  const target=new URL('/payment/vnpay/demo/scan',origin);
  target.searchParams.set('token',input.token);
  return target.toString();
}

export async function createDemoQrDataUrl(scanUrl:string) {
  const svg=await QRCode.toString(scanUrl,{type:'svg',errorCorrectionLevel:'M',margin:2,width:320,color:{dark:'#111111',light:'#ffffff'}});
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}
