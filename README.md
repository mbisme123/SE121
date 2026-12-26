# SE102 — FORME Clothing Store

Ứng dụng cửa hàng quần áo tiếng Việt dùng Next.js App Router, TypeScript, CSS và MySQL 8. Trang bán hàng lấy sản phẩm từ kho; khách hàng có thể đặt đơn thanh toán tiền mặt khi nhận hàng (COD).

Yêu cầu chuẩn: [SRS](project-support/docs/SRS.md). Kiểm chứng từng ca: [ma trận truy vết](project-support/docs/REQUIREMENTS-TRACEABILITY.md), [testcase](project-support/docs/TEST-CASES.md). SPEC cũ và DOCX tổng hợp là nguồn lịch sử/bản xuất cũ.

## Chạy

Yêu cầu Node.js 24+ và MySQL 8.0.16+. Sao chép `.env.example` thành `.env.local`, giữ database phát triển và kiểm thử tách biệt (`forme_dev`/`forme_test`), rồi khởi động MySQL bằng Docker hoặc MySQL Server 8/Workbench.

```sh
npm install
docker compose up -d mysql
npm run db:test:setup
npm run dev
```

Nếu dùng MySQL Server 8/Workbench thay Docker, tạo hai database `forme_dev` và `forme_test`, cấp quyền cho tài khoản dự án, rồi chạy lần lượt các file `database/migrations/*.up.sql` trên `forme_dev`. `npm run db:test:setup` tự chạy migration và tạo fixture cho `forme_test`; không dùng database vận hành làm database test.

Mở http://localhost:3000. Bản production: `npm run build`, sau đó `npm start`.

## Đã có

- Lọc nam/nữ và loại sản phẩm, tìm tên, sắp xếp theo giá.
- Xem sản phẩm trong dialog, chọn size/màu, thêm vào giỏ.
- Giỏ lưu localStorage; tăng/giảm/xóa, phí giao hàng dự kiến và ngưỡng miễn phí.
- Đăng ký khách hàng, đăng nhập/đăng xuất và khôi phục phiên bằng MySQL.
- Hai quyền `CUSTOMER`/`ADMIN`; `/admin` kiểm tra quyền ở server và hiển thị báo cáo bán hàng từ đơn thực.
- Admin tạo tài khoản khách hàng/admin tại `/admin/users/new`; email phải có đuôi `@gmail.com`, mật khẩu tối thiểu 8 ký tự.
- Kho hàng tại `/admin/inventory`: thêm, sửa, xóa có xác nhận, tìm kiếm không dấu và phân trang; lưu tên, loại, số lượng, giá VNĐ, vải may và lưu ý sử dụng vào MySQL.
- Mật khẩu băm bằng scrypt, phiên cookie HttpOnly, giới hạn đăng nhập sai, kiểm tra same-origin và security headers.
- Quên mật khẩu qua email SMTP cho tài khoản khách hàng (`CUSTOMER`) đăng ký bằng mật khẩu: `/account` → `/account/forgot-password` → email có nút **Xác nhận đặt lại mật khẩu** → `/account/reset-password` → đăng nhập lại. Tài khoản chỉ dùng Google giữ nguyên đăng nhập Google; `ADMIN` nằm ngoài phạm vi tự đặt lại qua email.
- Thanh điều hướng dùng chung luôn hiển thị khi cuộn; tài khoản ở `/account`, giỏ hàng ở `/cart`.
- Khách đăng nhập thành công được chuyển thẳng tới danh sách mua sắm; phiên đã đăng nhập khi mở `/account` cũng chuyển về cửa hàng (admin về `/admin`). Khám phá/Nữ/Nam trên header cuộn đến danh sách và chọn đúng nhóm, kể cả khi đi từ trang khác; liên kết giữ nhóm sau khi tải lại trang.
- Menu ba gạch dùng chung trên các trang cửa hàng/tài khoản/giỏ và trang admin. Khách có Cửa hàng, Lịch sử mua hàng, Giỏ hàng, Đăng xuất; admin có thêm lịch sử toàn cửa hàng cùng các mục quản trị. Menu đóng bằng Escape/bấm ngoài và giữ thao tác bàn phím trong menu khi mở.
- Đặt đơn COD: lưu thông tin giao hàng, giá và sản phẩm; trừ tồn đúng màu trong một giao dịch, xóa giỏ sau khi xác nhận thành công.
- Vòng đời COD: khách hủy đơn đang chờ; admin xác nhận, chuyển giao hàng, hoàn tất, hủy đơn hợp lệ và xác nhận đã thu tiền sau khi giao.
- Event giảm giá: admin tạo/sửa/bật/tắt/xóa chương trình, banner và phần trăm theo sản phẩm; cửa hàng tự áp dụng giá theo lịch và yêu cầu khách xác nhận lại khi giá đổi.
- Layout desktop/mobile, keyboard focus, native modal dialog và reduced motion.

