# Kế hoạch chuyển khoản giả lập trên localhost

> Cập nhật: Chế độ quét QR qua LAN đã được gỡ. Demo chạy trên localhost và xác nhận thanh toán bằng nút trên màn hình.

## Kết quả cần đạt

Demo chạy trên một máy với Next.js và MySQL cục bộ. Checkout hiển thị số tiền, ảnh QR minh họa, thời gian còn lại và hai nút **Xác nhận thanh toán** và **Hủy**. Mã QR do ứng dụng tạo cục bộ, chứa thông tin trình diễn và không trỏ tới tài khoản ngân hàng. QR mở trang quét qua điện thoại là chế độ LAN tùy chọn.

| Yêu cầu | Kết quả trên màn hình | Dữ liệu |
| --- | --- | --- |
| Xác nhận trước hạn | **Thanh toán thành công**, tự về `/` sau 5 giây | Đơn và lần thanh toán được ghi nhận thành công. Giỏ chỉ bỏ số lượng đã mua. |
| Bấm Hủy trước hạn | **Thanh toán thất bại**, tự về `/` sau 5 giây | Đơn được hủy, tồn đã giữ được hoàn đúng một lần. Sản phẩm và số lượng trong giỏ được giữ. |
| Tới hạn 5 phút mà chưa xác nhận | **Thanh toán thất bại** và **Đã hết thời gian thanh toán**, tự về `/` sau 5 giây | Máy chủ từ chối xác nhận muộn, kết thúc giao dịch và hoàn tồn đúng một lần. Giỏ được giữ. |

Mốc 5 phút tính từ khi máy chủ tạo giao dịch. Hạn phản ánh dữ liệu đã lưu ngay cả khi tải lại. Mốc 5 giây tính từ lúc màn hình hiện kết quả cuối cùng đã xác minh. Lỗi mạng hoặc lưu trữ hiển thị lỗi và cho phép thử lại theo kết quả máy chủ.

## 1. Thiết lập kết quả thanh toán ở máy chủ

- [x] Tạo giao dịch giả lập với hạn 300 giây. Trả thời hạn và thời gian máy chủ để đồng hồ trình duyệt bám theo thời gian thực. Dữ liệu có trước tiếp tục dùng thời hạn đã lưu.
- [x] Tách ba quyết định xác nhận, hủy và xử lý hết hạn. Dùng hợp đồng kết quả có kiểm tra chủ đơn, cùng nguồn cho cập nhật từ trình duyệt và chế độ demo đúng database `_test`. Ghi lý do hủy hoặc hết hạn để đọc lại sau khi reload. Có thể tái sử dụng trạng thái `EXPIRED` hiện có cho kết quả thất bại và trường mã phản hồi để phân biệt lý do. Ưu tiên giữ schema.
- [x] Giữ việc ghi trạng thái đơn, lần thanh toán và hoàn tồn trong một transaction MySQL. Kiểm tra trạng thái và thời gian sau khi lấy khóa. Tại `now >= expiresAt`, kết quả hết hạn có hiệu lực nếu giao dịch còn chờ. Yêu cầu lặp trả kết quả đã chốt, kể cả khi hai thao tác đến đồng thời. Gắn đúng mã người thao tác hoặc nguồn hệ thống theo ràng buộc lifecycle.
- [x] Xử lý đơn đến hạn khi tab đóng bằng quét theo lô nhỏ từ tiến trình demo, có chạy bù khi khởi động lại. Dùng chung thao tác hết hạn với UI. Giới hạn tác vụ ở giao dịch giả lập và database thử nghiệm. Tác vụ của một đơn lỗi không được chặn các đơn còn lại.

**Tệp dự kiến** — `lib/payment.ts`, `lib/payment-repository.ts`, `lib/vnpay-demo-payment.ts`, `lib/vnpay-demo.ts`, route demo và launcher demo. Tái sử dụng `restoreOrderStock` với kết nối hiện hành. Đối chiếu thứ tự khóa với checkout và lifecycle.

**Nghiệm thu** — Kiểm thử MySQL cho chủ đơn và người khác, mốc trước hạn và đúng hạn, xác nhận đối đầu với hủy hoặc hết hạn, hoàn tồn theo màu và size, lỗi ghi rollback, quét lại nhiều lần và xác nhận thắng giữ nguyên tồn đã trừ.

## 2. Giữ giỏ trong thời gian chờ

Phụ thuộc bước 1.

