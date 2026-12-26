# Test cases VNPay Sandbox

| ID | Điều kiện và kết quả yêu cầu | Nguồn kiểm tra |
| --- | --- | --- |
| TC-PAY-01 | Tạo đơn và retry giữ tồn một lần, URL đã ký không đổi | `project-support/tests/orders.test.mjs` |
| TC-PAY-02 | IPN hợp lệ xác nhận một lần; sai chữ ký không ghi; mã giao dịch không trả hai đơn | `project-support/tests/orders.test.mjs`, `vnpay.test.mjs` |
| TC-PAY-03 | QueryDR lỗi cuối khớp dữ liệu mới hoàn tồn; mơ hồ giữ tồn | `project-support/tests/orders.test.mjs`, `vnpay.test.mjs` |
| TC-PAY-04 | Status chỉ cho chủ đơn; Return không tự ghi PAID | `project-support/tests/orders.test.mjs`, `project-support/e2e/vnpay-payment.spec.ts` |
| TC-PAY-05 | COD không hồi quy; VNPay chưa PAID không vào báo cáo | `order-lifecycle.test.mjs`, `sales-reports.test.mjs` |
| TC-PAY-06 | Return, thêm lại giỏ và chuyển sandbox giả | `project-support/e2e/vnpay-payment.spec.ts`, `cart-recovery.test.mjs` |
| TC-PAY-07 | Thanh toán Sandbox thật qua tunnel HTTPS | Not run: chưa có credential/tunnel |
| TC-PAY-08 | Chạy đối soát đồng thời ghi lịch sử riêng và chỉ nhận một lease | `payment-operations.test.mjs`, `orders.test.mjs` |
| TC-PAY-09 | ADMIN tra cứu, kiểm tra bằng chứng, xử lý idempotent; khách bị từ chối | `payment-review.test.mjs`, `vnpay-admin-operations.spec.ts` |
| TC-PAY-10 | IPN đến đồng thời với xử lý rà soát không vừa ghi PAID vừa hoàn tồn; lỗi hoàn tồn phải rollback | `orders.test.mjs` |
| TC-PAY-11 | Tác vụ Windows chạy tự động hai lần liên tiếp theo lịch | Not run: chưa được phép đăng ký tác vụ và chưa có cấu hình Sandbox |

Kết quả chạy tự động: [RUN-20261123-VNPAY-SANDBOX](verification/2026-11-23/RUN-20261123-VNPAY-SANDBOX/run-summary.md).
Kết quả vận hành: [RUN-20261124-VNPAY-OPS](verification/2026-11-24/RUN-20261124-VNPAY-OPS/run-summary.md).