Giao diện dùng font Noto Sans tiếng Việt lưu tại `public/fonts/` cùng giấy phép OFL; ảnh giới thiệu nằm trong `public/images/`, ảnh hàng hóa lấy từ MySQL. Font và ảnh giới thiệu không cần kết nối dịch vụ bên ngoài. Ảnh/màu là dữ liệu demo, không phải SKU bán thật. Giá và tồn khi đặt đơn do máy chủ quyết định.

Giao diện dùng chung màu xanh FORME và nền sáng cho cửa hàng, tài khoản, giỏ và khu quản trị. Trang chủ có ảnh sản phẩm tương tác, chuyển động xuất hiện khi cuộn và phản hồi nhấn/hover. Menu và dialog dùng chuyển động ngắn, giữ điều hướng bàn phím bằng dialog gốc. `prefers-reduced-motion` bỏ chuyển động; dữ liệu báo cáo và các tab thay đổi ngay, không chờ hiệu ứng.

## Tạo tài khoản quản trị

Đăng ký trên web luôn tạo khách hàng. Tạo quản trị viên từ máy chủ bằng biến môi trường:

```powershell
$env:ADMIN_NAME="Quản trị FORME"
$env:ADMIN_EMAIL="forme.demo.admin@gmail.com"
$env:ADMIN_PASSWORD="thay-bang-mat-khau-dai-an-toan"
npm run create-admin
Remove-Item Env:ADMIN_PASSWORD
```

Dữ liệu nằm trong database được chỉ định bởi `DATABASE_URL`. Khi triển khai thật, bắt buộc dùng HTTPS, secret riêng và quy trình sao lưu/khôi phục MySQL đã kiểm chứng.

## Quên mật khẩu qua email (SMTP)

Tính năng áp dụng riêng cho khách hàng (`CUSTOMER`) có đăng nhập mật khẩu (`password_login_enabled = 1`). Tài khoản mới tạo bằng Google OAuth được đánh dấu `password_login_enabled = 0` và tiếp tục đăng nhập bằng Google; tài khoản đã đăng ký mật khẩu rồi liên kết Google vẫn giữ `password_login_enabled = 1`. Dữ liệu cũ trước migration `007_password_reset` mặc định `password_login_enabled = 1` để không khóa tài khoản mật khẩu hiện có. `ADMIN` không đặt lại mật khẩu qua luồng công khai này.

**Nâng cấp migration `007` và backfill dữ liệu cũ (nên thực hiện trước khi bật SMTP thật):**

1. Chạy `database/migrations/007_password_reset.up.sql` trên database mục tiêu (idempotent).
2. **Giới hạn lịch sử**: schema trước `007` không lưu phương thức đăng ký hay Google `sub`, và tài khoản Google trước `007` dùng cùng định dạng hash `scrypt` như tài khoản mật khẩu. **Không tự suy diễn tài khoản Google-only từ `password_hash` hay định dạng email**, và không gán nhầm các tài khoản mật khẩu đã liên kết Google. Nếu không có danh sách Google-only trước `007` đã xác minh, giữ nguyên mặc định `password_login_enabled = 1` và ghi nhận giới hạn này cho bản ghi cũ.
3. Nếu có **danh sách email Google-only trước `007` đã xác minh**, đối chiếu số dòng trước/sau bằng truy vấn đọc trước khi cập nhật (thay placeholder bằng danh sách đã xác minh):

```sql
-- 1) Đọc đối chiếu số dòng khớp trước khi cập nhật
SELECT COUNT(*) AS matched_before
FROM users
WHERE role = 'CUSTOMER' AND password_login_enabled = 1
  AND email IN ('google.only1@gmail.com', 'google.only2@gmail.com');

-- 2) Backfill chỉ đúng các tài khoản Google-only đã xác minh
UPDATE users
SET password_login_enabled = 0
WHERE role = 'CUSTOMER' AND password_login_enabled = 1
  AND email IN ('google.only1@gmail.com', 'google.only2@gmail.com');

-- 3) Đọc đối chiếu lại sau khi cập nhật
SELECT COUNT(*) AS matched_after
FROM users
WHERE role = 'CUSTOMER' AND password_login_enabled = 0
  AND email IN ('google.only1@gmail.com', 'google.only2@gmail.com');
```

**Cấu hình trong `.env.local` (không commit secret):**

