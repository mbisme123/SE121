'use client';
import { useState } from 'react';

export function VnpayDemo({txnRef}:{txnRef:string}) {
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  async function complete(outcome:'success'|'failure') {
    setBusy(true); setMessage('');
    try {
      const response=await fetch('/api/payments/vnpay/demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({txnRef,outcome})});
      const body=await response.json();
      if (!response.ok || typeof body.returnUrl !== 'string' || !body.returnUrl.startsWith('/payment/vnpay/return?')) throw new Error();
      window.location.assign(body.returnUrl);
    } catch { setMessage('Không thể xử lý giao dịch. Vui lòng kiểm tra đơn hàng và thử lại.'); setBusy(false); }
  }
  return <main className="cart-page"><section className="checkout"><h1>Thanh toán VNPay giả lập</h1><p>Đây là màn hình trình diễn. Không có tiền thật được chuyển và không cần nhập thông tin thẻ.</p><p>Chọn kết quả để tiếp tục:</p><button type="button" disabled={busy} onClick={()=>complete('success')}>Mô phỏng thanh toán thành công</button>{' '}<button type="button" disabled={busy} onClick={()=>complete('failure')}>Mô phỏng thanh toán thất bại</button>{message && <p role="alert">{message}</p>}</section></main>;
}
