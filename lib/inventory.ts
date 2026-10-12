export const inventoryCategories = ["Quần", "Áo", "Áo thun", "Áo sơ mi", "Áo khoác", "Váy", "Chân váy", "Khác"] as const;

export type InventoryInput = {
  name: string;
  category: (typeof inventoryCategories)[number];
  quantity: number;
  price: number;
  fabric: string;
  care: string;
};
export type InventoryColor = { id: string; name: string; hex: string; imageUrl: string };
export type InventoryItem = InventoryInput & { id: string; colors: InventoryColor[] };

export function normalizeInventorySearch(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").trim();
}

export function parseInventoryInput(value: unknown): InventoryInput | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const fabric = typeof data.fabric === "string" ? data.fabric.trim() : "";
  const care = typeof data.care === "string" ? data.care.trim() : "";
  if (
    name.length < 2 || name.length > 100 ||
    !inventoryCategories.some((category) => category === data.category) ||
    typeof data.quantity !== "number" || !Number.isInteger(data.quantity) || data.quantity < 0 || data.quantity > 1000000 ||
    typeof data.price !== "number" || !Number.isInteger(data.price) || data.price < 1 || data.price > 1000000000 ||
    fabric.length < 1 || fabric.length > 500 || care.length < 1 || care.length > 500
  ) return null;
  return { name, category: data.category as InventoryInput["category"], quantity: data.quantity, price: data.price, fabric, care };
}
