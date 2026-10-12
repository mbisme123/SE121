import { getDatabase } from "./auth-server.ts";
import type { Product } from "./catalog.ts";
import type { InventoryInput } from "./inventory.ts";

export function getStoreProducts(): Product[] {
  const db = getDatabase();
  const items = db.prepare("SELECT id, name, category, quantity, price, fabric, care FROM inventory WHERE EXISTS (SELECT 1 FROM inventory_colors WHERE inventory_id = inventory.id) ORDER BY rowid DESC").all() as (InventoryInput & { id: string })[];
  const colors = db.prepare("SELECT id, inventory_id, name, hex FROM inventory_colors ORDER BY rowid").all() as { id: string; inventory_id: string; name: string; hex: string }[];
  return items.map((item) => {
    const variants = colors.filter((color) => color.inventory_id === item.id);
    const colorImages = Object.fromEntries(variants.map((color) => [color.name, `/api/catalog/images/${color.id}`]));
    return {
      ...item, gender: /nữ$/iu.test(item.name) ? "Nữ" : /nam$/iu.test(item.name) ? "Nam" : "Unisex",
      colors: variants.map((color) => color.name), colorImages,
      colorHexes: Object.fromEntries(variants.map((color) => [color.name, color.hex])),
      image: colorImages[variants[0].name],
      // shortcut: Inventory has no size variants; replace these demo sizes when size-level stock is added.
      sizes: ["S", "M", "L", "XL"],
    };
  });
}

export function catalogGET() {
  try {
    return Response.json({ ok: true, data: { products: getStoreProducts() } }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: { message: "Không thể tải sản phẩm lúc này." } }, { status: 500 });
  }
}

export async function catalogImageGET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const row = getDatabase().prepare("SELECT image FROM inventory_colors WHERE id = ?").get(id) as { image: Uint8Array } | undefined;
    if (!row) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(row.image), { headers: {
      "Content-Type": "image/webp", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch { return new Response(null, { status: 500 }); }
}
