"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { PaymentStatusView } from "../lib/payment";
import type { OrderHistoryDetail } from "../lib/order-history";
import { rebuildCartFromOrder } from "../lib/cart-recovery";
import { useCart } from "./use-cart";

type CartAccess = Pick<ReturnType<typeof useCart>, "setCart" | "products" | "loading" | "error" | "pricingFresh">;
export function VnpayReturnStatus(props:{txnRef:string;failed:boolean}) {
  const cart = useCart();
  return <VnpayReturnStatusView {...props} cartAccess={cart} />;
}
export function VnpayReturnStatusView({txnRef,failed,cartAccess}:{txnRef:string;failed:boolean;cartAccess:CartAccess}) {
  const [status,setStatus]=useState<PaymentStatusView|null>(null);
  const [problem,setProblem]=useState(false), [reload,setReload]=useState(0), [message,setMessage]=useState(""), [addedBack,setAddedBack]=useState(false);
  const adding=useRef(false);
  const [busy,setBusy]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null);
  const {setCart,products,loading,error,pricingFresh}=cartAccess;
  useEffect(()=>{
    const abort=new AbortController(); let timer=0; const deadline=Date.now()+60000;
    setProblem(false);
    async function check() {
      try {
        const response=await fetch(`/api/payments/vnpay/status?txnRef=${encodeURIComponent(txnRef)}`,{cache:'no-store',signal:abort.signal});
        if (!response.ok) throw new Error('unavailable');
        const body=await response.json(); if (abort.signal.aborted) return;
        setStatus(body.data);
        if (body.data.paymentStatus==='PENDING' && Date.now()<deadline) timer=window.setTimeout(check,3000);
      } catch { if (!abort.signal.aborted) { setStatus(null); setProblem(true); } }
    }
    void check();
    return ()=>{abort.abort();window.clearTimeout(timer);};
  },[txnRef,reload]);
  useEffect(()=>{heading.current?.focus();},[status?.paymentStatus,problem]);
  async function addBack() {
    if (adding.current || addedBack || !status || status.paymentStatus !== 'EXPIRED' || loading || error || !pricingFresh) return;
    adding.current=true; setBusy(true);
    try {
      const response=await fetch(`/api/orders/${encodeURIComponent(status.orderId)}`,{cache:'no-store'});
      if (!response.ok) throw new Error('unavailable');
      const body=await response.json(); const order:OrderHistoryDetail=body.data.order;
      if (order.paymentStatus !== 'EXPIRED' || order.orderStatus !== 'CANCELLED') throw new Error('unavailable');
      setCart(current=>{
        const result=rebuildCartFromOrder(current,order.items,products);
        setMessage(`Đã thêm ${result.added} sản phẩm vào giỏ.${result.skipped ? ` Không thể thêm ${result.skipped} sản phẩm.` : ''}${result.changedPrice ? ' Giá hiện tại đã thay đổi.' : ''}`);
        return result.cart;
      });
      setAddedBack(true);
    } catch { setMessage('Chưa thể thêm lại sản phẩm. Vui lòng thử lại.'); }
    finally { adding.current=false; setBusy(false); }
  }
  const title=problem ? 'Không thể xác minh giao dịch' : !status ? 'Đang kiểm tra giao dịch' : status.paymentStatus==='PAID' ? 'Thanh toán thành công' : status.paymentStatus==='EXPIRED' ? 'Giao dịch đã hết hạn' : status.paymentStatus==='REVIEW_REQUIRED' ? 'Giao dịch cần được kiểm tra' : failed ? 'Thanh toán chưa hoàn tất' : 'Đang chờ xác nhận thanh toán';
  return <><h1 ref={heading} tabIndex={-1}>{title}</h1>
    {!status && !problem && <p role="status">Đang tải trạng thái…</p>}
    {status?.paymentStatus==='PENDING' && <p role="status">VNPay đã chuyển bạn về; hệ thống đang chờ xác nhận.</p>}
    {status?.paymentStatus==='REVIEW_REQUIRED' && <p>Vui lòng liên hệ cửa hàng để kiểm tra giao dịch.</p>}
    {status?.paymentStatus==='EXPIRED' && <p>Đơn đã hết hạn. Bạn có thể thêm sản phẩm vào giỏ để đặt lại.</p>}
    {status && <p>Mã đơn: {status.orderId}</p>}
    {status?.paymentStatus==='EXPIRED' && <button type="button" disabled={busy || addedBack || loading || !!error || !pricingFresh} onClick={addBack}>Thêm lại vào giỏ</button>}
    {message && <p role="status">{message}</p>}
    {(problem || status?.paymentStatus==='PENDING') && <button type="button" onClick={()=>setReload(n=>n+1)}>Tải lại</button>}
    <p><Link href="/account/orders">Xem lịch sử mua hàng</Link> · <Link href="/cart">Xem giỏ hàng</Link></p>
  </>;
}
