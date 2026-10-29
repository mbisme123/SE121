import { redirect } from "next/navigation";
import { getCurrentUser } from "../../lib/auth-server";
import { SalesReports } from "../../components/SalesReports";

export default async function AdminPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role !== "ADMIN") redirect("/");
  return <SalesReports />;
}
