# Kế hoạch refactor FORME theo SOLID

## Mục tiêu và phạm vi

Tách các phụ thuộc trong checkout, xác thực, vòng đời đơn và giao diện quản trị kho theo từng thay đổi có thể kiểm thử độc lập. Checkout cung cấp COD và chuyển khoản giả lập qua QR nội bộ. Khi chế độ giả lập không khả dụng, checkout chỉ cung cấp COD.

Quyết định tương thích của kế hoạch là giữ URL nội bộ, DTO và schema hiện có khi có thể. Giá trị `VNPAY` và đường dẫn `/payment/vnpay/...` có thể tiếp tục làm định danh tương thích cho dữ liệu và caller hiện hữu. Nhãn người dùng là **Chuyển khoản giả lập**. Giữ khả năng đọc lịch sử của dữ liệu cũ. Việc đổi định danh trong DB hoặc di trú dữ liệu nằm ngoài đợt này.

### Hiện trạng cần xử lý

- [CheckoutForm](../../../components/CheckoutForm.tsx) vẫn có nhánh chuyển ra cổng ngoài. [Order API](../../../lib/order-api.ts) nạp cấu hình cổng và truyền xuống [order repository](../../../lib/order-repository.ts), nơi tạo URL trong lúc ghi đơn và trừ tồn.
- [Xử lý chuyển khoản giả lập](../../../lib/vnpay-demo-payment.ts) đọc MySQL, tạo payload ký theo giao thức cũ, dựng request và gọi handler IPN trong cùng tiến trình. Luồng QR cần một đường gọi nghiệp vụ trực tiếp.
- [Auth service](../../../lib/auth-service.ts) nhận `PoolConnection` trong hợp đồng giao dịch. [Order lifecycle repository](../../../lib/order-lifecycle-repository.ts) chứa cả quy tắc chuyển trạng thái và thao tác ghi. [Trang quản trị kho](../../../app/admin/inventory/page.tsx) quản lý danh sách, form và request trong cùng component.

## Thứ tự thực hiện

### Tiến độ checkpoint thanh toán

Đã triển khai bước 1 và 2. Checkout chỉ đưa khách tới trang QR nội bộ. Endpoint callback cũ trả 404. Kết quả giả lập được kiểm tra và ghi trong giao dịch MySQL, kể cả xác nhận từ nút mô phỏng trên máy tính.

Typecheck và build pass. Có 34 test tích hợp đơn hàng và vòng đời đơn pass trên MySQL tạm, 34 test Node tập trung pass và 11 test Playwright Chromium pass bằng Chrome có sẵn. Hai bài Playwright QR dùng các ngữ cảnh trình duyệt riêng để mô phỏng thiết bị quét. Kiểm tra với điện thoại vật lý và toàn bộ suite vẫn là mục theo dõi.

### 0. Ghi nhận kết quả trước khi sửa

- [ ] Chạy `npm run typecheck`, `npm test` và `npm run test:vnpay-demo`. Dùng MySQL thử nghiệm riêng theo [hướng dẫn](../../../project-support/docs/test-database.md). Chạy các suite dùng chung fixture tuần tự. Ghi lại lỗi sẵn có và trường hợp chưa chạy.
- [x] Rà caller của URL tạo thanh toán, kết quả QR, trang kết quả, trạng thái đơn và script test. Ghi nhận các hợp đồng cần giữ cho dữ liệu cũ. Đánh dấu các test chỉ xác nhận hành vi chuyển ra cổng ngoài để điều chỉnh ở bước thay thế tương ứng.

**Nghiệm thu** — Có kết quả đối chiếu cho COD, checkout giả lập, QR, lịch sử đơn, auth và quản trị kho. Đo được hành vi hiện tại của giao dịch lỗi, gửi lại, quét hết hạn và xác nhận thất bại.

### 1. Tách thao tác tạo thanh toán giả lập khỏi checkout

Phụ thuộc bước 0. Dùng **Adapter** và **Dependency Injection** với hợp đồng nhỏ chỉ nhận mã giao dịch, số tiền và thời hạn cần thiết. Ghép adapter tại `order-backend.ts`. Adapter tạo địa chỉ nội bộ; repository giữ việc lưu lần thanh toán cùng giao dịch ghi đơn và cập nhật tồn. Chuyển xử lý cấu hình sang nơi ghép dependency. Cập nhật availability và checkout để lựa chọn giả lập chỉ xuất hiện khi được bật hợp lệ. Thay nhánh điều hướng ra cổng bằng điều hướng nội bộ đã kiểm soát, kể cả khi gặp URL đã lưu từ trước.

