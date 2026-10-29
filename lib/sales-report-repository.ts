import { getDatabase } from "./database.ts";
import type { SalesReportReader, StockAlertReader } from "./backend-contracts.ts";
import type { SalesSnapshot } from "./sales-reports.ts";
import type { StockAlert } from "./stock-alerts.ts";

export const stockAlertReader: StockAlertReader = {
  list(page) {
    const db = getDatabase();
    const source = `FROM inventory_color_sizes s JOIN inventory_colors c ON c.id = s.color_id
      JOIN inventory i ON i.id = c.inventory_id WHERE s.quantity <= s.warning_quantity`;
    db.exec("BEGIN");
    try {
      const total = (db.prepare(`SELECT count(*) AS total ${source}`).get() as { total: number }).total;
      const rows = db.prepare(`SELECT i.id AS productId, i.name AS productName, c.name AS color, s.size,
        s.quantity, s.warning_quantity AS warningQuantity ${source}
        ORDER BY s.quantity, i.id, c.id, CASE s.size WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 ELSE 4 END LIMIT 20 OFFSET ?`).all((page - 1) * 20) as StockAlert[];
      db.exec("COMMIT");
      return { items: rows.map(row => ({ ...row })), total, page, totalPages: Math.max(1, Math.ceil(total / 20)), generatedAt: Date.now() };
    } catch (cause) { db.exec("ROLLBACK"); throw cause; }
  },
};

export const salesReportReader: SalesReportReader = {
  read(from, to) {
    const db = getDatabase();
    db.exec("BEGIN");
    try {
      // shortcut: read matching rows in memory for exact BigInt totals; use streaming aggregation if report volume grows.
      const orderQuery = db.prepare("SELECT o.id, o.created_at AS createdAt, o.shipping FROM orders o LEFT JOIN order_lifecycle l ON l.order_id = o.id WHERE o.created_at >= ? AND o.created_at < ? AND coalesce(l.status, 'PENDING') != 'CANCELLED'");
      orderQuery.setReadBigInts(true);
      const itemQuery = db.prepare(`SELECT i.order_id AS orderId, i.product_id AS productId, i.product_name AS productName,
        i.quantity, i.unit_price AS unitPrice FROM order_items i JOIN orders o ON o.id = i.order_id
        LEFT JOIN order_lifecycle l ON l.order_id = o.id
        WHERE o.created_at >= ? AND o.created_at < ? AND coalesce(l.status, 'PENDING') != 'CANCELLED' ORDER BY i.rowid`);
      itemQuery.setReadBigInts(true);
      const snapshot = { orders: orderQuery.all(from, to), items: itemQuery.all(from, to) } as SalesSnapshot;
      db.exec("COMMIT");
      return snapshot;
    } catch (cause) { db.exec("ROLLBACK"); throw cause; }
  },
};