- `APP_BASE_URL`: origin tin cậy để tạo liên kết đặt lại (không lấy từ `Host` header; bắt buộc `https://` ở production).
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_REQUIRE_TLS`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`: thông tin máy chủ SMTP cho Nodemailer (`SMTP_REQUIRE_TLS` tự mặc định `true` cho host ngoài loopback trên cổng `587`).
- `TRUST_PROXY`: để `0` mặc định; chỉ bật `1` khi chạy sau reverse proxy tin cậy để đọc IP giới hạn tần suất (`3` lần/email/15 phút, tối thiểu cách nhau `60` giây, `10` lần/IP/15 phút).

Khi phát triển/kiểm thử cục bộ, trỏ `SMTP_HOST=127.0.0.1` tới Mailpit (ví dụ cổng `1025`, để trống `SMTP_USER`/`SMTP_PASS`, `SMTP_SECURE=false`) hoặc bộ thu SMTP cục bộ trong test, không gửi email thật. Để gửi mail thật, cần hoàn tất bước migration/backfill ở trên, cấu hình SMTP hợp lệ (`SMTP_SECURE=true` cổng `465` hoặc STARTTLS cổng `587` với `SMTP_REQUIRE_TLS=true`), `SMTP_FROM` đã xác minh và `APP_BASE_URL` HTTPS truy cập được.

## Email xác nhận đơn hàng và vận chuyển (Outbox)

Hệ thống tái sử dụng hạ tầng SMTP Nodemailer và bảng MySQL Transactional Outbox (`database/migrations/008_order_email_outbox.up.sql`, khóa duy nhất `(order_id, event_type)`) để gửi tối đa 2 mốc email tiếng Việt tới chủ đơn (`orders.user_id → users.email`) kèm nút **Xem lịch sử mua hàng** (`/account/orders` dựng từ `APP_BASE_URL` tin cậy):

- **Đặt hàng COD** (`ORDER_CONFIRMED_COD`): ghi outbox cùng transaction khi tạo mới đơn COD lần đầu (`FORME – Đặt hàng thành công`).
- **Chuyển khoản thành công** (`ORDER_PAID_TRANSFER`): ghi outbox cùng transaction khi đơn chuyển khoản lần đầu chuyển sang `PAID` (`FORME – Thanh toán thành công`). Đơn chuyển khoản chưa thanh toán, hết hạn hoặc bị hủy không nhận email mua hàng.
- **Đang vận chuyển** (`ORDER_SHIPPING`): ghi outbox cùng transaction khi admin lần đầu chuyển đơn sang `SHIPPING` — áp dụng cho COD (`CONFIRMED → SHIPPING`), chuyển khoản mới (`PENDING + PAID → SHIPPING`) và chuyển khoản cũ (`CONFIRMED + PAID → SHIPPING`) (`FORME – Đơn hàng đang được vận chuyển`). Đơn cũ trước migration `008` không gửi bù email mua hàng, nhưng vẫn gửi khi phát sinh mốc vận chuyển mới.

Khởi chạy tiến trình gửi email độc lập (quét mỗi 15 giây theo `ORDER_EMAIL_POLL_INTERVAL_MS`, không giữ transaction SQL qua SMTP, retry sau `1 / 5 / 15 / 60` phút rồi đánh dấu `FAILED`):

```sh
npm run worker:order-emails
```

Các lệnh vận hành khác:

- Quét một lượt rồi thoát: `npm run worker:order-emails:once`
- Xem số bản ghi theo trạng thái (`PENDING`/`PROCESSING`/`SENT`/`FAILED`): `npm run worker:order-emails -- --status`
- Đưa bản ghi `FAILED` quay lại hàng đợi để gửi lại thủ công: `npm run worker:order-emails:retry-failed` (có thể lọc `-- --order-id <id>` hoặc `-- --event-type ORDER_SHIPPING`)

**An toàn & phân biệt môi trường chạy worker:**

