export type SaleEventStatus = "DISABLED" | "UPCOMING" | "ACTIVE" | "ENDED";

export type SaleEventProductInput = {
  productId: string;
  discountPercent: number;
};

export type SaleEventInput = {
  title: string;
  description: string | null;
  startsAt: number;
  endsAt: number;
  enabled: boolean;
  products: SaleEventProductInput[];
};

export type AdminSaleEventProduct = SaleEventProductInput & {
  productName: string;
  basePrice: number;
};

export type AdminSaleEvent = Omit<SaleEventInput, "products"> & {
  id: string;
  bannerUrl: string;
  createdAt: number;
  status: SaleEventStatus;
  products: AdminSaleEventProduct[];
};

export type SaleEventPage = {
  events: AdminSaleEvent[];
  total: number;
  page: number;
  totalPages: number;
  serverTime: number;
};

export type SaleEventOverlapEvent = {
  eventId: string;
  title: string;
  discountPercent: number;
  startsAt: number;
  endsAt: number;
};

export type SaleEventOverlapWarning = {
  productId: string;
  productName: string;
  events: SaleEventOverlapEvent[];
};

export type SaleEventSaveResult = {
  event: AdminSaleEvent;
  warnings: SaleEventOverlapWarning[];
};

export type SaleEventCandidate = {
  productId: string;
  eventId: string;
  discountPercent: number;
  startsAt: number;
};

export class SaleEventNotFoundError extends Error {}

export class SaleEventProductNotFoundError extends Error {
  readonly productIds: string[];
  constructor(productIds: string[]) {
    super("Sale event products must exist");
    this.productIds = productIds;
  }
}

export class InvalidSaleEventBannerError extends Error {}

const earliestEpoch = -62_135_596_800_000;
const latestEpoch = 253_402_300_799_999;

function validEpoch(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= earliestEpoch && value <= latestEpoch;
}

export function parseSaleEventInput(value: unknown, mode: "create" | "replace"): SaleEventInput | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (title.length < 2 || title.length > 100) return null;
  if (raw.description !== undefined && raw.description !== null && typeof raw.description !== "string") return null;
  const descriptionText = typeof raw.description === "string" ? raw.description.trim() : "";
  if (descriptionText.length > 500) return null;
  if (!validEpoch(raw.startsAt) || !validEpoch(raw.endsAt) || raw.startsAt >= raw.endsAt) return null;
  if (mode === "replace" && typeof raw.enabled !== "boolean") return null;
  if (raw.enabled !== undefined && typeof raw.enabled !== "boolean") return null;
  const enabled = raw.enabled === undefined ? true : raw.enabled;
  if (!Array.isArray(raw.products) || raw.products.length > 100 || (enabled && raw.products.length < 1)) return null;
  const products: SaleEventProductInput[] = [];
  const seen = new Set<string>();
  for (const value of raw.products) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const product = value as Record<string, unknown>;
    if (typeof product.productId !== "string" || product.productId.length < 1 || product.productId.length > 100 || seen.has(product.productId)) return null;
    if (typeof product.discountPercent !== "number" || !Number.isInteger(product.discountPercent) || product.discountPercent < 1 || product.discountPercent > 99) return null;
    seen.add(product.productId);
    products.push({ productId: product.productId, discountPercent: product.discountPercent });
  }
  return { title, description: descriptionText || null, startsAt: raw.startsAt, endsAt: raw.endsAt, enabled, products };
}

export function saleEventStatus(event: Pick<SaleEventInput, "enabled" | "startsAt" | "endsAt">, now: number): SaleEventStatus {
  if (!event.enabled) return "DISABLED";
  if (now < event.startsAt) return "UPCOMING";
  if (now < event.endsAt) return "ACTIVE";
  return "ENDED";
}

export function calculateSalePrice(basePrice: number, discountPercent: number): number {
  if (!Number.isSafeInteger(basePrice) || basePrice < 1 || !Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 99) {
    throw new RangeError("Sale price inputs are outside their supported integer ranges");
  }
  const one = BigInt(1);
  const rounded = (BigInt(basePrice) * BigInt(100 - discountPercent) + BigInt(50)) / BigInt(100);
  return Number(rounded < one ? one : rounded);
}

/**
 * Shared priority rule for overlapping active sale events on the same product:
 * 1. Highest discount_percent wins (no stacking).
 * 2. Tie-breaker: later starts_at wins.
 * 3. Tie-breaker: larger eventId (byte order, matching MySQL utf8mb4_bin id DESC) wins.
 */
export function compareSaleEventPriority(
  a: Pick<SaleEventCandidate, "discountPercent" | "startsAt" | "eventId">,
  b: Pick<SaleEventCandidate, "discountPercent" | "startsAt" | "eventId">,
): number {
  if (a.discountPercent !== b.discountPercent) return b.discountPercent - a.discountPercent;
  if (a.startsAt !== b.startsAt) return b.startsAt - a.startsAt;
  if (a.eventId === b.eventId) return 0;
  return a.eventId > b.eventId ? -1 : 1;
}

export function pickWinningSalePrices<T extends SaleEventCandidate>(activePrices: readonly T[]): Map<string, T> {
  const winners = new Map<string, T>();
  for (const candidate of activePrices) {
    const current = winners.get(candidate.productId);
    if (!current || compareSaleEventPriority(candidate, current) < 0) {
      winners.set(candidate.productId, candidate);
    }
  }
  return winners;
}

export function formatOverlapWarningMessage(warnings: readonly SaleEventOverlapWarning[]): string {
  if (!warnings.length) return "";
  const details = warnings.map(warning => {
    const eventList = warning.events.map(event => `${event.title} (${event.discountPercent}%)`).join(", ");
    return `${warning.productName} trùng với ${eventList}`;
  }).join("; ");
  return `Cảnh báo trùng lịch: ${details}. Khi cùng diễn ra, mỗi sản phẩm sẽ áp dụng mức giảm cao nhất.`;
}
