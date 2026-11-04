# Tiến độ phiên 30/10/2026

## Mục tiêu đang thực hiện

- Tiếp tục kế hoạch chuyển toàn bộ runtime/test từ SQLite sang MySQL 8 trước khi làm module Event theo SRS 1.5.
- Nhánh hiện tại: `w4t10`.
- Baseline cutover: `00a45c2`.
- Kế hoạch: `docs/superpowers/plans/2026-10-29-mysql-cutover.md`.
- Ledger chi tiết: `.superpowers/sdd/2026-10-29-mysql-cutover/progress.md`.

## Đã hoàn thành trong phiên

### Task 3 — Auth async MySQL

- Scoped re-review cho fix `7afb3e0..586c7cf` đã chạy lại và sạch.
- Xác nhận `create-admin` đóng pool đúng; session hết hạn và generic login storage error được test thật.
- Task 3 hoàn tất tại head `586c7cf`.

### Task 4 — Inventory/catalog/images async MySQL

- Commit chính: `9465412`.
- Fix/re-review: `91a1173`.
- Thêm migration `002_inventory_order` restart-safe, explicit inventory sequence và color position.
- Repository/service/API/store/seed chuyển sang async MySQL; transaction child writes dùng cùng connection.
- BIGINT DTO conversion có safe-integer guard.
- Focused suite cuối: 23/23; seed lần một thêm 30, lần hai thêm 0; migration interruption/backfill được test.
- Review sạch.
- Minor còn để final review: inventory list có N+1 color/size queries, tối đa khoảng 42 query cho trang 20 item.

### Task 5 — Checkout, COD lifecycle và order history

- Commit chính: `b3f7233`.
- Fix/re-review: `ad66b39`.
- Checkout/lifecycle/history chuyển sang async MySQL với row locks, deterministic lock order, idempotency replay/conflict và exact rollback.
- Cancel concurrent/retry hoàn kho đúng một lần; per-size/color/product và cumulative cap được test.
- Comparator order/hash dùng locale `vi` cố định và binary tie-break, không phụ thuộc locale host.
- Focused concurrency suite cuối 32/32 qua ba lượt; full suite trước Task 6 là 85/89 với bốn lỗi legacy thuộc Task 6.
- Review sạch.

## Task 6 đang làm dở

- Brief: `.superpowers/sdd/2026-10-29-mysql-cutover/task-6-brief.md`.
- Base: `ad66b39`.
- Agent `/root/mysql_task6` bị interrupt khi user yêu cầu lưu phiên; chưa có report và chưa commit.
- RED đã ghi nhận:
  - converted inventory-stock và order-history checks: 10 test pass;
  - sales-report/stock-alert fail vì còn import `getDatabase`;
  - seed-orders fail ở legacy SQLite preservation assertion.
- Agent đã bắt đầu parameterized async readers, checked BigInt outputs và transactional seed.
- Working tree hiện có sửa dở, phải giữ nguyên:
  - `lib/backend-contracts.ts`
  - `lib/sales-report-api.ts`
  - `lib/sales-report-repository.ts`
  - `lib/sales-reports.ts`
  - `lib/stock-alert-api.ts`
  - `lib/stock-alerts.ts`
  - `scripts/seed-orders.mjs`
- Chưa thấy thay đổi test được stage/commit; cần kiểm tra ignored test files khi resume.

## Bước tiếp theo chính xác

1. Resume Task 6 từ working tree hiện tại; không reset/revert các file sửa dở.
2. Hoàn thiện test-first conversion cho sales reports, stock alerts, seed-orders và inventory-stock legacy test.
3. Chạy focused GREEN, seed hai lần, exact BigInt/PDF checks, full serial suite và typecheck.
4. Viết `task-6-report.md`, commit Task 6, tạo review package và review/fix loop.
5. Thực hiện Task 7: scan/xóa active SQLite assumptions, cập nhật docs/ignore và full build/test/E2E phù hợp.
6. Chạy final whole-branch review; sau đó mới tiếp tục Event SRS 1.5.

## An toàn và trạng thái ngoài phạm vi

- Không đọc/in/commit `.env.local`; verification chỉ dùng `TEST_DATABASE_URL` qua Node env loader.
- Không mutate MySQL dev, không push/deploy/PR, không sửa/xóa file `.db` cũ.
- AI Memory plugin 3.3.0 có skills nhưng binary `ai-memory` vẫn không có trong `PATH`; vì vậy phiên chưa thể ghi lên máy chủ AI Memory. File này là bản bàn giao dự phòng trong workspace.
