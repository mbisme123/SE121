"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./Icon";

export function NavigationSidebar({ admin = false }: { admin?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const title = admin ? "Menu quản trị" : "Menu khách hàng";
  const links = admin ? [
    { label: "Báo cáo bán hàng", href: "/admin" },
    { label: "Tạo tài khoản", href: "/admin/users/new" },
    { label: "Kho hàng", href: "/admin/inventory" },
    { label: "Event giảm giá", href: "/admin/events" },
    { label: "Lịch sử mua hàng", href: "/admin/orders" },
    { label: "Thanh toán", href: "/admin/payments" },
    { label: "Cửa hàng", href: "/" },
  ] : [
    { label: "Cửa hàng", href: "/" },
    { label: "Giảm giá", href: `/?sale=1${searchParams.get("sort") ? `&sort=${encodeURIComponent(searchParams.get("sort")!)}` : ""}#collection` },
    { label: "Lịch sử mua hàng", href: "/account/orders" },
    { label: "Giỏ hàng", href: "/cart" },
  ];

  useEffect(() => { dialog.current?.close(); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  async function logout() {
    setLoggingOut(true);
    setError("");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.assign("/account");
    } catch {
      setError("Chưa thể đăng xuất. Vui lòng thử lại.");
    } finally { setLoggingOut(false); }
  }

  return (
    <>
      <button className="admin-menu-button" type="button" aria-label={`Mở ${title.toLowerCase()}`} aria-haspopup="dialog" aria-controls={id} aria-expanded={open}
        onClick={() => { setError(""); dialog.current?.showModal(); setOpen(true); }}>
        <Icon name="menu" />
      </button>
      <dialog ref={dialog} id={id} className="admin-sidebar" aria-labelledby={`${id}-title`} onClose={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)");
          const first = controls[0], last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.current?.close();
        }}>
        <div className="admin-sidebar-heading">
          <p id={`${id}-title`}>{title}</p>
          <button type="button" aria-label="Đóng menu" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        </div>
        <nav aria-label={admin ? "Điều hướng quản trị" : "Điều hướng khách hàng"}>
          {links.map((link) => {
            const current = link.label === "Giảm giá" ? pathname === "/" && (searchParams.get("sale") === "1" || Boolean(searchParams.get("eventId"))) : pathname === link.href && !(link.label === "Cửa hàng" && (searchParams.get("sale") || searchParams.get("eventId")));
            return <Link key={link.label} href={link.href} className={current ? "active" : ""} aria-current={current ? "page" : undefined} onClick={() => dialog.current?.close()}>
              {link.label}<Icon name="arrow" size={18} />
            </Link>;
          })}
          <button type="button" disabled={loggingOut} onClick={logout}>{loggingOut ? "Đang đăng xuất…" : "Đăng xuất"}<Icon name="arrow" size={18} /></button>
        </nav>
        {error && <p className="sidebar-error" role="alert">{error}</p>}
        <p className="admin-sidebar-note">{admin ? "FORME · Quản trị cửa hàng" : "FORME · Everyday, your way."}</p>
      </dialog>
    </>
  );
}
