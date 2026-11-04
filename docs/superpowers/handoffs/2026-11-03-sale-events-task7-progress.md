# Bàn giao phiên Event giảm giá — 03/11/2026

## Mục tiêu và nguồn chuẩn

- Yêu cầu phiên: review 6 task đầu của `docs/superpowers/plans/2026-11-02-sale-events.md`; nếu đạt thì hoàn tất Task 7.
- Nguồn nghiệp vụ: `project-support/docs/SRS.md` 1.6 và `docs/superpowers/specs/2026-11-02-sale-events-design.md`.
- Nhánh hiện tại: `w4t10`.
- HEAD Tasks 1–6: `e4cd98e2a722b19b0b2d4b75f2ee21f0465fc4e8` (`feat: add sale events to storefront`).

## Review Tasks 1–6

Reviewer độc lập không thấy Critical trong implementation. Ba finding Important đều là khoảng trống verification và đã được sửa:

1. Storefront E2E nay chứng minh `PRICE_CHANGED` giữ form, refresh lỗi khóa checkout, retry nhận giá mới, gửi `expectedUnitPrice` mới và idempotency key mới.
2. Storefront E2E nay assert UI sau Back/Forward, link Giảm giá ở home/cart/account/mobile, timer/focus, stale-price removal và retry.
3. PDF snapshot test nay assert rows renderer thực nhận doanh thu 150.000đ, giá vốn 90.000đ và lợi nhuận 60.000đ sau khi Event bị xóa.

Minor review đã sửa: CTA banner đổi từ “Xem ưu đãi” thành “Xem sản phẩm giảm giá”.

## Lỗi regression/harness đã tìm và sửa

- Full E2E ban đầu lỗi WebKit auth. Root cause được đo trực tiếp: cookie `Secure` được lưu nhưng WebKit page không gửi qua HTTP localhost (`apiUser=true`, `pageUser=false`).
- `lib/auth-api.ts` chỉ bỏ Secure khi request là HTTP localhost **và** `DATABASE_URL` trùng `TEST_DATABASE_URL` có hậu tố `_test`; HTTPS và mọi database khác vẫn Secure. Có test RED→GREEN.
- Firefox cart từng flaky khi 8 workers cùng dùng fixture/account. `project-support/playwright.config.ts` chuyển về một worker, phù hợp tài liệu test hiện có.
- `npm run test:e2e` không tự mở web server; phải chạy production build rồi `npm run test:app` trên cổng 3100 trước.

## Bằng chứng cuối

- `npm run db:test:reset`: Pass; migration 001→003; 4 accounts, 7 products, 24 orders.
- `npm test`: **140/140 Pass**, 0 fail/skip/cancel/todo; lần cuối 34.554 giây.
- `npm run typecheck`: exit 0.
- `npm run build`: exit 0; 29 routes gồm `/admin/events` và Event APIs.
- `npm run test:e2e`: exit 0; Chromium/Firefox/WebKit tuần tự; **59 Pass, 28 Skip có chủ đích, 0 Fail**.
- Focused storefront Event: 3/3 Pass Chromium.
- SQL invariant: `enabledEventProductOverlaps = 0`.
- `package.json`/`package-lock.json`: không đổi so với `497be88`.
- `git diff --check 497be88`: exit 0.
- Bằng chứng: `project-support/docs/verification/2026-11-02/RUN-20261102-SALE-EVENTS/`.

## Trạng thái Git lúc dừng

11 file Task 7/fix review đã được staged, gồm hai file verification bị ignore nhưng đã `git add -f` đúng theo plan. **Chưa commit** vì người dùng dừng phiên ngay trước bước kiểm tra staged/commit.

Staged:

- `app/page.tsx`
- `docs/superpowers/specs/2026-11-02-sale-events-design.md` (chỉ bỏ trailing whitespace)
- `lib/auth-api.ts`
- `lib/sales-report-pdf.ts`
- `project-support/docs/REQUIREMENTS-TRACEABILITY.md`
- `project-support/docs/verification/2026-11-02/RUN-20261102-SALE-EVENTS/run-summary.md`
- `project-support/docs/verification/2026-11-02/RUN-20261102-SALE-EVENTS/source-manifest.md`
- `project-support/e2e/sale-events-storefront.spec.ts`
- `project-support/playwright.config.ts`
- `project-support/tests/auth-api.test.mjs`
- `project-support/tests/orders.test.mjs`

Không stage và phải bảo toàn:

- `project-support/docs/SRS.md` (thay đổi có sẵn từ trước).
- `docs/superpowers/handoffs/` và các plan/spec MySQL cũ chưa track.
- File bàn giao này cũng đang untracked; quyết định riêng có commit nó hay chỉ giữ local.

## Bước tiếp theo chính xác

1. Chạy `git diff --staged --check`, xem `git diff --staged --stat` và secret-name scan; không stage `SRS.md` hay tài liệu MySQL/handoff ngoài phạm vi.
2. Commit staged Task 7 với message: `test: verify sale events module`.
3. Ghi ledger `.superpowers/sdd/2026-11-02-sale-events/progress.md` rằng Task 7 complete, kèm 140/140 Node, build/typecheck và Playwright 59 pass/28 intentional skip/0 fail.
4. Xác nhận `git status --short` chỉ còn thay đổi có sẵn ngoài phạm vi và bản handoff local.
5. Giữ nhánh `w4t10` nguyên trạng trừ khi người dùng chọn merge/push/PR.

## ai-memory

Kỹ năng handoff đã được gọi theo yêu cầu nhưng phiên này không expose các tool `memory_handoff_begin/list`; vì vậy bản bàn giao local này là nguồn tiếp tục chính xác cho phiên sau.
