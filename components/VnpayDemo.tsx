'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';

type QrState={qrDataUrl:string;scanUrl:string;expiresAt:number};
export function VnpayDemo({txnRef}:{txnRef:string}) {
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[qr,setQr]=useState<QrState|null>(null),[paid,setPaid]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    fetch(`/api/payments/vnpay/demo/qr?txnRef=${encodeURIComponent(txnRef)}`,{cache:'no-store',signal:abort.signal})
      .then(async response=>{const body=await response.json();if(!response.ok)throw new Error(body.error?.code);return body.data as QrState;})
      .then(data=>{if(!abort.signal.aborted)setQr(data);})
      .catch(()=>{if(!abort.signal.aborted)setMessage('Không thể tạo QR mạng nội bộ. Bạn vẫn có thể dùng nút mô phỏng trên máy tính.');});
    return()=>abort.abort();
  },[txnRef]);
  useEffect(()=>{
    let timer=0;const abort=new AbortController();
    async function check(){
      try{const response=await fetch(`/api/payments/vnpay/status?txnRef=${encodeURIComponent(txnRef)}`,{cache:'no-store',signal:abort.signal});const body=await response.json();if(response.ok&&body.data.paymentStatus==='PAID'){setPaid(true);return;}}
      catch{/* Poll again while the demonstration page is open. */}
      if(!abort.signal.aborted)timer=window.setTimeout(check,1500);
    }
    void check();return()=>{abort.abort();window.clearTimeout(timer);};
  },[txnRef]);
  async function complete(outcome:'success'|'failure') {
    setBusy(true);setMessage('');
    try {
      const response=await fetch('/api/payments/vnpay/demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({txnRef,outcome})});
      const body=await response.json();
      if(!response.ok||typeof body.returnUrl!=='string'||!body.returnUrl.startsWith('/payment/vnpay/return?'))throw new Error();
      window.location.assign(body.returnUrl);
    } catch {setMessage('Không thể xử lý giao dịch. Vui lòng kiểm tra đơn hàng và thử lại.');setBusy(false);}
  }
  if(paid)return <main className="cart-page"><section className="checkout" aria-live="polite"><h1>Thanh toán giả lập thành công</h1><p>Điện thoại đã xác nhận giao dịch. Không có tiền thật được chuyển.</p><Link href="/account/orders">Xem lịch sử mua hàng</Link></section></main>;
  return <main className="cart-page"><section className="checkout"><h1>Đang chờ quét mã</h1><p>Đây là màn hình trình diễn. Không có tiền thật được chuyển và không cần nhập thông tin thẻ.</p>
    {qr?<><img className="demo-payment-qr" src={qr.qrDataUrl} alt="Mã QR thanh toán giả lập"/><p>Dùng camera điện thoại cùng Wi-Fi để quét mã. Giữ cửa sổ này mở.</p><p className="demo-network-address">Địa chỉ: {new URL(qr.scanUrl).origin}</p></>:!message&&<p role="status">Đang tạo mã QR…</p>}
    {message&&<p role="alert">{message}</p>}
    <details><summary>Không dùng điện thoại</summary><p>Chọn kết quả trực tiếp trên máy tính:</p><button type="button" disabled={busy} onClick={()=>complete('success')}>Mô phỏng thanh toán thành công</button>{' '}<button type="button" disabled={busy} onClick={()=>complete('failure')}>Mô phỏng thanh toán thất bại</button></details>
  </section></main>;
}
