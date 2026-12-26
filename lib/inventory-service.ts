import { InventoryChangedError, normalizeInventorySearch, parseInventoryInput, parseInventorySizes, type InventorySubmission, type StoredInventoryColor } from "./inventory.ts";
import type { InventoryReader, InventoryWriter, InventoryColorReader, ImageEncoder } from "./backend-contracts.ts";

export function createInventoryService({ reader, writer, generateId }: {
  reader: InventoryReader; writer: InventoryWriter; generateId: () => string;
}) {
  return {
    list(search: string, page: number) { return reader.list(normalizeInventorySearch(search), page); },
    create(submission: InventorySubmission) { return writer.create(generateId(), submission); },
    update(id: string, submission: InventorySubmission) { return writer.update(id, submission); },
    delete(id: string) { return writer.delete(id); },
  };
}

export function createInventorySubmissionParser({ colors: colorReader, images, generateId }: {
  colors: InventoryColorReader; images: ImageEncoder; generateId: () => string;
}) {
  return async function parseSubmission(raw: unknown, form?: FormData, itemId?: string): Promise<InventorySubmission | null> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const rawColors = (raw as Record<string, unknown>).colors;
    const expectedVersion = (raw as Record<string, unknown>).expectedVersion;
    if (expectedVersion !== undefined && (typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) return null;
    if (itemId && rawColors !== undefined && expectedVersion === undefined) return null;
    if (itemId && expectedVersion !== undefined) {
      const currentVersion = await colorReader.version(itemId);
      if (currentVersion !== undefined && currentVersion !== expectedVersion) throw new InventoryChangedError();
    }
    if (rawColors === undefined) {
      const existing = itemId ? await colorReader.colors(itemId) : [];
      const input = parseInventoryInput(existing.length ? { ...raw, quantity: existing.reduce((sum, color) => sum + color.quantity, 0) } : raw);
      return input ? { input, colors: undefined, expectedVersion: expectedVersion as number | undefined } : null;
    }
    if (!Array.isArray(rawColors) || rawColors.length > 10) return null;
    const colors: StoredInventoryColor[] = [];
    const names = new Set<string>();
    const codes = new Set<string>();
    for (let index = 0; index < rawColors.length; index++) {
      const color = rawColors[index];
      if (!color || typeof color !== "object" || Array.isArray(color)) return null;
      const name = typeof color.name === "string" ? color.name.trim() : "";
      const hex = typeof color.hex === "string" ? color.hex.toLowerCase() : "";
      const nameKey = normalizeInventorySearch(name);
      if (!name || name.length > 40 || !/^#[0-9a-f]{6}$/.test(hex) || names.has(nameKey) || codes.has(hex)) return null;
      // Old color-only requests use M, matching the existing-data migration.
      const sizes = parseInventorySizes(color.sizes === undefined ? [{ size: "M", quantity: color.quantity, warningQuantity: color.warningQuantity }] : color.sizes);
      if (!sizes) return null;
      const quantity = sizes.reduce((sum, entry) => sum + entry.quantity, 0);
      const warningQuantity = sizes[0].warningQuantity;
      names.add(nameKey);
      codes.add(hex);
      const file = form?.get(`image-${index}`);
      if (file instanceof File && file.size > 0) {
        const image = await images.encode(file);
        if (!image) return null;
        colors.push({ id: generateId(), name, hex, image, quantity, warningQuantity, sizes });
      } else {
        if (!itemId || typeof color.imageId !== "string") return null;
        if (colors.some((existing) => existing.id === color.imageId)) return null;
        const image = await colorReader.ownedImage(itemId, color.imageId);
        if (!image) return null;
        colors.push({ id: color.imageId, name, hex, image, quantity, warningQuantity, sizes });
      }
    }
    const input = parseInventoryInput({ ...raw, quantity: colors.reduce((sum, color) => sum + color.quantity, 0) });
    return input ? { input, colors, expectedVersion: expectedVersion as number | undefined } : null;
  };
}
