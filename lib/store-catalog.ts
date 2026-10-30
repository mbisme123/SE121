import { catalogService, inventoryImages } from "./inventory-backend.ts";

export function getStoreProducts() { return catalogService.getProducts(); }

export async function catalogGET() {
  try {
    return Response.json({ ok: true, data: { products: await getStoreProducts() } }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: { message: "Không thể tải sản phẩm lúc này." } }, { status: 500 });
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
