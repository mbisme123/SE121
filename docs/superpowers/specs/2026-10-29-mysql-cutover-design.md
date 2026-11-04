# Thiết kế chuyển FORME từ SQLite sang MySQL

## Mục tiêu

Chuyển toàn bộ lưu trữ runtime và kiểm thử của FORME sang MySQL 8, tạo database mới và seed lại dữ liệu mẫu. Giữ nguyên hành vi HTTP, phân quyền, idempotency, chống oversell, chống ghi đè tồn, vòng đời COD, lịch sử và báo cáo. Các file SQLite hiện có được giữ làm bản sao lưu nhưng không được nhập hoặc đọc bởi ứng dụng sau cutover.

## Không thuộc phạm vi

- Không nhập tài khoản, phiên, kho hoặc 92 đơn từ `data/forme.db`.
- Không duy trì hai backend SQLite/MySQL song song.
- Không thêm ORM hoặc lớp truy vấn tổng quát.
- Không triển khai module Event trong cùng thay đổi; Event tiếp tục sau khi nền MySQL được kiểm chứng.
- Không provision staging/production hoặc triển khai ra máy chủ; phạm vi hiện tại là local và database test của đồ án.

## Cách tiếp cận

Đã cân nhắc ba cách:

1. **Cutover trực tiếp sang MySQL mới và seed lại — chọn.** Ít code nhất vì không cần importer hoặc dual-write; phù hợp quyết định của người dùng.
2. Adapter hỗ trợ cả SQLite và MySQL. Giảm rủi ro chuyển đổi nhưng gần gấp đôi repository/test và không cần thiết khi không giữ dữ liệu cũ.
3. ORM và migration framework. Có ích cho hệ thống lớn hơn nhưng làm tăng dependency và thay đổi mô hình code ngoài yêu cầu.

## Kiến trúc

- Local/test dùng MySQL 8 qua Docker Compose vì máy chưa có dịch vụ MySQL nhưng đã có Docker.
- Ứng dụng dùng `mysql2/promise` và pool dùng chung. Cấu hình qua `DATABASE_URL`; test dùng `TEST_DATABASE_URL`. Không commit mật khẩu thật; cung cấp `.env.example` và giá trị local chỉ dành cho development.
- Schema nằm trong các migration SQL đánh số thứ tự và chạy bằng script nhỏ. Migration đầu tạo toàn bộ schema hiện hành. Down migration chỉ dùng với database development/test được chỉ định rõ, không tự động xóa database.
- Repository chuyển sang async; service, HTTP adapter, Server Component và script gọi repository được cập nhật với `await`. Hợp đồng JSON/HTTP không đổi.
- Tất cả timestamp và tiền dùng `BIGINT`; driver trả số lớn dạng string và code chuyển có kiểm soát để tránh mất chính xác. Chuỗi dùng `utf8mb4`; email có unique collation không phân biệt hoa thường.
- Các thứ tự từng dựa vào SQLite `rowid` được thay bằng cột/thứ tự rõ ràng để catalog, màu và dòng đơn ổn định.

## Giao dịch và tính đúng

- Checkout dùng transaction MySQL cùng `SELECT ... FOR UPDATE` và cập nhật tồn có điều kiện; replay idempotency được kiểm tra trước thay đổi giá/tồn.
- Cập nhật kho khóa đúng sản phẩm và kiểm tra `version` trong cùng transaction.
- Hủy đơn khóa đơn và các biến thể cần hoàn; retry không hoàn tồn lần hai.
- Login throttling và tạo tài khoản/phiên giữ transaction hiện có.
- SQLite `ON CONFLICT`, `INSERT OR IGNORE`, `BEGIN IMMEDIATE`, `PRAGMA`, `STRICT`, `rowid` và `.changes` được thay bằng cú pháp/metadata MySQL tương ứng.

## Schema và seed

Migration đầu tạo: `users`, `sessions`, `admin_profiles`, `login_attempts`, `inventory`, `inventory_colors`, `inventory_color_sizes`, `orders`, `order_items`, `order_lifecycle` và các index/foreign key hiện hành. Seed tạo lại tài khoản test, catalog, tồn, đơn lịch sử và dữ liệu báo cáo bằng các script đã có sau khi chuyển sang async MySQL.

Seed mẫu chỉ được chạy trên database development/test và phải từ chối database không mang tên dành cho local/test. Không có tài khoản hoặc mật khẩu test nào được tự động tạo trong production. Migration chỉ tạo bảng/index trong database mà `DATABASE_URL` trỏ tới; không tự tạo MySQL server, user hoặc cấp quyền.

Ảnh vẫn lưu BLOB trong MySQL để giữ hợp đồng hiện tại. Không đổi sang filesystem/object storage trong phạm vi này.

## Kiểm thử và cutover

1. Khởi động MySQL local và chạy migration lên database trống.
2. Chuyển từng repository/caller sang async, chạy test tập trung sau mỗi lát.
3. Chuyển script seed/reset test; seed database test mới.
4. Chạy toàn bộ Node tests, typecheck, production build và Playwright trên MySQL test.
5. Kiểm tra không còn import `node:sqlite`, SQL SQLite hoặc `AUTH_DB_PATH` trong runtime/test/script hiện hành.
6. Cập nhật README, tài liệu database thử và SRS môi trường. Giữ các file `.db` ngoài Git làm backup; không xóa tự động.

Trong phạm vi local hiện tại, rollback là dừng ứng dụng MySQL và quay lại mã/cấu hình SQLite còn nguyên trước cutover. Không đồng bộ ngược dữ liệu MySQL mới vào SQLite. Nếu sau này triển khai production, cần một kế hoạch backup/cutover riêng trước khi nhận ghi thật.

## Rủi ro và xử lý

- **Async lan rộng:** chuyển theo repository và giữ test xanh sau từng lát.
- **Khác biệt transaction:** thêm test cạnh tranh checkout, stale inventory, idempotency và hoàn tồn trên MySQL thật.
- **Mất chính xác BIGINT:** không để driver tự ép số lớn sang JavaScript `number` trước kiểm tra.
- **Database local chưa có:** Docker Compose là đường chuẩn; người dùng có thể thay `DATABASE_URL` bằng MySQL bên ngoài.
- **Dữ liệu cũ không xuất hiện:** đây là quyết định đã xác nhận; SQLite cũ được giữ để phục hồi thủ công nếu đổi quyết định.

## Tiêu chí hoàn tất

- Database MySQL mới có thể migrate, seed và reset bằng lệnh tài liệu hóa.
- Ứng dụng không dùng SQLite ở runtime, test hoặc script hiện hành.
- API và UI hiện tại hoạt động trên MySQL với test hồi quy cho các giao dịch quan trọng.
- Node tests, typecheck, build và Playwright đạt trên database test MySQL riêng.
- Không xóa hoặc sửa các file SQLite cũ.
