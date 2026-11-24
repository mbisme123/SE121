'use client';
import { useEffect, useState } from 'react';
import { money } from '../lib/catalog';

export function VnpayDemoScan({token}:{token:string}) {
  const [amount,setAmount]=useState<number|null>(null),[busy,setBusy]=useState(false),[result,setResult]=useState<'success'|'failure'|null>(null),[error,setError]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    fetch(`/api/payments/vnpay/demo/scan?token=${encodeURIComponent(token)}`,{cache:'no-store',signal:abort.signal})
      .then(async response=>{const body=await response.json();if(!response.ok)throw new Error();return body.data.amount as number;})
      .then(value=>{if(!abort.signal.aborted)setAmount(value);})
      .catch(()=>{if(!abort.signal.aborted)setError('Liên kết không hợp lệ, đã hết hạn hoặc giao dịch đã được xử lý.');});
    return()=>abort.abort();
  },[token]);
  async function complete(outcome:'success'|'failure'){
    setBusy(true);setError('');
    try{const response=await fetch('/api/payments/vnpay/demo/scan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,outcome})});if(!response.ok)throw new Error();setResult(outcome);}
    catch{setError('Không thể xác nhận. Liên kết có thể đã hết hạn hoặc được sử dụng.');setBusy(false);}
  }
  const title=result==='success'?'Đã xác nhận thành công':result==='failure'?'Đã ghi nhận chưa thanh toán':'Xác nhận thanh toán giả lập';
  return <main className="cart-page"><section className="checkout" aria-live="polite"><h1>{title}</h1>
    {result?<p>{result==='success'?'Màn hình máy tính sẽ tự cập nhật. Không có tiền thật được chuyển.':'Giao dịch vẫn đang chờ và không có tiền thật được chuyển.'}</p>:error?<p role="alert">{error}</p>:amount===null?<p role="status">Đang kiểm tra mã QR…</p>:<><p>Số tiền trình diễn: <strong>{money(amount)}</strong></p><p>Đây là mô phỏng trong mạng nội bộ, không phải ứng dụng VNPay và không chuyển tiền thật.</p><button type="button" disabled={busy} onClick={()=>complete('success')}>Xác nhận thành công</button>{' '}<button type="button" disabled={busy} onClick={()=>complete('failure')}>Mô phỏng thất bại</button></>}
  </section></main>;
}
