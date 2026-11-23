# Thiết kế thanh toán trực tuyến VNPay Sandbox

Ngày: 22/11/2026  
Trạng thái: Đã được phê duyệt ngày 22/11/2026

## 1. Mục đích

Bổ sung VNPay Sandbox như phương thức thanh toán thứ hai bên cạnh COD. Khách có thể đặt đơn, được chuyển tới VNPay để thanh toán và thấy kết quả trong lịch sử. Hệ thống phải giữ tồn đúng một lần, chỉ công nhận thanh toán từ IPN hợp lệ và tự hủy/hoàn tồn đơn chưa trả khi hết 15 phút.

Mục tiêu của giai đoạn này là tích hợp sandbox có kiến trúc đủ an toàn để sau này thay cấu hình production, nhưng không nhận tiền thật và không triển khai hoàn tiền.

## 2. Hiện trạng và ràng buộc

- Checkout hiện chỉ nhận `paymentMethod=CASH`; đơn được tạo, trừ tồn và ghi snapshot trong một transaction có idempotency.
- `orders.payment_status` bị khóa ở `PENDING`; trạng thái trả COD hiện được suy từ `order_lifecycle.paid_at` và chỉ được phép khi đơn `DELIVERED`.
- VNPay là trả trước, vì vậy trạng thái thanh toán phải được tách khỏi trạng thái giao hàng.
- Giá cuối cùng, Event, phí giao hàng, tồn kho và snapshot vẫn do máy chủ tính; không tin số tiền từ trình duyệt.
- VNPay Sandbox PAY 2.1.0 dùng URL GET, `vnp_Amount = total × 100`, HMAC-SHA512, `vnp_TxnRef` duy nhất và thời gian GMT+7.
- Return URL chỉ phục vụ hiển thị. IPN đã kiểm tra chữ ký, merchant, số tiền và giao dịch mới được cập nhật thanh toán.
- IPN thật cần URL HTTPS công khai. Local sandbox dùng tunnel HTTPS hoặc bài test callback đã ký; không hạ chuẩn bảo mật để chạy local.

Nguồn chính thức:

- https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html
- https://sandbox.vnpayment.vn/apis/docs/faqs/
- https://sandbox.vnpayment.vn/apis/docs/chuyen-doi-thuat-toan/changeTypeHash.html
- https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html

## 3. Phạm vi

### Có trong phạm vi

- Chọn COD hoặc VNPay tại checkout.
- Tạo đơn VNPay ở trạng thái chờ thanh toán, giữ tồn và tạo giao dịch trong cùng transaction.
- Tạo URL VNPay Sandbox đã ký HMAC-SHA512, thời hạn 15 phút.
- Nhận IPN, kiểm tra chữ ký và dữ liệu, cập nhật idempotent.
- Return page chỉ đọc kết quả nội bộ và chờ IPN khi cần.
- Đối chiếu giao dịch đến hạn trước khi hủy, chuyển đơn sang `CANCELLED` và hoàn tồn đúng một lần.
- Lịch sử khách/admin thể hiện phương thức và trạng thái thanh toán.
- Báo cáo chỉ tính đơn VNPay đã thanh toán; COD tiếp tục theo quy tắc hiện hành.
- Test đơn vị, MySQL integration, API và Playwright với gateway giả lập; một checklist thử tay với VNPay Sandbox thật.
- Cập nhật SRS, traceability, `.env.example` và tài liệu vận hành.

### Không thuộc phạm vi

- Nhận tiền production.
- Refund tự động, trả hàng hoặc hoàn tiền. QueryDR chỉ dùng để đối chiếu trước khi nhả tồn, không dùng để hoàn tiền.
- Lưu thẻ, token ngân hàng, QR riêng hoặc trả góp.
- Nhiều lần thử thanh toán trên cùng một đơn. Giao dịch thất bại/hết hạn tạo checkout mới với idempotency key mới.
- Tự động đối soát kế toán hoặc báo cáo phí cổng thanh toán.

## 4. Các phương án đã cân nhắc

### A. Tạo đơn và giữ tồn trước khi chuyển VNPay — được chọn

Ưu điểm: không nhận tiền cho hàng đã hết; snapshot giá/Event cố định; tận dụng transaction và idempotency hiện có. Đổi lại phải quản lý đơn chờ, hết hạn và hoàn tồn.

### B. Thanh toán xong mới tạo đơn

