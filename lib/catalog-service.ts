import type { CatalogReader } from "./backend-contracts.ts";
import type { Product } from "./catalog.ts";
import { inventorySizes } from "./inventory.ts";

export function createCatalogService(repository: CatalogReader) {
  return {
    async getProducts(): Promise<Product[]> {
      return (await repository.published()).map((item) => {
        const variants = item.colors;
        const colorImages = Object.fromEntries(variants.map((color) => [color.name, `/api/catalog/images/${color.id}`]));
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
        };
      });
    },
  };
}
