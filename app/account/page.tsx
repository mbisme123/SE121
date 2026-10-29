"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icon";
import { SiteHeader } from "../../components/SiteHeader";
import { useCart } from "../../components/use-cart";
import type { PublicUser } from "../../lib/auth";

export default function AccountPage() {
  const { cart } = useCart();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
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
