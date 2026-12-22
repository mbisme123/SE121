'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { money } from '../lib/catalog';
import { settleBrowserPaymentCart } from '../lib/cart-recovery';
import type { DemoPaymentAction, PaymentStatusView } from '../lib/payment';

type QrData = {
  mode: 'localhost' | 'lan';
  orderId: string;
  txnRef: string;
  amount: number;
  qrDataUrl: string;
  scanUrl?: string;
  expiresAt: number;
  serverTime: number;
};

const REDIRECT_DELAY_MS = 5_000;
const VALID_TXN_REF = /^[A-Za-z0-9]{1,100}$/;

function formatCountdown(ms: number) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function VnpayDemo({ txnRef }: { txnRef: string }) {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [status, setStatus] = useState<PaymentStatusView | null>(null);
  const [qr, setQr] = useState<QrData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [missingError, setMissingError] = useState('');
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [redirectSeconds, setRedirectSeconds] = useState<number>(5);
  const [reloadTick, setReloadTick] = useState(0);

  const clockOffsetRef = useRef<number>(0);
  const currentStatus = useRef<PaymentStatusView | null>(null);
  const inFlightRef = useRef(false);
  const expireAttemptedRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const applyServerStatus = useCallback((next: PaymentStatusView) => {
    const previous = currentStatus.current;
    if (previous?.txnRef === next.txnRef && previous.paymentStatus !== 'PENDING' && next.paymentStatus === 'PENDING') return;
    currentStatus.current = next;
    clockOffsetRef.current = next.serverTime - Date.now();
    setStatus(next);
    setRemainingMs(Math.max(0, next.expiresAt - next.serverTime));
    if (next.paymentStatus !== 'PENDING') {
      setQr(null);
      setErrorMessage('');
    }
  }, []);

  const submitAction = useCallback(
    async (action: DemoPaymentAction) => {
      if (inFlightRef.current || !VALID_TXN_REF.test(txnRef)) return;
      inFlightRef.current = true;
      setBusy(true);
      setErrorMessage('');
      try {
        const response = await fetch('/api/payments/vnpay/demo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ txnRef, action }),
        });
        const body = await response.json();
        if (body?.data && typeof body.data.paymentStatus === 'string') {
          const nextStatus = body.data as PaymentStatusView;
          applyServerStatus(nextStatus);
          if (body.error?.code === 'NOT_EXPIRED') {
            expireAttemptedRef.current = false;
          }
          return;
        }
        if (response.status === 401 || response.status === 403) {
          setErrorMessage('Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại đúng tài khoản đã đặt hàng.');
          return;
        }
        if (response.status === 404) {
          setMissingError('Không tìm thấy giao dịch hoặc bạn không có quyền truy cập.');
          return;
        }
        setErrorMessage(body?.error?.message || 'Không thể xử lý giao dịch lúc này. Vui lòng thử lại.');
      } catch {
        setErrorMessage('Lỗi kết nối hoặc máy chủ không phản hồi. Vui lòng thử lại để kiểm tra kết quả từ máy chủ.');
      } finally {
        inFlightRef.current = false;
        setBusy(false);
      }
    },
    [txnRef, applyServerStatus],
  );

  // Initial load & reload: fetch session, authoritative status, and QR if still pending.
  useEffect(() => {
    if (!VALID_TXN_REF.test(txnRef)) {
      setLoading(false);
      setMissingError('Không tìm thấy mã giao dịch hợp lệ.');
      return;
    }
    const abort = new AbortController();
    expireAttemptedRef.current = false;
    setLoading(true);
    setErrorMessage('');
    setMissingError('');

    async function load() {
      try {
        const [sessionRes, statusRes] = await Promise.all([
          fetch('/api/auth/session', { cache: 'no-store', signal: abort.signal }),
          fetch(`/api/payments/vnpay/status?txnRef=${encodeURIComponent(txnRef)}`, {
            cache: 'no-store',
            signal: abort.signal,
          }),
        ]);
        if (abort.signal.aborted) return;

        if (sessionRes.ok) {
          const sessionBody = await sessionRes.json();
          const id = typeof sessionBody?.data?.user?.id === 'string' ? sessionBody.data.user.id : null;
          setUserId(id);
        }

        if (statusRes.status === 401 || statusRes.status === 403) {
          setMissingError('Vui lòng đăng nhập bằng tài khoản khách hàng đã tạo đơn này.');
          return;
        }
        if (statusRes.status === 404) {
          setMissingError('Không tìm thấy giao dịch hoặc bạn không có quyền xem giao dịch này.');
          return;
        }
        if (!statusRes.ok) {
          throw new Error('status_unavailable');
        }

        const statusBody = await statusRes.json();
        if (abort.signal.aborted) return;
        const current = statusBody.data as PaymentStatusView;
        applyServerStatus(current);

        if (current.paymentStatus === 'PENDING') {
          if (current.serverTime >= current.expiresAt) {
            expireAttemptedRef.current = true;
            await submitAction('expire');
            return;
          }
          const qrRes = await fetch(`/api/payments/vnpay/demo/qr?txnRef=${encodeURIComponent(txnRef)}`, {
            cache: 'no-store',
            signal: abort.signal,
          });
          if (abort.signal.aborted) return;
          const qrBody = await qrRes.json();
          if (qrRes.ok && qrBody?.data) {
            const qrData = qrBody.data as QrData;
            clockOffsetRef.current = qrData.serverTime - Date.now();
            setRemainingMs(Math.max(0, qrData.expiresAt - qrData.serverTime));
            setQr(qrData);
          } else if (qrBody?.error?.code === 'EXPIRED') {
            expireAttemptedRef.current = true;
            await submitAction('expire');
          } else if (qrBody?.data && typeof qrBody.data.paymentStatus === 'string') {
            applyServerStatus(qrBody.data as PaymentStatusView);
          } else {
            setErrorMessage(qrBody?.error?.message || 'Không thể tải mã QR lúc này. Bạn vẫn có thể thử lại.');
          }
        }
      } catch {
        if (!abort.signal.aborted) {
          setErrorMessage('Không thể kết nối máy chủ để xác minh giao dịch. Vui lòng thử lại.');
        }
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => abort.abort();
  }, [txnRef, reloadTick, applyServerStatus, submitAction]);

  // Countdown driven by server deadline + offset; triggers POST expire once at deadline.
  useEffect(() => {
    if (!status || status.paymentStatus !== 'PENDING') return;
    const updateTick = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      const left = Math.max(0, status.expiresAt - serverNow);
      setRemainingMs(left);
      if (left <= 0 && !expireAttemptedRef.current && !inFlightRef.current) {
        expireAttemptedRef.current = true;
        void submitAction('expire');
      }
    };
    updateTick();
    const interval = window.setInterval(updateTick, 250);
    return () => window.clearInterval(interval);
  }, [status, submitAction]);

  // Background status poll while PENDING (picks up LAN phone confirmation/cancel or server sweep).
  useEffect(() => {
    if (!status || status.paymentStatus !== 'PENDING') return;
    let timer = 0;
    const abort = new AbortController();
    async function poll() {
      if (abort.signal.aborted) return;
      if (!inFlightRef.current) {
        try {
          const response = await fetch(`/api/payments/vnpay/status?txnRef=${encodeURIComponent(txnRef)}`, {
            cache: 'no-store',
            signal: abort.signal,
          });
          if (response.ok && !abort.signal.aborted) {
            const body = await response.json();
            if (abort.signal.aborted) return;
            if (!inFlightRef.current) {
              const next = body.data as PaymentStatusView;
              applyServerStatus(next);
              if (next.paymentStatus !== 'PENDING') return;
            }
          }
        } catch {
          /* Retry on next poll interval while page remains open. */
        }
      }
      if (!abort.signal.aborted) timer = window.setTimeout(poll, 1500);
    }
    timer = window.setTimeout(poll, 1500);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [txnRef, status?.paymentStatus, applyServerStatus]);

  // Settle local cart snapshot strictly after server confirms PAID or EXPIRED, scoped to userId.
  useEffect(() => {
    if (!userId || !status) return;
    if (status.paymentStatus !== 'PAID' && status.paymentStatus !== 'EXPIRED') return;
    let active = true;
    const outcome = status.paymentStatus === 'PAID' ? 'PAID' : 'FAILED';
    void settleBrowserPaymentCart(userId, status.txnRef, outcome, status.orderId).catch(() => {
      if (active) setErrorMessage('Đã xác nhận kết quả ở máy chủ nhưng chưa thể cập nhật bộ nhớ trình duyệt. Hãy tải lại trang.');
    });
    return () => { active = false; };
  }, [userId, status?.txnRef, status?.orderId, status?.paymentStatus]);

  // Auto-redirect to home (/) exactly 5 seconds after showing a verified final result; clean up on leave.
  const finalResultKey =
    status && (status.paymentStatus === 'PAID' || status.paymentStatus === 'EXPIRED')
      ? `${status.txnRef}:${status.paymentStatus}`
      : null;

  useEffect(() => {
    if (!finalResultKey) return;
    const startedAt = Date.now();
    setRedirectSeconds(5);
    const countdown = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      setRedirectSeconds(Math.max(0, Math.ceil((REDIRECT_DELAY_MS - elapsed) / 1000)));
    }, 250);
    const redirectTimer = window.setTimeout(() => {
      router.replace('/');
    }, REDIRECT_DELAY_MS);
    return () => {
      window.clearInterval(countdown);
      window.clearTimeout(redirectTimer);
    };
  }, [finalResultKey, router]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [finalResultKey, missingError]);

  if (missingError) {
    return (
      <main className="cart-page">
        <section className="checkout payment-card" aria-live="polite">
          <span className="status-badge" data-payment-tone="failed">Không khả dụng</span>
          <h1 ref={headingRef} tabIndex={-1}>Không thể mở giao dịch</h1>
          <p role="alert" className="form-error">{missingError}</p>
          <p className="demo-payment-links">
            <Link href="/">Về trang chủ</Link>
            <span aria-hidden="true">·</span>
            <Link href="/cart">Xem giỏ hàng</Link>
            <span aria-hidden="true">·</span>
            <Link href="/account">Đăng nhập</Link>
          </p>
        </section>
      </main>
    );
  }

  if (status && status.paymentStatus === 'PAID') {
    return (
      <main className="cart-page">
        <section className="checkout payment-card" aria-live="polite">
          <span className="status-badge" data-payment-tone="paid">Chuyển khoản · Đã thanh toán</span>
          <h1 ref={headingRef} tabIndex={-1}>Thanh toán thành công</h1>
          <p className="payment-summary-copy">Đơn hàng <strong className="payment-order-code">{status.orderId}</strong> đã được xác nhận thanh toán số tiền <strong>{money(status.amount)}</strong>.</p>
          <p className="payment-demo-notice">Chế độ demo: Không có tiền thật được chuyển.</p>
          <p role="status" className="payment-redirect-notice" data-testid="redirect-notice">Tự động quay về trang chủ sau {redirectSeconds} giây.</p>
          {errorMessage && <p role="alert" className="form-error">{errorMessage}</p>}
          <p className="demo-payment-links">
            <Link href="/">Về trang chủ ngay</Link>
            <span aria-hidden="true">·</span>
            <Link href="/account/orders">Xem lịch sử mua hàng</Link>
            <span aria-hidden="true">·</span>
            <Link href="/cart">Xem giỏ hàng</Link>
          </p>
        </section>
      </main>
    );
  }

  if (status && status.paymentStatus === 'EXPIRED') {
    const expired = status.failureReason !== 'cancelled';
    return (
      <main className="cart-page">
        <section className="checkout payment-card" aria-live="polite">
          <span className="status-badge" data-payment-tone="failed">{expired ? 'Chuyển khoản · Hết hạn' : 'Chuyển khoản · Đã hủy'}</span>
          <h1 ref={headingRef} tabIndex={-1}>Thanh toán thất bại</h1>
          {expired ? (
            <p className="payment-summary-copy">Đã hết thời gian thanh toán. Đơn hàng <strong className="payment-order-code">{status.orderId}</strong> đã kết thúc, tồn kho đã được hoàn lại và giỏ hàng của bạn được giữ nguyên.</p>
          ) : (
            <p className="payment-summary-copy">Bạn đã hủy giao dịch cho đơn hàng <strong className="payment-order-code">{status.orderId}</strong>. Tồn kho đã được hoàn lại và giỏ hàng của bạn được giữ nguyên.</p>
          )}
          <p role="status" className="payment-redirect-notice" data-testid="redirect-notice">Tự động quay về trang chủ sau {redirectSeconds} giây.</p>
          {errorMessage && <p role="alert" className="form-error">{errorMessage}</p>}
          <p className="demo-payment-links">
            <Link href="/">Về trang chủ ngay</Link>
            <span aria-hidden="true">·</span>
            <Link href="/cart">Quay lại giỏ hàng</Link>
            <span aria-hidden="true">·</span>
            <Link href="/account/orders">Xem lịch sử mua hàng</Link>
          </p>
        </section>
      </main>
    );
  }

  if (status && status.paymentStatus === 'REVIEW_REQUIRED') {
    return (
      <main className="cart-page">
        <section className="checkout payment-card" aria-live="polite">
          <span className="status-badge" data-payment-tone="warning">Chuyển khoản · Cần kiểm tra</span>
          <h1 ref={headingRef} tabIndex={-1}>Giao dịch cần được kiểm tra</h1>
          <p className="payment-summary-copy">Mã đơn: <strong className="payment-order-code">{status.orderId}</strong>. Vui lòng liên hệ cửa hàng để kiểm tra giao dịch.</p>
          <p className="demo-payment-links">
            <Link href="/">Về trang chủ</Link>
            <span aria-hidden="true">·</span>
            <Link href="/account/orders">Xem lịch sử mua hàng</Link>
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="cart-page">
      <section className="checkout payment-card" aria-live="polite">
        <span className="status-badge" data-payment-tone="pending">Chuyển khoản · Chờ thanh toán</span>
        <h1 ref={headingRef} tabIndex={-1}>Chuyển khoản</h1>
        <p className="payment-demo-notice">Chế độ demo: Không có tiền thật được chuyển và mã QR không liên kết tới tài khoản ngân hàng.</p>

        {loading && !status ? (
          <p role="status" className="payment-loading">Đang tải thông tin giao dịch…</p>
        ) : status ? (
          <>
            <dl className="demo-payment-meta">
              <div className="demo-payment-order-id">
                <dt>Mã đơn hàng</dt>
                <dd>{status.orderId}</dd>
              </div>
              <div>
                <dt>Số tiền thanh toán</dt>
                <dd className="demo-payment-amount" data-testid="payment-amount">{money(status.amount)}</dd>
              </div>
              <div>
                <dt>Thời gian còn lại</dt>
                <dd>
                  <time
                    className="demo-payment-timer"
                    data-testid="payment-countdown"
                    dateTime={new Date(status.expiresAt).toISOString()}
                  >
                    {formatCountdown(remainingMs)}
                  </time>
                </dd>
              </div>
            </dl>

            {qr ? (
              <div className="demo-payment-qr-box">
                <img className="demo-payment-qr" src={qr.qrDataUrl} alt="Mã QR chuyển khoản" />
                {qr.mode === 'lan' && qr.scanUrl ? (
                  <>
                    <p className="demo-network-address">Dùng camera điện thoại cùng Wi-Fi để quét mã. Giữ cửa sổ này mở.</p>
                    <p className="demo-network-address">Địa chỉ: {new URL(qr.scanUrl).origin}</p>
                  </>
                ) : (
                  <p className="demo-network-address">Mã QR demo cục bộ (mã tham chiếu {status.txnRef.slice(0, 12).toUpperCase()} · {money(status.amount)}).</p>
                )}
              </div>
            ) : !errorMessage && <p role="status" className="payment-loading">Đang tạo mã QR…</p>}

            {qr && <div className="demo-payment-actions">
              <button
                type="button"
                className="primary-button"
                disabled={busy || remainingMs <= 0}
                onClick={() => void submitAction('confirm')}
              >
                {busy ? 'Đang xử lý…' : 'Xác nhận thanh toán'}
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => void submitAction('cancel')}
              >
                Hủy
              </button>
            </div>}
          </>
        ) : null}

        {errorMessage && (
          <div role="alert" className="demo-payment-error">
            <p className="form-error">{errorMessage}</p>
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => setReloadTick(n => n + 1)}
            >
              Thử lại
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