- **Môi trường phát triển / vận hành (`forme_dev` hoặc DB thật dùng Gmail/SMTP thật)**: sau khi áp dụng migration `007` và `008`, cả ứng dụng (`npm run dev` / `npm start`) và worker độc lập (`npm run worker:order-emails`) đều tự nạp cùng `.env.local` (`DATABASE_URL`, `APP_BASE_URL`, `SMTP_*`), bảo đảm worker đọc đúng bảng `order_email_outbox` của ứng dụng và giữ nguyên luồng quên mật khẩu.
- **Môi trường thử nghiệm & demo chuyển khoản (`npm run demo:vnpay` / `forme_test`)**: `demo:vnpay` chạy trên `TEST_DATABASE_URL` (`_test`) với `VNPAY_DEMO=1` và không tự khởi động worker gửi email đơn hàng. Khi chạy với database kết thúc `_test`, `NODE_ENV=test` hoặc `VNPAY_DEMO=1`, tầng gửi SMTP tự động chặn mọi `SMTP_HOST` ngoài loopback (`127.0.0.1`/`localhost`), kể cả khi `.env.local` đang cấu hình Gmail. Nếu muốn thử worker trên `forme_test`, cần chạy worker với `DATABASE_URL` trỏ sang `TEST_DATABASE_URL`, đặt `SMTP_HOST=127.0.0.1` + `SMTP_PORT=1025` (Mailpit/SMTP capture cục bộ) và xóa `SMTP_USER`/`SMTP_PASS`.
- **Giới hạn giao nhận SMTP**: khóa duy nhất `(order_id, event_type)` và `FOR UPDATE SKIP LOCKED` ngăn gửi trùng do retry ứng dụng hoặc nhiều worker chạy song song; tuy nhiên giao nhận SMTP vẫn là *at-least-once* (nếu worker dừng sau khi máy chủ SMTP đã nhận thư nhưng trước khi ghi `SENT`, thư có thể được gửi lại sau khi hết lease). Mỗi thư gắn `Message-ID` ổn định theo `(order_id, event_type)` để hỗ trợ đối soát.

Backup logic dùng `npm run db:backup`; diễn tập với database thử dùng `npm run db:test:backup` và `npm run db:test:restore -- --input <file>`. Restore tự động chỉ nhận database `_test`/`_dev`. Hướng dẫn và kết luận production: [project-support/docs/production-readiness.md](project-support/docs/production-readiness.md).

Kho hàng chỉ dành cho admin. Trang bán hàng và giỏ hàng lấy tên, giá, tồn kho, màu và ảnh trực tiếp từ kho qua API đọc công khai `/api/catalog`. Hàng có ít nhất một màu/ảnh sẽ hiện trên cửa hàng; hàng hết tồn được hiển thị nhưng không thể thêm vào giỏ. Khi chọn màu, ảnh chi tiết và ảnh trong giỏ đổi đúng màu đó. Thay đổi kho được tải lại khi mở trang hoặc khi quay lại cửa sổ trình duyệt. API `/api/admin/inventory` hỗ trợ GET (tham số `q`, `page`) và POST; `/api/admin/inventory/[id]` hỗ trợ PATCH (toàn bộ thông tin hàng) và DELETE. Các API ghi vẫn yêu cầu admin và kiểm tra cùng nguồn.

Biểu mẫu thêm/sửa hàng có danh sách 7 màu: Đen, Trắng, Đỏ, Xanh dương, Xanh lá, Hồng và Vàng. Mỗi màu có một ảnh JPEG/PNG/WebP tối đa 5 MB, tổng tệp dưới 25 MB. Ảnh được kiểm tra, chuyển sang WebP và lưu dạng BLOB trong MySQL. Ảnh bán hàng có đường dẫn đọc công khai `/api/catalog/images/[id]`; đường dẫn quản trị vẫn được bảo vệ. Khi sửa, ảnh cũ được giữ nếu không tải ảnh mới. POST/PATCH nhận multipart với trường `data` chứa JSON và các tệp `image-0`, `image-1`…; yêu cầu JSON cũ vẫn được hỗ trợ.

Tạo 30 hàng mẫu với 34 ảnh studio tạo bằng công cụ Imagegen tích hợp: `npm run seed-catalog`. Ảnh WebP và toàn bộ prompt nằm trong `assets/catalog/`; dữ liệu được nhập vào MySQL. Lệnh chạy lại sẽ bỏ qua mã hàng mẫu đã có, giữ nguyên hàng và tài khoản hiện tại. Bản sao database vẫn cần sao lưu riêng, không đưa lên Git.

Mỗi màu có danh sách size S/M/L/XL. Mỗi size có số lượng và ngưỡng cảnh báo riêng (số nguyên từ 0 đến 1.000.000; tổng mỗi hàng không quá 1.000.000). Kho hiển thị cảnh báo cho size có tồn nhỏ hơn hoặc bằng ngưỡng. Một màu cần ít nhất một size, không được trùng size trong cùng màu. Tổng tồn màu/hàng tự cộng từ các size; khi sửa tồn, ảnh cũ được giữ nguyên.

