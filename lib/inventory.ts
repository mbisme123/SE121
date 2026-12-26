export const inventoryCategories = ["Quần", "Áo", "Áo thun", "Áo sơ mi", "Áo khoác", "Váy", "Chân váy", "Khác"] as const;
export const inventorySizes = ["S", "M", "L", "XL"] as const;
export const inventoryGenders = ["Nam", "Nữ", "Unisex"] as const;
export class InventoryChangedError extends Error {}
export class InventoryReviewHoldError extends Error {
  constructor() { super("Sản phẩm đang được giữ để đối soát thanh toán."); }
}
export type InventorySizeStock = { size: (typeof inventorySizes)[number]; quantity: number; warningQuantity: number };

export function parseInventorySizes(value: unknown): InventorySizeStock[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > inventorySizes.length) return null;
  const seen = new Set<string>();
  const sizes: InventorySizeStock[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || !inventorySizes.includes(entry.size) || seen.has(entry.size) || !Number.isInteger(entry.quantity) || entry.quantity < 0 || entry.quantity > 1000000 || !Number.isInteger(entry.warningQuantity) || entry.warningQuantity < 0 || entry.warningQuantity > 1000000) return null;
    seen.add(entry.size);
    sizes.push({ size: entry.size, quantity: entry.quantity, warningQuantity: entry.warningQuantity });
  }
  return sizes;
}

export type InventoryInput = {
  name: string;
  gender?: (typeof inventoryGenders)[number];
  category: (typeof inventoryCategories)[number];
  quantity: number;
  price: number;
  fabric: string;
  care: string;
};
export type InventoryColor = { id: string; name: string; hex: string; imageUrl: string; quantity: number; sizes: InventorySizeStock[];
  /** Legacy field; warnings are evaluated separately using sizes[].warningQuantity. */
  warningQuantity: number;
};
export type InventoryItem = InventoryInput & { id: string; gender: (typeof inventoryGenders)[number]; version: number; colors: InventoryColor[] };
export type StoredInventoryColor = Omit<InventoryColor, "imageUrl"> & { image: Uint8Array };
export type InventorySubmission = { input: InventoryInput; colors: StoredInventoryColor[] | undefined; expectedVersion?: number };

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
    (data.gender !== undefined && !inventoryGenders.some(gender => gender === data.gender)) ||
    !inventoryCategories.some((category) => category === data.category) ||
    typeof data.quantity !== "number" || !Number.isInteger(data.quantity) || data.quantity < 0 || data.quantity > 1000000 ||
    typeof data.price !== "number" || !Number.isInteger(data.price) || data.price < 1 || data.price > 1000000000 ||
    fabric.length < 1 || fabric.length > 500 || care.length < 1 || care.length > 500
  ) return null;
  return { name, ...(data.gender === undefined ? {} : { gender: data.gender as InventoryInput["gender"] }), category: data.category as InventoryInput["category"], quantity: data.quantity, price: data.price, fabric, care };
}
