import { randomUUID } from "node:crypto";
import { inventoryReader, inventoryWriter, inventoryColorReader, catalogReader, imageReader } from "./inventory-repository.ts";
import { imageEncoder } from "./image-encoder.ts";
import { createInventoryService, createInventorySubmissionParser } from "./inventory-service.ts";
import { createCatalogService } from "./catalog-service.ts";
export const inventoryService = createInventoryService({ reader: inventoryReader, writer: inventoryWriter, generateId: randomUUID });
export const parseInventorySubmission = createInventorySubmissionParser({ colors: inventoryColorReader, images: imageEncoder, generateId: randomUUID });
export const catalogService = createCatalogService(catalogReader);
export const inventoryImages = imageReader;
