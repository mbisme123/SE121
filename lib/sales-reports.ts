import { parseHistoryFilters } from "./order-history.ts";
import type { SalesReportReader } from "./backend-contracts.ts";

export type GroupBy = "day" | "month" | "year";
export type SalesFilters = { from: string; to: string; groupBy: GroupBy; page: number; fromMs: number; toMs: number };
export type SalesTotals = { orderCount: number; unitsSold: number; revenue: number; shipping: number; orderTotal: number; estimatedCost: number; estimatedProfit: number };
export type SoldProduct = Pick<SalesTotals, "unitsSold" | "revenue" | "estimatedCost" | "estimatedProfit"> & { productId: string; productName: string };
export type SalesReport = {
  filters: { from: string; to: string; groupBy: GroupBy; timezone: "Asia/Ho_Chi_Minh" };
  generatedAt: number; recognition: "ORDER_CREATED";
  costModel: { kind: "SALE_PRICE_RATIO"; percent: 60; rounding: "NEAREST_VND_PER_UNIT" };
  totals: SalesTotals; periods: (SalesTotals & { key: string })[];
  products: { items: SoldProduct[]; total: number; page: number; totalPages: number };
  topProducts: SoldProduct[];
};
export type SalesSnapshot = {
  orders: { id: string; createdAt: bigint; shipping: bigint }[];
  items: { orderId: string; productId: string; productName: string; quantity: bigint; unitPrice: bigint }[];
};
export class ReportTotalOverflow extends Error {}
export const recognitionNote = "Doanh thu theo đơn đặt — chưa xác nhận đã thu tiền; không gồm đơn đã hủy";
export const costNote = "Giá vốn quy ước 60% giá bán — lợi nhuận ước tính, chưa trừ chi phí vận hành/giao hàng";

export function salesDateRange(mode: "day" | "month" | "year", value: string) {
  if (mode === "day") return { from: value, to: value };
  if (mode === "year") return { from: `${value.padStart(4, "0")}-01-01`, to: `${value.padStart(4, "0")}-12-31` };
  const end = new Date(`${value}-01T00:00:00.000Z`);
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  return { from: `${value}-01`, to: end.toISOString().slice(0, 10) };
}

export function parseSalesFilters(query: URLSearchParams, pdf = false): SalesFilters | null {
  const allowed = new Set(["from", "to", "groupBy", ...(pdf ? [] : ["page"])]);
  for (const key of query.keys()) if (!allowed.has(key) || query.getAll(key).length !== 1) return null;
  const from = query.get("from") ?? "", to = query.get("to") ?? "";
  const groupBy = query.get("groupBy") ?? "day";
  if (groupBy !== "day" && groupBy !== "month" && groupBy !== "year") return null;
  const interval = parseHistoryFilters(new URLSearchParams({ from, to, page: query.get("page") ?? "1" }), false);
  return interval && interval.from !== undefined && interval.toExclusive !== undefined
    ? { from, to, groupBy, page: interval.page, fromMs: interval.from, toMs: interval.toExclusive } : null;
}

const emptyTotals = () => ({ orderCount: BigInt(0), unitsSold: BigInt(0), revenue: BigInt(0), shipping: BigInt(0), orderTotal: BigInt(0), estimatedCost: BigInt(0), estimatedProfit: BigInt(0) });
type BigTotals = ReturnType<typeof emptyTotals>;
export function reportInteger(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) throw new ReportTotalOverflow();
  return Number(value);
}
function numbers(totals: BigTotals): SalesTotals {
  return { orderCount: reportInteger(totals.orderCount), unitsSold: reportInteger(totals.unitsSold), revenue: reportInteger(totals.revenue), shipping: reportInteger(totals.shipping), orderTotal: reportInteger(totals.orderTotal), estimatedCost: reportInteger(totals.estimatedCost), estimatedProfit: reportInteger(totals.estimatedProfit) };
}

export function createSalesReportService(reader: SalesReportReader) {
  return {
    async report(filters: SalesFilters, allProducts = false): Promise<SalesReport> {
      const snapshot = await reader.read(filters.fromMs, filters.toMs);
      const totals = emptyTotals();
      const periods = new Map<string, BigTotals>();
      const orders = new Map<string, { key: string; createdAt: bigint }>();
      const products = new Map<string, { name: string; latest: bigint; orderId: string; totals: BigTotals }>();
      for (const order of snapshot.orders) {
        const day = new Date(reportInteger(order.createdAt) + 7 * 3600000).toISOString().slice(0, 10);
        const key = day.slice(0, filters.groupBy === "year" ? 4 : filters.groupBy === "month" ? 7 : 10);
        const period = periods.get(key) ?? emptyTotals();
        periods.set(key, period);
        orders.set(order.id, { key, createdAt: order.createdAt });
        for (const target of [totals, period]) { target.orderCount++; target.shipping += order.shipping; target.orderTotal += order.shipping; }
      }
      for (const item of snapshot.items) {
        const order = orders.get(item.orderId)!;
        const product = products.get(item.productId) ?? { name: item.productName, latest: order.createdAt, orderId: item.orderId, totals: emptyTotals() };
        if (order.createdAt > product.latest || (order.createdAt === product.latest && item.orderId > product.orderId)) {
          product.name = item.productName; product.latest = order.createdAt; product.orderId = item.orderId;
        }
        products.set(item.productId, product);
        const revenue = item.quantity * item.unitPrice;
        const cost = item.quantity * ((item.unitPrice * BigInt(3) + BigInt(2)) / BigInt(5));
        for (const target of [totals, periods.get(order.key)!, product.totals]) {
          target.unitsSold += item.quantity; target.revenue += revenue; target.estimatedCost += cost;
          target.estimatedProfit += revenue - cost; target.orderTotal += revenue;
        }
      }
      const sold: SoldProduct[] = [...products].map(([productId, product]) => {
        const values = numbers(product.totals);
        return { productId, productName: product.name, unitsSold: values.unitsSold, revenue: values.revenue, estimatedCost: values.estimatedCost, estimatedProfit: values.estimatedProfit };
      }).sort((a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue || (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
      return {
        filters: { from: filters.from, to: filters.to, groupBy: filters.groupBy, timezone: "Asia/Ho_Chi_Minh" },
        generatedAt: Date.now(), recognition: "ORDER_CREATED", costModel: { kind: "SALE_PRICE_RATIO", percent: 60, rounding: "NEAREST_VND_PER_UNIT" },
        totals: numbers(totals), periods: [...periods].sort(([a], [b]) => a.localeCompare(b)).map(([key, values]) => ({ key, ...numbers(values) })),
        products: { items: allProducts ? sold : sold.slice((filters.page - 1) * 20, filters.page * 20), total: sold.length, page: filters.page, totalPages: Math.max(1, Math.ceil(sold.length / 20)) },
        topProducts: sold.slice(0, 10),
      };
    },
  };
}