API bán hàng trả `colorQuantities` tổng theo màu và `colorSizeQuantities` dạng `{ "Đen": { "M": 2, "L": 3 } }`. Chọn màu sẽ đổi ảnh và danh sách size đúng màu đó. Size hết hàng không thể thêm vào giỏ; giỏ giới hạn riêng từng màu + size, không dùng tồn của size khác. Ngưỡng cảnh báo chỉ trả ở API quản trị. API quản trị nhận `colors[].sizes: [{ size, quantity, warningQuantity }]`; số lượng tổng cấp màu/hàng được tính trên máy chủ. Sửa chỉ thông tin hàng không gửi màu sẽ giữ tồn và ngưỡng của mọi size.

Khi nâng cấp dữ liệu cũ chưa có size thực tế, `inventory_color_sizes` được bổ sung và tồn/ngưỡng mỗi màu được gán vào size M. Không đổi tổng tồn, ảnh, tài khoản hoặc các đơn cũ; chạy lại không ghi đè phân bố size đã sửa. Admin cần mở Sửa để phân bố lại size theo hàng thực tế. Yêu cầu API cũ chỉ gửi tồn/ngưỡng cấp màu vẫn được nhận như một size M; trường cảnh báo cấp màu chỉ giữ để tương thích, cảnh báo mới dùng `sizes[].warningQuantity`. Seed mới chia tồn mẫu đều giữa S/M/L/XL, giữ tổng; seed lại bỏ qua hàng đã có. Giới tính là trường Nam/Nữ/Unisex độc lập; migration chỉ suy từ hậu tố tên một lần cho dữ liệu cũ.

## Đặt hàng tiền mặt

Khách đăng nhập tài khoản `CUSTOMER`, vào `/cart`, điền tên, số điện thoại và địa chỉ, rồi xác nhận đặt hàng. Tiền mặt được trả khi nhận hàng; đơn mới có `payment_method = CASH`, `payment_status = PENDING` và `orderStatus = PENDING`. Khách được hủy đơn khi còn chờ; admin chuyển tuần tự PENDING → CONFIRMED → SHIPPING → DELIVERED, hủy ở trạng thái cho phép và chỉ xác nhận PAID sau khi giao. Hủy hoàn tồn đúng biến thể một lần; báo cáo loại đơn đã hủy.

`POST /api/orders` yêu cầu cookie phiên và cùng nguồn, nhận `idempotencyKey` (UUID), `paymentMethod: CASH`, `fullName`, `phone`, `address`, `items: [{ productId, color, size, quantity }]`. Giới hạn 50 lựa chọn, số lượng nguyên 1–10 mỗi lựa chọn và JSON tối đa 20 KB. Máy chủ tự lấy giá từ kho; phí giao hàng 30.000đ, miễn phí từ 699.000đ. Tổng từ client không được tin cậy.

Giao dịch MySQL khóa các dòng liên quan bằng `SELECT ... FOR UPDATE`, lưu `orders`/`order_items`, trừ tồn đúng màu + size có điều kiện và cập nhật tổng tồn màu/sản phẩm. Thiếu bất kỳ size nào sẽ rollback toàn bộ đơn. Sản phẩm/tên/màu/size/giá được chụp vào dòng đơn nên lịch sử vẫn được giữ khi hàng hoặc size bị sửa/xóa. Gửi lại cùng mã và cùng nội dung trong tài khoản trả đơn đã tạo, không trừ lại; cùng mã với nội dung khác trả 409. Trước khi gửi, giao diện lưu payload và khóa vào `sessionStorage` theo tài khoản để có thể tải lại và thử đúng yêu cầu cũ khi mất phản hồi; không chuyển yêu cầu đang chờ sang tài khoản khác.

## Báo cáo bán hàng và PDF

Dữ liệu mẫu báo cáo/lịch sử: `npm run seed-orders` thêm 30 đơn cho mỗi tài khoản CUSTOMER có email `forme.demo.*@gmail.com`, dùng tên/giá/màu/size từ hàng đang có và lưu snapshot giá bán mẫu. Các đơn trải từ ngày chạy lần đầu về 480 ngày trước, gồm COD PENDING và phí giao hàng theo giá trị đơn. Mã `demo-order-v1-*` giúp nhận diện; chạy lại bỏ qua đơn đã có, không đổi mật khẩu, đơn cũ hoặc tồn kho. Seed chỉ nhận database có tên kết thúc `_dev` hoặc `_test`, chạy trong transaction và không thay tồn kho. Đây là dữ liệu mô phỏng được cộng vào báo cáo, không phải giao dịch thực tế; không chạy seed ở môi trường bán hàng thật.

