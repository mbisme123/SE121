"use client";

import { useState, type FormEvent } from "react";
import type { PublicUser, Role } from "../../../../lib/auth";

export default function NewUserPage() {
  const [role, setRole] = useState<Role>("CUSTOMER");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<PublicUser | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (data.password !== data.passwordConfirmation) {
      setError("Mật khẩu xác nhận chưa trùng khớp.");
      return;
    }
    setSubmitting(true);
    setError("");
    setCreated(null);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Không thể tạo tài khoản.");
      setCreated(body.data.user);
      form.reset();
      setRole("CUSTOMER");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể tạo tài khoản.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="admin-dashboard admin-create-page">
      <header className="admin-page-heading">
        <div>
          <p className="eyebrow">QUẢN LÝ TÀI KHOẢN / TẠO MỚI</p>
          <h1>Thêm nhân viên.</h1>
        </div>
      </header>
      <div className="admin-create-grid">
        <section className="admin-create-intro" aria-label="Hướng dẫn tạo tài khoản">
          <span>01 / TÀI KHOẢN</span>
          <h2>Chọn đúng vai trò cho người mới.</h2>
          <p>Tài khoản khách hàng dùng để mua sắm. Tài khoản admin có quyền truy cập khu quản trị và cần thêm thông tin cá nhân.</p>
        </section>
        <section className="admin-create-card" aria-labelledby="new-user-title">
          <p className="eyebrow">THÔNG TIN NGƯỜI DÙNG</p>
          <h2 id="new-user-title">Tạo tài khoản</h2>
          {created && (
            <div className="admin-create-success" role="status">
              Đã tạo tài khoản {created.role === "ADMIN" ? "admin" : "khách hàng"} cho <strong>{created.fullName}</strong> ({created.email}).
            </div>
          )}
          <form className="admin-create-form" onSubmit={submit}>
            <fieldset className="admin-role-options">
              <legend>Loại tài khoản</legend>
              <label className={role === "CUSTOMER" ? "selected" : ""}>
                <input type="radio" name="role" value="CUSTOMER" checked={role === "CUSTOMER"} onChange={() => setRole("CUSTOMER")} />
                <span>Khách hàng<small>Mua sắm tại FORME</small></span>
              </label>
              <label className={role === "ADMIN" ? "selected" : ""}>
                <input type="radio" name="role" value="ADMIN" checked={role === "ADMIN"} onChange={() => setRole("ADMIN")} />
                <span>Admin<small>Truy cập khu quản trị</small></span>
              </label>
            </fieldset>
            <div className="admin-form-grid">
              <label>Họ và tên<input name="fullName" autoComplete="name" required minLength={2} maxLength={100} placeholder="Nguyễn Minh An" /></label>
              <label>Email<input name="email" type="email" autoComplete="off" required maxLength={254} placeholder="ban@gmail.com" pattern=".+@[gG][mM][aA][iI][lL][.][cC][oO][mM]" title="Email phải có đuôi @gmail.com" /></label>
              {role === "ADMIN" && (
                <>
                  <label>Ngày sinh<input name="birthDate" type="date" required /></label>
                  <label>Số điện thoại<input name="phone" type="tel" inputMode="tel" autoComplete="off" required placeholder="090 123 4567" /></label>
                  <label className="wide">Địa chỉ ở<textarea name="address" autoComplete="off" required minLength={5} maxLength={250} rows={3} placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố" /></label>
                </>
              )}
              <label>Mật khẩu<input name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} placeholder="Tối thiểu 8 ký tự" /></label>
              <label>Xác nhận mật khẩu<input name="passwordConfirmation" type="password" autoComplete="new-password" required minLength={8} maxLength={128} placeholder="Nhập lại mật khẩu" /></label>
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="primary-button" type="submit" disabled={submitting}>
              {submitting ? "Đang tạo…" : "Tạo tài khoản"} <span aria-hidden="true">↗</span>
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
