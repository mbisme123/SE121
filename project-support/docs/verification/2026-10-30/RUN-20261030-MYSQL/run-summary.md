# RUN-20261030-MYSQL

Ngày chạy: 30/10/2026 (Asia/Saigon).

## Môi trường

- Node.js 24.15.0; npm 11.12.1.
- Next.js 16.4.0, Webpack build.
- MySQL 8.0.46; database kiểm thử `forme_test` từ `TEST_DATABASE_URL`.
- Không ghi URL hoặc mật khẩu database vào bằng chứng.

## Kết quả

| Cổng | Lệnh/phạm vi | Kết quả |
| --- | --- | --- |
| Fixture | `npm run db:test:reset` | Pass; 4 tài khoản, 7 sản phẩm, 24 đơn |
| Node | `npm test` (toàn bộ `project-support/tests/*.test.mjs`, tự nạp `.env.local`, tuần tự) | 106/106 Pass; 0 fail/skip/cancel/todo |
| TypeScript | `npm run typecheck` | Exit 0 |
| Migration | MySQL database + inventory migration tests | 4/4 Pass |
| Build | `npm run build` | Exit 0; 22 route được sinh |
| Browser/API | Playwright Chromium, một worker | 22/22 Pass |
| SQLite scan | runtime, script, app, component, test và tài liệu hiện hành | Không còn import/cú pháp SQLite đang hoạt động |

## RED → GREEN quan trọng

- Build ban đầu lỗi vì Webpack cố resolve URL thư mục `database/migrations/` như module. `runMigrations` chuyển sang đường dẫn filesystem từ `process.cwd()`; migration tests 4/4 và build đạt.
- E2E ban đầu dùng cổng 3102, locator role xung đột với route announcer của Next 16, và chạy sau suite dữ liệu mà không reset fixture. Harness chuyển về cổng 3100, locator cụ thể, chờ redirect đăng nhập, và reset `forme_test` ngay trước Playwright; 22/22 đạt.
- Lệnh `npm test` ban đầu không nạp `.env.local` và cho các test phá dữ liệu chạy song song. Script chuẩn nay nạp cấu hình cục bộ và buộc `--test-concurrency=1`; toàn bộ 106 test đạt.
- Review cuối phát hiện seed catalog chưa chặn production/database ngoài `_dev`/`_test`. Guard được chạy trước khi mở pool và có test tiến trình con cho cả hai đường từ chối.

## Cảnh báo và giới hạn

- Next.js 16.4.0 phát cảnh báo có lỗ hổng bảo mật đã biết. Build chỉ tiếp tục sau lần retry theo hướng dẫn của Next; cần nâng cấp bảo mật trong thay đổi dependency riêng.
- Chỉ Chromium được chạy trong lượt này; Firefox/WebKit chưa chạy.
- Không push, deploy hoặc provision production. Không nhập dữ liệu SQLite cũ và không sửa/xóa file `.db`.
