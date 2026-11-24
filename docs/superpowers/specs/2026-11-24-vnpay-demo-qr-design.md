# VNPay Demo QR Design

## Intent

Cho phép trình diễn thanh toán QR bằng điện thoại và máy tính cùng mạng Wi-Fi mà không cần VNPay Sandbox, HTTPS tunnel hoặc tiền thật. Máy tính hiển thị QR; điện thoại quét, mở trang xác nhận giả lập; máy tính tự cập nhật trạng thái giao dịch.

## Constraints

- Chỉ hoạt động khi `VNPAY_DEMO=1` và database MySQL cục bộ có hậu tố `_test`.
- Server demo lắng nghe mạng nội bộ và công bố một địa chỉ IPv4 LAN; không tự mở cổng Internet.
- QR không chứa secret, PII, dữ liệu thẻ hoặc URL VNPay đã ký. Nó chỉ chứa URL LAN và bearer token có chữ ký, gắn với `txnRef`, thời hạn và mục đích `scan`.
- Token hết hạn cùng giao dịch, tối đa 15 phút. Token sai chữ ký, hết hạn, sai giao dịch hoặc giao dịch không còn `PENDING` bị từ chối.
- Trang tạo QR yêu cầu phiên CUSTOMER và kiểm tra chủ giao dịch. Trang quét chỉ có quyền xác nhận đúng giao dịch được token cấp.
- Kết quả thành công vẫn đi qua callback có chữ ký và `applyIpn`; IPN tiếp tục là writer duy nhất của `PAID`. Kết quả thất bại không tự hoàn tồn.
- Màn hình máy tính poll API trạng thái hiện có và tự chuyển sang Return khi điện thoại xác nhận.
- Giao diện phải ghi rõ “giả lập” và “không chuyển tiền thật”.

## Approach

Ứng dụng tạo token HMAC ngắn hạn ở server, dựng QR SVG cục bộ bằng thư viện `qrcode`, rồi trả `data:image/svg+xml` cho giao diện máy tính. Điện thoại mở route `/payment/vnpay/demo/scan`, xem số tiền và chọn thành công hoặc thất bại. POST công khai chỉ nhận token, không nhận `txnRef` độc lập; server giải token, khóa giao dịch và tái sử dụng luồng callback giả lập hiện có.

Một QR chỉ chứa thông tin thanh toán không thể tự cập nhật máy tính. Một liên kết Internet công khai lại cần hosting hoặc tunnel. Vì mục tiêu là trình diễn tại chỗ, URL LAN có token ngắn hạn là lựa chọn phù hợp.

## Failure behavior

- Không tìm thấy IPv4 LAN: vẫn hiển thị hướng dẫn và nút mô phỏng trên máy tính, không tạo QR giả.
- Điện thoại khác mạng hoặc firewall chặn cổng: trang máy tính hiển thị địa chỉ LAN và hướng dẫn cùng Wi-Fi.
- Token hết hạn hoặc giao dịch đã xử lý: trang điện thoại hiển thị kết quả chung, không tiết lộ đơn hàng.
- Mất kết nối sau xác nhận: máy tính tiếp tục poll trạng thái; replay không tạo lần thanh toán thứ hai.

