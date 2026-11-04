import PDFDocument from "pdfkit";
import { join } from "node:path";
import { recognitionNote, costNote, type SalesReport, type SalesTotals } from "./sales-reports.ts";

const currency = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} đ`;
const labels = ["Số đơn", "Số sản phẩm bán", "Doanh thu hàng hóa", "Giá vốn quy ước 60%", "Lợi nhuận gộp ước tính", "Phí giao hàng", "Tổng giá trị đơn"];
const values = (row: SalesTotals) => [row.orderCount, row.unitsSold, row.revenue, row.estimatedCost, row.estimatedProfit, row.shipping, row.orderTotal];
export const salesPdfProductRows = (report: SalesReport) => report.products.items.map(row => [
  `${row.productName}\nID: ${row.productId}`, String(row.unitsSold), currency(row.revenue), currency(row.estimatedCost), currency(row.estimatedProfit),
]);

export function renderSalesPdf(report: SalesReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36, bufferPages: true, info: { Title: "FORME - Báo cáo bán hàng", Author: "FORME" } });
    const chunks: Buffer[] = [];
    doc.on("data", chunk => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    try {
      doc.font(join(process.cwd(), "assets/fonts/NotoSans-Regular.ttf"));
      const width = doc.page.width - 72, bottom = doc.page.height - 48;
      const group = { day: "Ngày", month: "Tháng", year: "Năm" }[report.filters.groupBy];
      const period = `${report.filters.from} đến ${report.filters.to} | Nhóm: ${group} | Asia/Ho_Chi_Minh (UTC+7)`;
      doc.fontSize(22).fillColor("#252b20").text("FORME / Báo cáo bán hàng");
      doc.moveDown(0.5).fontSize(10).text(period);
      doc.text(`Xuất lúc: ${new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "medium", timeStyle: "medium" }).format(report.generatedAt)}`);
      doc.moveDown(0.6).fontSize(9).text(recognitionNote).text(costNote);
      doc.moveDown(0.7);
      values(report.totals).forEach((value, index) => doc.fontSize(10).text(`${labels[index]}: ${index < 2 ? value : currency(value)}`));
      doc.moveDown();

      function wrapped(text: string, cellWidth: number): string[] {
        const lines: string[] = [];
        let current = "";
        for (const character of text.normalize("NFC")) {
          if (character === "\n" || (current && doc.widthOfString(current + character) > cellWidth)) {
            const space = character === "\n" ? -1 : current.lastIndexOf(" ");
            lines.push(space > 0 ? current.slice(0, space) : current);
            current = space > 0 ? current.slice(space + 1) : "";
          }
          if (character !== "\n" && character !== "\r") current += character;
        }
        lines.push(current);
        return lines;
      }
      function table(title: string, headings: string[], widths: number[], rows: string[][]) {
        let y = doc.y + 8;
        const lineHeight = 13;
        function row(cells: string[][], offset: number, count: number, header = false) {
          const height = count * lineHeight + 12;
          doc.fillColor(header ? "#e8eddf" : "#ffffff").rect(36, y, width, height).fill();
          let x = 36;
          cells.forEach((lines, index) => {
            lines.slice(offset, offset + count).forEach((line, lineIndex) => {
              doc.fillColor("#252b20").fontSize(8.5).text(line, x + 6, y + 6 + lineIndex * lineHeight, { lineBreak: false });
            });
            x += widths[index];
          });
          doc.strokeColor("#d9dece").moveTo(36, y + height).lineTo(36 + width, y + height).stroke();
          y += height;
        }
        function heading(newPage = false) {
          if (newPage) { doc.addPage(); y = 36; }
          doc.fillColor("#252b20").fontSize(13).text(title, 36, y);
          y = doc.y + 8;
          doc.fontSize(8.5);
          const cells = headings.map((text, index) => wrapped(text, widths[index] - 12));
          row(cells, 0, Math.max(...cells.map(lines => lines.length)), true);
        }
        heading(y + 110 > bottom);
        if (!rows.length) { doc.fontSize(10).text("Không có đơn hàng trong khoảng đã chọn.", 36, y + 12); y = doc.y + 12; }
        for (const values of rows) {
          doc.fontSize(8.5);
          const cells = values.map((text, index) => wrapped(text, widths[index] - 12));
          const count = Math.max(...cells.map(lines => lines.length));
          if (y + Math.min(count * lineHeight + 12, 250) > bottom) heading(true);
          for (let offset = 0; offset < count;) {
            const fit = Math.min(count - offset, Math.floor((bottom - y - 12) / lineHeight));
            if (fit < 1) { heading(true); continue; }
            row(cells, offset, fit); offset += fit;
            if (offset < count) heading(true);
          }
        }
        doc.y = y + 16;
      }
      table("Theo thời gian", ["Kỳ", ...labels], [78, 52, 66, 113, 113, 113, 113, width - 648], report.periods.map(row => [row.key, ...values(row).map((value, index) => index < 2 ? String(value) : currency(value))]));
      table("Sản phẩm đã bán - toàn bộ kết quả", ["Tên / ID sản phẩm", "Số lượng", "Doanh thu", "Giá vốn quy ước 60%", "Lợi nhuận ước tính"], [width - 416, 56, 120, 120, 120], salesPdfProductRows(report));
      const range = doc.bufferedPageRange();
      for (let index = range.start; index < range.start + range.count; index++) {
        doc.switchToPage(index);
        doc.page.margins.bottom = 0;
        doc.fontSize(8).fillColor("#657057").text(`FORME | ${report.filters.from} - ${report.filters.to} | Trang ${index + 1} / ${range.count}`, 36, doc.page.height - 30, { width, lineBreak: false, align: "right" });
        doc.page.margins.bottom = 36;
      }
      doc.end();
    } catch (cause) { doc.destroy(); reject(cause); }
  });
}
