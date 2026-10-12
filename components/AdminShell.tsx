"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";

export function AdminShell({
  children,
  userName,
}: {
  children: ReactNode;
  userName: string;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <button
          className="admin-menu-button"
          type="button"
          aria-label="Mở menu quản trị"
          aria-controls="admin-sidebar"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <Icon name="menu" />
        </button>
        <Link className="admin-wordmark" href="/admin">
          forme<span>®</span> <small>ADMIN</small>
        </Link>
        <div className="admin-user">
          <span>{userName}</span>
          <Link href="/">Xem cửa hàng</Link>
        </div>
      </header>

      <button
        className={`admin-sidebar-backdrop${open ? " open" : ""}`}
        type="button"
        aria-label="Đóng menu quản trị"
        tabIndex={open ? 0 : -1}
        onClick={() => setOpen(false)}
      />
      <aside id="admin-sidebar" className={`admin-sidebar${open ? " open" : ""}`}>
        <div className="admin-sidebar-heading">
          <p>MENU QUẢN TRỊ</p>
          <button type="button" aria-label="Đóng menu" onClick={() => setOpen(false)}>
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label="Điều hướng quản trị">
          <Link className={pathname === "/admin" ? "active" : ""} aria-current={pathname === "/admin" ? "page" : undefined} href="/admin" onClick={() => setOpen(false)}>
            <span>01</span> Tổng quan
          </Link>
          <Link className={pathname === "/admin/users/new" ? "active" : ""} aria-current={pathname === "/admin/users/new" ? "page" : undefined} href="/admin/users/new" onClick={() => setOpen(false)}>
            <span>02</span> Thêm nhân viên
          </Link>
          <Link className={pathname === "/admin/inventory" ? "active" : ""} aria-current={pathname === "/admin/inventory" ? "page" : undefined} href="/admin/inventory" onClick={() => setOpen(false)}>
            <span>03</span> Kho hàng
          </Link>
          <Link href="/" onClick={() => setOpen(false)}>
            <span>04</span> Cửa hàng
          </Link>
          <button
            type="button"
            onClick={async () => {
              const response = await fetch("/api/auth/logout", { method: "POST" });
              if (response.ok) window.location.assign("/account");
            }}
          >
            <span>05</span> Đăng xuất
          </button>
        </nav>
        <p className="admin-sidebar-note">FORME / CONTROL ROOM</p>
      </aside>

      <div className="admin-content">{children}</div>
    </div>
  );
}
