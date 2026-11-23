import Link from "next/link";
import { loadVnpayConfig, verifyVnpayCallback } from "../../../../lib/vnpay";
import { VnpayReturnStatus } from "../../../../components/VnpayReturnStatus";

export default async function VnpayReturnPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  let txnRef: string | null = null;
  let failed = false;
  try {
    const config=loadVnpayConfig(process.env);
    const values=await searchParams;
    const params=new URLSearchParams();
    for (const [key,value] of Object.entries(values)) {
      if (Array.isArray(value)) { for (const item of value) params.append(key,item); }
      else if (value !== undefined) params.append(key,value);
    }
    if (config) {
      const callback=verifyVnpayCallback(config,params);
      txnRef=callback.txnRef;
      failed=callback.responseCode !== '00' || callback.transactionStatus !== '00';
    }
  } catch { /* Invalid or unverifiable return stays generic. */ }
  return <main className="cart-page"><section className="checkout" aria-live="polite">
    {txnRef ? <VnpayReturnStatus txnRef={txnRef} failed={failed} /> : <><h1>Không thể xác minh giao dịch</h1><p>Vui lòng kiểm tra lịch sử mua hàng hoặc liên hệ cửa hàng.</p><Link href="/account/orders">Xem lịch sử mua hàng</Link></>}
  </section></main>;
}
