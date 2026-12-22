import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getPool, runMigrations, withTransaction } from "../lib/database.ts";
import { inventorySizes, normalizeInventorySearch, parseInventoryInput } from "../lib/inventory.ts";
import sharp from "sharp";

if (process.env.NODE_ENV && !["development", "test"].includes(process.env.NODE_ENV)) throw new Error("Catalog seed is only available in development or test");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const databaseName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.slice(1));
if (!/_(?:dev|test)$/.test(databaseName)) throw new Error("DATABASE_URL database name must end in _dev or _test");
const pool = getPool();
try {
  await runMigrations(pool);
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

  const added = await withTransaction(async db => {
    let added = 0;
    for (const item of prepared) {
      const [existing] = await db.execute("SELECT id FROM inventory WHERE id = ? FOR UPDATE", [item.id]);
      if (existing.length) continue;
      await db.execute("INSERT INTO inventory (id, name, category, quantity, price, fabric, care, search_text, gender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [item.id, item.name, item.category, item.quantity, item.price, item.fabric, item.care, normalizeInventorySearch(`${item.name} ${item.category} ${item.fabric} ${item.care}`), item.gender ?? "Unisex"]);
      for (const [index, color] of item.colors.entries()) {
        const id = `${item.id}-color-${index + 1}`;
        const quantity = Math.floor(item.quantity / item.colors.length) + (index < item.quantity % item.colors.length ? 1 : 0);
        await db.execute("INSERT INTO inventory_colors (id, inventory_id, name, hex, image, quantity, warning_quantity, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [id, item.id, color.name, color.hex, color.image, quantity, 5, index]);
        for (const [sizeIndex, size] of inventorySizes.entries()) {
          await db.execute("INSERT INTO inventory_color_sizes (color_id, size, quantity, warning_quantity) VALUES (?, ?, ?, ?)", [id, size, Math.floor(quantity / inventorySizes.length) + (sizeIndex < quantity % inventorySizes.length ? 1 : 0), 5]);
        }
      }
      added++;
    }
    return added;
  });
  console.log(`Added ${added} products; existing inventory preserved.`);
} finally {
  await pool.end();
}
