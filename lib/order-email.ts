import { orderStatusLabels, type OrderStatus } from "./order-lifecycle.ts";
import type { PaymentMethod, PaymentStatus } from "./payment.ts";
import { assertSafeHeaderValue, escapeHtml, type SmtpMessage } from "./mail.ts";

const paymentMethodLabels: Record<PaymentMethod, string> = {
  CASH: "Thanh toán khi nhận hàng (COD)",
  VNPAY: "Chuyển khoản",
};

const paymentStatusLabels: Record<PaymentStatus, string> = {
  PENDING: "Chưa thanh toán",
  PAID: "Đã thanh toán",
  EXPIRED: "Hết hạn",
  REVIEW_REQUIRED: "Cần đối soát",
};

export const orderEmailEventTypes = [
  "ORDER_CONFIRMED_COD",
  "ORDER_PAID_TRANSFER",
  "ORDER_SHIPPING",
] as const;
export type OrderEmailEventType = (typeof orderEmailEventTypes)[number];

export const ORDER_EMAIL_POLL_INTERVAL_MS = 15_000;
export const ORDER_EMAIL_LEASE_MS = 60_000;
export const ORDER_EMAIL_RETRY_DELAYS_MS = [
  1 * 60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
] as const;

export type OrderEmailLineItem = {
  productName: string;
  color: string;
  size: string;
  quantity: number;
  unitPrice: number;
};

export type OrderEmailSnapshot = {
  orderId: string;
  recipientEmail: string;
  customerName: string;
  shippingName: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  subtotal: number;
  shipping: number;
  total: number;
  createdAt: number;
  items: OrderEmailLineItem[];
};

const eventCopy: Record<
  OrderEmailEventType,
  { subject: string; heading: string; intro: string; statusBadge: string }
> = {
  ORDER_CONFIRMED_COD: {
    subject: "FORME – Đặt hàng thành công",
    heading: "Đặt hàng thành công",
    intro:
      "Cảm ơn bạn đã đặt hàng tại FORME. Đơn thanh toán tiền mặt khi nhận hàng (COD) của bạn đã được ghi nhận và đang chờ xác nhận.",
    statusBadge: "Chờ xác nhận",
  },
  ORDER_PAID_TRANSFER: {
    subject: "FORME – Thanh toán thành công",
    heading: "Thanh toán thành công",
    intro:
      "Cảm ơn bạn đã mua sắm tại FORME. Chúng tôi đã xác nhận thanh toán chuyển khoản thành công cho đơn hàng của bạn.",
    statusBadge: "Đã thanh toán",
  },
  ORDER_SHIPPING: {
    subject: "FORME – Đơn hàng đang được vận chuyển",
    heading: "Đơn hàng đang được vận chuyển",
    intro:
      "Đơn hàng FORME của bạn đã được bàn giao vận chuyển và đang trên đường tới địa chỉ nhận hàng.",
    statusBadge: "Đang vận chuyển",
  },
};

export function isOrderEmailEventType(value: unknown): value is OrderEmailEventType {
  return typeof value === "string" && (orderEmailEventTypes as readonly string[]).includes(value);
}

export function buildOrderHistoryUrl(baseUrl: string): string {
  const normalized = baseUrl.replace(/\/+$/, "");
  return `${normalized}/account/orders`;
}

export function buildOrderEmailMessageId(
  orderId: string,
  eventType: OrderEmailEventType,
  domain = "forme.local",
): string {
  const safeOrderId = orderId.replace(/[^A-Za-z0-9._-]/g, "");
  const safeEvent = eventType.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const safeDomain = domain.replace(/[^A-Za-z0-9.-]/g, "") || "forme.local";
  return `<forme-order-${safeOrderId}-${safeEvent}@${safeDomain}>`;
}

export function nextOrderEmailRetryDelayMs(previousAttempts: number): number | null {
  if (previousAttempts < 0 || previousAttempts >= ORDER_EMAIL_RETRY_DELAYS_MS.length) {
    return null;
  }
  return ORDER_EMAIL_RETRY_DELAYS_MS[previousAttempts];
}

