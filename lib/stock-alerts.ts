import type { StockAlertReader } from "./backend-contracts.ts";

export type StockAlert = { productId: string; productName: string; color: string; size: string; quantity: number; warningQuantity: number };
export type StockAlertPage = { items: StockAlert[]; total: number; page: number; totalPages: number; generatedAt: number };

export function createStockAlertService(reader: StockAlertReader) {
  return {
    async list(query: URLSearchParams) {
      for (const key of query.keys()) if (key !== "page" || query.getAll(key).length !== 1) return null;
      const value = query.get("page") ?? "1", page = Number(value);
      return /^\d+$/.test(value) && Number.isSafeInteger(page) && page >= 1 && page <= 1000000 ? reader.list(page) : null;
    },
  };
}
