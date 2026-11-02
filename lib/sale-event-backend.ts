import { randomUUID } from "node:crypto";
import { imageEncoder } from "./image-encoder.ts";
import { saleEventRepository } from "./sale-event-repository.ts";
import { createSaleEventService } from "./sale-event-service.ts";

export const saleEventService = createSaleEventService({
  repository: saleEventRepository,
  encodeBanner: (file, options) => imageEncoder.encode(file, options),
  generateId: randomUUID,
  clock: Date.now,
});
