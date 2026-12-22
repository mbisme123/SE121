import Link from "next/link";
import { VnpayReturnStatus } from "../../../../components/VnpayReturnStatus";

export default async function VnpayReturnPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const { txnRef: ref } = await searchParams;
  const txnRef = typeof ref === "string" && /^[A-Za-z0-9]{1,100}$/.test(ref) ? ref : null;
  return <main className="cart-page"><section className="checkout payment-card" aria-live="polite">
    {txnRef ? <VnpayReturnStatus txnRef={txnRef} /> : <div className="payment-return-body"><span className="status-badge" data-payment-tone="failed">Không thể xác minh</span><h1>Không thể xác minh giao dịch</h1><p className="payment-summary-copy">Vui lòng kiểm tra lịch sử mua hàng hoặc liên hệ cửa hàng.</p><p className="demo-payment-links"><Link href="/account/orders">Xem lịch sử mua hàng</Link></p></div>}
  </section></main>;
}
