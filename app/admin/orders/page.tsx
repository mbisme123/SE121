import { redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/auth-server";
import { orderHistoryService } from "../../../lib/backend";
import { OrderHistory } from "../../../components/OrderHistory";

export default async function AdminOrdersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (user.role !== "ADMIN") redirect("/");
  return <OrderHistory admin customers={orderHistoryService.customers(user)} />;
}
