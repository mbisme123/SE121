import type { CatalogReader } from "./backend-contracts.ts";
import type { CatalogEvent, CatalogPayload, Product } from "./catalog.ts";
import { inventorySizes } from "./inventory.ts";
import { calculateSalePrice } from "./sale-events.ts";

export function createCatalogService(repository: CatalogReader, clock: () => number = Date.now) {
  return {
    async getCatalog(): Promise<CatalogPayload> {
      const now = clock();
      const source = await repository.snapshot(now);
      const prices = new Map(source.activePrices.map(price => [price.productId, price]));
      const publicEventIds = new Set<string>();
      const products = source.items.map((item): Product => {
        const variants = item.colors;
        const colorImages = Object.fromEntries(variants.map((color) => [color.name, `/api/catalog/images/${color.id}`]));
        const active = prices.get(item.id);
        const salePrice = active ? calculateSalePrice(item.price, active.discountPercent) : item.price;
        const discounted = Boolean(active && salePrice < item.price);
        if (discounted) publicEventIds.add(active!.eventId);
        return {
          id: item.id, name: item.name, category: item.category, price: item.price, fabric: item.fabric, care: item.care,
          gender: item.gender,
          colors: variants.map((color) => color.name), colorImages,
          quantity: variants.reduce((sum, color) => sum + color.quantity, 0),
          colorQuantities: Object.fromEntries(variants.map((color) => [color.name, color.quantity])),
          colorSizeQuantities: Object.fromEntries(variants.map(color => [color.name, Object.fromEntries(color.sizes.map(size => [size.size, size.quantity]))])),
          colorHexes: Object.fromEntries(variants.map((color) => [color.name, color.hex])),
          image: colorImages[variants[0].name],
          sizes: inventorySizes.filter(size => variants.some(color => color.sizes.some(stock => stock.size === size))),
          ...(discounted ? {
            price: salePrice,
            original: item.price,
            saleEvent: { id: active!.eventId, title: active!.title, discountPercent: active!.discountPercent, endsAt: active!.endsAt },
          } : {}),
        };
      });
      const events: CatalogEvent[] = [];
      const seen = new Set<string>();
      for (const active of source.activePrices) {
        if (!publicEventIds.has(active.eventId) || seen.has(active.eventId)) continue;
        seen.add(active.eventId);
        events.push({ id: active.eventId, title: active.title, description: active.description,
          bannerUrl: `/api/events/${encodeURIComponent(active.eventId)}/banner`, endsAt: active.endsAt });
      }
      return { products, events, serverTime: now, nextChangeAt: source.nextChangeAt };
    },
  };
}