- [x] Ngừng xóa giỏ khi chuyển khách từ checkout sang trang QR. Lưu snapshot số lượng đặt theo tài khoản và mã giao dịch, giữ khả năng đọc khóa khôi phục cũ. Giữ snapshot khi reload hoặc lỗi chưa rõ kết quả.
- [x] Chỉ áp dụng thay đổi giỏ sau khi máy chủ xác nhận `PAID`. Trừ một lần các biến thể và số lượng của đơn đã mua, giữ các dòng và số lượng thêm sau đó. Kết quả hủy hoặc hết hạn không được xóa giỏ hoặc cộng trùng. Kiểm tra ảnh hưởng của việc tồn đang bị giữ đến bước chuẩn hóa giỏ khi tải danh mục.
- [x] Việc xử lý kết quả phải giới hạn đúng tài khoản. Tải lại trang kết quả hoặc quay lại từ trang chủ không được trừ lần thứ hai. Checkout mới sau thất bại dùng khóa đặt hàng mới và tiếp tục cơ chế khôi phục request chưa rõ kết quả.

**Tệp dự kiến** — `app/cart/page.tsx`, `components/CheckoutForm.tsx`, `components/use-cart.ts`, `lib/cart-recovery.ts` và test giỏ.

**Nghiệm thu** — Test giỏ của khách A/B. Giỏ giữ đúng số lượng ở nhánh hủy hoặc timeout, kể cả lúc đặt hết tồn một biến thể. Sau thành công, reload giữ kết quả xử lý giỏ và bảo toàn sản phẩm thêm sau khi đặt.

## 3. Trình bày QR, nút thao tác và chuyển trang

Phụ thuộc bước 1 và 2.

- [x] `npm run demo:vnpay` chạy mặc định ở `http://localhost:3100`. `npm run demo:vnpay -- --lan` là chế độ quét bằng điện thoại và có thể dùng `VNPAY_DEMO_LAN_ADDRESS` để chọn adapter mạng. Cả hai chế độ giữ cổng, database test và cờ demo hiện hữu.
- [x] Route QR xác thực chủ đơn và trả ảnh tạo bằng thư viện `qrcode` cục bộ. Chế độ localhost hiển thị QR minh họa có mã và số tiền, cùng **Xác nhận thanh toán** và **Hủy** ngay trong màn hình chính. Chế độ LAN dùng URL quét hiện có với token có hạn.
- [x] Đồng hồ hiện thời gian còn lại từ hạn máy chủ. Khi hết hạn, gửi thao tác hết hạn hoặc đọc kết quả đã chốt. Chỉ hiện thành công hoặc thất bại khi máy chủ xác nhận. Vô hiệu thao tác khi đang gửi hoặc đã có kết quả. Giữ thông báo đủ 5 giây rồi tự về trang chủ, dọn timer khi rời trang.

**Tệp dự kiến** — `components/VnpayDemo.tsx`, trang hoặc component kết quả, route QR, `lib/vnpay-demo-qr.ts`, `scripts/run-test-app.mjs` và README.

## 4. Kiểm thử và bàn giao

- [x] Thêm Playwright cho ba nhánh localhost. Kiểm tra trạng thái ở trước mốc điều hướng và sau 5 giây, giỏ sau khi về trang chủ, tải lại không đổi hạn và xác nhận sát hạn. Có thể tăng tốc đồng hồ giao diện và đưa thời hạn fixture về quá khứ ở MySQL thử nghiệm, tránh giảm thời hạn mặc định bằng cờ công khai.
- [x] Chạy `npm run typecheck`, `npm test`, `npm run build` và `npm run test:vnpay-demo`. Kiểm tra luồng COD, khôi phục giỏ, quét LAN và từ chối thanh toán giả lập khi demo tắt. Tách các lượt Playwright chia sẻ fixture nếu cần reset giữa lượt.
- [x] Cập nhật hướng dẫn trình diễn. Báo cáo chính xác lệnh, số test, lỗi môi trường nếu có, và các trường hợp còn chưa kiểm chứng.

## Trạng thái bàn giao

Gemini Orchestrator (Neon) rà kế hoạch. Gemini Neon High triển khai qua AGY CLI, bổ sung test và cập nhật README. Sau lượt bàn giao của agent, Codex review diff và chạy lại test trên MySQL tạm độc lập.

### Đã triển khai

- `npm run demo:vnpay` mặc định chạy trên localhost. Ảnh QR minh họa được tạo cục bộ. Có hai nút **Xác nhận thanh toán** và **Hủy**. Có thể mở chế độ quét qua điện thoại bằng `npm run demo:vnpay -- --lan`.
- Hạn giao dịch là 5 phút theo thời gian máy chủ. Sau kết quả thành công, hủy hoặc hết hạn, màn hình hiển thị kết quả 5 giây rồi về `/`. Quét định kỳ trong tiến trình demo xử lý đơn quá hạn khi đã đóng tab.
- Hủy và hết hạn ghi trạng thái và hoàn tồn trong cùng transaction MySQL. Giỏ giữ nguyên ở hai nhánh này. Khi thành công, giỏ chỉ trừ phần đã mua một lần và giữ phần thêm sau.
- Review phân biệt kết quả hủy/hết hạn mới với đơn hết hạn cũ. Nút **Thêm lại vào giỏ** chỉ áp dụng cho đơn cũ để tránh cộng trùng. Đơn cũ có thời gian thao tác khôi phục. Review cũng chặn phản hồi trạng thái cũ ghi đè kết quả đã chốt và xử lý rollback giỏ khi ghi dấu hoàn tất thất bại.