- [x] Khi tắt chế độ giả lập, UI chỉ hiển thị COD và API từ chối yêu cầu tạo thanh toán giả lập. Khi bật, checkout trả đường dẫn nội bộ và hiển thị nhãn **Chuyển khoản giả lập**.
- [x] Gửi lại cùng khóa đặt hàng trả về cùng đơn và mã giao dịch, trừ tồn đúng một lần. Yêu cầu lặp với nội dung khác vẫn báo xung đột. Nếu tạo lần thanh toán lỗi, ghi đơn và trừ tồn rollback cùng nhau.
- [x] Test tích hợp trong `orders.test.mjs` kiểm tra gửi lại, chạy đồng thời, rollback, và tương thích bản ghi cũ. Playwright kiểm tra COD và điều hướng từ form tới trang QR.

**Tệp chính** — `lib/order-api.ts`, `lib/order-backend.ts`, `lib/order-repository.ts`, `lib/payment-api.ts`, `components/CheckoutForm.tsx`.

### 2. Xử lý kết quả quét QR qua service giả lập

Phụ thuộc bước 1. Đưa xác nhận kết quả vào service nhận các thao tác đọc lần thanh toán và ghi kết quả đã chuẩn hóa. Dùng lại phần khóa bản ghi và ghi nguyên tử của repository. Route QR, route quét và route xác nhận giữ vai trò HTTP, kiểm tra quyền, token và ánh xạ response. Chuyển cấu hình khởi động demo sang cấu hình cục bộ. Rà các endpoint, fixture và cấu hình của giao thức cũ theo danh sách ở bước 0. Ngừng sử dụng từ đường chạy checkout và demo, xử lý phần còn lại khi đã kiểm tra caller tương thích.

- [x] Trình duyệt chủ đơn lấy QR, ngữ cảnh trình duyệt thứ hai mở liên kết trên LAN, xác nhận thành công và màn hình chủ đơn cập nhật `PAID`. Kết quả thất bại giữ đơn chờ xử lý theo quy tắc hiện tại. Xác nhận lặp hoặc đồng thời chỉ ghi thành công một lần.
- [x] Giữ hành vi với QR hết hạn hoặc bị sửa, sai chủ đơn và phản hồi riêng tư. Luồng demo chạy với MySQL thử nghiệm và cấu hình cục bộ.
- [x] Chạy `npm run test:vnpay-demo`, suite QR và các case tích hợp trạng thái thanh toán.
- [ ] Thử quét bằng camera điện thoại nếu có thiết bị LAN để kiểm tra.

**Tệp chính** — `lib/vnpay-demo-payment.ts`, `lib/payment-repository.ts`, `app/api/payments/vnpay/demo/`, `scripts/run-test-app.mjs`, `project-support/e2e/vnpay-demo.spec.ts`.

**Checkpoint thanh toán** — COD và QR giả lập qua UI/API. Các case tồn kho, gửi lại, rollback và cập nhật đồng thời đạt. Nếu rollback PR, dùng phiên bản tương thích với checkout giả lập hoặc tắt phương thức giả lập để giữ COD.

### 3. Đưa giao dịch xác thực về hợp đồng nghiệp vụ

Phụ thuộc bước 0. Dùng **Unit of Work** giới hạn trong auth. Service nhận các thao tác tài khoản và phiên đã gắn cùng giao dịch. Adapter MySQL giữ `PoolConnection` bên trong và được ghép tại `auth-server.ts`. Giữ ngữ nghĩa hàm công khai và thứ tự giới hạn đăng nhập trước xác minh mật khẩu.

- [x] Đăng ký ghi tài khoản và phiên cùng nhau. Lỗi ghi phiên rollback tài khoản. Lỗi xoay phiên khôi phục phiên cũ và bộ đếm đăng nhập trong giao dịch.
- [x] Kiểm thử đăng nhập mật khẩu, Google OAuth với phản hồi Google giả lập, tạo tài khoản quản trị và giới hạn đăng nhập đồng thời. 26 test tập trung pass trên MySQL thử nghiệm riêng, cùng với typecheck.

**Tệp chính** — `lib/auth-service.ts`, `lib/auth-repository.ts`, `lib/auth-server.ts`, hợp đồng auth trong `lib/backend-contracts.ts`.

### 4. Tách quy tắc chuyển trạng thái đơn

