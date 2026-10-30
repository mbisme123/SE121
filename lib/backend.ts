export { inventoryService, parseInventorySubmission, catalogService, inventoryImages } from "./inventory-backend.ts";
export { authService } from "./auth-server.ts";
import { createOrderService } from "./orders.ts";
import { orderRepository } from "./order-repository.ts";
import { createOrderLifecycleService } from "./order-lifecycle.ts";
import { orderLifecycleRepository } from "./order-lifecycle-repository.ts";
import { createOrderHistoryService } from "./order-history.ts";
import { orderHistoryReader } from "./order-history-repository.ts";
import { createSalesReportService } from "./sales-reports.ts";
import { salesReportReader, stockAlertReader } from "./sales-report-repository.ts";
import { createStockAlertService } from "./stock-alerts.ts";

export const orderService = createOrderService(orderRepository);
export const orderLifecycleService = createOrderLifecycleService(orderLifecycleRepository);
export const orderHistoryService = createOrderHistoryService(orderHistoryReader);
export const salesReportService = createSalesReportService(salesReportReader);
export const stockAlertService = createStockAlertService(stockAlertReader);
