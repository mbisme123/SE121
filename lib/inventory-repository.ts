import type { DatabaseSync } from "node:sqlite";
import { getDatabase, inTransaction } from "./database.ts";
import { InventoryChangedError, normalizeInventorySearch, type InventoryColor, type InventoryItem, type StoredInventoryColor, type InventorySizeStock } from "./inventory.ts";
import type { InventoryReader, InventoryWriter, InventoryColorReader, CatalogReader, ImageReader } from "./backend-contracts.ts";

type ItemRow = Omit<InventoryItem, "colors">;
type ColorRow = Omit<InventoryColor, "imageUrl" | "sizes">;

function readSizeStock(db: DatabaseSync, itemId?: string): (InventorySizeStock & { color_id: string })[] {
  const filter = itemId === undefined ? "" : "WHERE color_id IN (SELECT id FROM inventory_colors WHERE inventory_id = ?)";
  return db.prepare(`SELECT color_id, size, quantity, warning_quantity AS warningQuantity FROM inventory_color_sizes ${filter} ORDER BY CASE size WHEN 'S' THEN 1 WHEN 'M' THEN 2 WHEN 'L' THEN 3 ELSE 4 END`).all(...(itemId === undefined ? [] : [itemId])) as (InventorySizeStock & { color_id: string })[];
}

export function syncInventoryTotals(db: DatabaseSync, itemId: string) {
  db.prepare("UPDATE inventory_colors SET quantity = (SELECT coalesce(sum(quantity), 0) FROM inventory_color_sizes WHERE color_id = inventory_colors.id) WHERE inventory_id = ?").run(itemId);
  db.prepare("UPDATE inventory SET version = version + 1, quantity = (SELECT coalesce(sum(quantity), 0) FROM inventory_colors WHERE inventory_id = ?) WHERE id = ?").run(itemId, itemId);
}

export function getInventoryColors(itemId: string, db = getDatabase()): InventoryColor[] {
  const sizes = readSizeStock(db, itemId);
  return (db.prepare("SELECT id, name, hex, quantity, warning_quantity AS warningQuantity FROM inventory_colors WHERE inventory_id = ? ORDER BY rowid").all(itemId) as ColorRow[])
    .map((color) => ({ ...color, imageUrl: `/api/admin/inventory/images/${color.id}`, sizes: sizes.filter(size => size.color_id === color.id).map(({ color_id: _, ...size }) => size) }));
}

