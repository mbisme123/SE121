import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getPool, withTransaction } from "./database.ts";
import { InventoryChangedError, InventoryReviewHoldError, normalizeInventorySearch, type InventoryColor, type InventoryItem, type StoredInventoryColor, type InventorySizeStock } from "./inventory.ts";
import type { InventoryReader, InventoryWriter, InventoryColorReader, InventoryCatalogReader, ImageReader } from "./backend-contracts.ts";

type Database = Pool | PoolConnection;
type ItemRow = RowDataPacket & Omit<InventoryItem, "colors" | "price" | "version"> & { price: string; version: string };
type ColorRow = RowDataPacket & Omit<InventoryColor, "imageUrl" | "sizes">;
type SizeRow = RowDataPacket & InventorySizeStock & { color_id: string };
const itemColumns = "id, name, gender, version, category, quantity, price, fabric, care";

function inventoryInteger(value: string): number {
  const integer = Number(value);
  if (!Number.isSafeInteger(integer) || integer < 0) throw new RangeError("Inventory value must be a nonnegative safe integer");
  return integer;
}

async function readSizeStock(db: Database, itemId?: string): Promise<SizeRow[]> {
  const filter = itemId === undefined ? "" : "WHERE color_id IN (SELECT id FROM inventory_colors WHERE inventory_id = ?)";
  const [sizes] = await db.execute<SizeRow[]>(`SELECT color_id, size, quantity, warning_quantity AS warningQuantity FROM inventory_color_sizes ${filter} ORDER BY color_id, CASE size WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 ELSE 4 END`, itemId === undefined ? [] : [itemId]);
  return sizes;
}

export async function syncInventoryTotals(db: PoolConnection, itemId: string) {
  await db.execute("UPDATE inventory_colors SET quantity = (SELECT coalesce(sum(quantity), 0) FROM inventory_color_sizes WHERE color_id = inventory_colors.id) WHERE inventory_id = ?", [itemId]);
  await db.execute("UPDATE inventory SET version = version + 1, quantity = (SELECT coalesce(sum(quantity), 0) FROM inventory_colors WHERE inventory_id = ?) WHERE id = ?", [itemId, itemId]);
}

export async function getInventoryColors(itemId: string, db: Database = getPool()): Promise<InventoryColor[]> {
  const sizes = await readSizeStock(db, itemId);
  const [colors] = await db.execute<ColorRow[]>("SELECT id, name, hex, quantity, warning_quantity AS warningQuantity FROM inventory_colors WHERE inventory_id = ? ORDER BY position, id", [itemId]);
  return colors.map(color => ({ ...color, imageUrl: `/api/admin/inventory/images/${color.id}`, sizes: sizes.filter(size => size.color_id === color.id).map(({ color_id: _, ...size }) => size) }));
}

