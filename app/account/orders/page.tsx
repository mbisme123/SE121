import { redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/auth-server";
import { CustomerOrderHistory } from "../../../components/OrderHistory";

export default async function CustomerOrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role === "ADMIN") redirect("/admin/orders");
  return <CustomerOrderHistory />;
}