Admin mở `/admin` hoặc mục “Báo cáo bán hàng”. Mặc định là hôm nay theo UTC+7; chọn ngày, tháng, năm hoặc khoảng ngày và nhóm theo ngày/tháng/năm. Thẻ tổng/bảng thời gian luôn tính toàn bộ kết quả; bảng sản phẩm phân trang 20. Giá vốn quy ước là `round(unit_price * 3 / 5)` theo mỗi đơn vị trước khi nhân số lượng; lợi nhuận gộp ước tính bằng doanh thu hàng hóa trừ giá vốn quy ước. Phí giao hàng/tổng giá trị đơn trình bày riêng; không coi giá trị đơn là tiền đã thu hoặc giá vốn quy ước là giá mua thực tế.

Giao diện chia 3 hạng mục: **Doanh thu** có biểu đồ cột theo kỳ, **Lợi nhuận** có biểu đồ tròn phân chia doanh thu hàng hóa thành giá vốn quy ước/lợi nhuận ước tính (tỷ lệ tính từ số tiền đã làm tròn), **Sản phẩm** có hai phần Bán chạy và Cảnh báo tồn kho. Biểu đồ bán chạy lấy top 10 trong toàn bộ khoảng đã chọn, không phụ thuộc trang bảng; biểu đồ doanh thu hiển thị tối đa 30 kỳ gần nhất, bảng vẫn đủ kỳ. Biểu đồ có số liệu/chú giải văn bản và cuộn trong khung trên màn hình nhỏ.

Cảnh báo tồn kho phản ánh **tồn hiện tại theo từng màu + size**, độc lập bộ lọc ngày bán hàng: `quantity <= warning_quantity`, kể cả hết hàng. `GET /api/admin/reports/stock-alerts?page=1` chỉ cho ADMIN, private/no-store, phân trang 20 biến thể, ưu tiên tồn thấp; không trả ảnh, dữ liệu khách hoặc thông tin nội bộ khác. Không nhận bộ lọc ngày. Giao diện có tải/lỗi/thử lại/rỗng và liên kết mở kho. JSON bán hàng bổ sung `topProducts` (tối đa 10), còn `products` giữ hợp đồng phân trang. Nút **Xuất PDF tổng hợp** giữ nội dung báo cáo tổng hợp doanh thu/lợi nhuận/sản phẩm bán trước đây; cảnh báo tồn kho xem trên giao diện, không gộp vào PDF bán hàng.

`GET /api/admin/reports/sales?from=YYYY-MM-DD&to=YYYY-MM-DD&groupBy=day&page=1`; `groupBy` nhận `day/month/year`, `page` từ 1–1.000.000. PDF dùng `/api/admin/reports/sales/pdf` với cùng bộ lọc, không nhận `page` và luôn xuất toàn bộ sản phẩm. Cả hai yêu cầu ADMIN, không cần Origin, trả `Cache-Control: private, no-store`; sai bộ lọc/lặp query trả 422, vượt tổng số nguyên an toàn trả 500 `REPORT_TOTAL_OVERFLOW`, lỗi đọc/xuất trả 500 `REPORT_FAILED`/`REPORT_EXPORT_FAILED` và thông báo chung.

Mỗi yêu cầu đọc `orders`/`order_items` trong snapshot MySQL `REPEATABLE READ`; tính tiền bằng BigInt trước khi kiểm tra giới hạn số nguyên JSON. Tên/giá lấy từ dòng đơn; không đọc giá hiện tại từ kho, không xuất PII. Hiện các dòng phù hợp được đọc vào bộ nhớ để tổng hợp chính xác; chưa cam kết hiệu năng với dữ liệu rất lớn. PDF có thời điểm xuất riêng và UI tải lại sau xuất, vì có thể phát sinh đơn mới giữa hai yêu cầu.

