"use client";

import Link from "next/link";
import type { MouseEvent } from "react";
import { Icon } from "./Icon";

type SiteHeaderProps = {
  cartCount: number;
  activeGender?: string;
  onGenderChange?: (gender: string) => void;
  onSearch?: () => void;
  searchExpanded?: boolean;
};

export function SiteHeader({
  cartCount,
  activeGender,
  onGenderChange,
  onSearch,
  searchExpanded,
}: SiteHeaderProps) {
  function chooseGender(event: MouseEvent<HTMLAnchorElement>, gender: string) {
    if (!onGenderChange) return;
    event.preventDefault();
    onGenderChange(gender);
  }

  return (
    <>
      <div className="announcement">
        <span>GOOD DAYS START WITH GOOD BASICS.</span>
        <span>
          Miễn phí giao hàng cho đơn từ 699K <span aria-hidden="true">↗</span>
        </span>
      </div>
      <header className="site-header">
        <div className="header">
          <Link href="/" className="wordmark" aria-label="FORME — Trang chủ">
            forme<span>®</span>
          </Link>
          <nav className="navigation" aria-label="Danh mục chính">
            <Link
              href="/#collection"
              className={activeGender === "Tất cả" ? "active" : ""}
              onClick={(event) => chooseGender(event, "Tất cả")}
            >
              Khám phá
            </Link>
            <Link
              href="/#collection"
              className={activeGender === "Nữ" ? "active" : ""}
              onClick={(event) => chooseGender(event, "Nữ")}
            >
              Nữ
            </Link>
            <Link
              href="/#collection"
              className={activeGender === "Nam" ? "active" : ""}
              onClick={(event) => chooseGender(event, "Nam")}
            >
              Nam
            </Link>
          </nav>
          <div className="header-actions">
            {onSearch ? (
              <button
                className="icon-button"
                aria-label="Tìm kiếm"
                aria-expanded={searchExpanded}
                onClick={onSearch}
              >
                <Icon name="search" />
              </button>
            ) : (
              <Link
                className="icon-button"
                href="/#collection"
                aria-label="Tìm sản phẩm"
              >
                <Icon name="search" />
              </Link>
            )}
            <Link
              className="icon-button"
              href="/account"
              aria-label="Đăng nhập hoặc đăng ký"
            >
              <Icon name="user" />
            </Link>
            <Link
              className="cart-button"
              href="/cart"
              aria-label={`Xem giỏ hàng, ${cartCount} sản phẩm`}
            >
              <Icon name="bag" />
              <span className="cart-label">Giỏ hàng</span>
              <span className="cart-count">{cartCount}</span>
            </Link>
          </div>
        </div>
      </header>
    </>
  );
}