### Kết quả kiểm thử

| Bộ kiểm thử | Kết quả |
| --- | --- |
| Typecheck và production build | Đạt |
| Toàn bộ test Node/MySQL | 226/226 đạt |
| Playwright Chromium localhost sau lần sửa cuối | 4 đạt, 1 ca LAN chạy riêng |
| Playwright Chromium chế độ LAN | 5/5 đạt, dùng ngữ cảnh trình duyệt thứ hai |
| Playwright Chromium hồi quy checkout và khôi phục giỏ sau lần sửa cuối | 15/15 đạt |

Lượt hồi quy checkout đầu ghi nhận hai ca khôi phục giỏ cũ thất bại. Hai fixture được chỉnh để mô tả đơn cũ đúng hợp đồng và UI giữ nút khôi phục cho đơn cũ. Lượt sau chạy lại toàn bộ nhóm, có thêm ca xác nhận đơn hủy mới giữ giỏ và không hiện nút cộng lại.

### Kiểm chứng bổ sung ngày 22/12/2026

Đã chạy bản production trên máy Windows hiện tại với MySQL 8.0.46 tạm, chỉ lắng nghe trên loopback. Mỗi nhóm chạy trên dữ liệu thử riêng. Không đặt lại database đã có trên cổng 3306. `npm.cmd run build` và `npm.cmd run typecheck -- --incremental false` đạt. Một lệnh build chạy trùng bị khóa và một lần khởi động MySQL tạm chậm hơn thời gian chờ ban đầu. Sau khi tăng thời gian chờ khởi động, các lượt kiểm thử kết thúc với mã 0.

| Playwright | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| Hồi quy khi tắt demo | 55 đạt | 25 đạt, 30 bỏ qua | 25 đạt, 30 bỏ qua |
| Demo localhost | 4 đạt | 4 đạt | 4 đạt |

Tổng cộng 117 lượt đạt, 0 lỗi. Các ca dùng chung dữ liệu hoặc phiên quản trị được cấu hình chỉ chạy Chromium. Không chạy các ca gọi LLM thật hoặc chế độ LAN trong đợt localhost này.

- [x] Chạy `npm.cmd run test:e2e -- --project=<trình duyệt> --reporter=list` cho từng trình duyệt, tách các ca demo sang máy chủ cổng 3100 và đặt lại dữ liệu thử giữa các trình duyệt. Nhóm tắt demo chạy cổng 3196. Log cục bộ trong `.tmp/agy-demo/suite2.log` và `.tmp/agy-demo/demo-real.log`.
- [x] Chromium chờ đủ 5 phút theo thời gian thực bằng Playwright với `VNPAY_DEMO_REAL_TIMEOUT=1`. Giao dịch tự hết hạn, hiển thị thất bại, hoàn tồn, từ chối xác nhận muộn với HTTP 409 và giữ giỏ sau khi về trang chủ. Firefox và WebKit dùng hạn rút ngắn trên đơn thử. Cách chạy lại có trong [README](../../../README.md).

Đã chạy lại riêng ca hết hạn trên Chromium ở cổng 3197 sau khi bổ sung kiểm tra. MySQL lưu đúng 300.000 ms giữa lúc tạo và hết hạn. Thuộc tính `datetime` của đồng hồ sau khi tải lại khớp chính xác hạn trong MySQL. Lượt này đạt 1/1 trong 5,2 phút, ghi tại `.tmp/agy-demo/real-final.log` và không cộng vào 117 lượt ở bảng trên.

### Còn mở

- [ ] Nếu dùng máy khác khi báo cáo, chạy lại trên máy đó. Lượt 5 phút ở trên là kiểm thử tự động, chưa có xác nhận trình diễn thủ công.
- [ ] Nếu dùng tùy chọn LAN khi trình diễn, xác nhận quét QR bằng camera điện thoại thật. Lượt tự động dùng hai ngữ cảnh trình duyệt.

Các chỉnh sửa đang có trong working tree. Log kiểm chứng cục bộ nằm ở `.tmp/agy-demo/`, gồm `independent-node.log`, `final-localhost.log`, `independent-lan.log` và `final-checkout-browser.log`.
