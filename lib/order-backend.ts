import { createOrderService } from "./orders.ts";
import { orderRepository } from "./order-repository.ts";
import { createOrderLifecycleService } from "./order-lifecycle.ts";
import { orderLifecycleRepository } from "./order-lifecycle-repository.ts";
import { createOrderHistoryService } from "./order-history.ts";
import { orderHistoryReader } from "./order-history-repository.ts";
import { createDemoPaymentRedirect, isVnpayDemo } from "./vnpay-demo.ts";

export function getCheckoutPaymentRedirect() {
  return isVnpayDemo(process.env) ? createDemoPaymentRedirect : undefined;
}

export const orderService = createOrderService(orderRepository);
export const orderLifecycleService = createOrderLifecycleService(orderLifecycleRepository);
export const orderHistoryService = createOrderHistoryService(orderHistoryReader);