Ít đơn chờ hơn nhưng có thể nhận tiền rồi mới phát hiện hết tồn hoặc đổi giá. Khi chưa có refund, rủi ro này không chấp nhận được.

### C. Tạo giao dịch trước, tạo đơn sau

Tách payment rõ nhưng vẫn phải xây thêm hệ thống giữ chỗ riêng. Phức tạp hơn A mà không thêm lợi ích cho phạm vi sandbox.

## 5. Mô hình dữ liệu

Tạo migration kế tiếp, không sửa migration lịch sử.

### `orders`

- Mở `payment_method` từ chỉ `CASH` thành `CASH | VNPAY`.
- Mở `payment_status` thành `PENDING | PAID | EXPIRED | REVIEW_REQUIRED`. Không dùng `FAILED`: Return URL không đủ thẩm quyền để ghi thất bại, còn kết quả chưa rõ phải chờ IPN/QueryDR.
- Thêm `paid_at BIGINT UNSIGNED NULL`.
- Dữ liệu COD đã thu được chuyển từ `order_lifecycle.paid_at` sang `orders.paid_at`, đồng thời đặt `orders.payment_status='PAID'`.

### `order_lifecycle`

- Bỏ vai trò lưu trạng thái thanh toán và cột `paid_at` sau khi migration dữ liệu.
- Cho phép hành động hệ thống: `updated_by` nullable và thêm `updated_source USER | SYSTEM`; dữ liệu cũ là `USER`.
- `SYSTEM` chỉ dùng cho hủy do payment hết hạn; không giả danh khách hoặc admin.

### `payment_attempts`

Một giao dịch duy nhất cho một đơn trong phạm vi này:

- `id` UUID, khóa chính.
- `order_id` unique/FK tới `orders`.
- `provider='VNPAY'`.
- `txn_ref` unique, tối đa 100 ký tự, không trùng trong ngày; dùng token ngẫu nhiên không chứa PII.
- `amount` lưu VNĐ trước khi nhân 100.
- `status = PENDING | PAID | EXPIRED | REVIEW_REQUIRED`.
- `created_at`, `expires_at`, `paid_at`, `updated_at` theo epoch milliseconds.
- Các trường normalized sau callback: `response_code`, `transaction_status`, `transaction_no`, `bank_code`, `card_type`, `pay_date` nullable.
- `payment_url` lưu URL đã ký hoàn chỉnh để replay trả đúng URL cũ; không ký lại bằng IP, Return URL hoặc thời gian mới.
- `transaction_no` nullable nhưng khi có phải unique theo `provider`, ngăn một giao dịch provider trả cho hai đơn.
- Không lưu secret, chữ ký, toàn bộ query thô hoặc thông tin thẻ/ngân hàng nhạy cảm.
- Index `(status, expires_at, id)` cho tác vụ hết hạn.

## 6. Luồng nghiệp vụ

### 6.1 Tạo checkout VNPay

1. CUSTOMER gửi payload hiện hành với `paymentMethod='VNPAY'` và idempotency key.
2. Máy chủ xác thực phiên, Origin, người mua, địa chỉ, giá và tồn như COD.
3. Trong một transaction: khóa khách/idempotency, khóa sản phẩm/Event/biến thể, tạo order + items, trừ tồn, tạo lifecycle `PENDING`, tạo payment attempt `PENDING` hết hạn sau 15 phút.
4. Máy chủ tạo URL VNPay từ dữ liệu đã lưu, lưu nguyên URL đã ký rồi trả `order`, `paymentUrl`, `expiresAt`. `txn_ref` dùng ngày GMT+7 + random hex, không chứa PII và chỉ dùng ký tự VNPay cho phép.
5. Trình duyệt giữ thông tin recovery tối thiểu rồi chuyển toàn trang sang domain sandbox của VNPay.
6. Gửi lại cùng idempotency key/payload trả đúng order/attempt và chính xác `payment_url` đã lưu, không trừ tồn lần hai. Attempt đã hết hạn trả trạng thái hết hạn, không tạo lần thử mới âm thầm.

### 6.2 IPN

Endpoint public GET `/api/payments/vnpay/ipn`:

