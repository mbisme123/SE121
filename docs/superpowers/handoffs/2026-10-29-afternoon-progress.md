# Tiến độ chiều 29/10/2026

## Mục tiêu và quyết định

- Đang chuyển toàn bộ database hoạt động của dự án từ SQLite sang MySQL 8 trước khi tiếp tục module Event theo đặc tả 1.5.
- Chọn database MySQL mới và seed lại; không nhập dữ liệu từ SQLite, không dùng dual adapter, không thêm ORM.
- MySQL Workbench dùng được với cùng MySQL Server 8. User đã tạo tài khoản dự án, điền `.env.local`, chạy migration thành công và xác nhận kết nối hoạt động.
- Không đọc, in hoặc commit thông tin bí mật trong `.env.local`. Các file `.db` cũ được giữ nguyên.

## Tài liệu điều phối

- Thiết kế: `docs/superpowers/specs/2026-10-29-mysql-cutover-design.md`.
- Kế hoạch: `docs/superpowers/plans/2026-10-29-mysql-cutover.md`.
- Ledger chi tiết: `.superpowers/sdd/2026-10-29-mysql-cutover/progress.md`.
- Nhánh hiện tại: `w4t10`; baseline trước cutover: `00a45c2`.

## Phần đã hoàn thành

### Task 1 — Kết nối MySQL và schema ban đầu

- Commits: `d197a7e`, `b47a870`, `fe4c607`.
- Thêm `mysql2/promise`, pool/transaction/migration API, schema MySQL ban đầu, Compose và cấu hình mẫu.
- Tách database dev/test; guard migration/reset; mặc định collation binary cho identifier và case-insensitive riêng cho email.
- Focused migration test chạy xanh trên MySQL thật; review và scoped re-review sạch.
- Minor để final review: test index mới kiểm tên index, chưa kiểm cột và thứ tự cột.

### Task 2 — Vòng đời database test và seed an toàn

- Commits: `99899d3`, `57f28f4`.
- Thay SQLite backup/file-copy bằng MySQL setup/reset/seed.
- Bắt buộc `TEST_DATABASE_URL`; không fallback; từ chối database ngoài `_test`/`_dev`; từ chối trùng tên database dev kể cả URL khác cách ghi port.
- Reset/seed có transaction và test rollback bằng FK `RESTRICT`.
- Reset lặp hai lần thành công; focused test 4/4; review và scoped re-review sạch.

### Task 3 — Auth async MySQL

- Commits: `7afb3e0`, fix `586c7cf`.
- Auth repository/service/API/server và direct permission callers đã chuyển sang async MySQL.
- Giữ nguyên cookie, public DTO, generic errors, role/permission, constant-time unknown-user password work, throttling và session rotation.
- `create-admin` dùng MySQL và fix mới đóng pool trong `finally`.
- Đã thêm test session hết hạn và login storage error không lộ chi tiết; focused auth 14/14, auth backend 2/2.
- Review đầu yêu cầu hai fix trên; fix đã làm xong nhưng scoped re-review `7afb3e0..586c7cf` bị dừng khi user yêu cầu lưu tiến độ. Chưa được phép đánh dấu Task 3 hoàn thành cho tới khi re-review lại.

## Việc tiếp theo

1. Rerun scoped re-review cho Task 3 fix `7afb3e0..586c7cf`.
2. Nếu sạch, thực hiện Task 4: inventory/catalog/images async MySQL.
3. Task 5: orders/COD với transaction và row locking MySQL.
4. Task 6: history/reports/alerts/seeds, xử lý BIGINT đúng.
5. Task 7: loại bỏ active SQLite references, cập nhật tài liệu và chạy full verification.
6. Sau khi MySQL cutover hoàn tất mới tiếp tục module Event theo SRS 1.5.

## Rủi ro và giới hạn hiện tại

- Full suite/typecheck chưa thể xanh hoàn toàn vì inventory, orders, history và reports vẫn còn SQLite, thuộc Tasks 4–6.
- Không push, deploy hoặc tạo PR.
- AI Memory plugin có skill nhưng binary `ai-memory` không có trên `PATH`, nên phiên này chưa ghi được lên máy chủ AI Memory; file này là bản bàn giao dự phòng trong workspace.
