import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FORME — Everyday, your way.",
  description:
    "Khám phá trang phục tối giản cho mọi ngày. Bộ sưu tập quần áo FORME dành cho nam và nữ.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