Phụ thuộc bước 2 để dùng hợp đồng trạng thái thanh toán đã ổn định. Trích hàm thuần quyết định chuyển trạng thái từ trạng thái đơn, trạng thái thanh toán, vai trò và yêu cầu. Repository lấy trạng thái dưới khóa, gọi hàm, sau đó ghi và hoàn tồn trong cùng giao dịch. Giữ thứ tự khóa và kiểm tra quyền sở hữu.

- [x] Bảng kiểm thử `decideOrderLifecycle` xác nhận quyền, chuyển trạng thái, ghi nhận COD và điều kiện xử lý đơn chuyển khoản giả lập.
- [x] Các ca hủy lặp, hủy đồng thời, biến thể đã bị xóa, lỗi giữa giao dịch và hoàn tồn theo đúng màu, size đều pass. Tổng cộng 44 test tập trung pass trên MySQL thử nghiệm riêng.

**Tệp chính** — `lib/order-lifecycle.ts`, `lib/order-lifecycle-repository.ts`, `project-support/tests/order-lifecycle-rules.test.mjs`, `project-support/tests/order-lifecycle.test.mjs`.

### 5. Tách danh sách và form trong trang quản trị kho

Phụ thuộc bước 0. Tách custom hook cho danh sách, tìm kiếm, phân trang và hủy request cũ. Tách component form cho mặt hàng, màu, size và ảnh. Page điều phối việc chọn mục, lưu hoặc xóa và tải lại danh sách.

- [x] Thêm, sửa, xóa, tìm kiếm, phân trang và hiển thị lỗi đã được kiểm thử. Khi đổi truy vấn, hook hủy yêu cầu cũ và chỉ áp dụng kết quả còn hiệu lực.
- [x] Build, typecheck, 15 test kho và 5 test Playwright Chromium trong `admin-workflows.spec.ts` pass trên môi trường MySQL thử nghiệm riêng. Luồng sửa đã kiểm tra giữ ảnh, giữ dữ liệu đang nhập khi lưu lỗi và tải lại danh sách sau khi lưu.

**Tệp chính** — `app/admin/inventory/page.tsx`, `app/admin/inventory/useInventoryList.ts`, `app/admin/inventory/InventoryProductForm.tsx` và `project-support/e2e/admin-workflows.spec.ts`.

## Review theo SOLID

| Nguyên lý | Điều kiện kiểm tra |
| --- | --- |
| SRP | Route xử lý HTTP, service điều phối nghiệp vụ, adapter chuyển đổi dữ liệu, repository sở hữu thao tác SQL và khóa. |
| OCP | Có thể thay adapter tạo thanh toán hoặc nguồn dữ liệu test qua điểm ghép dependency, giữ logic checkout. |
| LSP | Các implementation giữ cùng ngữ nghĩa với trường hợp thiếu dữ liệu, xung đột và lỗi ghi. Test DB kiểm chứng rollback và khóa thực tế. |
| ISP | Interface chỉ chứa thao tác caller cần, ví dụ tạo, đọc trạng thái hoặc xác nhận thanh toán. |
| DIP | Service nhận hợp đồng nghiệp vụ. Kiểu MySQL và cấu hình môi trường được xử lý phía adapter. |

## Hoàn tất

- [x] Chạy `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e` và `npm run test:vnpay-demo` với MySQL thử nghiệm riêng.
- [x] Cập nhật mô tả kiến trúc, hướng dẫn chạy demo và kết quả hồi quy. Kiểm tra quét QR bằng camera điện thoại được theo dõi ở bước 2.

### Kết quả hồi quy toàn dự án

- Typecheck và build pass. `npm test` đạt 213/213 sau khi môi trường MySQL tạm có cả `forme_test` và `forme_dev` để chạy ca kiểm tra chặn down migration.
- Playwright đạt 102 ca pass và 72 ca skip theo điều kiện của suite trên Chromium, Firefox và WebKit. Lần chạy chung ghi nhận 80 ca pass, gồm hai ca API Firefox. Các lỗi còn lại đều do Firefox không khởi động được trong sandbox Windows. Chạy lại riêng nhóm Firefox ngoài sandbox đạt 24 pass và 34 skip.
- Lệnh `npm run test:vnpay-demo` đạt 2/2 qua LAN. Thiết bị quét được mô phỏng bằng ngữ cảnh trình duyệt riêng. Các ca dùng LLM thật là chế độ demo tùy chọn.
