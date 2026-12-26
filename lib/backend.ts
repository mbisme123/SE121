export { inventoryService, parseInventorySubmission, catalogService, inventoryImages } from "./inventory-backend.ts";
export { authService } from "./auth-server.ts";
export { orderService, orderLifecycleService, orderHistoryService } from "./order-backend.ts";
import { createSalesReportService } from "./sales-reports.ts";
import { salesReportReader, stockAlertReader } from "./sales-report-repository.ts";
import { createStockAlertService } from "./stock-alerts.ts";

export const salesReportService = createSalesReportService(salesReportReader);
export const stockAlertService = createStockAlertService(stockAlertReader);
