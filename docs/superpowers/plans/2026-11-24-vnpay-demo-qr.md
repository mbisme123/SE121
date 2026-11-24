# VNPay Demo QR Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hiển thị QR thanh toán giả lập có thể quét bằng điện thoại cùng Wi-Fi và đồng bộ kết quả về máy tính.

**Architecture:** Server demo công bố origin LAN, tạo token HMAC ngắn hạn và QR SVG. Route quét xác nhận token rồi gọi luồng callback giả lập có chữ ký; màn hình máy tính poll trạng thái hiện có.

**Tech Stack:** Next.js 16 route/page handlers, React 19, Node crypto/network, MySQL, `qrcode`, Node test, Playwright Chromium.

**Spec:** `docs/superpowers/specs/2026-11-24-vnpay-demo-qr-design.md`

## Global Constraints

- Đọc `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md` và `page.md` trước khi sửa route/page.
- Chỉ bật với `VNPAY_DEMO=1` và MySQL localhost `_test`.
- Không đưa secret, PII, URL callback đã ký hoặc dữ liệu thẻ vào QR/log/Git.
- IPN là writer duy nhất của `PAID`; thất bại không tự hoàn tồn.

## Review Focus

- Token bị sửa, hết hạn hoặc dùng cho txnRef khác phải bị từ chối.
- CUSTOMER không được tạo QR cho giao dịch của người khác.
- Replay sau PAID không được tạo tác động thứ hai.
- Không có IPv4 LAN phải suy giảm an toàn, không sinh URL localhost để điện thoại quét.
- Điện thoại không có phiên đăng nhập chỉ được thao tác giao dịch trong token.

---

### Task 1: LAN origin và token QR

**Files:**
- Modify: `lib/vnpay-demo.ts`
- Modify: `scripts/run-test-app.mjs`
- Test: `project-support/tests/vnpay-demo.test.mjs`

**Interfaces:**
- Produces: `createDemoScanToken`, `verifyDemoScanToken`, `getDemoPublicOrigin`.

- [ ] Viết test fail cho origin LAN hợp lệ, token hết hạn/sai chữ ký/sai mục đích.
- [ ] Chạy test và xác nhận fail vì interface chưa tồn tại.
- [ ] Cài đặt tối thiểu bằng HMAC SHA-256 và thời hạn không quá 15 phút; launcher chọn IPv4 LAN và bind `0.0.0.0`.
- [ ] Chạy test pass.
- [ ] Commit.

### Task 2: API QR và xác nhận từ điện thoại

**Files:**
- Create: `app/api/payments/vnpay/demo/qr/route.ts`
- Create: `app/api/payments/vnpay/demo/scan/route.ts`
- Modify: `app/api/payments/vnpay/demo/route.ts`
- Test: `project-support/tests/vnpay-demo-api.test.mjs`

**Interfaces:**
- Consumes: token helpers từ Task 1.
- Produces: JSON QR data URL cho chủ giao dịch; POST scan dùng token bearer.

- [ ] Viết test fail cho phân quyền chủ giao dịch, token lỗi/hết hạn, success/failure và replay.
- [ ] Chạy test và xác nhận fail vì route chưa tồn tại.
- [ ] Thêm `qrcode`; tách hàm hoàn tất demo dùng chung, QR không chứa PII.
- [ ] Chạy test pass.
- [ ] Commit.

### Task 3: Giao diện QR trên máy tính và điện thoại

**Files:**
- Modify: `components/VnpayDemo.tsx`
- Create: `components/VnpayDemoScan.tsx`
- Create: `app/payment/vnpay/demo/scan/page.tsx`
- Modify: `project-support/e2e/vnpay-demo.spec.ts`
- Modify: `README.md`

**Interfaces:**
- Consumes: API QR/scan từ Task 2 và status API hiện có.
- Produces: luồng quét QR hoàn chỉnh và hướng dẫn chạy.

- [ ] Viết Playwright test fail: QR hiển thị, trang điện thoại xác nhận, máy tính tự thấy PAID; failure giữ PENDING.
- [ ] Chạy test và xác nhận fail vì UI chưa có.
- [ ] Cài đặt UI có nhãn giả lập, hướng dẫn cùng Wi-Fi, polling và fallback nút trên máy tính.
- [ ] Chạy Playwright, toàn bộ Node/MySQL, typecheck và build.
- [ ] Cập nhật README và commit.
