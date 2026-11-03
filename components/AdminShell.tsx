"use client";

import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { NavigationSidebar } from "./NavigationSidebar";

export function AdminShell({
  children,
  userName,
}: {
  children: ReactNode;
  userName: string;
}) {
  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <Suspense fallback={null}><NavigationSidebar admin /></Suspense>
        <Link className="admin-wordmark" href="/admin">
          forme<span>®</span> <small>ADMIN</small>
        </Link>
        <div className="admin-user">
          <span>{userName}</span>
          <Link href="/admin/events">Event giảm giá</Link>
          <Link href="/">Xem cửa hàng</Link>
        </div>
      </header>

      <div className="admin-content">{children}</div>
    </div>
  );
}