export async function replaceInventoryColors(db: PoolConnection, itemId: string, colors: StoredInventoryColor[]) {
  await db.execute("DELETE FROM inventory_colors WHERE inventory_id = ?", [itemId]);
  for (const [position, color] of colors.entries()) {
    await db.execute("INSERT INTO inventory_colors (id, inventory_id, name, hex, image, quantity, warning_quantity, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [color.id, itemId, color.name, color.hex, Buffer.from(color.image), color.quantity, color.warningQuantity, position]);
    for (const size of color.sizes) {
      await db.execute("INSERT INTO inventory_color_sizes (color_id, size, quantity, warning_quantity) VALUES (?, ?, ?, ?)", [color.id, size.size, size.quantity, size.warningQuantity]);
    }
  }
  await syncInventoryTotals(db, itemId);
}

async function readItem(db: Database, id: string): Promise<InventoryItem> {
  const [rows] = await db.execute<ItemRow[]>(`SELECT ${itemColumns} FROM inventory WHERE id = ?`, [id]);
  return { ...rows[0], price: inventoryInteger(rows[0].price), version: inventoryInteger(rows[0].version), colors: await getInventoryColors(id, db) };
}

export const inventoryReader: InventoryReader = {
  async list(search, page) {
    const db = getPool();
    const [counts] = await db.execute<(RowDataPacket & { total: string })[]>("SELECT count(*) AS total FROM inventory WHERE LOCATE(?, search_text) > 0", [search]);
    const total = inventoryInteger(counts[0].total);
    const [items] = await db.query<ItemRow[]>(`SELECT ${itemColumns} FROM inventory WHERE LOCATE(?, search_text) > 0 ORDER BY sort_order DESC, id DESC LIMIT 20 OFFSET ?`, [search, (page - 1) * 20]);
    return { items: await Promise.all(items.map(async item => ({ ...item, price: inventoryInteger(item.price), version: inventoryInteger(item.version), colors: await getInventoryColors(item.id, db) }))), total, page, totalPages: Math.max(1, Math.ceil(total / 20)) };
  },
};

export const inventoryWriter: InventoryWriter = {
  async create(id, { input, colors }) {
    return withTransaction(async db => {
      await db.execute("INSERT INTO inventory (id, name, category, quantity, price, fabric, care, search_text, gender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id, input.name, input.category, input.quantity, input.price, input.fabric, input.care, normalizeInventorySearch(`${input.name} ${input.category} ${input.fabric} ${input.care}`), input.gender ?? "Unisex"]);
      if (colors) await replaceInventoryColors(db, id, colors);
      return readItem(db, id);
    });
  },
  async update(id, { input, colors, expectedVersion }) {
    return withTransaction(async db => {
      const [rows] = await db.execute<(ItemRow & {paymentReviewHold:number})[]>("SELECT version, quantity, gender, payment_review_hold AS paymentReviewHold FROM inventory WHERE id = ? FOR UPDATE", [id]);
      const current = rows[0];
      if (!current) return null;
      if (current.paymentReviewHold) throw new InventoryReviewHoldError();
      const version = inventoryInteger(current.version);
      if ((expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion !== version)) || (colors !== undefined && expectedVersion === undefined)) throw new InventoryChangedError();
      // Legacy metadata-only callers cannot replace stock without a revision.
      const [result] = await db.execute<ResultSetHeader>("UPDATE inventory SET name = ?, gender = ?, category = ?, quantity = ?, price = ?, fabric = ?, care = ?, search_text = ?, version = version + 1 WHERE id = ? AND version = ?",
        [input.name, input.gender ?? current.gender, input.category, expectedVersion === undefined ? current.quantity : input.quantity, input.price, input.fabric, input.care, normalizeInventorySearch(`${input.name} ${input.category} ${input.fabric} ${input.care}`), id, version]);
      if (result.affectedRows !== 1) throw new InventoryChangedError();
      if (colors) await replaceInventoryColors(db, id, colors);
      else {
        const [existing] = await db.execute<RowDataPacket[]>("SELECT 1 FROM inventory_colors WHERE inventory_id = ? LIMIT 1", [id]);
        if (existing.length) await syncInventoryTotals(db, id);
      }
      return readItem(db, id);
    });
  },
  async delete(id) {
    return withTransaction(async db => {
      const [rows] = await db.execute<(RowDataPacket & {paymentReviewHold:number})[]>("SELECT payment_review_hold AS paymentReviewHold FROM inventory WHERE id=? FOR UPDATE", [id]);
      if (rows[0]?.paymentReviewHold) throw new InventoryReviewHoldError();
      const [result] = await db.execute<ResultSetHeader>("DELETE FROM inventory WHERE id = ?", [id]);
      return result.affectedRows > 0;
    });
  },
};

export const inventoryColorReader: InventoryColorReader = {
  async version(itemId) {
    const [rows] = await getPool().execute<(RowDataPacket & { version: string })[]>("SELECT version FROM inventory WHERE id = ?", [itemId]);
    return rows[0] ? inventoryInteger(rows[0].version) : undefined;
  },
  colors(itemId) { return getInventoryColors(itemId); },
  async ownedImage(itemId, imageId) {
    const [rows] = await getPool().execute<(RowDataPacket & { image: Buffer })[]>("SELECT image FROM inventory_colors WHERE id = ? AND inventory_id = ?", [imageId, itemId]);
    return rows[0]?.image;
  },
};

export const imageReader: ImageReader = {
  async image(id) {
    const [rows] = await getPool().execute<(RowDataPacket & { image: Buffer })[]>("SELECT image FROM inventory_colors WHERE id = ?", [id]);
    return rows[0]?.image;
  },
};

export const catalogReader: InventoryCatalogReader = {
  async published(connection) {
    const db = connection ?? getPool();
    const [items] = await db.execute<ItemRow[]>(`SELECT ${itemColumns} FROM inventory WHERE payment_review_hold = FALSE AND EXISTS (SELECT 1 FROM inventory_colors WHERE inventory_id = inventory.id) ORDER BY sort_order DESC, id DESC`);
    const [colors] = await db.execute<(ColorRow & { inventory_id: string })[]>("SELECT id, inventory_id, name, hex, quantity, warning_quantity AS warningQuantity FROM inventory_colors ORDER BY inventory_id, position, id");
    const sizes = await readSizeStock(db);
    return items.map(item => ({ ...item, price: inventoryInteger(item.price), version: inventoryInteger(item.version), colors: colors.filter(color => color.inventory_id === item.id).map(({ inventory_id: _, ...color }) => ({ ...color, imageUrl: `/api/admin/inventory/images/${color.id}`, sizes: sizes.filter(size => size.color_id === color.id).map(({ color_id: _, ...size }) => size) })) }));
  },
};
