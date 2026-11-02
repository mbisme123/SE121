import { catalogService, inventoryImages } from "./inventory-backend.ts";
import { saleEventCatalogReader } from "./sale-event-repository.ts";

export async function getStoreProducts() { return (await catalogService.getCatalog()).products; }

export async function catalogGET() {
  try {
    return Response.json({ ok: true, data: await catalogService.getCatalog() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: { message: "Không thể tải sản phẩm lúc này." } }, { status: 500 });
  }
}

export function publicSaleEventBanner(id: string, now = Date.now()) {
  return saleEventCatalogReader.publicBanner(id, now);
}

export async function publicSaleEventBannerGET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const banner = await publicSaleEventBanner(id);
    if (!banner) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(banner), { headers: {
      "Content-Type": "image/webp", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return new Response(null, { status: 500 });
  }
}

export async function catalogImageGET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  try {
    const image = await inventoryImages.image(id);
    if (!image) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(image), { headers: {
      "Content-Type": "image/webp", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch { return new Response(null, { status: 500 }); }
}
