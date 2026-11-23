import { getPool } from "./database.ts";
import type { RowDataPacket } from "mysql2/promise";
import { compareOrderLines, orderInteger } from "./orders.ts";
import type { OrderHistoryReader } from "./backend-contracts.ts";
import type { HistoryScope, OrderCustomer, OrderHistorySummary, OrderHistoryDetail } from "./order-history.ts";

type SummaryRow = RowDataPacket & Omit<OrderHistorySummary, "customer" | "createdAt" | "itemQuantity" | "subtotal" | "shipping" | "total" | "paidAt" | "paymentExpiresAt"> & { createdAt: string; itemQuantity: string; subtotal: string; shipping: string; total: string; paidAt: string | null; paymentExpiresAt: string | null; customerId?: string; customerName?: string; customerEmail?: string };
type DetailRow = SummaryRow & { recipientName: string; recipientPhone: string; recipientAddress: string };
const summaryFields = `o.id, o.created_at AS createdAt, o.subtotal, o.shipping, o.total,
  o.payment_method AS paymentMethod, o.payment_status AS paymentStatus,
  coalesce(l.status, 'PENDING') AS orderStatus, o.paid_at AS paidAt, l.cancellation_note AS cancellationNote,
  (SELECT expires_at FROM payment_attempts WHERE order_id = o.id) AS paymentExpiresAt,
  (SELECT coalesce(sum(quantity), 0) FROM order_items WHERE order_id = o.id) AS itemQuantity`;
const customerFields = ", u.id AS customerId, u.full_name AS customerName, u.email AS customerEmail";

function summary(row: SummaryRow): OrderHistorySummary {
  return {
    id: row.id, createdAt: orderInteger(row.createdAt), itemQuantity: orderInteger(row.itemQuantity),
    subtotal: orderInteger(row.subtotal), shipping: orderInteger(row.shipping), total: orderInteger(row.total),
    paymentMethod: row.paymentMethod, paymentStatus: row.paymentStatus,
    orderStatus: row.orderStatus, paidAt: row.paidAt === null ? null : orderInteger(row.paidAt), cancellationNote: row.cancellationNote,
    ...(row.paymentMethod === "VNPAY" ? {paymentExpiresAt: row.paymentExpiresAt === null ? null : orderInteger(row.paymentExpiresAt)} : {}),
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
  async list(scope, filters) {
    const db = getPool();
    const clauses: string[] = [];
    const values: (string | number)[] = [];
    const customerId = scope.role === "CUSTOMER" ? scope.customerId : filters.customerId;
    if (customerId !== undefined) { clauses.push("o.user_id = ?"); values.push(customerId); }
    if (filters.from !== undefined) { clauses.push("o.created_at >= ?"); values.push(filters.from); }
    if (filters.toExclusive !== undefined) { clauses.push("o.created_at < ?"); values.push(filters.toExclusive); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const [counts] = await db.execute<(RowDataPacket & { total: string })[]>(`SELECT count(*) AS total FROM orders o ${where}`, values);
    const total = orderInteger(counts[0].total);
    const [rows] = await db.query<SummaryRow[]>(`${select(scope)} ${join(scope)} ${where} ORDER BY o.created_at DESC, o.id DESC LIMIT 20 OFFSET ?`, [...values, (filters.page - 1) * 20]);
    return { orders: rows.map(summary), total, page: filters.page, totalPages: Math.max(1, Math.ceil(total / 20)) };
  },
  async detail(scope, id) {
    const db = getPool();
    const ownership = scope.role === "CUSTOMER" ? " AND o.user_id = ?" : "";
    const [rows] = await db.execute<DetailRow[]>(`${select(scope)}, o.full_name AS recipientName, o.phone AS recipientPhone, o.address AS recipientAddress
      ${join(scope)} WHERE o.id = ?${ownership}`, [id, ...(scope.role === "CUSTOMER" ? [scope.customerId] : [])]);
    const row = rows[0];
    if (!row) return null;
    const [items] = await db.execute<(RowDataPacket & Omit<OrderHistoryDetail["items"][number], "unitPrice" | "lineTotal"> & { unitPrice: string; lineTotal: string })[]>(`SELECT product_id AS productId, product_name AS productName, color, size, quantity,
      unit_price AS unitPrice, unit_price * quantity AS lineTotal FROM order_items WHERE order_id = ?`, [id]);
    items.sort(compareOrderLines);
    return { ...summary(row), recipient: { fullName: row.recipientName, phone: row.recipientPhone, address: row.recipientAddress }, items: items.map(item => ({ ...item, unitPrice: orderInteger(item.unitPrice), lineTotal: orderInteger(item.lineTotal) })) };
  },
  async customers() {
    const [rows] = await getPool().execute<(RowDataPacket & OrderCustomer)[]>("SELECT id, full_name AS fullName, email FROM users WHERE role = 'CUSTOMER' ORDER BY full_name, email, id");
    return rows.map(row => ({ ...row }));
  },
};
