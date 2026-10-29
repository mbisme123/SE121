import { hashPassword, verifyPassword } from "./auth.ts";
import { userRepository, sessionRepository, loginAttemptRepository } from "./auth-repository.ts";
import { createAuthService } from "./auth-service.ts";
import { randomUUID } from "node:crypto";
import { inventoryReader, inventoryWriter, inventoryColorReader, catalogReader, imageReader } from "./inventory-repository.ts";
import { imageEncoder } from "./image-encoder.ts";
import { createInventoryService, createInventorySubmissionParser } from "./inventory-service.ts";
import { createCatalogService } from "./catalog-service.ts";
import { createOrderService } from "./orders.ts";
import { orderRepository } from "./order-repository.ts";
import { createOrderLifecycleService } from "./order-lifecycle.ts";
import { orderLifecycleRepository } from "./order-lifecycle-repository.ts";
import { createOrderHistoryService } from "./order-history.ts";
import { orderHistoryReader } from "./order-history-repository.ts";
import { createSalesReportService } from "./sales-reports.ts";
import { salesReportReader, stockAlertReader } from "./sales-report-repository.ts";
import { createStockAlertService } from "./stock-alerts.ts";
import { getDatabase, inTransaction } from "./database.ts";

export const authService = createAuthService({
  users: userRepository, sessions: sessionRepository, attempts: loginAttemptRepository,
  passwords: { hash: hashPassword, verify: verifyPassword },
  transaction: work => inTransaction(getDatabase(), work),
});

export const inventoryService = createInventoryService({ reader: inventoryReader, writer: inventoryWriter, generateId: randomUUID });
export const parseInventorySubmission = createInventorySubmissionParser({ colors: inventoryColorReader, images: imageEncoder, generateId: randomUUID });
export const catalogService = createCatalogService(catalogReader);
export const inventoryImages = imageReader;
export const orderService = createOrderService(orderRepository);
export const orderLifecycleService = createOrderLifecycleService(orderLifecycleRepository);
export const orderHistoryService = createOrderHistoryService(orderHistoryReader);
export const salesReportService = createSalesReportService(salesReportReader);
export const stockAlertService = createStockAlertService(stockAlertReader);
