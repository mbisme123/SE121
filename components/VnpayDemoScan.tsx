'use client';

import { useEffect, useState } from 'react';
import { money } from '../lib/catalog';
import type { DemoPaymentAction } from '../lib/payment';

export function VnpayDemoScan({ token }: { token: string }) {
  const [amount, setAmount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'paid' | 'cancelled' | 'expired' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/payments/vnpay/demo/scan?token=${encodeURIComponent(token)}`, { cache: 'no-store', signal: abort.signal })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error();
        return body.data.amount as number;
      })
      .then(value => { if (!abort.signal.aborted) setAmount(value); })
      .catch(() => { if (!abort.signal.aborted) setError('Liên kết không hợp lệ, đã hết hạn hoặc giao dịch đã được xử lý.'); });
    return () => abort.abort();
  }, [token]);

  async function complete(action: Extract<DemoPaymentAction, 'confirm' | 'cancel'>) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/payments/vnpay/demo/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action }),
      });
      const body = await response.json();
      if (!response.ok) {
        if (body?.error?.code === 'PAYMENT_EXPIRED') {
          setResult('expired');
          return;
        }
        throw new Error();
      }
      setResult(body?.data?.paymentStatus === 'PAID' ? 'paid' : body?.data?.failureReason === 'expired' ? 'expired' : 'cancelled');
    } catch {
      setError('Không thể xác nhận. Liên kết có thể đã hết hạn hoặc được sử dụng.');
      setBusy(false);
    }
  }

  const title =
    result === 'paid'
      ? 'Thanh toán thành công'
      : result === 'cancelled' || result === 'expired'
        ? 'Thanh toán thất bại'
        : 'Xác nhận chuyển khoản';

  const badgeTone =
    result === 'paid'
      ? 'paid'
      : result === 'cancelled' || result === 'expired' || error
        ? 'failed'
        : 'pending';

  const badgeText =
    result === 'paid'
      ? 'Chuyển khoản · Đã thanh toán'
      : result === 'expired'
        ? 'Chuyển khoản · Hết hạn'
        : result === 'cancelled'
          ? 'Chuyển khoản · Đã hủy'
          : error
            ? 'Không khả dụng'
            : 'Chuyển khoản · Chờ thanh toán';

  return (
    <main className="cart-page">
      <section className="checkout payment-card" aria-live="polite">
        <span className="status-badge" data-payment-tone={badgeTone}>{badgeText}</span>
        <h1>{title}</h1>
        {result ? (
          <p className="payment-summary-copy">
            {result === 'paid'
              ? 'Màn hình máy tính sẽ tự cập nhật. Không có tiền thật được chuyển (chế độ demo).'
              : result === 'expired'
                ? 'Đã hết thời gian thanh toán. Tồn kho đã được hoàn lại.'
                : 'Giao dịch đã được hủy và tồn kho đã được hoàn lại. Màn hình máy tính sẽ tự cập nhật.'}
          </p>
        ) : error ? (
          <p role="alert" className="form-error">{error}</p>
        ) : amount === null ? (
          <p role="status" className="payment-loading">Đang kiểm tra mã QR…</p>
        ) : (
          <>
            <p className="payment-summary-copy">Số tiền thanh toán: <strong>{money(amount)}</strong></p>
            <p className="payment-demo-notice">Chế độ demo nội bộ: không phải ứng dụng ngân hàng/VNPay và không chuyển tiền thật.</p>
            <div className="demo-payment-actions">
              <button type="button" className="primary-button" disabled={busy} onClick={() => void complete('confirm')}>
                Xác nhận thanh toán
              </button>
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void complete('cancel')}>
                Hủy
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