1. Giới hạn kích thước/số lượng query và từ chối tham số lặp.
2. Lấy `vnp_SecureHash` riêng, sắp tên tham số, mã hóa đúng đặc tả và kiểm HMAC-SHA512 bằng so sánh constant-time.
3. Kiểm `vnp_TmnCode`, `vnp_TxnRef`, amount, currency và attempt/order tồn tại.
4. Trong transaction khóa attempt + order.
5. Chỉ `vnp_ResponseCode='00'` và `vnp_TransactionStatus='00'` mới chuyển `PAID`; ghi `orders.payment_status`, `orders.paid_at` và attempt cùng lúc.
6. Callback lặp cùng kết quả trả thành công nhưng không ghi lần hai. Callback mâu thuẫn sau trạng thái cuối chỉ trả mã phù hợp, không đảo trạng thái.
7. Không redirect, không yêu cầu session/Origin, luôn trả JSON `RspCode`/`Message` theo contract VNPay.

### 6.3 Return page

`/payment/vnpay/return` kiểm chữ ký để hiển thị thông báo đáng tin nhưng không cập nhật đơn. Trang dùng `vnp_TxnRef` để đọc trạng thái từ server theo phiên CUSTOMER hiện tại:

- `PAID`: thanh toán thành công, hiển thị mã đơn và nút xem lịch sử.
- `PENDING`: “VNPay đã chuyển bạn về; hệ thống đang chờ xác nhận”, polling có giới hạn rồi cung cấp nút tải lại/lịch sử.
- Return có mã thất bại chỉ hiển thị “Thanh toán chưa hoàn tất”; không ghi `FAILED`. `EXPIRED/CANCELLED`: thông báo không thu tiền, hướng dẫn đặt lại.
- Sai chữ ký hoặc giao dịch không thuộc tài khoản: thông báo chung, không tiết lộ đơn tồn tại.

Đóng tab hoặc không quay lại Return URL không ảnh hưởng kết quả; IPN vẫn là nguồn xác nhận.

### 6.4 Hết hạn, đối chiếu và hoàn tồn

- Hàm quét lấy tối đa 100 attempt `PENDING` quá hạn bằng `FOR UPDATE SKIP LOCKED`, nhưng xử lý mỗi order trong transaction riêng để một lỗi không chặn cả batch.
- Không hoàn tồn chỉ vì đồng hồ đã qua 15 phút. Hệ thống gọi QueryDR để xác nhận trạng thái với VNPay; chỉ kết quả chắc chắn chưa thanh toán mới được đổi attempt/order sang `EXPIRED`, lifecycle sang `CANCELLED`, hoàn từng size/màu/sản phẩm và tăng version kho đúng một lần.
- QueryDR timeout, kết quả mâu thuẫn hoặc lỗi hoàn tồn chuyển attempt/order sang `REVIEW_REQUIRED`, giữ tồn và tạo tín hiệu vận hành; không tự đoán là thất bại.
- QueryDR `91` chỉ xác nhận không tìm thấy giao dịch tại thời điểm truy vấn, không chứng minh giao dịch không thể hoàn tất về sau; xử lý là `REVIEW_REQUIRED`, không hoàn tồn tự động.
- Nếu QueryDR xác nhận giao dịch thành công nhưng IPN chưa ghi nhận, chuyển sang `REVIEW_REQUIRED` và giữ tồn để đối soát; chỉ IPN hợp lệ được ghi `PAID`.
- Cung cấp route nội bộ được bảo vệ bằng `PAYMENT_CRON_SECRET` và CLI để sandbox/local chạy tác vụ. Secret so sánh constant-time, không nhận qua query/log.
- Status/return có thể xử lý lười đúng attempt đang xem nếu đã quá hạn; tác vụ định kỳ vẫn là cơ chế dọn chính.
- Race IPN–QueryDR–expiry được serialize bằng khóa attempt/order. Trước khi áp kết quả QueryDR, transaction đọc lại trạng thái; nếu IPN đã đặt `PAID` thì không hủy/hoàn tồn. Callback thành công cho attempt đã vào trạng thái cuối mâu thuẫn chuyển `REVIEW_REQUIRED`, không bán lại tồn âm thầm.

### 6.5 Bảng trạng thái hợp lệ