export function replaceInventoryColors(db: DatabaseSync, itemId: string, colors: StoredInventoryColor[]) {
  db.prepare("DELETE FROM inventory_colors WHERE inventory_id = ?").run(itemId);
  const insert = db.prepare("INSERT INTO inventory_colors (id, inventory_id, name, hex, image, quantity, warning_quantity) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const insertSize = db.prepare("INSERT INTO inventory_color_sizes (color_id, size, quantity, warning_quantity) VALUES (?, ?, ?, ?)");
  for (const color of colors) {
    insert.run(color.id, itemId, color.name, color.hex, color.image, color.quantity, color.warningQuantity);
    for (const size of color.sizes) insertSize.run(color.id, size.size, size.quantity, size.warningQuantity);
  }
  syncInventoryTotals(db, itemId);
}

export const inventoryReader: InventoryReader = {
  list(search, page) {
    const db = getDatabase();
    const total = (db.prepare("SELECT count(*) AS total FROM inventory WHERE instr(search_text, ?) > 0").get(search) as { total: number }).total;
    const items = db.prepare("SELECT id, name, gender, version, category, quantity, price, fabric, care FROM inventory WHERE instr(search_text, ?) > 0 ORDER BY rowid DESC LIMIT 20 OFFSET ?")
      .all(search, (page - 1) * 20) as ItemRow[];
    return { items: items.map((item) => ({ ...item, colors: getInventoryColors(item.id, db) })), total, page, totalPages: Math.max(1, Math.ceil(total / 20)) };
  },
};

export const inventoryWriter: InventoryWriter = {
  create(id, { input, colors }) {
    const db = getDatabase();
    return inTransaction(db, () => {
      db.prepare("INSERT INTO inventory (id, name, category, quantity, price, fabric, care, search_text, gender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(id, input.name, input.category, input.quantity, input.price, input.fabric, input.care,
          normalizeInventorySearch(`${input.name} ${input.category} ${input.fabric} ${input.care}`), input.gender ?? "Unisex");
      if (colors) replaceInventoryColors(db, id, colors);
      const savedColors = getInventoryColors(id, db);
      return { ...db.prepare("SELECT id, name, gender, version, category, quantity, price, fabric, care FROM inventory WHERE id = ?").get(id) as ItemRow, colors: savedColors };
    });
  },
  update(id, { input, colors, expectedVersion }) {
    const db = getDatabase();
    return inTransaction(db, () => {
      const current = db.prepare("SELECT version, quantity, gender FROM inventory WHERE id = ?").get(id) as Pick<ItemRow, "version" | "quantity" | "gender"> | undefined;
      if (!current) return null;
      if ((expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || expectedVersion !== current.version)) || (colors !== undefined && expectedVersion === undefined)) throw new InventoryChangedError();
      // Legacy metadata-only callers cannot replace stock without a revision.
      db.prepare("UPDATE inventory SET name = ?, gender = ?, category = ?, quantity = ?, price = ?, fabric = ?, care = ?, search_text = ?, version = version + 1 WHERE id = ?")
        .run(input.name, input.gender ?? current.gender, input.category, expectedVersion === undefined ? current.quantity : input.quantity, input.price, input.fabric, input.care,
          normalizeInventorySearch(`${input.name} ${input.category} ${input.fabric} ${input.care}`), id);
      if (colors) replaceInventoryColors(db, id, colors);
      else if (db.prepare("SELECT 1 FROM inventory_colors WHERE inventory_id = ?").get(id)) syncInventoryTotals(db, id);
      const savedColors = getInventoryColors(id, db);
      return { ...db.prepare("SELECT id, name, gender, version, category, quantity, price, fabric, care FROM inventory WHERE id = ?").get(id) as ItemRow, colors: savedColors };
    });
  },
  delete(id) { return !!getDatabase().prepare("DELETE FROM inventory WHERE id = ?").run(id).changes; },
};

export const inventoryColorReader: InventoryColorReader = {
  version(itemId) {
    return (getDatabase().prepare("SELECT version FROM inventory WHERE id = ?").get(itemId) as { version: number } | undefined)?.version;
  },
  colors(itemId) { return getInventoryColors(itemId); },
  ownedImage(itemId, imageId) {
    const row = getDatabase().prepare("SELECT image FROM inventory_colors WHERE id = ? AND inventory_id = ?").get(imageId, itemId) as { image: Uint8Array } | undefined;
    return row?.image;
  },
};

export const imageReader: ImageReader = {
  image(id) {
    const row = getDatabase().prepare("SELECT image FROM inventory_colors WHERE id = ?").get(id) as { image: Uint8Array } | undefined;
    return row?.image;
  },
};

export const catalogReader: CatalogReader = {
  published() {
    const db = getDatabase();
    const items = db.prepare("SELECT id, name, gender, version, category, quantity, price, fabric, care FROM inventory WHERE EXISTS (SELECT 1 FROM inventory_colors WHERE inventory_id = inventory.id) ORDER BY rowid DESC").all() as ItemRow[];
    const colors = db.prepare("SELECT id, inventory_id, name, hex, quantity, warning_quantity AS warningQuantity FROM inventory_colors ORDER BY rowid").all() as (ColorRow & { inventory_id: string })[];
    const sizes = readSizeStock(db);
    return items.map((item) => ({ ...item, colors: colors.filter((color) => color.inventory_id === item.id).map(({ inventory_id: _itemId, ...color }) => ({ ...color, imageUrl: `/api/admin/inventory/images/${color.id}`, sizes: sizes.filter(size => size.color_id === color.id).map(({ color_id: _, ...size }) => size) })) }));
  },
};
