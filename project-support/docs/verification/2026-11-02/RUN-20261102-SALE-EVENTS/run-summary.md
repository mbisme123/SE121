# RUN-20261102-SALE-EVENTS

Ngày hoàn tất: 04/11/2026 (Asia/Saigon). Phạm vi: module Event giảm giá theo SRS 1.6, Tasks 1–7 trong plan ngày 02/11/2026.

## Môi trường

- Node.js 24.15.0; Next.js 16.4.3; MySQL database kiểm thử `forme_test`.
- Không ghi URL, mật khẩu database, session token hoặc BLOB vào bằng chứng.
- Tasks 1–6 tại commit `e4cd98e2a722b19b0b2d4b75f2ee21f0465fc4e8` trước fix review Task 7.

## Cổng hoàn tất

| Cổng | Kết quả thực chạy |
| --- | --- |
| `npm run db:test:reset` | Pass; migration 001→003; 4 tài khoản, 7 sản phẩm, 24 đơn |
| `npm test` | 140/140 Pass; 0 fail/skip/cancel/todo; 35.834 giây |
| `npm run typecheck` | Exit 0 |
| `npm run build` | Exit 0; 31 routes, gồm `/admin/events`, ADMIN Event APIs và public banner API |
| `npm run test:e2e` | Exit 0; Chromium/Firefox/WebKit chạy tuần tự; 59 Pass, 28 Skip có chủ đích ở API/Event specs ngoài Chromium, 0 Fail |
| `git diff --check 497be88` | Exit 0; không whitespace error |
| Dependency diff | `package.json` và `package-lock.json` không đổi so với `497be88` |

Playwright cần `npm run test:app` chạy production build trên cổng 3100 trước `npm run test:e2e`; config không tự mở web server.

## Review và RED → GREEN

- Reviewer độc lập không tìm thấy Critical, nhưng yêu cầu bổ sung bằng chứng browser cho URL state, timer/focus, stale price và `PRICE_CHANGED`. Storefront E2E mới quan sát RED trên CTA cũ, rồi Pass 3/3 sau khi kiểm tra UI Back/Forward, link ở home/cart/account/mobile, refresh lỗi khóa checkout, retry nhận giá mới, expected price mới và idempotency key mới.
- PDF snapshot test trước chỉ nhận diện `%PDF`. Test mới quan sát RED vì chưa có renderer-row contract, rồi Pass khi renderer dùng cùng rows được assert: doanh thu 150.000đ, giá vốn 90.000đ, lợi nhuận 60.000đ sau khi xóa Event.
- Full E2E lần đầu phát hiện bốn lỗi WebKit auth và một Firefox flake. Chẩn đoán xác nhận WebKit không gửi cookie `Secure` từ page trên HTTP localhost, còn Firefox Pass khi chạy độc lập. Fix chỉ cho phép cookie không-Secure khi request là HTTP localhost và `DATABASE_URL` trùng `TEST_DATABASE_URL` có hậu tố `_test`; HTTPS và mọi database khác vẫn Secure. Playwright chạy một worker vì dùng chung database/tài khoản. Focused cookie test RED→GREEN và full three-browser gate Pass.
- CTA banner được sửa đúng SRS thành “Xem sản phẩm giảm giá”.

## Invariants kiểm tra

- Read-only SQL self-join trả `enabledEventProductOverlaps = 0`.
- Tests Pass cho transaction overlap/concurrency, same-origin trước parse/ghi, rollback, generic no-store errors, không lộ SQL/stack/BLOB, replay trước current-price check, snapshot history/report/PDF và caller cũ.
- Xóa/sửa Event không đổi `order_items.unit_price`; sales report và PDF renderer đọc snapshot đơn.
- Không thêm dependency.

## Giới hạn

- API/Event E2E dùng fixture database và một ADMIN dùng chung nên được chủ đích chạy Chromium; Firefox/WebKit vẫn chạy các regression browser còn lại. Đây là giới hạn coverage, không phải test failure.
- Không push, deploy hoặc chạm database production.
