import { NextResponse } from "next/server.js";
import { authService, salesReportService } from "./backend.ts";
import { cookieValue, error } from "./http.ts";
import { parseSalesFilters, ReportTotalOverflow } from "./sales-reports.ts";

const headers = { "Cache-Control": "private, no-store" };
function failure(code: string, message: string, status: number) {
  const response = error(code, message, status);
  response.headers.set("Cache-Control", headers["Cache-Control"]);
  return response;
}
async function report(request: Request, pdf: boolean) {
  try {
    const user = await authService.session(cookieValue(request));
    if (!user) return failure("UNAUTHORIZED", "Vui lòng đăng nhập để xem báo cáo.", 401);
    if (user.role !== "ADMIN") return failure("FORBIDDEN", "Báo cáo chỉ dành cho quản trị viên.", 403);
    const filters = parseSalesFilters(new URL(request.url).searchParams, pdf);
    if (!filters) return failure("VALIDATION_ERROR", "Kiểm tra ngày, cách nhóm và trang. Cần cả từ ngày và đến ngày hợp lệ, không lặp tham số.", 422);
    const result = await salesReportService.report(filters, pdf);
    if (!pdf) return NextResponse.json({ ok: true, data: result }, { headers });
    const { renderSalesPdf } = await import("./sales-report-pdf.ts");
    const bytes = await renderSalesPdf(result);
    return new Response(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="forme-sales-${filters.from}-${filters.to}-${filters.groupBy}.pdf"` } });
  } catch (cause) {
    return cause instanceof ReportTotalOverflow
      ? failure("REPORT_TOTAL_OVERFLOW", "Tổng báo cáo vượt giới hạn số nguyên an toàn. Vui lòng chọn khoảng thời gian nhỏ hơn.", 500)
      : failure(pdf ? "REPORT_EXPORT_FAILED" : "REPORT_FAILED", pdf ? "Không thể xuất PDF lúc này. Vui lòng thử lại." : "Không thể tải báo cáo lúc này. Vui lòng thử lại.", 500);
  }
}
export function salesReportGET(request: Request) { return report(request, false); }
export function salesReportPdfGET(request: Request) { return report(request, true); }
