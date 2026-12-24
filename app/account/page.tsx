"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icon";
import { SiteHeader } from "../../components/SiteHeader";
import { useCart } from "../../components/use-cart";
import type { PublicUser } from "../../lib/auth";

const googleErrorMessages: Record<string, string> = {
  google_cancelled: "Bạn đã hủy đăng nhập Google.",
  google_unconfigured: "Google OAuth 2.0 chưa được cấu hình (cần GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET trong .env.local).",
  google_state_invalid: "Phiên xác thực Google đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.",
  google_failed: "Không thể xác thực với Google. Chỉ hỗ trợ tài khoản @gmail.com đã xác minh.",
};

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z" />
    </svg>
  );
}

export default function AccountPage() {
  const { cart } = useCart();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const queryError = params.get("error");
    if (queryError && googleErrorMessages[queryError]) {
      setError(googleErrorMessages[queryError]);
    }
    if (params.get("reset") === "success") {
      setNotice("Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.");
    }
    const controller = new AbortController();
    fetch("/api/auth/session", { signal: controller.signal })
      .then((response) => response.json())
      .then((body) => {
        const nextUser = body.data?.user ?? null;
        if (nextUser) window.location.replace(nextUser.role === "ADMIN" ? "/admin" : "/#collection");
        else setUser(nextUser);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);

  function chooseMode(nextMode: "login" | "register") {
    setMode(nextMode);
    setError("");
    setNotice("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (mode === "register" && data.password !== data.passwordConfirmation) {
      setError("Mật khẩu xác nhận chưa trùng khớp.");
      return;
    }
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể xử lý yêu cầu.");
      if (body.data.user.role === "ADMIN") {
        window.location.assign("/admin");
        return;
      }
      if (mode === "login") {
        window.location.replace("/#collection");
        return;
      }
      setUser(body.data.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể xử lý yêu cầu.");
    } finally {
      setSubmitting(false);
    }
  }

  async function logout() {
    setSubmitting(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      setUser(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <SiteHeader cartCount={cartCount} />
      <main className="account-page">
        <div className="account-visual" aria-hidden="true">
          <img
            src="/images/forme-green.webp"
            alt=""
          />
          <p>Mặc theo cách của bạn.</p>
        </div>
        <section className="auth-panel" aria-labelledby="account-title">
          <h1 id="account-title">
            {mode === "login" ? "Chào bạn trở lại." : "Tạo tài khoản."}
          </h1>
          {loading ? (
            <p className="auth-note" role="status">Đang kiểm tra phiên đăng nhập…</p>
          ) : user ? (
            <div className="auth-success" role="status">
              <Icon name="check" size={36} />
              <h2>Xin chào, {user.fullName}</h2>
              <p>{user.email}</p>
              <p>Vai trò: {user.role === "ADMIN" ? "Quản trị viên" : "Khách hàng"}</p>
              {user.role === "ADMIN" && (
                <a className="primary-button full-width" href="/admin">
                  Khu vực quản trị <Icon name="arrow" />
                </a>
              )}
              <a className="primary-button full-width" href="/#collection">
                Tiếp tục mua sắm <Icon name="arrow" />
              </a>
              <button
                className="text-button"
                type="button"
                disabled={submitting}
                onClick={logout}
              >
                Đăng xuất
              </button>
            </div>
          ) : (
            <>
              <div className="auth-tabs" aria-label="Chọn biểu mẫu">
                <button
                  className={mode === "login" ? "active" : ""}
                  aria-pressed={mode === "login"}
                  onClick={() => chooseMode("login")}
                >
                  Đăng nhập
                </button>
                <button
                  className={mode === "register" ? "active" : ""}
                  aria-pressed={mode === "register"}
                  onClick={() => chooseMode("register")}
                >
                  Đăng ký
                </button>
              </div>
              <p className="auth-note">Thông tin được bảo vệ bằng phiên đăng nhập an toàn.</p>

              <div className="google-auth-section">
                <a
                  href="/api/auth/google"
                  className="google-auth-button full-width"
                  aria-disabled={submitting}
                  onClick={(event) => {
                    if (submitting) {
                      event.preventDefault();
                      return;
                    }
                    setSubmitting(true);
                  }}
                >
                  <GoogleLogo />
                  <span>Tiếp tục với Google</span>
                </a>
                <div className="auth-divider" role="separator">
                  <span>hoặc dùng mật khẩu</span>
                </div>
              </div>

              <form
                className="auth-form"
                onSubmit={submit}
              >
                {mode === "register" && (
                  <label>
                    Họ và tên
                    <input
                      name="fullName"
                      autoComplete="name"
                      placeholder="Nguyễn Minh An"
                      required
                      minLength={2}
                      maxLength={100}
                    />
                  </label>
                )}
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
                  />
                </label>
                <label>
                  Mật khẩu
                  <input
                    name="password"
                    type="password"
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    placeholder="Tối thiểu 8 ký tự"
                    required
                    minLength={8}
                    maxLength={128}
                  />
                </label>
                {mode === "register" && (
                  <label>
                    Xác nhận mật khẩu
                    <input
                      name="passwordConfirmation"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Nhập lại mật khẩu"
                      required
                      minLength={8}
                      maxLength={128}
                      aria-describedby={error ? "auth-error" : undefined}
                    />
                  </label>
                )}
                {mode === "login" && (
                  <div className="auth-inline-row">
                    <a className="auth-inline-link" href="/account/forgot-password">
                      Quên mật khẩu?
                    </a>
                  </div>
                )}
                {notice && (
                  <p className="auth-notice" role="status">
                    {notice}
                  </p>
                )}
                {error && (
                  <p className="form-error" id="auth-error" role="alert">
                    {error}
                  </p>
                )}
                <button className="primary-button full-width" type="submit" disabled={submitting}>
                  {submitting ? "Đang xử lý…" : mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}
                  <Icon name="arrow" />
                </button>
              </form>
            </>
          )}
        </section>
      </main>
    </>
  );
}
