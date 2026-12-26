import { readJson } from "./http.ts";
import { parseInventorySubmission } from "./inventory-backend.ts";
import { InventoryChangedError } from "./inventory.ts";
export { getInventoryColors, replaceInventoryColors } from "./inventory-repository.ts";

const maxBody = 25 * 1024 * 1024;

export async function readInventorySubmission(request: Request, itemId?: string) {
  try {
    let raw: unknown;
    let form: FormData | undefined;
    if (request.headers.get("content-type")?.startsWith("multipart/form-data")) {
      if (Number(request.headers.get("content-length")) > maxBody) return null;
      const reader = request.body?.getReader();
      if (!reader) return null;
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBody) { await reader.cancel(); return null; }
        chunks.push(value);
      }
      form = await new Request(request.url, {
        method: "POST", headers: { "Content-Type": request.headers.get("content-type")! },
        body: new Uint8Array(Buffer.concat(chunks)),
      }).formData();
      const metadata = form.get("data");
      if (typeof metadata !== "string" || metadata.length > 12000) return null;
      raw = JSON.parse(metadata);
    } else raw = await readJson(request, 12000);
    return await parseInventorySubmission(raw, form, itemId);
  } catch (cause) {
    if (cause instanceof InventoryChangedError) throw cause;
    return null;
  }
}
