import sharp from "sharp";
import type { ImageEncoder } from "./backend-contracts.ts";

const formats: Record<string, string> = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" };

export const imageEncoder: ImageEncoder = {
  async encode(file) {
    if (!formats[file.type] || file.size > 5 * 1024 * 1024) return null;
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 20000000, failOn: "warning" });
    const details = await image.metadata();
    if (details.format !== formats[file.type] || (details.pages || 1) > 1) return null;
    return image.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  },
};
