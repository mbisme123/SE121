import { notFound } from 'next/navigation';
import { VnpayDemoScan } from '../../../../../components/VnpayDemoScan';
import { isVnpayDemo } from '../../../../../lib/vnpay-demo';

export const dynamic='force-dynamic';
export default async function DemoScanPage({searchParams}:{searchParams:Promise<{token?:string|string[]}>}) {
  if(!isVnpayDemo(process.env))notFound();
  const {token}=await searchParams;
  return <VnpayDemoScan token={typeof token==='string'?token:''}/>;
}
