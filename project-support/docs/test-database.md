# Database thử MySQL

Database thử lấy từ `TEST_DATABASE_URL` và phải tách khỏi `DATABASE_URL`. Tên database phải kết thúc bằng `_test` hoặc `_dev`; cấu hình chuẩn dùng `forme_dev` cho phát triển và `forme_test` cho kiểm thử. Không nhập dữ liệu từ các file SQLite cũ; các file `.db` chỉ là bản sao lịch sử và không được runtime đọc.

## Chuẩn bị MySQL

Yêu cầu Node.js 24+, MySQL 8.0.16+ và dependencies đã cài. Sao chép `.env.example` thành `.env.local`, thay thông tin đăng nhập cục bộ nhưng không commit file này.

Docker:

```sh
docker compose up -d mysql
npm run db:test:setup
```

MySQL Server 8/Workbench: tạo `forme_dev` và `forme_test`, cấp quyền cho tài khoản dự án, đặt `DATABASE_URL`/`TEST_DATABASE_URL` trong `.env.local`, sau đó chạy `npm run db:test:setup`. Lệnh setup chạy các migration `database/migrations/*.up.sql` và tạo fixture kiểm thử trong một transaction.

## Build và chạy ứng dụng test

```sh
npm run db:test:reset
npm run build
npm run test:app
```

Mở `http://localhost:3100`. Ứng dụng test luôn chuyển `TEST_DATABASE_URL` thành `DATABASE_URL` của tiến trình Next.js test. Dùng hồ sơ trình duyệt riêng hoặc cửa sổ ẩn danh để tránh cookie đăng nhập trùng với cửa hàng ở `localhost:3000`; giữ hostname `localhost` để kiểm tra same-origin nhất quán.

`db:test:setup` và `db:test:reset` đều yêu cầu `TEST_DATABASE_URL` rõ ràng, từ chối fallback sang database phát triển, và từ chối khi hai URL trỏ tới cùng database. Reset xóa/seed fixture trong một transaction; nếu seed lỗi, transaction rollback giữ trạng thái trước đó. Không chạy reset khi ứng dụng test hoặc một suite khác đang dùng chung database.

Để diễn tập backup/restore, chạy `npm run db:test:backup -- --output .tmp/backups/forme-test.json`, dừng ứng dụng test, rồi chạy `npm run db:test:restore -- --input .tmp/backups/forme-test.json`. Restore từ chối database không có hậu tố `_test`/`_dev`; chi tiết vận hành nằm trong [production-readiness.md](production-readiness.md).

## Tài khoản

Tất cả dùng mật khẩu **12345678**, lưu dưới dạng băm scrypt và chỉ dành cho kiểm thử cục bộ.

| Email | Quyền | Lịch sử đơn |
| --- | --- | --- |
| test.admin@gmail.com | ADMIN | Xem toàn bộ 24 đơn |
| test.customer1@gmail.com | CUSTOMER | 21 đơn, trang thứ hai có 1 đơn |
| test.customer2@gmail.com | CUSTOMER | 3 đơn, kiểm tra phân quyền với khách 1 |
| test.empty@gmail.com | CUSTOMER | Chưa có đơn |

Không có phiên đăng nhập hay lần đăng nhập sai trong bộ mẫu ban đầu.

## Dữ liệu để đối chiếu

- 7 sản phẩm (`test-product-01` đến `test-product-07`), 10 màu có ảnh, mỗi màu có S/M/L/XL và ngưỡng cảnh báo riêng.
- `test-product-01-color-1`, size S có tồn 10. Sản phẩm 03 hết hàng; các sản phẩm khác có biến thể hết hàng, dưới ngưỡng và bằng ngưỡng.
- 24 đơn COD chờ thu tiền, ngày cố định từ 31/12/2025 đến 15/10/2026 theo UTC+7.
- Ngày **14/10/2026**: 2 đơn, 3 sản phẩm bán, doanh thu hàng hóa **550.000đ**, phí giao hàng **60.000đ**, tổng giá trị đơn **610.000đ**, giá vốn quy ước **330.000đ**, lợi nhuận ước tính **220.000đ**.
- Kho là trạng thái fixture độc lập; đơn mới tạo qua ứng dụng vẫn trừ tồn trong transaction MySQL bình thường.

## Chạy kiểm thử

Các test tích hợp dùng chung `forme_test`, vì vậy chạy tuần tự và reset trước một lượt kiểm chứng đầy đủ:

```sh
npm run db:test:reset
node --env-file-if-exists=.env.local --experimental-strip-types --test --test-concurrency=1 project-support/tests/*.test.mjs
npm run typecheck
npm run build
```

Playwright cần ứng dụng production test đang chạy ở cổng 3100:

```sh
npm run test:app
npm run test:e2e -- --project=chromium --workers=1
```

Mỗi worker song song cần một database `_test` riêng. Không in hoặc sao chép URL chứa mật khẩu vào log kiểm chứng.
