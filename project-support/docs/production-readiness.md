# Backup, restore và mức sẵn sàng production

Cập nhật 22/11/2026. Kết luận hiện tại: **local/test đạt; chưa sẵn sàng đưa production**. Production build và các kiểm tra chức năng đã đạt, nhưng hạ tầng vận hành thật, giám sát, lịch backup ngoài máy và quy trình rollback chưa được cấu hình trong repository.

## Backup và restore MySQL

Dự án có backup logic độc lập với `mysqldump`, lưu cấu trúc bảng, dữ liệu (kể cả ảnh nhị phân), thời điểm tạo và mã kiểm SHA-256. File không chứa URL hay mật khẩu database. Thư mục mặc định `.tmp/backups/` đã bị Git bỏ qua.

```powershell
# Backup database từ DATABASE_URL
npm run db:backup

# Backup database thử, hoặc chọn tên file rõ ràng
npm run db:test:backup -- --output .tmp/backups/forme-test.json

# Chỉ restore vào database có hậu tố _test hoặc _dev
npm run db:test:restore -- --input .tmp/backups/forme-test.json
```

Restore cố ý từ chối tên database production. Trước khi restore phải dừng ứng dụng/suite đang dùng database đích. Chỉ dùng file backup tin cậy; SHA-256 phát hiện file thay đổi ngoài ý muốn nhưng không thay chữ ký số. File backup chứa dữ liệu khách hàng và password hash, vì vậy production phải mã hóa, giới hạn quyền đọc, lưu ngoài máy chạy ứng dụng và có chính sách lưu/xóa.

Lần diễn tập 22/11/2026 trên `forme_test` đã thực hiện: reset fixture → backup 12 bảng → chèn bản ghi đánh dấu → restore → xác nhận bản ghi đánh dấu biến mất và còn đúng 4 tài khoản, 7 sản phẩm, 24 đơn. Hai test an toàn/round-trip đều Pass. Đây là bằng chứng cho công cụ local/test, không thay thế snapshot tự động của nhà cung cấp MySQL.

## Runbook production đề xuất

1. Dùng MySQL được quản lý hoặc volume bền vững; bật backup tự động/PITR và mã hóa at-rest/in-transit.
2. Giữ `DATABASE_URL` trong secret manager, dùng tài khoản quyền tối thiểu và mật khẩu khác hoàn toàn giá trị trong `compose.yaml`/`.env.example`.
3. Trước migration: tạm dừng ghi hoặc bảo đảm migration tương thích ngược, tạo snapshot ngoài máy và ghi nhận thời điểm/phiên bản.
4. Phục hồi định kỳ vào database diễn tập riêng, kiểm mã backup, số bảng/bản ghi, đăng nhập, catalog, đặt đơn, lịch sử và báo cáo.
5. Chỉ cutover sau khi smoke test đạt; rollback bằng bản phát hành trước và snapshot đã diễn tập. Không chạy `db:test:restore` vào production.

## Đánh giá readiness

| Hạng mục | Trạng thái | Bằng chứng / việc còn thiếu |
| --- | --- | --- |
| Next.js và dependency | Đạt | Next.js 16.4.6; `npm audit --omit=dev` 0 advisory |
| TypeScript, Node/MySQL tests, production build | Đạt | Typecheck, 142/142 tests và production build đã đạt ở mốc cuối |
| UI nghiệp vụ Chromium | Đạt | 33/33; gồm kho, vòng đời/hủy/thu COD, báo cáo và PDF |
| Header/cookie web | Đạt trong code | CSP, HSTS ở production, nosniff, frame deny; session HttpOnly/Secure/SameSite |
| Backup/restore logic | Đạt local/test | Round-trip 12 bảng đã Pass; production chưa có lịch, lưu ngoài máy hoặc PITR |
| Database production bền vững | Chưa chứng minh | `compose.yaml` chỉ là môi trường local với named volume và mật khẩu mẫu |
| HTTPS và reverse proxy | Thiếu | Repository chưa có cấu hình ingress/proxy, chứng thư TLS hoặc kiểm tra header chuyển tiếp |
| Health/readiness check | Thiếu | Chưa có endpoint kiểm tra ứng dụng + database dành cho nền tảng triển khai |
| Log, metric, cảnh báo | Thiếu | Chưa có structured log, error tracking, latency/error-rate alert hoặc dashboard |
| CI/CD và rollback | Thiếu | Chưa có pipeline deploy, smoke test sau deploy, release strategy hay rollback tự động |
| Secret production | Chưa chứng minh | Chỉ có mẫu local; không kiểm tra hoặc ghi lại nội dung secret thật |
| Trình duyệt/tải | Đạt một phần | Chromium đạt; Firefox, WebKit, tải lớn và kiểm tra PDF trực quan chưa chạy |

Các chặn tối thiểu trước khi go-live: hạ tầng MySQL bền vững với backup/PITR đã diễn tập; HTTPS/reverse proxy; secret manager; health check; log/metric/cảnh báo; pipeline deploy + rollback; smoke test trên staging gần production.

## VNPay Sandbox

Chỉ dùng môi trường Sandbox; thanh toán thật, refund, vận hành scheduler/alert và IPN qua HTTPS công khai chưa được nghiệm thu. Theo dõi REVIEW_REQUIRED và triển khai lịch đối soát như [runbook](vnpay-sandbox.md). Kết quả giả lập không thay thế thử tay Sandbox thật.

Hàng đợi ADMIN và script đăng ký Windows Task Scheduler đã được xây dựng, nhưng lịch thực chưa được đăng ký hoặc chứng minh bằng hai lần chạy tự động. Chưa có credential/tunnel Sandbox thật; không sử dụng để nhận tiền production. Kết quả hoàn tiền Sandbox chỉ là ghi nhận của quản trị viên sau thao tác bên ngoài.
