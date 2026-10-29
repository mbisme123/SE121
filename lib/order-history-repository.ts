import { getDatabase } from "./database.ts";
import type { OrderHistoryReader } from "./backend-contracts.ts";
import type { HistoryScope, OrderCustomer, OrderHistorySummary, OrderHistoryDetail } from "./order-history.ts";

type SummaryRow = Omit<OrderHistorySummary, "customer"> & { customerId?: string; customerName?: string; customerEmail?: string };
type DetailRow = SummaryRow & { recipientName: string; recipientPhone: string; recipientAddress: string };
const summaryFields = `o.id, o.created_at AS createdAt, o.subtotal, o.shipping, o.total,
  o.payment_method AS paymentMethod, CASE WHEN l.paid_at IS NOT NULL THEN 'PAID' ELSE o.payment_status END AS paymentStatus,
  coalesce(l.status, 'PENDING') AS orderStatus, l.paid_at AS paidAt, l.cancellation_note AS cancellationNote,
  (SELECT coalesce(sum(quantity), 0) FROM order_items WHERE order_id = o.id) AS itemQuantity`;
const customerFields = ", u.id AS customerId, u.full_name AS customerName, u.email AS customerEmail";

function summary(row: SummaryRow): OrderHistorySummary {
  return {
    id: row.id, createdAt: row.createdAt, itemQuantity: row.itemQuantity,
    subtotal: row.subtotal, shipping: row.shipping, total: row.total,
    paymentMethod: row.paymentMethod, paymentStatus: row.paymentStatus,
    orderStatus: row.orderStatus, paidAt: row.paidAt, cancellationNote: row.cancellationNote,
    ...(row.customerId ? { customer: { id: row.customerId, fullName: row.customerName!, email: row.customerEmail! } } : {}),
  };
}
function select(scope: HistoryScope) {
  return `SELECT ${summaryFields}${scope.role === "ADMIN" ? customerFields : ""}`;
}
function join(scope: HistoryScope) {
  return `FROM orders o LEFT JOIN order_lifecycle l ON l.order_id = o.id${scope.role === "ADMIN" ? " JOIN users u ON u.id = o.user_id" : ""}`;
}

export const orderHistoryReader: OrderHistoryReader = {
  list(scope, filters) {
    const db = getDatabase();
    const clauses: string[] = [];
    const values: (string | number)[] = [];
    const customerId = scope.role === "CUSTOMER" ? scope.customerId : filters.customerId;
    if (customerId !== undefined) { clauses.push("o.user_id = ?"); values.push(customerId); }
    if (filters.from !== undefined) { clauses.push("o.created_at >= ?"); values.push(filters.from); }
    if (filters.toExclusive !== undefined) { clauses.push("o.created_at < ?"); values.push(filters.toExclusive); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const total = (db.prepare(`SELECT count(*) AS total FROM orders o ${where}`).get(...values) as { total: number }).total;
    const rows = db.prepare(`${select(scope)} ${join(scope)} ${where} ORDER BY o.created_at DESC, o.id DESC LIMIT 20 OFFSET ?`)
      .all(...values, (filters.page - 1) * 20) as SummaryRow[];
    return { orders: rows.map(summary), total, page: filters.page, totalPages: Math.max(1, Math.ceil(total / 20)) };
  },
  detail(scope, id) {
    const db = getDatabase();
    const ownership = scope.role === "CUSTOMER" ? " AND o.user_id = ?" : "";
    const row = db.prepare(`${select(scope)}, o.full_name AS recipientName, o.phone AS recipientPhone, o.address AS recipientAddress
      ${join(scope)} WHERE o.id = ?${ownership}`).get(id, ...(scope.role === "CUSTOMER" ? [scope.customerId] : [])) as DetailRow | undefined;
    if (!row) return null;
    const items = db.prepare(`SELECT product_id AS productId, product_name AS productName, color, size, quantity,
      unit_price AS unitPrice, unit_price * quantity AS lineTotal FROM order_items WHERE order_id = ? ORDER BY rowid`).all(id) as OrderHistoryDetail["items"];
    return { ...summary(row), recipient: { fullName: row.recipientName, phone: row.recipientPhone, address: row.recipientAddress }, items };
  },
  customers() {
    const rows = getDatabase().prepare("SELECT id, full_name AS fullName, email FROM users WHERE role = 'CUSTOMER' ORDER BY full_name, email, id").all() as OrderCustomer[];
    return rows.map(row => ({ ...row }));
  },
};
