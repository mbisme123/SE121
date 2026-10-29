import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getDatabase } from "../lib/database.ts";
import { inventorySizes, normalizeInventorySearch, parseInventoryInput } from "../lib/inventory.ts";
import sharp from "sharp";

const manifest = JSON.parse(readFileSync(new URL("../assets/catalog/manifest.json", import.meta.url), "utf8"));
const prepared = [];
for (const item of manifest) {
  const input = parseInventoryInput(item);
  if (!input || item.colors.length < 1 || item.colors.length > 2) throw new Error(`Invalid sample: ${item.id}`);
  const colors = [];
  for (const color of item.colors) {
    if (!/^\d{2}-[12]\.webp$/.test(color.file)) throw new Error("Invalid image filename");
    const path = fileURLToPath(new URL(`../assets/catalog/${color.file}`, import.meta.url));
    const image = await sharp(path, { limitInputPixels: 20000000 }).rotate().resize({ width: 1200, height: 1500, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    colors.push({ ...color, image });
  }
  prepared.push({ ...input, id: item.id, colors });
}
const db = getDatabase();
let added = 0;
db.exec("BEGIN IMMEDIATE");
try {
  const insert = db.prepare("INSERT OR IGNORE INTO inventory (id, name, category, quantity, price, fabric, care, search_text, gender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insertColor = db.prepare("INSERT INTO inventory_colors (id, inventory_id, name, hex, image, quantity, warning_quantity) VALUES (?, ?, ?, ?, ?, ?, ?)");
  const insertSize = db.prepare("INSERT INTO inventory_color_sizes (color_id, size, quantity, warning_quantity) VALUES (?, ?, ?, ?)");
  for (const item of prepared) {
    if (!insert.run(item.id, item.name, item.category, item.quantity, item.price, item.fabric, item.care, normalizeInventorySearch(`${item.name} ${item.category} ${item.fabric} ${item.care}`), item.gender ?? "Unisex").changes) continue;
    item.colors.forEach((color, index) => {
      const id = `${item.id}-color-${index + 1}`;
      const quantity = Math.floor(item.quantity / item.colors.length) + (index < item.quantity % item.colors.length ? 1 : 0);
      insertColor.run(id, item.id, color.name, color.hex, color.image, quantity, 5);
      inventorySizes.forEach((size, sizeIndex) => insertSize.run(id, size, Math.floor(quantity / inventorySizes.length) + (sizeIndex < quantity % inventorySizes.length ? 1 : 0), 5));
    });
    added++;
  }
  db.exec("COMMIT");
} catch (error) { db.exec("ROLLBACK"); throw error; }
console.log(`Added ${added} products; existing inventory preserved.`);
