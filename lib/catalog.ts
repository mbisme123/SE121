import { normalizeInventorySearch } from "./inventory.ts";

export type Product = {
  id: string | number;
  name: string;
  category: string;
  gender: "Nam" | "Nữ" | "Unisex";
  price: number;
  original?: number;
  saleEvent?: ProductSaleEvent;
  image: string;
  colors: string[];
  sizes: string[];
  tag?: string;
  quantity?: number;
  fabric?: string;
  care?: string;
  colorImages?: Record<string, string>;
  colorHexes?: Record<string, string>;
  colorQuantities?: Record<string, number>;
  colorSizeQuantities?: Record<string, Record<string, number>>;
};

export type ProductSaleEvent = {
  id: string;
  title: string;
  discountPercent: number;
  endsAt: number;
};

export type CatalogEvent = {
  id: string;
  title: string;
  description: string | null;
  bannerUrl: string;
  endsAt: number;
};

export type CatalogPayload = {
  products: Product[];
  events: CatalogEvent[];
  serverTime: number;
  nextChangeAt: number | null;
};

export type CatalogFilters = {
  sale: boolean;
  eventId: string | null;
  gender: "Tất cả" | "Nam" | "Nữ";
  category: string;
  query: string;
  sort: "featured" | "low" | "high";
};

export const defaultCatalogFilters: CatalogFilters = { sale: false, eventId: null, gender: "Tất cả", category: "Tất cả", query: "", sort: "featured" };

export function parseCatalogFilters(value: string | URLSearchParams): CatalogFilters {
  const query = typeof value === "string" ? new URLSearchParams(value) : value;
  const gender = query.get("gender");
  const sort = query.get("sort");
  const category = query.get("category")?.slice(0, 100) || "Tất cả";
  const search = query.get("query")?.slice(0, 100) || "";
  const eventId = query.get("eventId")?.slice(0, 100) || null;
  return {
    sale: query.get("sale") === "1",
    eventId,
    gender: gender === "Nam" || gender === "Nữ" ? gender : "Tất cả",
    category,
    query: search,
    sort: sort === "low" || sort === "high" ? sort : "featured",
  };
}
export function serializeCatalogFilters(filters: CatalogFilters) {
  const query = new URLSearchParams();
  if (filters.sale) query.set("sale", "1");
  if (filters.eventId) query.set("eventId", filters.eventId);
  if (filters.gender !== "Tất cả") query.set("gender", filters.gender);
  if (filters.category !== "Tất cả") query.set("category", filters.category);
  if (filters.query) query.set("query", filters.query);
  if (filters.sort !== "featured") query.set("sort", filters.sort);
  return query.toString();
}

export function chooseSaleFilters(filters: CatalogFilters): CatalogFilters {
  return { ...filters, sale: true, eventId: null, gender: "Tất cả", category: "Tất cả", query: "" };
}

export function chooseGenderFilters(filters: CatalogFilters, gender: CatalogFilters["gender"]): CatalogFilters {
  return { ...filters, sale: false, eventId: null, gender };
}

export function filterCatalogProducts(catalog: Product[], filters: CatalogFilters): Product[] {
  const needle = normalizeInventorySearch(filters.query);
  return catalog.filter(product =>
    (!filters.sale || Boolean(product.saleEvent)) &&
    (!filters.eventId || product.saleEvent?.id === filters.eventId) &&
    (filters.category === "Tất cả" || product.category === filters.category) &&
    (filters.gender === "Tất cả" || product.gender === "Unisex" || product.gender === filters.gender) &&
    (!needle || normalizeInventorySearch(product.name).includes(needle)),
  ).sort((a, b) => filters.sort === "low" ? a.price - b.price : filters.sort === "high" ? b.price - a.price : 0);
}
export function catalogTimerDelay(deadline: number, now: number) {
  return Math.min(2_147_483_647, Math.max(0, deadline - now));
}
export function withoutStaleSalePrices(catalog: Product[]) {
  return catalog.map(product => product.saleEvent ? { ...product, price: product.original || product.price, original: undefined, saleEvent: undefined } : product);
}

