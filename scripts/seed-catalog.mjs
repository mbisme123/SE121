import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getDatabase } from "../lib/auth-server.ts";
import { normalizeInventorySearch, parseInventoryInput } from "../lib/inventory.ts";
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
  const insert = db.prepare("INSERT OR IGNORE INTO inventory (id, name, category, quantity, price, fabric, care, search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const insertColor = db.prepare("INSERT INTO inventory_colors (id, inventory_id, name, hex, image) VALUES (?, ?, ?, ?, ?)");
  for (const item of prepared) {
    if (!insert.run(item.id, item.name, item.category, item.quantity, item.price, item.fabric, item.care, normalizeInventorySearch(`${item.name} ${item.category} ${item.fabric} ${item.care}`)).changes) continue;
    item.colors.forEach((color, index) => insertColor.run(`${item.id}-color-${index + 1}`, item.id, color.name, color.hex, color.image));
    added++;
  }
  db.exec("COMMIT");
} catch (error) { db.exec("ROLLBACK"); throw error; }
console.log(`Added ${added} products; existing inventory preserved.`);
