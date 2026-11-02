import { NextResponse } from "next/server.js";
import { authService } from "./auth-server.ts";
import { saleEventService } from "./sale-event-backend.ts";
import { cookieValue, sameOrigin } from "./http.ts";
import {
  EventOverlapError,
  InvalidSaleEventBannerError,
  SaleEventNotFoundError,
  SaleEventProductNotFoundError,
  parseSaleEventInput,
  type SaleEventInput,
} from "./sale-events.ts";

const maxBodyBytes = 6 * 1024 * 1024;
const maxMetadataBytes = 32_000;
const headers = { "Cache-Control": "private, no-store" };

function success(data: unknown, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers });
}

function failure(code: string, message: string, status: number, details?: unknown) {
  return NextResponse.json({ ok: false, error: { code, message, ...(details === undefined ? {} : { details }) } }, { status, headers });
}

async function authorize(request: Request, write = false) {
  if (write && !sameOrigin(request)) return failure("FORBIDDEN", "Yêu cầu không hợp lệ.", 403);
  try {
    const user = await authService.session(cookieValue(request));
    if (!user) return failure("UNAUTHORIZED", "Vui lòng đăng nhập.", 401);
    if (user.role !== "ADMIN") return failure("FORBIDDEN", "Bạn không có quyền quản lý Event.", 403);
    return null;
  } catch {
    return failure("EVENT_FAILED", "Không thể xử lý Event lúc này.", 500);
  }
}

async function readMultipart(request: Request, mode: "create" | "replace"): Promise<{ input: SaleEventInput; banner?: File } | null> {
  try {
    const contentType = request.headers.get("content-type")?.toLowerCase();
    if (!contentType?.startsWith("multipart/form-data")) return null;
    const declared = Number(request.headers.get("content-length") || 0);
    if (!Number.isFinite(declared) || declared > maxBodyBytes) return null;
    const reader = request.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const form = await new Request(request.url, {
      method: "POST",
      headers: { "Content-Type": request.headers.get("content-type")! },
      body: new Uint8Array(Buffer.concat(chunks)),
    }).formData();
    if (form.getAll("data").length !== 1 || form.getAll("banner").length > 1) return null;
    const metadata = form.get("data");
    if (typeof metadata !== "string" || Buffer.byteLength(metadata, "utf8") > maxMetadataBytes) return null;
    const input = parseSaleEventInput(JSON.parse(metadata), mode);
    if (!input) return null;
    const rawBanner = form.get("banner");
    const banner = rawBanner instanceof File && rawBanner.size > 0 ? rawBanner : undefined;
    if (rawBanner !== null && !banner) return null;
    if (mode === "create" && !banner) return null;
    return { input, banner };
  } catch {
    return null;
  }
}

function mappedFailure(cause: unknown) {
  if (cause instanceof EventOverlapError) return failure("EVENT_OVERLAP", "Sản phẩm đã thuộc Event bật có lịch giao nhau.", 409, { productIds: cause.productIds });
  if (cause instanceof SaleEventNotFoundError) return failure("NOT_FOUND", "Event không tồn tại.", 404);
  if (cause instanceof SaleEventProductNotFoundError) return failure("VALIDATION_ERROR", "Sản phẩm Event không còn tồn tại.", 422);
  if (cause instanceof InvalidSaleEventBannerError) return failure("VALIDATION_ERROR", "Banner phải là ảnh JPEG, PNG hoặc WebP hợp lệ tối đa 5 MB.", 422);
  return failure("EVENT_FAILED", "Không thể xử lý Event lúc này.", 500);
}

export async function listSaleEvents(request: Request) {
  const denied = await authorize(request);
  if (denied) return denied;
  const query = new URL(request.url).searchParams;
  const keys = [...query.keys()];
  if (keys.some(key => key !== "page") || query.getAll("page").length > 1) return failure("VALIDATION_ERROR", "Trang không hợp lệ.", 422);
  const page = Number(query.get("page") || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) return failure("VALIDATION_ERROR", "Trang không hợp lệ.", 422);
  try {
    return success(await saleEventService.list(page));
  } catch (cause) {
    return mappedFailure(cause);
  }
}

export async function createSaleEvent(request: Request) {
  const denied = await authorize(request, true);
  if (denied) return denied;
  const submission = await readMultipart(request, "create");
  if (!submission?.banner) return failure("VALIDATION_ERROR", "Thông tin Event hoặc banner không hợp lệ.", 422);
  try {
    return success({ event: await saleEventService.create(submission.input, submission.banner) }, 201);
  } catch (cause) {
    return mappedFailure(cause);
  }
}

type EventContext = { params: Promise<{ id: string }> };

export async function replaceSaleEvent(request: Request, context: EventContext) {
  const denied = await authorize(request, true);
  if (denied) return denied;
  const submission = await readMultipart(request, "replace");
  if (!submission) return failure("VALIDATION_ERROR", "Thông tin Event hoặc banner không hợp lệ.", 422);
  const { id } = await context.params;
  try {
    return success({ event: await saleEventService.replace(id, submission.input, submission.banner) });
  } catch (cause) {
    return mappedFailure(cause);
  }
}

export async function deleteSaleEvent(request: Request, context: EventContext) {
  const denied = await authorize(request, true);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    return success({ id: await saleEventService.remove(id) });
  } catch (cause) {
    return mappedFailure(cause);
  }
}

export async function adminSaleEventBanner(request: Request, context: EventContext) {
  const denied = await authorize(request);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    const banner = await saleEventService.banner(id);
    if (!banner) return failure("NOT_FOUND", "Banner không tồn tại.", 404);
    return new Response(new Uint8Array(banner), { headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (cause) {
    return mappedFailure(cause);
  }
}