PDF A4 ngang, font nhúng tiếng Việt, lặp đầu bảng và số trang; xuất trực tiếp từ server, không lưu trong public và không cần Internet. Dùng [PDFKit](https://pdfkit.org/) (MIT) và [Noto Sans](https://github.com/notofonts/noto-fonts) (SIL OFL 1.1); font cùng giấy phép trong `assets/fonts/`. Font được đóng gói qua cấu hình tracing cho route PDF.

## Kiểm tra

Database thử độc lập: `npm run db:test:setup` migrate và tạo fixture trong database từ `TEST_DATABASE_URL` với 4 tài khoản, 7 hàng và 24 đơn cố định. Sau khi build, `npm run test:app` mở ứng dụng tại `http://localhost:3100` (dùng hồ sơ trình duyệt riêng hoặc cửa sổ ẩn danh). Dừng ứng dụng test rồi dùng `npm run db:test:reset` để khôi phục bộ mẫu trong một transaction. Script từ chối database không có hậu tố `_test`/`_dev` hoặc trùng database phát triển. Tài khoản, số liệu đối chiếu và cách dùng: [project-support/docs/test-database.md](project-support/docs/test-database.md).

### Trình diễn chuyển khoản giả lập

Chuyển khoản giả lập chạy cục bộ trên một máy với Next.js và MySQL `_test`, không kết nối cổng thanh toán hay tài khoản ngân hàng thật. Cấu hình `TEST_DATABASE_URL` trỏ tới MySQL trên máy này với tên database kết thúc `_test`, khác database phát triển. Chạy `npm run db:test:setup`, `npm run build` rồi `npm run demo:vnpay` (mặc định mở tại `http://localhost:3100`).

Để dùng chuyển khoản giả lập ngay trên `npm run dev` (cổng 3000, database `_dev`), tạo file `.env.development.local` chứa `VNPAY_DEMO=dev` rồi khởi động lại. Chế độ này chỉ hoạt động với `next dev` và MySQL trên máy này, không có trong bản build production. Khác với `demo:vnpay`, nó không chặn SMTP: nếu worker email đang chạy, đơn đã thanh toán giả lập vẫn gửi email theo cấu hình SMTP trong `.env.local`.

Đăng nhập bằng `test.customer1@gmail.com` / `12345678`, thêm sản phẩm vào giỏ, đặt hàng và chọn **Chuyển khoản**. Màn hình trình diễn hiển thị số tiền, mã QR minh họa tạo cục bộ (không trỏ tới tài khoản ngân hàng), bộ đếm ngược **5 phút (300 giây)** theo thời hạn máy chủ cùng hai nút **Xác nhận thanh toán** và **Hủy**:

- **Xác nhận thanh toán** trước hạn: hiển thị **Thanh toán thành công**, ghi nhận đơn đã thanh toán, chỉ trừ đúng số lượng đã mua khỏi giỏ một lần (giữ lại các sản phẩm/số lượng thêm sau đó) và tự động quay về `/` sau 5 giây.
- **Hủy** trước hạn: hiển thị **Thanh toán thất bại**, hủy đơn và hoàn tồn kho đúng một lần trong cùng transaction, giữ nguyên giỏ hàng và tự động quay về `/` sau 5 giây.
- **Hết hạn 5 phút**: máy chủ từ chối xác nhận muộn, hiển thị **Thanh toán thất bại** và **Đã hết thời gian thanh toán**, hủy đơn, hoàn tồn kho đúng một lần, giữ nguyên giỏ hàng và tự động quay về `/` sau 5 giây. Tiến trình demo có cơ chế quét hạn cục bộ theo lô nhỏ (kèm chạy bù khi khởi động lại) để tự hoàn tồn cho các đơn quá hạn khi đóng tab.

Phiên bản này chỉ tạo giao dịch chuyển khoản demo. IPN, tác vụ đối soát và màn hình xử lý giao dịch VNPay Sandbox trước đây đã ngừng hoạt động. Nếu nâng cấp một môi trường từng dùng Sandbox, cần xử lý các giao dịch `PENDING`, `REVIEW_REQUIRED` và các mặt hàng đang bị giữ trước khi chuyển phiên bản. Luồng demo chỉ xử lý bản ghi có URL demo cục bộ. Migration `006_drop_vnpay_operations` sẽ dọn an toàn các bảng/cột/ràng buộc đối soát cũ (`payment_review_resolution_events`, `payment_reconcile_runs`, `review_resolution_kind`, `payment_review_resolution_check`) một cách idempotent trên cả DB mới lẫn DB từng chạy `005`.

Khi cần khôi phục dữ liệu mẫu, dừng server bằng Ctrl+C rồi chạy `npm run db:test:reset`. Kiểm thử đầu-cuối trên localhost bằng `npm run test:vnpay-demo`.

Để kiểm tra đủ 5 phút trên đồng hồ thật, dừng máy chủ demo và chạy đoạn PowerShell dưới đây. Lệnh tự build, **đặt lại dữ liệu trong database thử nghiệm** rồi chạy Chromium. Chỉ dùng với database thử nghiệm có thể tạo lại.

```powershell
$env:VNPAY_DEMO_REAL_TIMEOUT = '1'
try {
  npm.cmd run test:vnpay-demo
} finally {
  Remove-Item Env:VNPAY_DEMO_REAL_TIMEOUT -ErrorAction SilentlyContinue
}
```

Cờ này chỉ tác động đến Playwright. Ca hết hạn kiểm tra khoảng cách 300 giây trong MySQL, đối chiếu đồng hồ sau khi tải lại trang, chờ kết quả thất bại, kiểm tra hoàn tồn, từ chối xác nhận muộn và giữ giỏ khi về trang chủ. Mặc định, ca này rút ngắn hạn của riêng đơn thử còn 1,5 giây.

Lịch sử mua hàng: `/account/orders` chỉ cho khách xem đơn của chính tài khoản; khách chưa đăng nhập chuyển `/account`, admin vào URL khách chuyển `/admin/orders`. Admin xem tất cả đơn tại `/admin/orders`, có bộ lọc tài khoản khách. Cả hai lọc từ/đến ngày theo giờ Việt Nam, phân trang 20 đơn và mở dialog chi tiết. Giao diện hiển thị riêng trạng thái đơn và thanh toán; khách/admin có các thao tác vòng đời phù hợp với quyền. Chi tiết dùng tên/giá/màu/size đã chụp trong đơn, không phụ thuộc kho hiện tại. Lịch sử không cho sửa nội dung đơn và chưa xuất PDF theo từng đơn.

`GET /api/orders`, `/api/orders/[id]` yêu cầu phiên CUSTOMER và kiểm tra chủ đơn trong SQL; ID không có hoặc của người khác đều trả 404. `/api/admin/orders`, `/api/admin/orders/[id]` yêu cầu ADMIN. GET không yêu cầu Origin; luôn `Cache-Control: no-store`. Danh sách nhận `from`, `to` (YYYY-MM-DD, ngày thật, năm 0001–9999) và `page` (1–1.000.000); admin thêm `customerId`. Khoảng ngày tính từ 00:00 UTC+7 ngày đầu đến trước 00:00 ngày sau ngày cuối; hỗ trợ chỉ một đầu. Tham số lặp/không hỗ trợ, khoảng đảo hoặc `customerId` ở API khách trả 422. Chi tiết không nhận query. `POST /api/orders` giữ nguyên luồng COD/trừ tồn. Index lịch sử được bổ sung mà không sửa nội dung đơn.

Tests mới ở `project-support/tests/order-history.test.mjs` kiểm tra phân quyền/IDOR, thời gian biên, phân trang, snapshot, lặp yêu cầu, DTO không lộ bí mật và lỗi lưu trữ. Thư mục `project-support/tests/` chứa các kiểm thử tự động của dự án.

Cấu trúc backend và cách áp dụng SOLID được mô tả tại [project-support/docs/backend-architecture.md](project-support/docs/backend-architecture.md).

```sh
npm run typecheck
npm run build
```

Prototype self-healing locator cho Event, đăng nhập, giỏ hàng, thanh toán và quản trị: [hướng dẫn và cách chạy](project-support/docs/self-healing.md). `npm run test:self-healing` dùng fake LLM; `npm run demo:self-healing` gọi LLM thật khi đã cấu hình trong `.env.local`.

Kiểm tra thủ công trên database thử: đăng nhập khách → chọn size/màu → thêm giỏ → điền giao hàng → chọn tiền mặt → xác nhận → đối chiếu tồn màu trong kho. Kiểm tra cả đơn thiếu tồn và gửi lại cùng mã. Chạy kiểm tra tự động bằng `npm test`. Kiểm tra dialog với Tab/Escape và màn hình 320px/768px/1024px/1440px.

## Cấu trúc thư mục

Mã ứng dụng nằm ở `app/`, `components/`, `lib/`; tài nguyên ở `public/`, `assets/`; dữ liệu ở `data/`; lệnh quản trị và chuẩn bị dữ liệu ở `scripts/`. Cấu hình Next.js, TypeScript và npm giữ ở gốc.

Tài liệu, đặc tả, Archify, kiểm thử, báo cáo và tệp tạm được gom trong [project-support/](project-support/README.md). Chạy `npm test` cho kiểm thử Node, `npm run test:e2e` cho Playwright. `.codex/` giữ ở gốc để công cụ tìm thấy cấu hình agent; `.next/` và `.tmp/` là bộ nhớ đệm Next.js.


SRS chuẩn hiện hành: [SRS](project-support/docs/SRS.md), [truy vết](project-support/docs/REQUIREMENTS-TRACEABILITY.md). Cập nhật 22/11/2026: Next.js 16.4.6 đã áp dụng bản vá theo policy `security`; `npm audit` không còn advisory, 142/142 Node/MySQL tests, typecheck, production build và 33/33 Playwright Chromium đạt. Bộ UI đã nghiệm thu thêm quản lý kho, vòng đời/hủy/thu COD của đơn hàng, báo cáo và xuất PDF. Bằng chứng: [RUN-20261122-HARDENING](project-support/docs/verification/2026-11-22/RUN-20261122-HARDENING/run-summary.md).
