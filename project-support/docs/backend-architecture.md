# Backend và SOLID

Đối chiếu tiếp tục ngày 28/10/2026 theo **SRS 1.5**. MVC ở đây là ranh giới trách nhiệm của Next.js, không phải yêu cầu đổi tên thư mục: View gồm `app/**/page.tsx` và `components/`; Controller gồm `app/api/**/route.ts` và các HTTP adapter `lib/*-api.ts`; Model gồm service, hợp đồng và repository. `lib/backend.ts` ghép implementation mặc định.

Vòng đời COD dùng `order-lifecycle.ts` (hợp đồng, parser, service và quyền thao tác), `order-lifecycle-repository.ts` (chuyển trạng thái và hoàn tồn trong giao dịch), `order-lifecycle-api.ts` (phiên/quyền, cùng nguồn, validation, ánh xạ HTTP). Quy tắc chuyển trạng thái còn nằm trong repository để kiểm tra trạng thái và ghi/hoàn tồn nguyên tử. Vì vậy không tuyên bố mọi nghiệp vụ đã độc lập hoàn toàn với lưu trữ; chưa cần thêm tầng chỉ để đổi vị trí code.

Backend giữ nguyên URL, dữ liệu trả về, mã HTTP, cookie, phân quyền và các giới hạn hiện có. Cấu trúc được tách bằng module và interface TypeScript; không cần framework DI hoặc cây kế thừa.

```mermaid
flowchart LR
  Route[Next.js route] --> HTTP[HTTP adapter]
  HTTP --> Service[Auth / Inventory / Catalog / Order service]
  Service --> Port[Interface nhỏ theo trách nhiệm]
  Port --> MySQL[MySQL repository async]
  Port --> Images[Sharp image encoder]
  MySQL --> Database[Pool, transaction và migration]
  Wiring[backend.ts: ghép dependencies] -.-> Service
```

| Nguyên tắc | Áp dụng trong code |
| --- | --- |
| Single Responsibility | `auth-api.ts`, `inventory-api.ts`, `store-catalog.ts` xử lý HTTP. Các file `*-service.ts` xử lý nghiệp vụ. `*-repository.ts` chứa SQL, `database.ts` quản lý kết nối/migration, `image-encoder.ts` kiểm tra và chuyển ảnh. |
| Open/Closed | `createAuthService`, `createInventoryService`, `createInventorySubmissionParser`, `createCatalogService` nhận dependencies. Có thể cung cấp adapter tuân thủ interface mà không sửa service. |
| Liskov Substitution | Test double và repository MySQL cùng tuân thủ hợp đồng dữ liệu, trường hợp không tìm thấy và lỗi ghi. Kiểm tra xác nhận giữ thứ tự phiên đăng nhập, không lộ dữ liệu riêng, giới hạn tồn màu và rollback nguyên giao dịch. Không tạo hệ thống kế thừa chỉ để có lớp cha/con. |
| Interface Segregation | Tách `UserRepository`, `SessionRepository`, `LoginAttemptRepository`, `PasswordHasher`; kho tách đọc, ghi, đọc màu, đọc ảnh và danh mục bán hàng. Danh mục chỉ cần `CatalogReader`, không cần quyền ghi kho. |
| Dependency Inversion | Service dùng interface trong `backend-contracts.ts`, không import MySQL, Next.js hoặc Sharp. `backend.ts` là nơi ghép service với implementation mặc định. |

## Trách nhiệm các file