const photo = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=85`;
export const products: Product[] = [
  {
    id: 1,
    name: "Áo thun Essential",
    category: "Áo thun",
    gender: "Nam",
    price: 249000,
    image: photo("photo-1521572163474-6864f9cf17ab"),
    colors: ["Trắng", "Đen", "Be"],
    sizes: ["S", "M", "L", "XL"],
    tag: "BESTSELLER",
  },
  {
    id: 2,
    name: "Sơ mi Classic Fit",
    category: "Áo sơ mi",
    gender: "Nam",
    price: 459000,
    image: photo("photo-1598033129183-c4f50c736f10"),
    colors: ["Trắng", "Be"],
    sizes: ["S", "M", "L", "XL"],
    tag: "MỚI",
  },
  {
    id: 3,
    name: "Denim Straight Fit",
    category: "Quần",
    gender: "Nữ",
    price: 549000,
    original: 649000,
    image: photo("photo-1541099649105-f69ad21f3246"),
    colors: ["Xanh", "Đen"],
    sizes: ["S", "M", "L"],
  },
  {
    id: 4,
    name: "Váy Everyday",
    category: "Váy",
    gender: "Nữ",
    price: 489000,
    image: photo("photo-1515372039744-b8f02a3ae446"),
    colors: ["Trắng", "Đen"],
    sizes: ["S", "M", "L"],
    tag: "MỚI",
  },
  {
    id: 5,
    name: "Áo khoác Urban",
    category: "Áo khoác",
    gender: "Nữ",
    price: 699000,
    image: photo("photo-1544022613-e87ca75a784a"),
    colors: ["Be", "Đen"],
    sizes: ["M", "L", "XL"],
  },
  {
    id: 6,
    name: "Sơ mi Weekend",
    category: "Áo sơ mi",
    gender: "Nam",
    price: 399000,
    original: 499000,
    image: photo("photo-1596755094514-f87e34085b2c"),
    colors: ["Xanh", "Trắng"],
    sizes: ["S", "M", "L", "XL"],
    tag: "−20%",
  },
  {
    id: 7,
    name: "Áo thun Graphic",
    category: "Áo thun",
    gender: "Nam",
    price: 229000,
    image: photo("photo-1503341504253-dff4815485f1"),
    colors: ["Đen", "Trắng"],
    sizes: ["S", "M", "L"],
  },
  {
    id: 8,
    name: "Quần Chino Daily",
    category: "Quần",
    gender: "Nam",
    price: 429000,
    image: photo("photo-1473966968600-fa801b869a1a"),
    colors: ["Be", "Đen"],
    sizes: ["S", "M", "L", "XL"],
  },
];

export const categories = [
  "Tất cả",
  "Áo thun",
  "Áo sơ mi",
  "Quần",
  "Váy",
  "Áo khoác",
  "Áo",
  "Chân váy",
  "Khác",
];
export const swatches: Record<string, string> = {
  Trắng: "#f7f5ef",
  Đen: "#292929",
  Be: "#c8b69a",
  Xanh: "#637b92",
};
export const money = (amount: number) =>
  new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(
    amount,
  );
export type CartItem = {
  productId: string | number;
  size: string;
  color: string;
  quantity: number;
};
export const sameItem = (a: CartItem, b: CartItem) =>
  a.productId === b.productId && a.size === b.size && a.color === b.color;

export function changeQuantity(
  cart: CartItem[],
  item: CartItem,
  delta: number,
  limit = 10,
): CartItem[] {
  const existing = cart.find((entry) => sameItem(entry, item));
  const quantity = Math.min(10, limit, (existing?.quantity ?? 0) + delta);
  if (quantity <= 0) return cart.filter((entry) => !sameItem(entry, item));
  return existing
    ? cart.map((entry) =>
        sameItem(entry, item) ? { ...entry, quantity } : entry,
      )
    : [...cart, { ...item, quantity }];
}

export function productImage(product: Product, color: string) {
  return product.colorImages?.[color] || product.image;
}

export function productSizes(product: Product, color: string) {
  return product.colorSizeQuantities ? product.sizes.filter(size => Object.hasOwn(product.colorSizeQuantities?.[color] || {}, size)) : product.sizes;
}

export function productStock(product: Product, color: string, size?: string) {
  if (size !== undefined && product.colorSizeQuantities) return product.colorSizeQuantities[color]?.[size] ?? 0;
  return product.colorQuantities ? product.colorQuantities[color] ?? 0 : product.quantity ?? Infinity;
}

export function readCart(raw: string | null, catalog: Product[] = products): CartItem[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.reduce<CartItem[]>((cart, item) => {
      if (!item || typeof item !== "object") return cart;
      const product = catalog.find((p) => p.id === item.productId);
      if (
        !product ||
        !product.sizes.includes(item.size) ||
        !product.colors.includes(item.color) ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 10
      )
        return cart;
      if (product.colorSizeQuantities) return changeQuantity(cart, item, item.quantity, productStock(product, item.color, item.size));
      const others = cart.filter((entry) => entry.productId === product.id && (!product.colorQuantities || entry.color === item.color) && !sameItem(entry, item)).reduce((sum, entry) => sum + entry.quantity, 0);
      return changeQuantity(cart, item, item.quantity, Math.max(0, productStock(product, item.color) - others));
    }, []);
  } catch {
    return [];
  }
}
