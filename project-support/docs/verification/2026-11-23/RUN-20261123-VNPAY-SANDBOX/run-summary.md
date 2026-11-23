# RUN-20261123-VNPAY-SANDBOX

Ngày chạy: 23/11/2026 (Asia/Ho_Chi_Minh). Môi trường local, MySQL test riêng, Node 24.15.0, npm 11.12.1, Next.js 16.4.6.

| Kiểm tra | Kết quả thực tế |
| --- | --- |
| `npm audit --omit=dev` | Pass, 0 vulnerabilities |
| `npm run typecheck` | Pass |
| `npm test` | Pass: 174/174, không skipped/cancelled/todo |
| `npm run build` | Pass |
| `npm run db:test:reset` | Pass; fixture 4 tài khoản, 7 sản phẩm, 24 đơn |
| Chromium, một worker, cấu hình VNPay giả | Pass: 42/42 |
| Sandbox thật qua HTTPS tunnel | Not run: chưa có credential và tunnel thực |

Chromium dùng `TEST_VNPAY_FIXTURES=1` và gateway giả; callback được ký bằng khóa test, không kết nối VNPay thật. Bao gồm Return không tự ghi PAID, IPN ký hợp lệ, phân quyền status, khôi phục giỏ, rollback/expiry/race và hồi quy COD. Không dùng kết quả giả lập làm bằng chứng IPN Internet.

QueryDR 91 được coi là mơ hồ và giữ tồn; chỉ phản hồi lỗi cuối khớp đã xác minh mới hoàn tồn. Callback thành công đến sau hoàn tồn chặn bán sản phẩm liên quan và yêu cầu đối soát thủ công; hàng có thể đã được bán trước khi callback đến. Chưa có refund hoặc nghiệm thu production.

Rà soát độc lập phát hiện các vấn đề callback muộn, khóa sản phẩm, hồi phục giỏ và replay; đã sửa và thêm test. Lượt rà soát độc lập kết thúc sớm vì giới hạn công cụ, nên không coi đó là review đầy đủ. Không có secret VNPay thật trong môi trường để đối chiếu bundle với giá trị thật; không lưu credential, chữ ký hay thông tin khách trong bằng chứng này.
