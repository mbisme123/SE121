import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { syncInventoryTotals } from "./inventory-repository.ts";
import { OrderLifecycleConflict } from "./order-lifecycle.ts";
import { compareOrderLines } from "./orders.ts";
type Line = RowDataPacket & {productId:string;color:string;size:string;quantity:number};
export async function restoreOrderStock(db: PoolConnection, orderId: string) {
  const [lines] = await db.execute<Line[]>("SELECT product_id AS productId, color, size, quantity FROM order_items WHERE order_id = ? ORDER BY product_id, color, size", [orderId]);
  lines.sort(compareOrderLines);
  const productIds = [...new Set(lines.map(line => line.productId))].sort();
  const totals = new Map<string, number>();
  for (const productId of productIds) {
    const [products] = await db.execute<(RowDataPacket & {quantity:number})[]>("SELECT quantity FROM inventory WHERE id = ? FOR UPDATE", [productId]);
    if (products[0]) totals.set(productId, products[0].quantity);
  }
  let skipped = 0;
  for (const line of lines) {
    if (!totals.has(line.productId)) { skipped++; continue; }
    const [variants] = await db.execute<(RowDataPacket & {id:string})[]>(`SELECT c.id FROM inventory_colors c JOIN inventory_color_sizes s ON s.color_id = c.id
      WHERE c.inventory_id = ? AND c.name = ? AND s.size = ? FOR UPDATE`, [line.productId, line.color, line.size]);
    if (!variants[0]) { skipped++; continue; }
    const total = totals.get(line.productId)! + line.quantity;
    if (total > 1000000) throw new OrderLifecycleConflict("Hoàn tồn vượt giới hạn kho. Vui lòng kiểm tra tồn trước khi hủy.");
    const [result] = await db.execute<ResultSetHeader>("UPDATE inventory_color_sizes SET quantity = quantity + ? WHERE color_id = ? AND size = ? AND quantity + ? <= 1000000", [line.quantity,variants[0].id,line.size,line.quantity]);
    if (result.affectedRows !== 1) throw new OrderLifecycleConflict("Không thể hoàn tồn trong giới hạn kho.");
    totals.set(line.productId,total);
  }
  for (const productId of productIds) if (totals.has(productId)) await syncInventoryTotals(db,productId);
  return {skipped,note:skipped ? `${skipped} dòng không hoàn tồn vì sản phẩm, màu hoặc size không còn tồn tại; không tái tạo hàng đã xóa.` : null};
}
