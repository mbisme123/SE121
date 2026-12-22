import { notFound } from 'next/navigation';
import { VnpayDemoScan } from '../../../../../components/VnpayDemoScan';
import { isDemoLanMode } from '../../../../../lib/vnpay-demo';

export const dynamic='force-dynamic';
export default async function DemoScanPage({searchParams}:{searchParams:Promise<{token?:string|string[]}>}) {
  if(!isDemoLanMode(process.env))notFound();
  const {token}=await searchParams;
  return <VnpayDemoScan token={typeof token==='string'?token:''}/>;
}