| Phương thức | Payment | Vòng đời hợp lệ | Ý nghĩa |
| --- | --- | --- | --- |
| COD | PENDING | PENDING → CONFIRMED → SHIPPING → DELIVERED | Chưa thu tiền |
| COD | PAID | DELIVERED | Admin đã xác nhận thu COD |
| VNPay | PENDING | PENDING | Giữ tồn, chưa cho xử lý giao |
| VNPay | PAID | PENDING → CONFIRMED → SHIPPING → DELIVERED | Đã trả trước, xử lý giao bình thường |
| VNPay | EXPIRED | CANCELLED | QueryDR xác nhận không thanh toán, tồn đã hoàn |
| VNPay | REVIEW_REQUIRED | PENDING hoặc CANCELLED | Trạng thái lệch cần kiểm tra, không tự giao hoặc bán lại tồn |

Mọi thay đổi payment/attempt/lifecycle liên quan phải nằm trong cùng transaction. History và report đọc `orders.payment_status` trực tiếp, không suy từ lifecycle.

## 7. Quy tắc hủy và vòng đời đơn

- COD giữ nguyên toàn bộ hành vi.
- VNPay `PENDING` không cho CUSTOMER/ADMIN hủy thủ công; chờ hết 15 phút để tránh race thanh toán–hủy khi chưa có refund.
- VNPay `PAID` không cho hủy trong giai đoạn sandbox vì chưa có refund. UI giải thích “Liên hệ quản trị viên”; API từ chối rõ ràng.
- ADMIN chỉ được xác nhận/giao đơn VNPay khi `payment_status='PAID'`.
- Nút “Xác nhận đã thu tiền” chỉ xuất hiện cho COD đã giao; không áp dụng VNPay.
- Đơn online hết hạn là `CANCELLED · EXPIRED · Không thu tiền`.

## 8. Báo cáo

- COD không hủy tiếp tục được ghi nhận theo đơn đặt như hiện tại.
- VNPay chỉ vào doanh thu/sản phẩm/top/PDF khi `payment_status='PAID'` và không hủy.
- Đơn online pending/failed/expired không được tính doanh thu hoặc số lượng bán.
- Không thay đổi snapshot giá, phí giao, quy tắc giá vốn 60% hoặc nhóm ngày Asia/Ho_Chi_Minh.
- VNPay đã trả được nhóm theo `orders.created_at`, không theo `paid_at`: đây là báo cáo đơn được tạo và sau đó thanh toán thành công, không phải báo cáo dòng tiền.
- Báo cáo/lịch sử hiển thị phương thức `COD` hoặc `VNPay`; không hiển thị transaction number cho CUSTOMER nếu không cần hỗ trợ.

## 9. Cấu hình và bảo mật

Biến môi trường server-only:

- `VNPAY_TMN_CODE`
- `VNPAY_HASH_SECRET`
- `VNPAY_PAYMENT_URL=https://sandbox.vnpayment.vn/paymentv2/vpcpay.html`
- `VNPAY_RETURN_URL` là HTTPS public của ứng dụng.
- `VNPAY_SERVER_IP` là IP public chuẩn hóa dùng cho QueryDR.
- `TRUST_PROXY=1` chỉ khi request đi qua reverse proxy/tunnel do người vận hành kiểm soát; nếu không, không tin `X-Forwarded-For` do client tự gửi.
- `PAYMENT_CRON_SECRET`

Không có biến nào mang tiền tố `NEXT_PUBLIC_`. Production build thiếu cấu hình có thể chạy COD; chỉ lựa chọn VNPay bị vô hiệu hóa kèm thông báo cấu hình, không làm lộ secret. IP lấy từ kết nối/proxy đã tin cậy và được chuẩn hóa; không tin tùy ý mọi giá trị `X-Forwarded-For`.

Giới hạn thanh toán theo FAQ VNPay: tổng tối thiểu 5.000 VNĐ; số tiền phải là số nguyên an toàn và khi nhân 100 không vượt miền an toàn. Tất cả query callback có whitelist và độ dài tối đa.

## 10. UI

Trong form checkout thêm nhóm “Phương thức thanh toán”:

```text
(•) Thanh toán khi nhận hàng (COD)
( ) VNPay Sandbox
    Bạn sẽ được chuyển tới môi trường thử nghiệm VNPay.

[Đặt hàng] / [Thanh toán qua VNPay]
```

