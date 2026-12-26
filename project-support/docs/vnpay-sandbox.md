# Vận hành VNPay Sandbox

Chỉ dùng môi trường thử. Không dùng cấu hình này để nhận tiền thật. Truy cập [hướng dẫn VNPay PAY](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html), [QueryDR](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html) và thông tin tài khoản/thẻ thử do VNPay cung cấp.

1. Đăng ký kết nối Sandbox với VNPay để nhận TmnCode và secret. Chỉ lưu trong `.env.local` hoặc secret store; không commit credential, thông tin thẻ, URL thanh toán hay callback vào Git hoặc bằng chứng.
2. Cấu hình `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_PAYMENT_URL` trỏ tới URL sandbox trong `.env.example`, `VNPAY_RETURN_URL` là HTTPS công khai `/payment/vnpay/return`, `VNPAY_SERVER_IP` là IP hợp lệ của máy chủ, và `PAYMENT_CRON_SECRET` là secret riêng. Các biến chỉ dùng phía server. Đăng ký IPN HTTPS công khai `/api/payments/vnpay/ipn` với VNPay.
3. Khi chạy local, dùng tunnel HTTPS do người vận hành kiểm soát và giữ tunnel hoạt động để IPN đến được ứng dụng. Cấu hình tunnel, proxy và web server không ghi query string hoặc URL thanh toán vào access log. Chỉ đặt `TRUST_PROXY=1` khi reverse proxy tin cậy loại bỏ và đặt lại `X-Forwarded-For`.
4. Lập lịch chạy `npm run payments:vnpay:reconcile` định kỳ; hoặc gọi POST `/api/internal/payments/reconcile` với bearer `PAYMENT_CRON_SECRET` trong header. Không đặt secret trong URL, log hay shell history. Chạy tác vụ đồng thời được bảo vệ bằng lease.
5. IPN là nguồn duy nhất ghi PAID; Return chỉ hiển thị. QueryDR chỉ cho hết hạn khi phản hồi có chữ ký đúng, khớp tham chiếu/số tiền và xác nhận giao dịch thanh toán lỗi cuối (`00/02`, loại `01`). Không tìm thấy (`91`), timeout, sai chữ ký, đang xử lý hoặc kết quả không rõ đều đưa vào REVIEW_REQUIRED và giữ tồn. Đây là lựa chọn thận trọng hơn việc coi `91` là thất bại cuối; cần kiểm tra với VNPay trước khi xử lý thủ công.
6. Với REVIEW_REQUIRED hoặc callback thành công sau hủy, kiểm tra trực tiếp giao dịch trong cổng VNPay và đối chiếu với đơn; không tự chỉnh tồn hoặc hứa hoàn tiền. Callback thành công đến sau hủy sẽ tạm ngừng bán mọi biến thể của sản phẩm liên quan; hàng có thể đã được mua trước khi callback đến. Sau khi đối chiếu bên ngoài, ưu tiên trang `/admin/payments`: chọn không thu tiền hoặc ghi nhận hoàn tiền Sandbox đã thực hiện trên cổng, nhập mã hồ sơ và xác nhận. Ứng dụng không gọi refund. Đơn vẫn giữ tồn sẽ được hủy và hoàn tồn một lần; đơn đã hủy không hoàn lại lần nữa. Sản phẩm vẫn khóa nếu còn sự cố khác chưa xử lý.

   CLI chỉ dùng khi khẩn cấp: đặt `PAYMENT_REVIEW_ACTOR` là mã người vận hành và `PAYMENT_REVIEW_REFERENCE` là mã hồ sơ không chứa thông tin khách, rồi chạy `npm run payments:vnpay:release-review -- <txnRef> --verified --resolution=no-charge` hoặc thay cờ cuối bằng `--resolution=sandbox-refund`. Đây là ghi nhận kết quả đã kiểm tra bên ngoài, không phải lệnh hoàn tiền. Không chạy chỉ để xóa cảnh báo.
7. Nếu secret nghi lộ, thu hồi/đổi qua VNPay và secret store, cập nhật ứng dụng rồi xác minh callback mới. Không đưa giá trị cũ/mới vào ticket hay log.

Tra cứu `txnRef` từ hồ sơ giao dịch VNPay hoặc bảng `payment_attempts` theo mã đơn bằng tài khoản vận hành có quyền đọc; giao diện khách không hiển thị mã giao dịch. Không gửi các giá trị này vào log công khai. Lệnh mở khóa chỉ dành cho người vận hành sau đối chiếu, và không tự chứng minh giao dịch tài chính đã được xử lý.

## Scheduler Windows

Sau khi cấu hình Sandbox và được người vận hành cho phép, `npm run payments:vnpay:schedule:register` đăng ký tác vụ `FORME-VNPay-Reconcile-Sandbox` mỗi 5 phút. Tác vụ chạy với quyền hạn chế trong phiên Windows của người dùng hiện tại; người dùng cần đăng nhập. Lệnh không thay thế tác vụ cùng tên đã tồn tại. Xem tình trạng bằng `Get-ScheduledTask -TaskName FORME-VNPay-Reconcile-Sandbox` và `Get-ScheduledTaskInfo -TaskName FORME-VNPay-Reconcile-Sandbox`; trang `/admin/payments` hiển thị lịch sử chạy, kể cả lần không có giao dịch. Để nghiệm thu lịch, cần hai lần chạy tự động liên tiếp cách nhau theo lịch; hai lần chạy thủ công không thay thế bằng chứng này. Sau khi được cho phép, gỡ bằng `npm run payments:vnpay:schedule:remove`.

Nếu dùng cron ngoài Windows, chạy `npm run payments:vnpay:reconcile` mỗi 5 phút trong thư mục dự án, với Node/npm trong PATH và file cấu hình chỉ đọc được bởi tài khoản tác vụ. Dùng múi giờ máy chính xác; thời gian ghi trong ứng dụng hiển thị theo giờ Việt Nam. Không đưa secret vào command line, URL hoặc log.

## Thử tay (chưa có credential/tunnel)

Trạng thái: **Not run**. Khi có Sandbox và tunnel, kiểm tra tạo đơn, thanh toán thử, IPN, Return, lịch sử và báo cáo; kiểm tra giao dịch bỏ dở và đối soát sau hết hạn. Chỉ ghi trạng thái và thời gian, không lưu credential, số thẻ, thông tin khách hay URL đã ký. Test giả lập không chứng minh IPN Internet hoặc thanh toán Sandbox thật.
