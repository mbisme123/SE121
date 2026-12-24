"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "./Icon";
import { SiteHeader } from "./SiteHeader";
import { useCart } from "./use-cart";
import { validateRegistration } from "../lib/password-policy";

const RESET_TOKEN_FORMAT = /^[A-Za-z0-9_-]{32,128}$/;

export function ResetPasswordForm({ initialToken }: { initialToken: string }) {
  const { cart } = useCart();
  const [token] = useState(() => initialToken.trim());
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [tokenInvalid, setTokenInvalid] = useState(() => !RESET_TOKEN_FORMAT.test(initialToken.trim()));
  const [successMessage, setSuccessMessage] = useState("");
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search) {
      window.history.replaceState(null, "", "/account/reset-password");
    }
  }, []);

  useEffect(() => {
    if (!successMessage) return;
    const timer = window.setTimeout(() => {
      window.location.replace("/account?reset=success");
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [successMessage]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const mismatch = validateRegistration(password, passwordConfirmation);
    if (mismatch) {
      setError(mismatch);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          password,
          passwordConfirmation,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        if (body.error?.code === "INVALID_OR_EXPIRED_TOKEN") {
          setTokenInvalid(true);
        }
        throw new Error(body.error?.message || "Không thể đặt lại mật khẩu.");
      }
      setPassword("");
      setPasswordConfirmation("");
      setSuccessMessage(
        body.data?.message || "Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.",
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể đặt lại mật khẩu.");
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
        <section className="auth-panel" aria-labelledby="reset-password-title">
          <h1 id="reset-password-title">Đặt lại mật khẩu</h1>
          {successMessage ? (
            <div className="auth-success" role="status">
              <Icon name="check" size={36} />
              <h2>Đặt lại mật khẩu thành công</h2>
              <p>{successMessage}</p>
              <p className="auth-note">Đang chuyển về trang đăng nhập…</p>
              <a className="primary-button full-width" href="/account?reset=success">
                Đăng nhập ngay <Icon name="arrow" />
              </a>
            </div>
          ) : tokenInvalid ? (
            <div className="auth-success" role="alert">
              <h2>Liên kết không hợp lệ hoặc đã hết hạn</h2>
              <p>
                {error ||
                  "Liên kết đặt lại mật khẩu không hợp lệ, đã được sử dụng hoặc đã hết hạn 15 phút. Vui lòng yêu cầu một liên kết mới."}
              </p>
              <a className="primary-button full-width" href="/account/forgot-password">
                Yêu cầu liên kết mới <Icon name="arrow" />
              </a>
              <a className="auth-inline-link" href="/account">
                Quay lại đăng nhập
              </a>
            </div>
          ) : (
            <>
              <p className="auth-note">
                Nhập mật khẩu mới cho tài khoản FORME của bạn (8–128 ký tự). Sau khi lưu thành công,
                mọi phiên đăng nhập trước đó sẽ được đăng xuất.
              </p>
              <form className="auth-form" onSubmit={submit}>
                <label>
                  Mật khẩu mới
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Tối thiểu 8 ký tự"
                    required
                    minLength={8}
                    maxLength={128}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                <label>
                  Xác nhận mật khẩu mới
                  <input
                    name="passwordConfirmation"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Nhập lại mật khẩu mới"
                    required
                    minLength={8}
                    maxLength={128}
                    value={passwordConfirmation}
                    onChange={(event) => setPasswordConfirmation(event.target.value)}
                    aria-describedby={error ? "reset-password-error" : undefined}
                  />
                </label>
                {error && (
                  <p className="form-error" id="reset-password-error" role="alert">
                    {error}
                  </p>
                )}
                <button className="primary-button full-width" type="submit" disabled={submitting}>
                  {submitting ? "Đang cập nhật…" : "Xác nhận đặt lại mật khẩu"}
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