export function sanitizeOutboxError(cause: unknown): string {
  const code =
    typeof cause === "object" && cause !== null && "code" in cause && typeof cause.code === "string"
      ? cause.code.trim()
      : "";
  const rawMessage = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "SMTP delivery failed";
  const singleLine = rawMessage
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E\u00C0-\u1EF9]/g, "")
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+@/gi, "$1[redacted]@")
    .replace(/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g, "[redacted-email]")
    .replace(/(?:pass(?:word)?|secret|token|auth)\s*[:=]\s*\S+/gi, "[redacted]")
    .trim();
  const combined = code && !singleLine.includes(code) ? `${code}: ${singleLine}` : singleLine;
  return (combined || "SMTP delivery failed").slice(0, 240);
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(amount)}đ`;
}

export function formatVietnamDateTime(timestamp: number): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(timestamp));
}

export function buildOrderTransactionalEmail({
  snapshot,
  eventType,
  ordersUrl,
  messageIdDomain = "forme.local",
}: {
  snapshot: OrderEmailSnapshot;
  eventType: OrderEmailEventType;
  ordersUrl: string;
  messageIdDomain?: string;
}): SmtpMessage {
  assertSafeHeaderValue(snapshot.recipientEmail, "recipient");
  assertSafeHeaderValue(ordersUrl, "ordersUrl");

  const copy = eventCopy[eventType];
  const displayName = snapshot.customerName.trim() || snapshot.shippingName.trim() || "Quý khách";
  const paymentMethodLabel = paymentMethodLabels[snapshot.paymentMethod] ?? snapshot.paymentMethod;
  const paymentStatusLabel = paymentStatusLabels[snapshot.paymentStatus] ?? snapshot.paymentStatus;
  const orderStatusLabel = orderStatusLabels[snapshot.orderStatus] ?? snapshot.orderStatus;
  const effectiveStatusLabel =
    eventType === "ORDER_SHIPPING" ? orderStatusLabels.SHIPPING : orderStatusLabel;
  const formattedCreatedAt = formatVietnamDateTime(snapshot.createdAt);
  const shippingText = snapshot.shipping === 0 ? "Miễn phí" : formatVnd(snapshot.shipping);

  const textItems = snapshot.items.map(
    (item) =>
      `- ${item.productName} | Màu: ${item.color} | Size: ${item.size} | SL: ${item.quantity} | Đơn giá: ${formatVnd(item.unitPrice)} | Thành tiền: ${formatVnd(item.unitPrice * item.quantity)}`,
  );

  const text = [
    `Xin chào ${displayName},`,
    "",
    copy.intro,
    "",
    `Mã đơn hàng: ${snapshot.orderId}`,
    `Thời gian đặt: ${formattedCreatedAt}`,
    `Phương thức thanh toán: ${paymentMethodLabel}`,
    `Trạng thái thanh toán: ${paymentStatusLabel}`,
    `Trạng thái đơn hàng: ${effectiveStatusLabel}`,
    "",
    "Chi tiết sản phẩm:",
    ...textItems,
    "",
    `Tạm tính: ${formatVnd(snapshot.subtotal)}`,
    `Phí vận chuyển: ${shippingText}`,
    `Tổng cộng: ${formatVnd(snapshot.total)}`,
    "",
    "Xem lịch sử mua hàng:",
    ordersUrl,
    "",
    "Trân trọng,",
    "FORME",
  ].join("\n");

  const htmlRows = snapshot.items
    .map(
      (item) => `<tr>
        <td style="padding:10px 8px;border-bottom:1px solid #eceae2;font-size:13px;color:#242720;">
          <strong>${escapeHtml(item.productName)}</strong><br />
          <span style="color:#5a5e54;font-size:12px;">Màu: ${escapeHtml(item.color)} · Size: ${escapeHtml(item.size)}</span>
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #eceae2;font-size:13px;text-align:center;color:#242720;">${item.quantity}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #eceae2;font-size:13px;text-align:right;color:#242720;white-space:nowrap;">${escapeHtml(formatVnd(item.unitPrice * item.quantity))}</td>
      </tr>`,
    )
    .join("");

  const safeOrdersUrl = escapeHtml(ordersUrl);
  const html = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(copy.subject)}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f5f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#242720;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e1dfd6;">
      <tr>
        <td style="padding:26px 32px 16px;border-bottom:1px solid #e1dfd6;">
          <strong style="font-size:24px;letter-spacing:-1px;color:#242720;">FORME</strong>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <p style="margin:0 0 10px;">
            <span style="display:inline-block;padding:4px 10px;background:#eef3e2;color:#242720;font-size:12px;font-weight:600;">
              ${escapeHtml(copy.statusBadge)}
            </span>
          </p>
          <h1 style="margin:0 0 14px;font-size:21px;font-weight:600;color:#242720;">${escapeHtml(copy.heading)}</h1>
          <p style="margin:0 0 12px;font-size:14px;line-height:1.7;">Xin chào ${escapeHtml(displayName)},</p>
          <p style="margin:0 0 20px;font-size:14px;line-height:1.7;">${escapeHtml(copy.intro)}</p>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;background:#faf9f5;border:1px solid #eceae2;">
            <tr>
              <td style="padding:14px 16px;font-size:13px;line-height:1.8;color:#242720;">
                <div><strong>Mã đơn hàng:</strong> ${escapeHtml(snapshot.orderId)}</div>
                <div><strong>Thời gian đặt:</strong> ${escapeHtml(formattedCreatedAt)}</div>
                <div><strong>Phương thức thanh toán:</strong> ${escapeHtml(paymentMethodLabel)}</div>
                <div><strong>Trạng thái thanh toán:</strong> ${escapeHtml(paymentStatusLabel)}</div>
                <div><strong>Trạng thái đơn hàng:</strong> ${escapeHtml(effectiveStatusLabel)}</div>
              </td>
            </tr>
          </table>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px;border-collapse:collapse;">
            <thead>
              <tr>
                <th align="left" style="padding:8px;border-bottom:2px solid #242720;font-size:12px;color:#5a5e54;">Sản phẩm</th>
                <th align="center" style="padding:8px;border-bottom:2px solid #242720;font-size:12px;color:#5a5e54;">SL</th>
                <th align="right" style="padding:8px;border-bottom:2px solid #242720;font-size:12px;color:#5a5e54;">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              ${htmlRows}
            </tbody>
          </table>

          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 24px;font-size:13px;color:#242720;">
            <tr>
              <td style="padding:4px 0;color:#5a5e54;">Tạm tính</td>
              <td align="right" style="padding:4px 0;">${escapeHtml(formatVnd(snapshot.subtotal))}</td>
            </tr>
            <tr>
              <td style="padding:4px 0;color:#5a5e54;">Phí vận chuyển</td>
              <td align="right" style="padding:4px 0;">${escapeHtml(shippingText)}</td>
            </tr>
            <tr>
              <td style="padding:10px 0 0;border-top:1px solid #e1dfd6;font-size:15px;font-weight:700;">Tổng cộng</td>
              <td align="right" style="padding:10px 0 0;border-top:1px solid #e1dfd6;font-size:15px;font-weight:700;">${escapeHtml(formatVnd(snapshot.total))}</td>
            </tr>
          </table>

          <p style="margin:0 0 20px;">
            <a href="${safeOrdersUrl}" rel="noreferrer" target="_blank"
               style="display:inline-block;padding:13px 24px;background:#242720;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">
              Xem lịch sử mua hàng
            </a>
          </p>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#5a5e54;word-break:break-all;">
            Nếu nút không hoạt động, bạn có thể mở trực tiếp liên kết:<br />
            <a href="${safeOrdersUrl}" rel="noreferrer" style="color:#242720;">${safeOrdersUrl}</a>
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    to: snapshot.recipientEmail,
    subject: copy.subject,
    text,
    html,
    messageId: buildOrderEmailMessageId(snapshot.orderId, eventType, messageIdDomain),
  };
}
