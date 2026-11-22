# RUN-20261122-HARDENING

Ngày chạy: 22/11/2026 (Asia/Ho_Chi_Minh)

## Phạm vi

- Nâng cấp Next.js theo policy bảo mật chính thức từ 16.4.3 lên 16.4.6.
- Kiểm tra hồi quy ứng dụng trên database thử `forme_test`.
- Bổ sung nghiệm thu UI quản trị kho, vòng đời/hủy/thu COD của đơn hàng, báo cáo và PDF.
- Ghi nhận baseline trước khi kiểm tra backup/restore và mức sẵn sàng production.

## Kết quả

| Kiểm tra | Kết quả |
| --- | --- |
| `npx next --version` | Next.js v16.4.6 |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `npm run typecheck` | Exit 0 |
| `npm test` | 142 Pass; 0 Fail/Skipped/Cancelled/Todo |
| `npm run build` | Exit 0; 24 route/page entries được tạo |
| `npm run test:e2e -- --project=chromium` | 33 Pass; 0 Fail |
| Backup safety + round-trip trên `forme_test` | 2 Pass; 0 Fail; 12 bảng được restore |

Các ca mới Pass: TC-243, TC-244, TC-247, TC-248, TC-250, TC-251 và TC-253 trong `project-support/e2e/admin-workflows.spec.ts`.

## Môi trường và giới hạn

- Node.js 24.15.0, npm 11.12.1, MySQL qua `TEST_DATABASE_URL` tách biệt.
- Chromium được chạy với một worker sau `npm run db:test:reset` và `npm run test:app`.
- Backup/restore logic đã diễn tập trên `forme_test`; backup/PITR của hạ tầng production thật chưa được cấu hình hay kiểm chứng.
- Firefox, WebKit, tải lớn và production thật chưa thuộc baseline này.
- Không lưu URL, tài khoản hoặc mật khẩu database trong bằng chứng.
- Đánh giá chi tiết: [production-readiness.md](../../../production-readiness.md).