- Tổng tiền vẫn hiển thị trước lựa chọn.
- Khi VNPay đã tạo order, khóa chỉnh giỏ và chuyển trang; không hiển thị “đặt hàng thành công” trước IPN.
- Recovery sau reload/Back nhận biết attempt hiện hành và đưa khách về trang trạng thái thay vì tạo đơn mới.
- Khi order/attempt đã tạo, giỏ được xóa để không đặt trùng. Khi `EXPIRED`, hiển thị nút “Thêm lại vào giỏ”, đối chiếu lại catalog/giá/tồn và không ghi đè giỏ mới.
- Lịch sử hiển thị nhãn phương thức, trạng thái thanh toán và hạn thanh toán với giờ Việt Nam.
- Các trạng thái loading/error/timeout có nút thử lại an toàn; không tạo idempotency key mới khi kết quả còn chưa rõ.

## 11. API dự kiến

- `POST /api/orders`: mở rộng input/response cho `VNPAY`; COD tương thích ngược.
- `GET /api/payments/vnpay/ipn`: callback server-to-server.
- `GET /api/payments/vnpay/status?txnRef=...`: yêu cầu CUSTOMER, chỉ trả attempt thuộc đơn của họ.
- `POST /api/internal/payments/expire`: bearer secret, hết hạn theo batch.
- Adapter QueryDR server-only dùng endpoint sandbox chính thức; không mở proxy QueryDR trực tiếp cho client.
- `/payment/vnpay/return`: trang kết quả; không ghi trạng thái.

Không tạo endpoint để client tự đánh dấu `PAID`.

## 12. Kiểm thử và nghiệm thu

### Domain/crypto

- Canonical query, percent encoding, HMAC-SHA512 và constant-time validation theo vector cố định.
- Amount ×100, thời gian GMT+7, txnRef, expiry 15 phút và giới hạn input.
- Sai/thiếu/lặp tham số, chữ ký sai, merchant sai, amount sai.

### MySQL/concurrency

- Migration lặp lại và bảo toàn COD paid hiện có.
- Tạo order + attempt + giữ tồn atomic; replay không trừ hai lần.
- IPN lặp, IPN đồng thời, IPN–expiry race, expiry lặp và rollback khi hoàn tồn lỗi.
- Transaction number không thể trả cho hai đơn; replay trả byte-for-byte cùng payment URL.
- VNPay pending/paid không thể hủy sai quy tắc; COD không hồi quy.
- Báo cáo chỉ nhận VNPay paid.

### API/UI

- Quyền, same-origin cho checkout; IPN không cần session nhưng bắt buộc chữ ký.
- Chọn VNPay, redirect URL đúng domain sandbox; Return không tự trả tiền.
- Hiển thị pending/success/expired; lịch sử và admin đúng nhãn.
- Playwright giả lập external navigation/IPN; sandbox thật thử tay qua HTTPS tunnel.
- Chạy toàn bộ 142 Node/MySQL tests, 33 Chromium tests, typecheck, audit và production build hiện có sau thay đổi.

## 13. Tiêu chí hoàn tất

- COD không đổi hành vi và toàn bộ regression cũ đạt.
- VNPay sandbox tạo URL hợp lệ, thanh toán thử thành công qua IPN và hiển thị đúng cho khách/admin.
- Không có đường client tự đánh dấu paid; callback giả/mismatch không thay dữ liệu.
- Retry/callback/expiry đồng thời không tạo đơn, trừ tồn hoặc hoàn tồn hai lần.
- Đơn hết hạn được hủy và tồn phục hồi; báo cáo không tính pending/expired.
- Secret không nằm trong bundle, log, bằng chứng hoặc Git.
- SRS, test cases, traceability, README và run evidence được cập nhật.

## 14. Giới hạn còn lại sau tính năng

- Chưa có refund hoặc tự đối soát giao dịch lệch; vì vậy không cho hủy đơn VNPay đã trả.
- Sandbox thật phụ thuộc tài khoản/TmnCode, secret và HTTPS tunnel do người vận hành cung cấp.
- Chưa có production SLA, scheduler managed, monitoring payment hoặc alert đối soát.

## 15. Quyết định đã chốt

1. **An toàn khi IPN đến muộn:** QueryDR thuộc phạm vi bắt buộc. Sau 15 phút, hệ thống hỏi VNPay trước khi nhả tồn; kết quả không rõ chuyển `REVIEW_REQUIRED`. Không dùng grace period đơn thuần để đoán giao dịch thất bại.
2. **Giỏ sau thanh toán không thành công:** xóa giỏ khi order đã được tạo; khi `EXPIRED`, khách chủ động bấm “Thêm lại vào giỏ” để đối chiếu giá/tồn hiện tại. Không tự phục hồi vì có thể ghi đè giỏ mới của khách.
