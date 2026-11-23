import { getPool } from "./database.ts";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import type { SalesReportReader, StockAlertReader } from "./backend-contracts.ts";
import { reportInteger } from "./sales-reports.ts";
import type { StockAlert } from "./stock-alerts.ts";

async function snapshot<T>(read: (db: PoolConnection) => Promise<T>): Promise<T> {
  const db = await getPool().getConnection();
  try {
    await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await db.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    const result = await read(db);
    await db.commit();
    return result;
  } catch (cause) { await db.rollback(); throw cause; }
  finally { db.release(); }
}

export const stockAlertReader: StockAlertReader = {
  async list(page) {
    return snapshot(async db => {
      const source = `FROM inventory_color_sizes s JOIN inventory_colors c ON c.id = s.color_id
        JOIN inventory i ON i.id = c.inventory_id WHERE s.quantity <= s.warning_quantity`;
      const [counts] = await db.execute<(RowDataPacket & { total: string })[]>(`SELECT count(*) AS total ${source}`);
      const total = reportInteger(BigInt(counts[0].total));
      const [rows] = await db.query<(RowDataPacket & StockAlert)[]>(`SELECT i.id AS productId, i.name AS productName, c.name AS color, s.size,
        s.quantity, s.warning_quantity AS warningQuantity ${source}
        ORDER BY s.quantity, i.id, c.id, CASE s.size WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 ELSE 4 END LIMIT 20 OFFSET ?`, [(page - 1) * 20]);
      return { items: rows.map(row => ({ ...row })), total, page, totalPages: Math.max(1, Math.ceil(total / 20)), generatedAt: Date.now() };
    });
  },
};

export const salesReportReader: SalesReportReader = {
  async read(from, to) {
    return snapshot(async db => {
      // shortcut: read matching rows in memory for exact BigInt totals; use streaming aggregation if report volume grows.
      const [orders] = await db.execute<(RowDataPacket & { id: string; createdAt: string; shipping: string })[]>(
        "SELECT o.id, o.created_at AS createdAt, o.shipping FROM orders o LEFT JOIN order_lifecycle l ON l.order_id = o.id WHERE o.created_at >= ? AND o.created_at < ? AND coalesce(l.status, 'PENDING') != 'CANCELLED' AND (o.payment_method = 'CASH' OR (o.payment_method = 'VNPAY' AND o.payment_status = 'PAID')) ORDER BY o.created_at, o.id", [from, to]);
      const [items] = await db.execute<(RowDataPacket & { orderId: string; productId: string; productName: string; quantity: number; unitPrice: string })[]>(
        `SELECT i.order_id AS orderId, i.product_id AS productId, i.product_name AS productName,
        i.quantity, i.unit_price AS unitPrice FROM order_items i JOIN orders o ON o.id = i.order_id
        LEFT JOIN order_lifecycle l ON l.order_id = o.id
        WHERE o.created_at >= ? AND o.created_at < ? AND coalesce(l.status, 'PENDING') != 'CANCELLED'
        AND (o.payment_method = 'CASH' OR (o.payment_method = 'VNPAY' AND o.payment_status = 'PAID'))
        ORDER BY o.created_at, o.id, i.product_id, i.color, i.size, i.product_name, i.unit_price, i.quantity`, [from, to]);
      return {
        orders: orders.map(row => ({ id: row.id, createdAt: BigInt(row.createdAt), shipping: BigInt(row.shipping) })),
        items: items.map(row => ({ orderId: row.orderId, productId: row.productId, productName: row.productName, quantity: BigInt(row.quantity), unitPrice: BigInt(row.unitPrice) })),
      };
    });
  },
};
