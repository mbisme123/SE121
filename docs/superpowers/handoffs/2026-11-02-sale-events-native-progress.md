# Bàn giao tiến độ module Event giảm giá — 02/11/2026

## Mục tiêu và nguồn chuẩn

- Triển khai đầy đủ module Event/giảm giá theo `project-support/docs/SRS.md` 1.6.
- Thiết kế đã được người dùng duyệt: `docs/superpowers/specs/2026-11-02-sale-events-design.md`.
- Người dùng chọn cách triển khai **Native** theo kế hoạch: `docs/superpowers/plans/2026-11-02-sale-events.md`.
- Nhánh hiện tại: `w4t10`.
- Ledger thực thi bị Git bỏ qua: `.superpowers/sdd/2026-11-02-sale-events/progress.md`.

## Đã hoàn thành và đã commit

1. `431bb63 docs: design sale events module`
   - Thiết kế schema, API, pricing, checkout, UI, timer/focus và verification.
2. `5f7b834 docs: plan sale events implementation`
   - Kế hoạch 7 task theo lát dọc.
3. `01c3c62 feat: add sale event domain and persistence`
   - Migration `003_sale_events` up/down có guard.
   - Domain validation/status/BigInt pricing.
   - Repository/service, khóa inventory theo thứ tự, overlap transaction và concurrency.
   - Encoder ảnh có bounding box cấu hình.
4. `c8c05a7 feat: add sale event admin API`
   - ADMIN CRUD/list/banner API, auth/role/same-origin, multipart 6 MiB, metadata 32.000 byte.
   - `EVENT_OVERLAP`, 422 ảnh sai, 404 và 500 an toàn.
5. `e63aa33 feat: apply sale event pricing to catalog`
   - Snapshot inventory + Event cùng transaction/`now`.
   - `Product.price/original/saleEvent`, `data.events/serverTime/nextChangeAt`.
   - Banner công khai chỉ khi Event có sản phẩm published thực sự giảm.

Sau Task 3, ledger ghi 128 test qua, 0 lỗi.

## Task 4 đang dở — chưa commit

Các tệp đang sửa cho checkout:

- `lib/orders.ts`
- `lib/order-repository.ts`
- `lib/order-api.ts`
- `project-support/tests/orders.test.mjs`
- `project-support/tests/cart-recovery.test.mjs`

Đã triển khai:

- `OrderLine.expectedUnitPrice?: number`, validation 1–1.000.000.000.
- Caller cũ không có field vẫn giữ canonical payload cũ.
- `PriceChangedError` → HTTP 409 `PRICE_CHANGED`.
- Replay idempotency vẫn được nhận diện trước khi đọc giá hiện tại.
- Đơn mới khóa inventory, đọc Event hiệu lực trong cùng transaction và một `Date.now()`.
- `order_items.unit_price`, subtotal, shipping và total dùng giá sau giảm.
- Tests cho giá sai rollback, caller cũ, phí ship sau giảm, replay sau Event tắt, hash khác expected price, snapshot history/report/PDF và pending payload.
- Test lỗi ghi cũng chạy với giá Event và rollback rồi retry thành công.

Bằng chứng mới nhất trước khi bị ngắt:

- Nhóm order/cart: 24 test qua, 0 lỗi.
- Toàn suite: **134 test qua, 0 lỗi**, thời gian khoảng 36 giây.
- `npm run typecheck`: exit 0.
- `git diff --check`: không có whitespace error (chỉ cảnh báo LF→CRLF).

Lệnh commit Task 4 đã được yêu cầu quyền nhưng bị người dùng ngắt; hiện **không có file staged** và chưa có commit Task 4.

## Trạng thái worktree cần bảo toàn

Các thay đổi không thuộc Task 4, có từ trước và không được đưa vào commit tính năng:

- `next-env.d.ts`
- `project-support/docs/REQUIREMENTS-TRACEABILITY.md`
- `project-support/docs/SRS.md`
- các tài liệu/handoff cũ chưa track trong `docs/superpowers/...`

## Cách tiếp tục chính xác

1. Kiểm tra `git status --short`; chỉ stage 5 tệp Task 4 nêu trên.
2. Commit:

   `git commit -m "feat: verify sale prices at checkout"`

3. Chạy `task-done` cho Task 4 với base `e63aa33355f448b72047b96d79c23eeb800763ea` và `npm test` để ledger ghi hoàn tất.
4. Tiếp tục Task 5–7 trong plan:
   - Task 5: `/admin/events` và `SaleEventManager`.
   - Task 6: storefront banner/filter/timer/focus và client `PRICE_CHANGED` refresh.
   - Task 7: reset DB, test/typecheck/build/E2E, traceability, verification evidence và whole-branch review.

## Rulings đã ghi trong ledger

- Dùng direct Node command cho focused `--test-name-pattern`; `npm test` vẫn là cổng full suite.
- `starts_at`/`ends_at` là signed BIGINT để hỗ trợ năm 0001.
- Cập nhật whole-schema/down-chain tests cho migration 003.
- Chuẩn hóa lỗi decoder ảnh thành 422.
- Bổ sung `bannerUrl` vào ADMIN DTO theo SRS.
- Catalog inventory và Event phải đọc cùng connection.
- `cart-recovery.ts` không cần sửa production vì nó lưu canonical `OrderInput` nguyên vẹn; parser mới đã được test round-trip.

## ai-memory

Plugin ai-memory được gọi theo yêu cầu nhưng binary `ai-memory` không được cài hoặc không có trên `PATH`, nên không thể tạo handoff trên server. Bản bàn giao cục bộ này là fallback để không mất tiến độ.
