import { notFound } from 'next/navigation';
import { isVnpayDemo } from '../../../../lib/vnpay-demo';
import { VnpayDemo } from '../../../../components/VnpayDemo';

export const dynamic = 'force-dynamic';
export default async function DemoPage({searchParams}:{searchParams:Promise<{txnRef?:string}>}) {
  if (!isVnpayDemo(process.env)) notFound();
  const {txnRef} = await searchParams;
  return <VnpayDemo txnRef={typeof txnRef === 'string' ? txnRef : ''} />;
}
