import { redirect } from "next/navigation";
import { AdminShell } from "../../components/AdminShell";
import { getCurrentUser } from "../../lib/auth-server";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role !== "ADMIN") redirect("/");

  return <AdminShell userName={user.fullName}>{children}</AdminShell>;
}