- `session-config.ts`: tên và thời hạn cookie, dùng chung giữa lưu phiên và HTTP.
- `http.ts`: JSON có giới hạn dung lượng, kiểm tra cùng nguồn, đọc cookie và phản hồi lỗi.
- `auth-api.ts`: đọc/kiểm tra yêu cầu tài khoản, ánh xạ kết quả đăng nhập sang HTTP và đặt cookie an toàn.
- `auth-service.ts`: đăng ký khách hàng, kiểm tra quyền tạo tài khoản, xác minh mật khẩu, xoay phiên và xử lý kết quả giới hạn đăng nhập.
- `auth-repository.ts`: lưu/đọc tài khoản, hồ sơ admin, phiên và lần đăng nhập sai bằng truy vấn MySQL tham số hóa. Lỗi trùng email được ánh xạ sang `DuplicateEmailError` tại adapter, không dò thông báo driver trong HTTP.
- `inventory-images.ts`: đọc multipart/JSON có giới hạn, chuyển payload sang parser nghiệp vụ.
- `inventory-service.ts`: điều phối kho và kiểm tra màu, danh sách size không trùng, số lượng/ngưỡng từng size, tổng tồn, quyền sở hữu ảnh được giữ lại.
- `inventory-repository.ts`: SQL và giao dịch ghi hàng/màu/ảnh; chỉ commit sau khi toàn bộ thao tác thành công.
- `catalog-service.ts`: tạo dữ liệu bán hàng từ kho, ảnh và tồn theo màu; giữ ngưỡng cảnh báo trong phần quản trị.
- `orders.ts`: hợp đồng đơn, kiểm tra thông tin giao hàng/lựa chọn, điều phối đặt hàng qua `OrderRepository`.
- `order-api.ts`: kiểm tra phiên khách hàng/cùng nguồn, giới hạn JSON và ánh xạ lỗi đặt hàng sang HTTP.
- `order-repository.ts`: lưu đơn COD và ảnh chụp dòng hàng, trừ tồn đúng màu + size/cập nhật tổng màu và hàng trong cùng giao dịch; chống gửi lại yêu cầu làm trừ kho hai lần.
- `order-history.ts`: DTO đọc lịch sử, kiểm tra query/ngày UTC+7, lấy phạm vi khách từ phiên qua service nhận `OrderHistoryReader`.
- `order-history-repository.ts`: truy vấn theo chủ đơn/ngày, phân trang/thứ tự ổn định, đọc snapshot và whitelist thông tin người mua dành cho admin; không đọc từ kho.
- `order-history-api.ts`: kiểm tra phiên/vai trò trước query, dùng lỗi cùng chuẩn và phản hồi không cache; không thay đổi adapter đặt đơn.
- `sales-reports.ts`: hợp đồng, bộ lọc ngày dùng chung lịch sử, tổng hợp BigInt/giá vốn quy ước 60%, nhóm thời gian/sản phẩm và phân trang; không tính phí giao hàng vào lợi nhuận.
- `sales-report-repository.ts`: đọc đơn/dòng trong snapshot MySQL `REPEATABLE READ`, không join kho hoặc tài khoản khách, và chuyển chuỗi BIGINT trực tiếp sang BigInt.
- `sales-report-api.ts`: chặn sai quyền trước validation/đọc dữ liệu, JSON/PDF private no-store và lỗi tổng vượt số nguyên an toàn.
- `stock-alerts.ts`/`stock-alert-api.ts`: đọc cảnh báo kho qua interface riêng, kiểm tra trang/vai trò và phản hồi private/no-store. `stockAlertReader` trong `sales-report-repository.ts` lọc tồn từng size nhỏ hơn hoặc bằng ngưỡng trong snapshot đọc; độc lập thời gian đơn hàng.
- `sales-report-pdf.ts`: render báo cáo đã tính sẵn thành PDF A4 có font tiếng Việt cục bộ; không có công thức tiền riêng hoặc yêu cầu mạng.
- `database.ts`: tạo pool `mysql2/promise`, giữ BIGINT dạng chuỗi, chạy migration SQL đánh số thứ tự và cung cấp `withTransaction` dùng cùng connection.
- `backend.ts`: ghép dependencies, khởi tạo service. Kết nối database vẫn được mở khi có thao tác dữ liệu, không mở chỉ vì import module.

`auth-server.ts` và các export cũ trong `inventory-images.ts` vẫn giữ để các route, layout, script và kiểm tra hiện có tiếp tục hoạt động. Script quản trị và seed dùng `database.ts` trực tiếp vì đây là các thao tác dữ liệu trên máy chủ, không phải HTTP.

## Hợp đồng và kiểm tra

Repository hiện dùng Promise và truy vấn MySQL tham số hóa. Interface giữ semantics cũ: `update` trả `null` khi không có hàng, `delete` trả boolean, `ownedImage` chỉ trả ảnh thuộc đúng hàng. `CatalogReader.published()` chỉ trả hàng có ít nhất một màu và ảnh; mỗi màu có tên duy nhất trong hàng. BIGINT được kiểm tra trước khi chuyển sang DTO number; không đưa thông tin hồ sơ admin hoặc hash mật khẩu vào DTO công khai.

Hasher/encoder chạy bất đồng bộ. Mật khẩu không có tài khoản vẫn được hash để giữ hành vi chống dò tài khoản. `LoginAttemptRepository.reserve` kiểm tra và giữ lượt đăng nhập trong transaction MySQL trước khi hash/xác minh, chặn lượt thứ 11 kể cả gửi đồng thời; đăng nhập thành công xóa bộ đếm. Service nhận hàm `transaction` do composition root ghép với `withTransaction`: tạo khách và phiên cùng giao dịch; xóa phiên cũ/tạo phiên mới cùng giao dịch, lỗi ghi giữ phiên cũ. Không giữ giao dịch trong khi chờ hash mật khẩu. Checkout/COD khóa dòng theo thứ tự xác định để chống oversell và hoàn tồn lặp. Kiểm tra quyền, cùng nguồn, dung lượng, loại ảnh, số nguyên và giới hạn tồn được giữ nguyên.

Chạy `npm test`, `npm run typecheck`, `npm run build`. Các bài kiểm tra API cũ được giữ nguyên; `project-support/tests/backend-services.test.mjs` kiểm tra việc thay dependency và rollback khi ghi lỗi. Kết quả thực chạy và giới hạn nghiệm thu nằm trong `REQUIREMENTS-TRACEABILITY.md`.
