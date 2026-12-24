"use client";

import { useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { SiteHeader } from "./SiteHeader";
import { useCart } from "./use-cart";

export function ForgotPasswordForm() {
  const { cart } = useCart();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error?.message || "Chưa thể gửi yêu cầu đặt lại mật khẩu.");
      }
      setSentMessage(
        body.data?.message ||
          "Nếu email đã được đăng ký bằng mật khẩu cho tài khoản khách hàng, chúng tôi đã gửi liên kết đặt lại mật khẩu.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Chưa thể gửi yêu cầu đặt lại mật khẩu.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <SiteHeader cartCount={cartCount} />
      <main className="account-page">
        <div className="account-visual" aria-hidden="true">
          <img src="/images/forme-green.webp" alt="" />
          <p>Mặc theo cách của bạn.</p>
        </div>
        <section className="auth-panel" aria-labelledby="forgot-password-title">
          <h1 id="forgot-password-title">Quên mật khẩu</h1>
          {sentMessage ? (
            <div className="auth-success" role="status">
              <Icon name="check" size={36} />
              <h2>Kiểm tra hộp thư của bạn</h2>
              <p>{sentMessage}</p>
              <p className="auth-note">
                Liên kết đặt lại mật khẩu chỉ có hiệu lực trong 15 phút và chỉ dùng một lần.
              </p>
              <a className="primary-button full-width" href="/account">
                Quay lại đăng nhập <Icon name="arrow" />
              </a>
              <button
                className="text-button"
                type="button"
                onClick={() => {
                  setSentMessage("");
                  setError("");
                }}
              >
                Gửi lại liên kết đặt lại mật khẩu
              </button>
            </div>
          ) : (
            <>
              <p className="auth-note">
                Nhập địa chỉ email <strong>@gmail.com</strong> đã đăng ký bằng mật khẩu cho tài khoản
                khách hàng FORME. Chúng tôi sẽ gửi email có nút xác nhận đặt lại mật khẩu.
              </p>
              <form className="auth-form" onSubmit={submit}>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="ban@gmail.com"
                    pattern=".+@[gG][mM][aA][iI][lL][.][cC][oO][mM]"
                    title="Email phải có đuôi @gmail.com"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    aria-describedby={error ? "forgot-password-error" : undefined}
                  />
                </label>
                {error && (
                  <p className="form-error" id="forgot-password-error" role="alert">
                    {error}
                  </p>
                )}
                <button className="primary-button full-width" type="submit" disabled={submitting}>
                  {submitting ? "Đang gửi…" : "Gửi liên kết đặt lại mật khẩu"}
                  <Icon name="arrow" />
                </button>
              </form>
              <div className="auth-secondary-actions">
                <a className="auth-inline-link" href="/account">
                  Quay lại đăng nhập
                </a>
              </div>
            </>
          )}
        </section>
      </main>
    </>
  );
}
