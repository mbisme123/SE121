import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/auth-server";

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role !== "ADMIN") redirect("/");

  return (
    <main className="admin-page">
      <p className="eyebrow">FORME ADMIN</p>
      <h1>Khu vực quản trị</h1>
      <p>Phân quyền quản trị đã sẵn sàng. Các công cụ quản lý sẽ được phát triển sau.</p>
      <a className="primary-button" href="/">Về trang chủ</a>
    </main>
  );
}
