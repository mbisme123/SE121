# SRS — Đặc tả yêu cầu phần mềm chuẩn FORME

**Website cửa hàng quần áo FORME**

Đồ án SE102 · Phiên bản SRS 1.7 · Ngày đối chiếu 26/12/2026

Tài liệu xác định phạm vi, tác nhân, yêu cầu chức năng, quy tắc nghiệp vụ, dữ liệu và điều kiện nghiệm thu của website FORME. Hệ thống hỗ trợ khách chọn quần áo theo màu và kích cỡ, đặt hàng thanh toán tiền mặt khi nhận hàng, tra cứu lịch sử mua hàng; quản trị viên quản lý kho, tạo tài khoản và xem báo cáo bán hàng. Phiên bản 1.1 bổ sung yêu cầu Event giảm giá theo từng sản phẩm, banner và luồng xác nhận giá ưu đãi. Tài liệu dùng làm căn cứ đối chiếu giữa yêu cầu đồ án, thiết kế, triển khai và kiểm thử.

## 0 Kiểm soát tài liệu và trạng thái

**Cập nhật 22/11/2026:** runtime, script và kiểm thử dùng MySQL 8 qua `mysql2/promise`; schema được quản lý bằng migration SQL. Next.js đã nâng từ 16.4.3 lên 16.4.6 theo policy bảo mật chính thức. Cấu hình runtime dùng `DATABASE_URL`; kiểm thử phá dữ liệu bắt buộc dùng `TEST_DATABASE_URL` trỏ database riêng có hậu tố `_test`. Lệnh kiểm chứng hiện hành: `npm run db:test:reset`, `npm test`, `npm run typecheck`, `npm run build`, `npm run test:e2e -- --project=chromium`.

**Bằng chứng hiện hành:** [RUN-20261122-HARDENING](verification/2026-11-22/RUN-20261122-HARDENING/run-summary.md): Next.js 16.4.6, npm audit 0 advisory, 142/142 Node/MySQL tests Pass, TypeScript và production build exit 0, Playwright Chromium 33/33 Pass. Các luồng kho, vòng đời/hủy/thu COD của đơn hàng, báo cáo và xuất PDF đã được nghiệm thu trên Chromium. Firefox, WebKit, bố cục PDF trực quan và môi trường production chưa được kiểm chứng trong lần chạy này.

**Ưu tiên trạng thái:** RUN-20261122-HARDENING và RUN-20261102-SALE-EVENTS thay các nhận xét triển khai/kiểm thử cũ; RUN-20261030-MYSQL vẫn là bằng chứng chuyển nền dữ liệu, còn RUN01–RUN03 là lịch sử. Các yêu cầu nghiệp vụ giữ ID và phạm vi đã thống nhất.

Đây là **nguồn yêu cầu chuẩn hiện hành**, hợp nhất nguyên nội dung bản tổng hợp 1.1 ngày 15/10/2026 và bổ sung truy vết yêu cầu báo cáo đã có trong SPEC-sales-reports.md. Các SPEC ở thư mục gốc và bản tổng hợp cũ là nguồn lịch sử, không phải nguồn kết quả nghiệm thu. Giữ nguyên các ID FR/NFR/BR/UC/AC của bản tổng hợp 1.1.

- **Đã xác nhận:** phạm vi lịch sử/báo cáo/PDF, doanh thu theo đơn đặt, giá vốn quy ước 60%, vòng đời COD tối thiểu, Event giảm giá và nền dữ liệu MySQL 8. SRS 1.7 là chuẩn tham chiếu thống nhất; trạng thái kiểm chứng chi tiết nằm trong ma trận truy vết.
- **Implementation status:** Observed = tìm thấy xử lý trong code hiện hành; Partial = còn điều kiện chưa kiểm chứng; Not implemented = chưa có module đáp ứng. Có code không đồng nghĩa đạt nghiệm thu.
- **Verification status:** xem [ma trận truy vết](REQUIREMENTS-TRACEABILITY.md), [testcase](TEST-CASES.md) và [RUN-20261030-MYSQL](verification/2026-10-30/RUN-20261030-MYSQL/run-summary.md). Pass chỉ áp dụng assertions và môi trường đã ghi trong bằng chứng.
- SRS này ưu tiên khi có mâu thuẫn với tài liệu cũ. Bản DOCX dac-ta-yeu-cau-phan-mem-forme.docx là **bản xuất cũ**, thuộc phiên bản 1.1. [Bản Word hiện trạng](SRS-FORME-2.3.docx) được xuất từ [SRS hiện trạng](SRS-HIEN-TRANG.md).
- Không đặt SLA/ngưỡng coverage. QA 20/10 và các RUN trước ngày 30/10 là Historical. Chromium đã chạy; Firefox, WebKit và kiểm tra trực quan PDF chưa chạy trong RUN MySQL.

| Phân hệ | Implementation status 30/10 | Code đối chiếu | Verification |
| --- | --- | --- | --- |
| Tài khoản/phiên | Observed | lib/auth-service.ts, auth-api.ts, auth-repository.ts | Node và Chromium có bằng chứng; expiry 7 ngày/HTTPS production chưa kiểm chứng |
| Kho/catalog/giỏ/COD | Observed | lib/inventory*, catalog-service.ts, orders.ts, order-repository.ts; components/use-cart.ts, CheckoutForm.tsx | Node và Chromium có bằng chứng; Firefox/WebKit chưa chạy |
| Lịch sử | Observed | lib/order-history.ts, order-history-api.ts, order-history-repository.ts; app/account/orders, app/admin/orders | Node và Chromium có bằng chứng |
| Báo cáo/PDF | Observed | lib/sales-reports.ts, sales-report-api.ts, sales-report-pdf.ts; components/SalesReports.tsx | Node và Chromium có bằng chứng; chưa kiểm tra trực quan PDF nhiều trang |
| Biểu đồ/bán chạy/cảnh báo | Observed | components/SalesReports.tsx, ReportCharts.tsx, StockAlerts.tsx; lib/stock-alerts.ts, stock-alert-api.ts | Node và Chromium có bằng chứng |
| Nền dữ liệu MySQL | Observed | lib/database.ts; database/migrations; scripts/prepare-test-db.mjs; compose.yaml | Migration 4/4, fixture và toàn bộ suite MySQL đạt trong RUN-20261030-MYSQL |
| Event | Observed | app/admin/events; app/api/admin/events; lib/sale-event*; migration 003; catalog/checkout pricing | Node/MySQL và Chromium Pass trong RUN-20261102-SALE-EVENTS và RUN-20261122-HARDENING |

## 1 Giới thiệu

### 1.1 Mục đích

Đặc tả thống nhất hành vi mà hệ thống phải cung cấp cho khách hàng và quản trị viên. Mỗi yêu cầu có mã để liên kết với ca sử dụng và tiêu chí nghiệm thu. Người đọc gồm sinh viên thực hiện đồ án, giảng viên hướng dẫn, thành viên phát triển và người kiểm thử.

### 1.2 Mục tiêu hệ thống

- Cung cấp cửa hàng trực tuyến bằng tiếng Việt, thể hiện sản phẩm, ảnh, giá và tồn kho theo màu cùng kích cỡ.
- Cho phép khách hàng lập giỏ và đặt đơn COD với giá bán do máy chủ xác định.
- Bảo đảm lưu đơn và trừ tồn kho trong cùng giao dịch, không trừ tồn lần hai khi gửi lại cùng yêu cầu.
- Cho phép khách xem đơn của mình và quản trị viên tra cứu đơn toàn cửa hàng.
- Tổng hợp doanh thu theo đơn đặt, số lượng bán, giá vốn quy ước và lợi nhuận ước tính; xuất báo cáo PDF.
- Bổ sung Event có lịch, ảnh giới thiệu và phần trăm giảm riêng cho từng sản phẩm; đồng nhất giá ưu đãi từ cửa hàng tới đơn hàng.

### 1.3 Phạm vi

Các phân hệ thuộc phạm vi gồm tài khoản và phân quyền, danh mục bán hàng, giỏ theo tài khoản và phục hồi checkout, đặt hàng và vòng đời COD tối thiểu, quản lý kho có chống ghi đè cũ, tạo tài khoản, lịch sử, báo cáo bán hàng và PDF. Hệ thống có hai vai trò lưu trữ là CUSTOMER và ADMIN. Khách vãng lai là trạng thái chưa đăng nhập, không phải vai trò thứ ba trong cơ sở dữ liệu.

Phạm vi bổ sung là Event giảm giá theo đặc tả ngày 15/10/2026. Phần Event đã được triển khai qua các yêu cầu FR-EVT, ca sử dụng UC-15–18, tiêu chí AC-26–38 và thay đổi tích hợp. Những yêu cầu hiện có về phân quyền, COD, tồn theo size, idempotency và báo cáo tiếp tục được giữ.

Event không bao gồm voucher, cộng dồn giảm cho cùng sản phẩm, lịch lặp, giới hạn lượt dùng, giảm số tiền cố định hoặc phần trăm riêng theo màu/size. Không lưu giá gốc hay thông tin Event vào dòng đơn và không có báo cáo hiệu quả riêng theo Event trong phạm vi tối thiểu.

Phạm vi hiện hành bổ sung đăng nhập Google, đặt lại mật khẩu, chuyển khoản giả lập, thông báo email đơn hàng và phép đo self-healing tại mục 12.6.

Không thuộc phạm vi: thanh toán trực tuyến thật; kết nối đơn vị vận chuyển; sửa nội dung đơn sau đặt, trả hàng và hoàn tiền; hủy/hoàn tồn/xác nhận giao hàng và thu COD chỉ trong vòng đời tối thiểu FR-ORD-08–10; mã giảm giá; đánh giá; danh sách yêu thích; đổi mật khẩu trong hồ sơ; xác minh email; sửa hồ sơ; danh sách quản lý tài khoản; tính giá mua thực tế và lợi nhuận ròng. Nhãn giao diện “Thêm nhân viên” không tạo một vai trò nhân viên độc lập.

### 1.4 Thuật ngữ và quy ước

| Thuật ngữ | Ý nghĩa trong tài liệu |
| --- | --- |
| CUSTOMER | Tài khoản khách hàng, được phép đặt đơn và đọc đơn của chính mình |
| ADMIN | Quản trị viên, được quản lý kho, tạo tài khoản và xem dữ liệu quản trị |
| Biến thể | Tổ hợp một sản phẩm, một màu và một kích cỡ S, M, L hoặc XL |
| COD | Thanh toán tiền mặt khi nhận hàng; mã phương thức lưu là CASH |
| orderStatus=PENDING | Đơn mới tạo, chờ quản trị viên xác nhận; không nói đã thu tiền |
| paymentStatus=PENDING | Chưa xác nhận thu tiền; hiển thị “Chờ thu tiền”, không nói đơn đang ở bước giao nào |
| Snapshot dòng đơn | Tên, giá, màu và size được lưu tại lúc đặt, độc lập với kho về sau |
| Idempotency key | Khóa nhận diện lần đặt để yêu cầu gửi lại không tạo đơn thứ hai |
| Doanh thu theo đơn đặt | Tiền hàng của đơn đã tạo thành công, kể cả đơn chưa thu tiền |
| Giá vốn quy ước | Giá vốn ước tính bằng 60% đơn giá bán snapshot, làm tròn theo đơn vị |
| Event giảm giá | Chương trình có thời gian, banner và danh sách sản phẩm với phần trăm giảm riêng |
| Giá hiệu lực | Giá sau giảm nếu Event hợp lệ, còn lại là giá kho; máy chủ quyết định |
| expectedUnitPrice | Đơn giá khách đang xác nhận; chỉ dùng phát hiện thay đổi, không phải nguồn tính tiền |
| VNĐ | Đơn vị tiền; giá và tổng tiền được xử lý dưới dạng số nguyên |
| Giờ Việt Nam | Asia/Ho_Chi_Minh, UTC+7, dùng để lọc và trình bày lịch sử, báo cáo |

Mã FR chỉ yêu cầu chức năng; BR chỉ quy tắc nghiệp vụ; NFR chỉ yêu cầu phi chức năng; UC chỉ ca sử dụng; AC chỉ tiêu chí nghiệm thu. Từ “phải” mô tả điều kiện cần đáp ứng, không phải xác nhận rằng kiểm thử đã đạt.

## 2 Mô tả tổng thể

### 2.1 Bối cảnh và kiến trúc

FORME là ứng dụng web dùng Next.js App Router, React, TypeScript và CSS. Trình duyệt hiển thị cửa hàng, quản lý giỏ tạm và gọi API. Máy chủ xử lý phiên, quyền, kiểm tra đầu vào, giá bán, tồn kho, đơn hàng và báo cáo. MySQL 8 lưu dữ liệu; ảnh sản phẩm được chuyển sang WebP bằng Sharp và lưu dạng BLOB. PDFKit tạo báo cáo PDF với font Noto Sans hỗ trợ tiếng Việt.

Luồng xử lý chính: giao diện → API route → bộ xử lý HTTP → dịch vụ nghiệp vụ → repository → MySQL. Các dịch vụ nhận dependency qua interface; điểm ghép các thành phần nằm tại lib/backend.ts. Hệ thống dùng Node.js runtime cho truy cập MySQL bất đồng bộ, mật mã, xử lý ảnh và PDF.

### 2.2 Môi trường và phụ thuộc

| Thành phần | Yêu cầu hoặc cấu hình |
| --- | --- |
| Môi trường chạy | Node.js từ phiên bản 24 trở lên |
| Framework | Next.js 16.4.6, App Router; phát triển và build dùng Webpack |
| Giao diện | React và React DOM khai báo ^19.2.0; TypeScript ^5 |
| Lưu trữ | MySQL 8.0.16+ qua `mysql2/promise`; pool, transaction và khóa dòng; `utf8mb4` |
| Cấu hình database | `DATABASE_URL`; kiểm thử bắt buộc dùng `TEST_DATABASE_URL` tách biệt với hậu tố `_test`/`_dev` |
| Schema | Migration tăng dần trong `database/migrations/*.up.sql`; down migration chỉ được phép trên database test được xác nhận tường minh |
| Ảnh và PDF | Sharp 0.35.5; PDFKit ^0.20.2; font PDF nằm trong assets/fonts |
| Phía khách | Trình duyệt hỗ trợ JavaScript, cookie, dialog và các API web được ứng dụng sử dụng |

Giỏ hàng dùng localStorage khi khả dụng, nếu không thì hoạt động trong bộ nhớ trang. Font giao diện/ảnh giới thiệu/font PDF hiện có tài nguyên cục bộ theo README; ảnh sản phẩm nhập kho lưu trong MySQL. Các file SQLite `.db` cũ chỉ là bản lưu lịch sử: ứng dụng, script và test hiện hành không đọc, ghi hoặc tự động nhập dữ liệu từ các file này.

### 2.3 Tác nhân và nhu cầu

| Tác nhân | Nhu cầu chính |
| --- | --- |
| Khách vãng lai | Xem, tìm, lọc sản phẩm; xem chi tiết; lập giỏ; đăng ký và đăng nhập |
| Khách hàng | Các thao tác mua sắm; đặt COD; xem lịch sử và chi tiết đơn của mình; đăng xuất |
| Quản trị viên | Quản lý kho và cảnh báo; tạo tài khoản; tra cứu mọi đơn; xem và xuất báo cáo; quản trị Event theo phần mở rộng |

### 2.4 Ma trận phân quyền

| Chức năng | Vãng lai | CUSTOMER | ADMIN |
| --- | --- | --- | --- |
| Xem danh mục và ảnh công khai | Có | Có | Có |
| Thao tác giỏ trên trình duyệt | Có | Có | Có |
| Đặt hàng COD | Không | Có | Không |
| Lịch sử và chi tiết đơn cá nhân qua API khách | Không | Chỉ đơn của mình | Không |
| Lịch sử toàn cửa hàng qua API quản trị | Không | Không | Có |
| Quản lý kho và ảnh quản trị | Không | Không | Có |
| Tạo tài khoản theo vai trò | Không | Không | Có |
| Báo cáo bán hàng và PDF | Không | Không | Có |
| Xem ưu đãi và banner Event công khai theo phần mở rộng | Có | Có | Có |
| Tạo, sửa, bật, tắt, xóa Event và xem ảnh quản trị | Không | Không | Có |

Đăng ký công khai luôn tạo CUSTOMER. Quyền phải được kiểm tra tại máy chủ trên từng API bảo vệ. Việc ẩn menu hoặc chuyển hướng giao diện không thay thế kiểm tra quyền. ADMIN truy cập trang lịch sử khách được chuyển sang lịch sử quản trị; API lịch sử khách vẫn yêu cầu đúng vai trò CUSTOMER.

## 3 Yêu cầu chức năng

**Quy tắc ưu tiên thay đổi:** phần 3.10 thay thế các mệnh đề cũ mâu thuẫn tại FR-CAT-02 (gender/tìm dấu), FR-CART-02 (phạm vi giỏ), FR-ORD-06 (retry bộ nhớ) và ranh giới COD/hoàn tồn trong toàn văn. Các mệnh đề cũ được giữ để truy nguồn nền 1.1; không đọc chúng như yêu cầu song song. BR-08 không được dùng để cấm vòng đời mới: chỉ cấm tự suy trạng thái từ CASH/PENDING.

### 3.1 Tài khoản và phiên

**FR-ID-01 Đăng ký khách hàng.** Hệ thống nhận họ tên, email, mật khẩu và xác nhận mật khẩu. Đăng ký hợp lệ tạo CUSTOMER, trả dữ liệu người dùng công khai và thiết lập phiên. Giá trị vai trò do khách tự bổ sung không được nâng quyền tài khoản.

**FR-ID-02 Đăng nhập.** Người dùng nhập email và mật khẩu. Khi thành công, ADMIN chuyển tới /admin; CUSTOMER đăng nhập chuyển tới danh sách mua sắm tại /#collection. Khi mở /account với phiên có sẵn, hệ thống chuyển về khu vực theo vai trò. Đăng ký thành công thiết lập phiên và có thể hiển thị thông tin tài khoản ngay trên trang.

**FR-ID-03 Xử lý đăng nhập sai.** Phản hồi phải dùng thông báo chung cho email không tồn tại hoặc mật khẩu sai. Sau 10 lần thất bại trong cửa sổ 15 phút theo email đã băm, các lần tiếp theo bị từ chối với HTTP 429 và Retry-After. Đăng nhập thành công xóa thống kê lỗi và thay token phiên đang được gửi bằng token mới. Cơ chế này không phải giới hạn theo địa chỉ IP.

**FR-ID-04 Duy trì và kết thúc phiên.** Cookie forme_session có thời hạn 7 ngày, HttpOnly, SameSite=Lax và Path=/. Cookie bật Secure khi production hoặc yêu cầu HTTPS. Cơ sở dữ liệu chỉ lưu hash SHA-256 của token ngẫu nhiên. Phiên hết hạn hoặc không hợp lệ được coi là chưa đăng nhập. Đăng xuất xóa phiên hiện tại và cookie, không thu hồi tất cả phiên trên các thiết bị khác.

**FR-ID-05 Quản trị viên tạo tài khoản.** ADMIN được tạo CUSTOMER hoặc ADMIN. Tạo ADMIN phải có ngày sinh, số điện thoại và địa chỉ hợp lệ. Hệ thống giữ nguyên phiên của người tạo; không tự đăng nhập bằng tài khoản vừa tạo. Hồ sơ quản trị được lưu riêng và không nằm trong dữ liệu người dùng công khai.

### 3.2 Danh mục sản phẩm

**FR-CAT-01 Công bố sản phẩm.** Cửa hàng lấy dữ liệu từ kho qua /api/catalog. Sản phẩm có ít nhất một màu kèm ảnh được hiển thị, kể cả khi hết hàng. API công khai trả tên, loại, giá, vải, hướng dẫn sử dụng, ảnh và tồn theo màu, size; không trả ngưỡng cảnh báo, hồ sơ quản trị hoặc BLOB ảnh trực tiếp trong JSON.

**FR-CAT-02 Tìm và lọc.** Khách được lọc theo loại và Nam, Nữ hoặc Tất cả; sản phẩm Unisex có mặt trong cả bộ lọc Nam và Nữ. Từ thay đổi 27/10, giới tính lấy từ trường gender riêng; dữ liệu cũ backfill một lần từ hậu tố nam/nữ, còn lại Unisex. Tìm tên không phân biệt hoa thường, dấu và đ/d theo FR-CAT-05. Quy tắc suy tên/tìm có dấu của nền 1.1 đã được thay thế. Sắp xếp hỗ trợ giá tăng và giảm; thứ tự mặc định giữ thứ tự danh mục, không phải xếp hạng theo lượt bán.

**FR-CAT-03 Chi tiết và biến thể.** Hệ thống mở chi tiết trong hộp thoại, thể hiện ảnh, tên, giá, loại, chất liệu, lưu ý và lựa chọn màu, size. Chọn màu phải thay ảnh và danh sách size theo đúng màu. Hệ thống ưu tiên màu còn hàng; trong màu đã chọn ưu tiên M còn hàng rồi tới size đầu tiên còn hàng. Size hết hàng bị vô hiệu hóa.

**FR-CAT-04 Cập nhật dữ liệu.** Danh mục được tải khi mở trang, thử lại hoặc cửa sổ lấy lại focus. Phải có trạng thái đang tải, lỗi và nút thử lại. Hệ thống không giữ chỗ hàng khi mở chi tiết hoặc thêm giỏ; tồn được kiểm tra lại ở lúc đặt đơn.

Khi tích hợp Event, danh mục dùng giá hiệu lực, metadata ưu đãi và mốc đổi lịch theo FR-EVT-06–07, FR-EVT-10–12. Tìm, lọc và sắp xếp sẵn có tiếp tục hoạt động cùng bộ lọc giảm giá.

### 3.3 Giỏ hàng

**FR-CART-01 Dòng giỏ.** Dòng giỏ được nhận diện bằng productId, màu và size. Thêm cùng biến thể gộp số lượng; khác màu hoặc size tạo dòng riêng. Mỗi dòng tối đa 10 sản phẩm và không vượt tồn của đúng biến thể. Giảm tới 0 hoặc chọn xóa sẽ loại dòng.

**FR-CART-02 Lưu và phục hồi.** Giỏ lưu trong localStorage theo scope vãng lai/user theo FR-CART-04; khóa forme-cart là định dạng cũ cần xử lý khi chuyển. Khi phục hồi, hệ thống loại dữ liệu sai và biến thể không còn hợp lệ, gộp dòng trùng và giới hạn theo tồn mới. Nếu storage không dùng được, khách vẫn thao tác trong bộ nhớ trang. Giỏ thuộc trình duyệt và tách theo user; không chuyển giỏ A sang B, guest gộp một lần khi đăng nhập theo FR-CART-04. Chưa đồng bộ thiết bị/tab. Quy tắc dùng chung giữa tài khoản của nền 1.1 đã được thay thế.

**FR-CART-03 Tổng dự kiến.** Hiển thị tạm tính, phí giao hàng và tổng dự kiến. Phí bằng 0 khi giỏ rỗng hoặc tạm tính từ 699.000đ; trường hợp khác là 30.000đ. Số tiền xác nhận cuối cùng phải lấy từ phản hồi tạo đơn do máy chủ trả về.

Khi tích hợp Event, đơn giá dòng, tạm tính và ngưỡng miễn phí dùng giá sau giảm đang hiệu lực. Giỏ không giữ giá ưu đãi vượt thời gian Event; giao diện phải tải lại và yêu cầu xác nhận lại khi giá thay đổi theo FR-EVT-09.

### 3.4 Đặt hàng COD

**FR-ORD-01 Điều kiện đặt.** Chỉ CUSTOMER có phiên hợp lệ được gửi đơn. Giỏ cần có 1–50 dòng biến thể không trùng; mỗi dòng có số lượng nguyên 1–10. Yêu cầu nhận tên người nhận, số điện thoại, địa chỉ, paymentMethod=CASH và idempotencyKey. JSON tối đa 20.000 byte.

**FR-ORD-02 Xác định giá và người mua.** Máy chủ lấy người mua từ phiên và lấy tên, giá, tồn của biến thể từ kho. Không dùng userId, giá, phí, giá vốn hoặc tổng tiền do trình duyệt tự bổ sung. Giá thay đổi trong kho có thể làm số tiền thực khác dự kiến trong giỏ.

Phần Event mở rộng việc xác định giá bằng quy tắc dùng chung với catalog. Checkout mới luôn gửi expectedUnitPrice của từng dòng; máy chủ so sánh với giá hiệu lực, trả PRICE_CHANGED khi lệch và chưa tạo đơn hoặc trừ tồn. Caller cũ không gửi trường này giữ hành vi giá do máy chủ tính. Chi tiết tại FR-EVT-08–09.

**FR-ORD-03 Lưu và trừ tồn.** Toàn bộ việc tạo đầu đơn, lưu dòng snapshot, trừ tồn size và cập nhật tổng màu, sản phẩm phải nằm trong một giao dịch. Tồn chỉ được trừ khi còn đủ. Nếu một dòng thiếu hàng, biến thể bị xóa hoặc ghi dữ liệu thất bại, hệ thống rollback toàn bộ. Không để đơn lưu một phần hoặc tồn âm.

**FR-ORD-04 Kết quả.** Đơn thành công có mã đơn, tiền hàng, phí giao hàng, tổng tiền, paymentMethod=CASH, orderStatus=PENDING và paymentStatus=PENDING. Tồn giảm ngay khi đặt thành công. Giao diện hiển thị mã cùng số tiền thực, xóa giỏ và tải lại danh mục. Đặt thành công không có nghĩa đã thu tiền hoặc giao hàng.

**FR-ORD-05 Gửi lại an toàn.** Cùng tài khoản, cùng idempotencyKey và cùng nội dung sau chuẩn hóa phải trả đơn đã tạo mà không trừ tồn hoặc tăng doanh thu lần hai. Đổi thứ tự dòng không làm đổi nội dung nghiệp vụ. Dùng lại khóa với nội dung khác trả HTTP 409 IDEMPOTENCY_CONFLICT.

**FR-ORD-06 Trạng thái chưa xác định.** Khi đang gửi hoặc gặp lỗi mạng, lỗi máy chủ khiến chưa biết kết quả, biểu mẫu giữ payload và khóa cũ để thử lại. Khóa thao tác chỉnh giỏ, sửa thông tin và đóng biểu mẫu trong giai đoạn xác nhận. FR-ORD-07 thay giới hạn khóa chỉ trong bộ nhớ: lưu lần chờ ở sessionStorage theo user và phục hồi sau reload trong cùng phiên tab; không hứa phục hồi sau đóng phiên tab. Lỗi tồn phải có thông báo và cập nhật danh mục; hết phiên phải có hướng dẫn đăng nhập.

### 3.5 Quản lý kho

**FR-INV-01 Tra cứu.** ADMIN được xem danh sách, tìm theo tên, loại, vải và lưu ý. Tìm kiếm kho không phân biệt hoa thường, dấu tiếng Việt và đ/d. Phân trang 20 sản phẩm, sản phẩm mới hơn theo thứ tự bản ghi đứng trước. Từ khóa tối đa 100 ký tự; trang là số nguyên an toàn từ 1 tới 1.000.000.

**FR-INV-02 Thêm hàng.** ADMIN nhập tên, loại, giá bán, chất liệu, lưu ý sử dụng, màu, ảnh và phân bố tồn theo size. Mỗi màu cần ảnh và ít nhất một size khi lưu bằng giao diện. Tổng tồn màu và hàng do máy chủ tính từ các size, không tin tổng tự tính phía khách.

**FR-INV-03 Màu và kích cỡ.** Giao diện cung cấp Đen, Trắng, Đỏ, Xanh dương, Xanh lá, Hồng và Vàng. API chấp nhận tối đa 10 màu, không trùng tên chuẩn hóa hoặc mã hex trong cùng sản phẩm. Mỗi màu có 1–4 size S/M/L/XL không trùng, mỗi size có số lượng và ngưỡng cảnh báo riêng.

**FR-INV-04 Ảnh.** Mỗi màu có một ảnh JPEG, PNG hoặc WebP tối đa 5 × 1024 × 1024 byte. Máy chủ phải xác minh định dạng thực, ảnh một trang, tối đa 20 triệu pixel; tự xoay, giới hạn trong 1600 × 1600 không phóng lớn và chuyển WebP chất lượng 85. Body multipart tối đa 25 × 1024 × 1024 byte, bao gồm metadata và phần đóng gói; giới hạn này khác tổng dung lượng tệp trên giao diện.

**FR-INV-05 Sửa.** PATCH nhận đầy đủ thông tin hàng. Khi gửi danh sách colors, danh sách đó thay thế toàn bộ màu và size. Được giữ ảnh cũ bằng imageId thuộc đúng sản phẩm; ảnh của hàng khác phải bị từ chối. Khi bỏ qua colors theo hợp đồng API tương thích, ảnh, tồn và ngưỡng các size được giữ nguyên.

**FR-INV-06 Xóa.** Giao diện phải yêu cầu xác nhận. Xác nhận xóa loại sản phẩm, màu và size liên quan; hủy xác nhận không thay dữ liệu. Snapshot đơn cũ được giữ. Không có cơ chế tự khôi phục hàng đã xóa.

**FR-INV-07 Cảnh báo.** Mỗi size có quantity nhỏ hơn hoặc bằng warningQuantity được cảnh báo; quantity=0 thể hiện hết hàng. Ngưỡng chỉ được cung cấp cho quản trị viên. Trường ngưỡng cấp màu cũ giữ để tương thích, không thay thế ngưỡng theo size.

**FR-INV-08 Dữ liệu cũ.** API vẫn nhận JSON giới hạn 12.000 byte và dữ liệu kho không ảnh theo hợp đồng cũ; sản phẩm không màu không lên cửa hàng. Tồn cấp màu chưa có size được chuyển sang M, giữ tổng, ảnh và ngưỡng; chạy migration lại không ghi đè size đã phân bố. Payload màu cũ chỉ có tồn và ngưỡng được hiểu là size M.

### 3.6 Lịch sử mua hàng

**FR-HIS-01 Lịch sử khách.** /account/orders hiển thị đơn của CUSTOMER hiện tại. Máy chủ lấy userId từ phiên; query customerId tại API khách phải bị từ chối. Đổi ID sang đơn người khác hoặc ID không tồn tại đều trả 404 để không tiết lộ sự tồn tại của đơn.

**FR-HIS-02 Lịch sử quản trị.** /admin/orders cho ADMIN xem tất cả đơn, lọc theo tài khoản khách và khoảng ngày. Phải phân biệt thông tin tài khoản người đặt với thông tin người nhận trên đơn vì hai người có thể khác nhau.

**FR-HIS-03 Danh sách và lọc.** Danh sách thể hiện mã, thời điểm đặt theo giờ Việt Nam, tổng số lượng, tiền hàng, phí, tổng tiền và trạng thái thanh toán. Lọc ngày mặc định không giới hạn; cho phép chỉ một đầu khoảng. Mỗi trang 20 đơn, sắp created_at giảm dần rồi id giảm dần. Đổi bộ lọc trở về trang 1; trang vượt cuối có thể trả rỗng, giao diện đưa về trang cuối.

**FR-HIS-04 Chi tiết.** Hộp thoại hiển thị người nhận, điện thoại, địa chỉ và từng dòng tên sản phẩm, màu, size, số lượng, đơn giá, thành tiền cùng tổng đơn. Dùng snapshot, không đọc tên hoặc giá hiện tại từ kho và không yêu cầu ảnh snapshot. paymentStatus=PENDING hiển thị “Chờ thu tiền”; orderStatus=PENDING hiển thị “Chờ xác nhận” ở trường riêng.

**FR-HIS-05 Bảo vệ dữ liệu.** Phản hồi lịch sử không chứa token, hash mật khẩu, hash yêu cầu, giá vốn hoặc lợi nhuận. ADMIN được thấy tài khoản người mua theo trường được phép; CUSTOMER không được chọn hoặc đọc dữ liệu của tài khoản khác. Cần có trạng thái tải, rỗng, không có kết quả, lỗi và thử lại.

### 3.7 Báo cáo bán hàng

**FR-REP-01 Phạm vi quyền và dữ liệu.** /admin là màn hình báo cáo dành cho ADMIN, lấy số liệu đơn đã lưu. Báo cáo ghi nhận khi đơn tạo thành công theo created_at, kể cả paymentStatus=PENDING nếu đơn chưa hủy. Phải hiển thị “Doanh thu theo đơn đặt — chưa xác nhận đã thu tiền”.

**FR-REP-02 Bộ lọc.** ADMIN chọn một ngày, một tháng, một năm hoặc khoảng từ ngày tới ngày. Ngày mặc định là hôm nay theo Việt Nam. Cách nhóm là ngày, tháng hoặc năm; xem năm mặc định nhóm tháng, các chế độ còn lại mặc định nhóm ngày. Query báo cáo phải có cả from và to hợp lệ; mọi chỉ số áp dụng cùng bộ lọc.

**FR-REP-03 Chỉ số.** Hiển thị số đơn, tổng số sản phẩm bán, doanh thu hàng hóa, giá vốn quy ước và lợi nhuận gộp ước tính. Phí giao hàng và tổng giá trị đơn trình bày riêng. Giá vốn một đơn vị bằng làm tròn 60% đơn giá snapshot tới VNĐ rồi nhân số lượng. Phải có ghi chú đây là giá vốn quy ước, lợi nhuận chưa trừ chi phí vận hành hoặc giao hàng.

**FR-REP-04 Bảng thời gian.** Nhóm theo thời gian Việt Nam và chỉ gồm phần nằm trong khoảng chọn. Tổng các nhóm phải bằng tổng báo cáo. Nhóm không có đơn có thể được bỏ khỏi bảng; khoảng hoàn toàn rỗng trả các tổng bằng 0.

**FR-REP-05 Bảng sản phẩm.** Bảng thể hiện tên/ID, số lượng, doanh thu, giá vốn quy ước và lợi nhuận ước tính theo SPEC-sales-reports mục 2.  Gộp mọi màu và size theo productId. Tên lấy từ snapshot lần bán mới nhất trong khoảng; nếu trùng thời điểm thì dùng ID đơn để phân định. Sắp số lượng giảm dần, doanh thu giảm dần rồi productId tăng dần. Mỗi trang 20 sản phẩm. Phân trang không thay tổng báo cáo; không phân bổ phí giao hàng hoặc cộng số đơn qua các nhóm sản phẩm.

**FR-REP-06 Nhất quán và an toàn số.** Mỗi lần tổng hợp phải đọc dữ liệu trong cùng snapshot. Một đơn nhiều dòng không được làm nhân số đơn hoặc phí giao hàng. Tổng tiền vượt miền số nguyên an toàn của JavaScript phải trả REPORT_TOTAL_OVERFLOW, không xuất kết quả sai do làm tròn.

**FR-REP-07 Hạng mục và biểu đồ.** Màn hình chia Doanh thu/Lợi nhuận/Sản phẩm. Doanh thu có biểu đồ cột tối đa 30 kỳ gần nhất theo bộ lọc; bảng vẫn đầy đủ mọi kỳ. Lợi nhuận có biểu đồ tròn cơ cấu doanh thu hàng hóa giữa giá vốn quy ước và lợi nhuận ước tính, dùng số tiền đã làm tròn, không ép tỷ lệ đúng 60/40. Có số liệu/chú giải văn bản, cuộn trong khung trên màn hình nhỏ.

**FR-REP-08 Bán chạy.** Sản phẩm tách Bán chạy/Cảnh báo tồn kho. Biểu đồ cột Bán chạy dùng tối đa top10 toàn khoảng, theo thứ tự FR-REP-05, độc lập trang bảng. JSON báo cáo thêm topProducts; products giữ phân trang 20. Không coi thứ tự mặc định catalog là bán chạy.

**FR-REP-09 Cảnh báo tồn hiện tại.** ADMIN đọc biến thể màu/size có quantity <= warningQuantity, kể cả 0; dùng tồn hiện tại độc lập bộ lọc ngày đơn. Phân trang 20, ưu tiên tồn thấp và ổn định. Có tải/lỗi/thử lại/rỗng/mở kho. API không nhận bộ lọc ngày, không trả ảnh/PII. PDF vẫn là báo cáo tổng hợp bán hàng, nút ghi “Xuất PDF tổng hợp”; không gộp cảnh báo tồn vào PDF.

### 3.8 Xuất báo cáo PDF

**FR-PDF-01 Tải file.** ADMIN xuất file PDF thực bằng bộ lọc và cách nhóm đã áp dụng. PDF dùng khổ A4 ngang, font tiếng Việt nhúng cục bộ, tên cửa hàng, thời gian báo cáo, múi giờ, thời điểm xuất và số trang. Tên file chứa ngày đầu, ngày cuối và cách nhóm.

**FR-PDF-02 Nội dung.** File phải gồm mọi chỉ số tổng, ghi chú doanh thu chưa xác nhận thu tiền, quy ước giá vốn 60%, bảng thời gian và toàn bộ sản phẩm trong khoảng. Không chỉ xuất 20 sản phẩm của trang giao diện. Bảng nhiều trang lặp tiêu đề, nội dung dài xuống dòng; không được làm mất nội dung. Khoảng rỗng vẫn xuất báo cáo với tổng 0.

**FR-PDF-03 Nhất quán với báo cáo.** JSON và PDF dùng chung dịch vụ tính. PDF lấy snapshot tại lúc xuất; nếu có đơn mới sau lần tải màn hình, hai lần đọc có thể khác nhau. File có thời điểm xuất và giao diện tải lại báo cáo sau xuất. Nút xuất bị vô hiệu hóa khi tải bộ lọc mới, đang lỗi hoặc đang xuất; lỗi xuất cho phép thử lại.

**FR-PDF-04 Bảo mật.** Endpoint kiểm tra quyền ADMIN độc lập, không lưu file trong vùng public, không tải font ngoài Internet lúc xuất. PDF tổng hợp không chứa tên, email, điện thoại hoặc địa chỉ khách. Phản hồi là application/pdf, attachment và Cache-Control: private, no-store.

### 3.9 Event giảm giá

Các yêu cầu dưới đây thuộc phần mở rộng Event đã triển khai. Event phụ thuộc tài khoản, kho, catalog và đặt hàng; không hình thành hệ thống marketing độc lập.

**FR-EVT-01 Quản trị Event.** ADMIN quản lý tại /admin/events và mục “Event giảm giá” trong menu. Danh sách phân trang 20 Event, sắp tạo mới trước; có trạng thái tải, lỗi, thử lại và rỗng. Cho phép tạo, sửa, bật, tắt và xóa. Tắt giữ cấu hình; xóa yêu cầu xác nhận tên, loại ảnh và liên kết Event nhưng không sửa kho, tồn hay đơn cũ.

**FR-EVT-02 Cấu hình.** Event có title sau trim dài 2–100 ký tự; description thuần văn bản, tùy chọn, sau trim tối đa 500 ký tự; startsAt, endsAt; enabled; một banner và danh sách sản phẩm. API nhận thời điểm epoch milliseconds nguyên an toàn, biểu diễn năm 0001–9999 và startsAt < endsAt. Giao diện nhập, hiển thị lịch theo Asia/Ho_Chi_Minh, không theo timezone ngầm của máy. Không bắt buộc bắt đầu ở tương lai. enabled mặc định true chỉ lúc tạo và bỏ trường; sửa yêu cầu đủ cấu hình, trừ banner có thể giữ cũ. Khi sửa Event rỗng do xóa hàng, có thể lưu cấu hình đầy đủ với enabled=false và products rỗng.

**FR-EVT-03 Sản phẩm và phần trăm.** Khi tạo Event hoặc lưu/bật với enabled=true, phải có 1–100 productId khác nhau. Event đã tồn tại có thể còn 0 sản phẩm do hàng bị xóa; chỉ được lưu cấu hình rỗng với enabled=false hoặc tắt/xóa. Mỗi dòng có discountPercent là số nguyên 1–99, áp dụng chung mọi màu và size. ADMIN tìm chọn bằng API kho, được chọn cả hàng hết tồn hoặc chưa có ảnh. Giao diện hiện tên, giá kho, phần trăm và giá sau giảm xem trước; xem trước không khóa giá tương lai. Hàng không còn tồn tại bị từ chối lúc lưu. Thêm vào Event không tự công bố hàng chưa đủ điều kiện catalog; khi hàng bị xóa, liên kết Event tương ứng tự loại.

**FR-EVT-04 Lịch và trạng thái.** Trạng thái suy ra từ enabled, startsAt, endsAt và giờ máy chủ: tắt khi enabled=false; sắp diễn ra khi bật và now < startsAt; đang diễn ra khi bật và startsAt <= now < endsAt; kết thúc khi bật và now >= endsAt. Không lưu cột trạng thái tự chạy và không cần cron. Mỗi lần đọc catalog hoặc tạo đơn dùng một giá trị now chung cho tất cả sản phẩm.

**FR-EVT-05 Trùng lịch cùng sản phẩm (lấy mức cao nhất, cảnh báo không chặn lưu).** Cho phép lưu nhiều Event đang bật có khoảng thời gian giao nhau và dùng chung sản phẩm (không chặn `409 EVENT_OVERLAP`). Tại một thời điểm, mỗi sản phẩm chỉ áp dụng **một** Event đang chạy có `discountPercent` cao nhất (không cộng dồn); nếu bằng nhau, ưu tiên Event có `startsAt` muộn hơn, rồi tới `id` lớn hơn (`discount_percent DESC, starts_at DESC, id DESC`). Khi Event thắng kết thúc, bị tắt hoặc bị xóa, giá tự chuyển về Event còn lại có mức cao nhất hoặc giá gốc. Khi ADMIN tạo, sửa hoặc bật Event gây trùng lịch với Event đang bật khác, hệ thống vẫn lưu thành công và trả kèm danh sách cảnh báo (`warnings`) nêu tên các sản phẩm bị trùng và các Event trùng lịch để hiển thị trên giao diện quản trị. Ví dụ: sản phẩm 200.000đ, Event A giảm 20% (8h–18h), Event B giảm 30% (10h–12h) → giá bán lần lượt là 160.000đ / 140.000đ / 160.000đ.

**FR-EVT-06 Đơn giá hiệu lực.** basePrice là inventory.price hiện tại; salePrice = max(1, round(basePrice × (100 − discountPercent) / 100)) VNĐ. Giá hiệu lực là salePrice khi Event bật và đang diễn ra, còn lại basePrice. Làm tròn theo một đơn vị trước khi nhân số lượng, không sửa giá gốc trong kho. Nếu làm tròn khiến giá không thấp hơn giá gốc, không gắn nhãn hoặc tính sản phẩm là giảm giá. Sửa giá kho làm đổi giá ưu đãi của đơn mới.

**FR-EVT-07 Hợp đồng danh mục và giỏ.** Product.price luôn là giá thực bán hiện tại. original chỉ có khi thực sự giảm và bằng giá kho trước giảm; saleEvent chỉ có khi giảm hiệu lực, gồm id, title, discountPercent, endsAt. Khi không giảm, bỏ original và saleEvent, không dùng nhãn demo để lọc ưu đãi. Thẻ, chi tiết, giỏ, sắp xếp giá và ngưỡng miễn phí giao hàng dùng price sau giảm thống nhất.

**FR-EVT-08 Giá máy chủ và snapshot đơn.** Catalog và đặt hàng dùng chung quy tắc giá. Khi tạo đơn, máy chủ đọc giá kho và Event trong cùng transaction MySQL và khóa các dòng liên quan bằng `SELECT ... FOR UPDATE`. Không tin giá, phần trăm hoặc ID Event phía khách gửi. Lưu giá hiệu lực vào order_items.unit_price; lịch sử, báo cáo và PDF đọc giá thực bán này. Giá vốn vẫn làm tròn 60% giá bán snapshot theo đơn vị; không cần thêm trường giá vốn, giá trước giảm, eventId hay tên Event vào dòng đơn.

**FR-EVT-09 Xác nhận lại khi đổi giá.** Checkout mới luôn gửi items[].expectedUnitPrice, là số nguyên 1–1.000.000.000 đang hiển thị cho khách xác nhận. Máy chủ không dùng trường này để tính tiền. Nếu giá hiệu lực khác do bắt đầu, hết, tắt, sửa Event hoặc sửa giá kho, trả 409 PRICE_CHANGED, không tạo đơn và không trừ tồn. Giao diện tải lại giá cùng tổng, thông báo thay đổi và chờ khách xác nhận với khóa idempotency mới. Trường này tùy chọn cho caller cũ; payload chuẩn hóa và hash giữ trường khi có gửi, không chèn mặc định vào yêu cầu cũ. Replay đơn thành công phải được nhận diện trước kiểm tra giá hiện tại; mất phản hồi vẫn thử lại nguyên payload và khóa cũ.

**FR-EVT-10 Banner công khai.** Trang mua sắm hiển thị ảnh, tiêu đề, giới thiệu và nút “Xem sản phẩm giảm giá” khi Event bật, đang diễn ra và đang **thắng** ít nhất một sản phẩm công khai thực sự giảm (sản phẩm trùng chỉ nằm trong danh sách `eventId` của Event thắng). Event chưa tới, tắt, kết thúc hoặc tạm thời không thắng sản phẩm nào phải ẩn khỏi trang chủ và `GET /api/events/{id}/banner` trả 404. Nhiều Event cùng thắng sản phẩm được hiển thị thành danh sách banner tĩnh theo startsAt giảm dần rồi id giảm dần. Ảnh giữ tỷ lệ, không cắt nội dung quảng bá, có alt theo title; tiêu đề và nút có văn bản riêng. Hàng hết tồn vẫn có thể hiện nhưng không thêm giỏ.

**FR-EVT-11 Điều hướng và lọc giảm giá.** SiteHeader và menu khách mobile có “Giảm giá”, dẫn /?sale=1#collection và luôn xuất hiện. Banner dẫn /?sale=1&eventId={id}#collection. Chế độ này chỉ lấy sản phẩm có saleEvent hiệu lực và kết hợp được loại, giới tính, tên, sắp giá. Bấm Giảm giá trên header xóa eventId và bộ lọc loại, từ khóa, giới tính cũ để xem tất cả ưu đãi. Khám phá bỏ sale/event; Nam hoặc Nữ bỏ sale/event rồi lọc theo hành vi sẵn có. URL trực tiếp, Back và Forward phải phục hồi đúng bộ lọc; mục active có aria-current hoặc nhãn phù hợp. Không có ưu đãi hiển thị “Hiện chưa có sản phẩm giảm giá”. Event ID sai hoặc hết hạn trả kết quả rỗng cùng nút xem mọi ưu đãi, không đưa hàng giá thường dưới nhãn giảm giá.

**FR-EVT-12 Cập nhật theo lịch.** Catalog bổ sung serverTime, nextChangeAt là mốc bắt đầu hoặc kết thúc tiếp theo của Event đang bật, hoặc null, và các banner công khai. Trình duyệt dùng timer theo mốc này để tải lại, kết hợp focus và thử lại. Nếu tới mốc hết hiệu lực đã biết mà chưa tải được, bỏ nhãn cũ và khóa xác nhận checkout chờ dữ liệu mới. Máy ngủ hoặc mất mạng không tạo quyền giữ giá cũ; máy chủ vẫn kiểm tra expectedUnitPrice.

**FR-EVT-13 Ảnh Event.** Bắt buộc banner lúc tạo; khi sửa giữ đúng ảnh cũ hoặc thay mới, không nhận ID ảnh của Event khác hoặc URL ảnh tùy ý. Dùng lại encoder JPEG/PNG/WebP: tối đa 5 × 1024 × 1024 byte, kiểm tra MIME và nội dung thực, tối đa 20 triệu pixel, ảnh một trang; chuyển WebP trong khung 1600 × 1600, giữ tỷ lệ. Ảnh là BLOB MySQL, không nằm trong JSON. Ảnh công khai chỉ đọc được khi Event đang công khai; preview ADMIN đọc được cả Event chưa tới hoặc đã kết thúc.

**FR-EVT-14 Toàn vẹn và tương thích.** Migration chỉ thêm bảng, chỉ mục, không sửa giá kho, tồn hoặc đơn hiện có. Ghi Event, banner và danh sách sản phẩm nguyên tử; PATCH thay toàn bộ danh sách sản phẩm. Xóa hàng tự xóa liên kết; xóa hoặc sửa Event không đổi snapshot đơn, lịch sử hay báo cáo. Khi không có Event, giữ luồng cũ và data.products cho caller catalog hiện có; không tự seed Event đang chạy hoặc thêm cơ chế giữ tồn riêng.

### 3.10 Thay đổi được yêu cầu ngày 27/10/2026

Các yêu cầu dưới đây thay thế phần giới hạn mâu thuẫn của nền 1.1. Yêu cầu đã được cho phép áp dụng; chưa đồng nghĩa đã triển khai hoặc Pass. RUN-20261027-01 là bằng chứng trước thay đổi.

**FR-INV-09 Chống ghi đè tồn từ biểu mẫu cũ.** InventoryItem có version; PATCH gửi expectedVersion nguyên an toàn không âm. Khi thay colors/size, thiếu hoặc sai token trả422; phiên bản cũ trả409 INVENTORY_CHANGED. Cập nhật kho có colors/size phải đối chiếu phiên bản của sản phẩm khi mở biểu mẫu. Nếu kho đã đổi, kể cả do đặt hoặc hủy đơn, máy chủ từ chối xung đột và yêu cầu tải dữ liệu mới; không phục hồi tồn cũ âm thầm. Sửa metadata không gửi colors giữ tồn hiện tại; caller cũ có thể bỏ expectedVersion nhưng không được đổi quantity qua nhánh này. Mọi thay đổi tồn có hiệu lực phải cập nhật phiên bản trong cùng giao dịch.

**FR-CAT-05 Giới tính và tìm kiếm rõ ràng.** Sản phẩm có trường gender riêng Nam/Nữ/Unisex, được chọn khi thêm/sửa kho và trả qua catalog; Unisex thuộc cả Nam/Nữ. Chuyển dữ liệu cũ từ hậu tố tên một lần; đổi tên sau đó không tự thay gender. Tìm tên cửa hàng không phân biệt hoa thường, dấu tiếng Việt và đ/d; giữ bộ lọc loại và sắp giá hiện có.

**FR-CART-04 Giỏ theo người dùng.** Tách giỏ vãng lai và từng user trên trình duyệt; đăng xuất/chuyển tài khoản không lộ hoặc chuyển giỏ A sang B. Khi đăng nhập được gộp giỏ vãng lai vào giỏ người dùng một lần theo quy tắc biến thể/tồn/cap10, rồi xóa nguồn vãng lai; không gộp lại khi reload. Không tự đồng bộ thiết bị. Nhãn quản trị tạo tài khoản phải phản ánh đúng khả năng tạo CUSTOMER/ADMIN, không gợi vai trò nhân viên riêng.

**FR-ORD-07 Phục hồi lần xác nhận chưa rõ kết quả.** Trước fetch đặt đơn, lưu payload chuẩn hóa và idempotencyKey vào sessionStorage theo user; sau reload khôi phục đúng yêu cầu, khóa thay đổi giỏ/thông tin và thử lại nguyên payload/key. Không chuyển lần chờ từ A sang B. Chỉ xóa bản chờ khi nhận kết quả chắc chắn hoặc có quy trình xử lý lỗi rõ; storage không khả dụng phải báo rõ giới hạn thay vì hứa phục hồi. Không lưu token phiên trong payload.

**FR-ORD-08 Vòng đời COD tối thiểu.** orderStatus tách paymentStatus. ADMIN chuyển orderStatus=PENDING → CONFIRMED → SHIPPING → DELIVERED theo thứ tự; chỉ cho phép chuyển hợp lệ, không quay lùi/nhảy bước. Đơn cũ không có bản ghi order_lifecycle được đọc mặc định orderStatus=PENDING và paymentStatus=PENDING, không bắt buộc backfill từng đơn; giá/tổng/snapshot giữ nguyên. COD ban đầu paymentMethod=CASH, orderStatus=PENDING, paymentStatus=PENDING. Hiển thị hai trạng thái riêng trong lịch sử.

**FR-ORD-09 Hủy và hoàn tồn.** CUSTOMER chỉ hủy đơn của mình khi orderStatus=PENDING. ADMIN hủy PENDING hoặc CONFIRMED. Không hủy SHIPPING/DELIVERED/CANCELLED theo chuyển mới. Hủy thành công thành CANCELLED, hoàn đúng số lượng từng màu/size một lần trong cùng giao dịch; retry cùng thao tác không hoàn lần hai. Nếu biến thể đã xóa, vẫn cho hủy, chỉ hoàn vào đúng product/color/size còn tồn tại, lưu và hiển thị ghi chú dòng không thể hoàn; không tự tái tạo hàng/biến thể đã xóa. Nếu hoàn phần còn tồn làm vượt giới hạn hoặc lỗi ghi, rollback toàn bộ trạng thái/tồn/ghi chú. Trạng thái CANCELLED là kết thúc; không trả hàng/hoàn tiền trong phạm vi tối thiểu.

**FR-ORD-10 Xác nhận thu tiền.** Chỉ ADMIN được ghi paymentStatus=PAID khi orderStatus=DELIVERED; khách không được tự đánh dấu đã thu. Thu tiền gửi lại không tạo lần thu/doanh thu thứ hai. PAID/DELIVERED không được quay lùi hoặc hủy; chưa có hoàn tiền.

**FR-REP-10 Điều chỉnh khi hủy.** Giữ recognition=ORDER_CREATED và giá vốn60% snapshot. Đơn chưa hủy vẫn được ghi nhận ngay khi đặt, kể cả paymentStatus=PENDING. Loại CANCELLED khỏi số đơn/số lượng/doanh thu/phí/tổng/giá vốn/lợi nhuận ở JSON/PDF, cập nhật ghi chú rõ. Thu tiền PAID không ghi nhận doanh thu lần hai. Lịch sử vẫn giữ đơn hủy và snapshot.

**FR-EVT-15 Event mất sản phẩm cuối.** Xóa hàng vẫn cascade liên kết, ẩn banner nếu không còn hàng công khai thực sự giảm. Event rỗng vẫn được xem, sửa để tắt với enabled=false và products rỗng, hoặc xóa; bật/lưu enabled=true chỉ khi có >=1 sản phẩm hợp lệ. Event rỗng còn enabled=true sau cascade không tạo ưu đãi hay banner; ADMIN có thể tắt mà không cần thêm hàng. Không tự triển khai toàn module Event trong lần thay đổi phần có sẵn.

## 4 Quy tắc nghiệp vụ và kiểm tra đầu vào

### 4.1 Dữ liệu tài khoản và giao hàng

| Trường | Ràng buộc |
| --- | --- |
| Họ tên tài khoản hoặc người nhận | Bỏ khoảng trắng đầu cuối; 2–100 ký tự |
| Email tài khoản | Bỏ khoảng trắng đầu cuối, chữ thường; tối đa 254 ký tự; đuôi @gmail.com; duy nhất |
| Mật khẩu | 8–128 ký tự; không tự cắt khoảng trắng; xác nhận phải trùng khi tạo tài khoản |
| Ngày sinh ADMIN | Ngày thật YYYY-MM-DD, từ 1900-01-01 và trước ngày hiện tại theo kiểm tra UTC |
| Điện thoại ADMIN | Sau chuẩn hóa gồm 9–15 chữ số, có thể có dấu + đầu chuỗi |
| Địa chỉ ADMIN hoặc nhận hàng | Bỏ khoảng trắng đầu cuối; 5–250 ký tự |
| Điện thoại nhận hàng | 9–25 ký tự gồm số, +, khoảng trắng, ngoặc và gạch ngang; phần chữ số dài 9–15 |
| Khóa đặt đơn | Client tạo UUID; server hiện nhận chuỗi 36 ký tự hex hoặc dấu gạch ngang, chưa kiểm tra cấu trúc UUID chặt |

### 4.2 Dữ liệu sản phẩm

| Trường | Ràng buộc |
| --- | --- |
| Tên | Bỏ khoảng trắng đầu cuối; 2–100 ký tự |
| Loại | Quần, Áo, Áo thun, Áo sơ mi, Áo khoác, Váy, Chân váy hoặc Khác |
| Giá bán | Số nguyên VNĐ từ 1 tới 1.000.000.000 |
| Vải và lưu ý sử dụng | Mỗi trường sau cắt khoảng trắng dài 1–500 ký tự |
| Tên màu và mã màu | Tên dài tối đa 40 ký tự; hex dạng #rrggbb; không trùng trong sản phẩm |
| Size | S, M, L, XL; không trùng trong cùng màu |
| Tồn và ngưỡng mỗi size | Số nguyên 0–1.000.000 |
| Tổng tồn sản phẩm | Tổng tồn mọi màu và size; không quá 1.000.000 |
| Metadata multipart | Trường data là chuỗi JSON tối đa 12.000 ký tự; tệp tên image-0, image-1 theo vị trí màu |

Ràng buộc Event được nêu tại FR-EVT-02–03, FR-EVT-13 và mục 7.4. Giới hạn metadata Event là 32.000 byte UTF-8, khác giới hạn 12.000 ký tự metadata kho. expectedUnitPrice là trường mở rộng tùy chọn trên từng dòng đơn, phải là số nguyên từ 1 tới 1.000.000.000 nếu có gửi.

### 4.3 Tiền và tồn kho

**BR-01.** Tiền hàng = tổng của số lượng × đơn giá bán máy chủ tại lúc đặt. Phí giao hàng = 0 nếu tiền hàng từ 699.000đ, còn lại 30.000đ với đơn hợp lệ. Tổng đơn = tiền hàng + phí giao hàng.

**BR-02.** Tổng tồn màu = tổng quantity của các size thuộc màu. Tổng tồn sản phẩm = tổng tồn các màu. Khi đặt thành công, chỉ giảm đúng màu và size mua rồi cập nhật lại hai cấp tổng.

**BR-03.** Đơn mới chỉ được tạo khi toàn bộ dòng được lưu và trừ tồn thành công; hủy theo FR-ORD-09 vẫn giữ bản ghi lịch sử. Gửi lại yêu cầu tương đương chỉ trả lại kết quả cũ. Lần tạo đơn thất bại không xuất hiện trong lịch sử/báo cáo; đơn hủy sau tạo vẫn có lịch sử nhưng không đóng góp báo cáo theo FR-REP-10.

**BR-04.** Tên, giá, màu, size và số lượng dòng đơn giữ nguyên sau khi thay giá, đổi tên, sửa biến thể hoặc xóa hàng trong kho. Không có khóa ngoại từ product_id của dòng đơn tới sản phẩm hiện tại.

### 4.4 Thời gian và tổng hợp

**BR-05.** Bộ lọc nhận ngày thật YYYY-MM-DD, năm 0001–9999. Nếu có hai đầu thì ngày đầu không sau ngày cuối. Lịch sử cho phép một đầu; báo cáo bắt buộc cả hai. Khoảng truy vấn tính từ 00:00 ngày đầu tới trước 00:00 ngày tiếp sau ngày cuối theo UTC+7.

**BR-06.** Doanh thu hàng hóa = tổng quantity × unit_price của dòng đơn trong khoảng. Số đơn đếm ở đầu đơn; phí giao hàng chỉ cộng một lần cho từng đơn. Tổng giá trị đơn bằng doanh thu hàng hóa cộng phí giao hàng.

**BR-07.** Giá vốn một đơn vị = round(unit_price × 3/5). Giá vốn toàn báo cáo = tổng quantity × giá vốn một đơn vị. Lợi nhuận gộp ước tính = doanh thu hàng hóa − giá vốn quy ước. Không tính lại 60% trên tổng nhóm vì có thể lệch do làm tròn. Cùng quy tắc áp dụng cho đơn cũ và mới; không có trường nhập giá mua thực tế.

**BR-08.** Không coi paymentMethod=CASH hoặc orderStatus=PENDING là bằng chứng đã thu tiền; paymentStatus=PENDING xác nhận chưa ghi nhận thu tiền. Chỉ xác nhận paymentStatus=PAID bằng thao tác ADMIN hợp lệ theo FR-ORD-10.

**BR-09.** Event chỉ có hiệu lực khi bật và startsAt <= now < endsAt. Lịch Event là thời điểm cụ thể, không áp dụng quy tắc tự lấy hết ngày cuối như bộ lọc báo cáo. Một lần xử lý dùng chung một giờ máy chủ; hiển thị và diễn giải giờ nhập theo UTC+7.

**BR-10.** Với cùng sản phẩm, hai Event bật trùng lịch khi startsAt của mỗi khoảng nhỏ hơn endsAt của khoảng kia. Bật lại Event có cùng quy tắc cảnh báo như tạo hoặc sửa. Áp dụng ưu đãi theo FR-EVT-05.

**BR-11.** Giá giảm tính theo đơn vị, làm tròn VNĐ và tối thiểu 1đ. Giảm không thực sự thấp hơn giá gốc sau làm tròn thì không gắn nhãn. Tiền hàng, phí theo ngưỡng 699.000đ, doanh thu và giá vốn đều dựa giá thực bán sau giảm.

**BR-12.** expectedUnitPrice chỉ dùng so sánh. Giá đổi làm thất bại lần xác nhận hiện tại; sau tải lại, khách phải tự xác nhận bằng khóa mới. Trái lại, mất phản hồi chưa biết kết quả phải gửi lại nguyên khóa và payload cũ; replay đã thành công trả snapshot cũ trước khi xét Event hiện tại.

**BR-13.** Banner chỉ công khai nếu Event hiệu lực và có sản phẩm công khai thực sự giảm. Xóa hoặc tắt Event không hoàn tồn, không đổi giá kho và không sửa đơn đã lưu. Không có Event hợp lệ thì không có original hoặc saleEvent trên sản phẩm.

### 4.5 Ví dụ đối chiếu

A mua 2 sản phẩm giá 200.000đ; B mua 1 sản phẩm giá 150.000đ; C mua 1 sản phẩm giá 100.000đ. Mỗi đơn có phí 30.000đ. Cột cuối là trường hợp riêng một đơn mua 3 sản phẩm giá 101đ, có phí 30.000đ.

| Chỉ số | Hai đơn A và B | Thêm đơn C | Đơn giá 101đ |
| --- | --- | --- | --- |
| Số đơn | 2 | 3 | 1 |
| Số lượng | 3 | 4 | 3 |
| Doanh thu | 550.000đ | 650.000đ | 303đ |
| Phí giao hàng | 60.000đ | 90.000đ | 30.000đ |
| Tổng giá trị đơn | 610.000đ | 740.000đ | 30.303đ |
| Giá vốn quy ước | 330.000đ | 390.000đ | 183đ |
| Lợi nhuận ước tính | 220.000đ | 260.000đ | 120đ |

Trường hợp giá 101đ có giá vốn mỗi đơn vị làm tròn từ 60,6đ thành 61đ, nên tổng giá vốn là 183đ. Tiền hàng 699.000đ được miễn phí; tiền hàng 698.999đ còn phí 30.000đ. Với bộ lọc 10/10/2026–17/10/2026, đơn tại 00:00 ngày 10 và 23:59:59.999 ngày 17 theo giờ Việt Nam được lấy; đơn đúng 00:00 ngày 18 bị loại.

Ví dụ Event: giá kho 200.000đ, giảm 25% thì giá thực bán 150.000đ. Mua 2 có doanh thu 300.000đ, giá vốn quy ước 180.000đ, lợi nhuận ước tính 120.000đ, phí 30.000đ và tổng trả 330.000đ. Đơn vẫn CASH/PENDING; hết hoặc xóa Event không đổi các số này. Giá kho 101đ giảm 25% làm tròn thành 76đ mỗi đơn vị; mua 3 có tiền hàng 228đ, không giảm trên tổng 303đ để tính giá khác.

### 4.6 Quy tắc thay đổi ngày 27/10/2026

**BR-14.** Phiên bản tồn là ràng buộc chống biểu mẫu cũ, không thay kiểm tra tồn có điều kiện/transaction khi đặt hoặc hủy.

**BR-15.** Giỏ và checkout pending ràng buộc user; gộp guest một lần không cho phép chuyển dữ liệu mua sắm A sang B.

**BR-16.** orderStatus và paymentStatus là hai trục riêng. DELIVERED là kết thúc giao hàng; chỉ ADMIN đánh dấu PAID. CANCELLED là kết thúc hủy, hoàn tồn một lần.

**BR-17.** Đơn hủy giữ lịch sử nhưng không đóng góp báo cáo bán hàng. Ghi nhận theo ngày tạo của đơn còn hiệu lực; không đổi thành báo cáo tiền thu.

**BR-18.** Event rỗng do xóa sản phẩm cuối không tạo ưu đãi hoặc banner dù enabled đang true; cho phép xem, lưu cấu hình để tắt với products rỗng, hoặc xóa. Bật/lưu enabled=true yêu cầu ít nhất một sản phẩm hợp lệ. Áp dụng quy tắc ưu tiên giá và cảnh báo trùng lịch theo FR-EVT-05.

## 5 Đặc tả ca sử dụng

### UC-01 Đăng ký tài khoản

**Tác nhân:** khách vãng lai. **Mục tiêu:** tạo tài khoản để mua hàng. **Tiền điều kiện:** chưa có tài khoản với email đăng ký. **Kích hoạt:** chọn đăng ký tại /account.

1. Khách nhập họ tên, Gmail, mật khẩu và xác nhận.
2. Giao diện kiểm tra xác nhận rồi gửi yêu cầu.
3. Máy chủ kiểm tra dữ liệu, email duy nhất và băm mật khẩu.
4. Hệ thống tạo CUSTOMER, tạo phiên và trả thông tin công khai.

**Ngoại lệ:** dữ liệu sai trả 422; email không thể dùng để tạo trả 409; Origin sai trả 403. Không tạo tài khoản hoặc phiên thành công khi bị từ chối. **Hậu điều kiện:** tài khoản và phiên hợp lệ được tạo. **Liên kết:** FR-ID-01, BR kiểm tra tại mục 4.1.

### UC-02 Đăng nhập và đăng xuất

**Tác nhân:** CUSTOMER hoặc ADMIN. **Mục tiêu:** truy cập khu vực đúng vai trò. **Tiền điều kiện:** tài khoản tồn tại. **Kích hoạt:** gửi biểu mẫu đăng nhập hoặc chọn đăng xuất.

1. Người dùng nhập email và mật khẩu.
2. Máy chủ kiểm tra giới hạn thử sai và xác minh mật khẩu.
3. Thành công tạo phiên mới, thay token phiên đang gửi và chuyển trang theo vai trò.
4. Khi người dùng chọn đăng xuất, máy chủ xóa phiên hiện tại, hết hạn cookie và giao diện về trang tài khoản.

**Ngoại lệ:** sai thông tin trả 401; bị giới hạn trả 429 kèm thời gian thử lại. Đăng xuất lỗi phải hiển thị thông báo và cho phép thử lại. **Hậu điều kiện:** phiên hợp lệ khi đăng nhập, phiên hiện tại không còn hợp lệ sau đăng xuất thành công. **Liên kết:** FR-ID-02–04.

### UC-03 Tìm và xem sản phẩm

**Tác nhân:** mọi người truy cập. **Mục tiêu:** tìm quần áo phù hợp và xem biến thể. **Tiền điều kiện:** truy cập được cửa hàng. **Kích hoạt:** mở / hoặc thao tác tìm, lọc.

1. Hệ thống tải danh mục từ kho.
2. Khách chọn loại, nhóm Nam/Nữ, nhập tên hoặc sắp giá.
3. Khách mở chi tiết và chọn màu, size.
4. Hệ thống cập nhật ảnh, tồn và khả năng thêm giỏ theo biến thể.

**Ngoại lệ:** không có kết quả hiển thị trạng thái rỗng; tải lỗi cho thử lại; size hết hàng không được chọn để mua. **Hậu điều kiện:** chỉ thay trạng thái xem, chưa trừ tồn. **Liên kết:** FR-CAT-01–04.

### UC-04 Quản lý giỏ hàng

**Tác nhân:** mọi người truy cập. **Mục tiêu:** lập danh sách muốn mua. **Tiền điều kiện:** biến thể hợp lệ và còn tồn. **Kích hoạt:** thêm giỏ hoặc mở /cart.

1. Khách thêm biến thể từ cửa hàng.
2. Hệ thống gộp đúng tổ hợp và áp giới hạn số lượng.
3. Khách tăng, giảm hoặc xóa dòng.
4. Hệ thống cập nhật tổng dự kiến và lưu giỏ khi storage khả dụng.

**Ngoại lệ:** không vượt 10 hoặc tồn; biến thể bị xóa, dữ liệu lưu sai được loại khi đối chiếu; storage lỗi dùng bộ nhớ. Đang xác nhận đơn thì thao tác chỉnh giỏ bị khóa. **Hậu điều kiện:** giỏ phản ánh lựa chọn hợp lệ, tồn kho chưa thay đổi. **Liên kết:** FR-CART-01–03.

### UC-05 Đặt hàng tiền mặt

**Tác nhân:** CUSTOMER. **Mục tiêu:** tạo đơn COD. **Tiền điều kiện:** phiên khách hợp lệ, giỏ có 1–50 dòng hợp lệ. **Kích hoạt:** xác nhận đặt hàng trong giỏ.

1. Khách nhập tên, điện thoại, địa chỉ và xác nhận COD.
2. Trình duyệt tạo khóa đặt, giữ payload và khóa thao tác chỉnh sửa.
3. Máy chủ xác thực phiên, Origin, dữ liệu và giá, tồn thực tế.
4. Trong một giao dịch, hệ thống lưu đơn cùng snapshot và trừ tồn.
5. Máy chủ trả mã, số tiền thực, orderStatus=PENDING và paymentStatus=PENDING ở hai trường riêng.
6. Giao diện hiển thị xác nhận, xóa giỏ và tải lại danh mục.

**Ngoại lệ:** chưa đăng nhập trả 401; ADMIN hoặc sai Origin trả 403; sai dữ liệu trả 422; thiếu tồn trả 409 và rollback; cùng khóa khác nội dung trả 409. Mất phản hồi hoặc lỗi 5xx thì giữ dữ liệu và thử lại cùng khóa; trả đơn cũ nếu đã thành công. Khi tích hợp Event, giá khác expectedUnitPrice trả PRICE_CHANGED và chuyển luồng UC-18. **Hậu điều kiện:** chỉ một đơn được lưu cho cùng yêu cầu; tồn giảm đúng hoặc toàn bộ dữ liệu không đổi nếu thất bại. **Liên kết:** FR-ORD-01–06, BR-01–04; FR-EVT-08–09 cho phần mở rộng.

### UC-06 Thêm sản phẩm vào kho

**Tác nhân:** ADMIN. **Mục tiêu:** công bố mặt hàng có tồn theo biến thể. **Tiền điều kiện:** có phiên quản trị. **Kích hoạt:** chọn thêm hàng tại /admin/inventory.

1. ADMIN nhập thông tin hàng và giá bán.
2. ADMIN chọn màu, tải ảnh và khai báo size, tồn cùng ngưỡng.
3. Máy chủ kiểm tra dữ liệu, ảnh và tính tổng tồn.
4. Hệ thống lưu nguyên tử hàng, màu, ảnh và size, rồi cập nhật danh sách.

**Ngoại lệ:** dữ liệu hoặc ảnh sai bị từ chối; lỗi ghi không để dữ liệu một phần. **Hậu điều kiện:** sản phẩm hợp lệ được lưu; có màu và ảnh thì xuất hiện ở danh mục khi tải lại. **Liên kết:** FR-INV-02–04.

### UC-07 Sửa sản phẩm và tồn kho

**Tác nhân:** ADMIN. **Mục tiêu:** cập nhật thông tin, ảnh hoặc phân bố tồn. **Tiền điều kiện:** sản phẩm tồn tại. **Kích hoạt:** chọn sửa hàng.

1. Hệ thống tải dữ liệu hiện có vào biểu mẫu.
2. ADMIN chỉnh thông tin, màu, size, tồn hoặc ảnh.
3. Máy chủ kiểm tra toàn bộ thông tin; ảnh giữ lại phải thuộc đúng sản phẩm.
4. Hệ thống cập nhật trong giao dịch và tính lại tổng tồn.

**Ngoại lệ:** hàng bị xóa trả 404; dữ liệu hoặc quyền sở hữu ảnh sai trả 422; ghi lỗi rollback. **Hậu điều kiện:** kho cập nhật nhất quán, snapshot đơn cũ không đổi. **Liên kết:** FR-INV-05, BR-02, BR-04.

### UC-08 Xóa sản phẩm

**Tác nhân:** ADMIN. **Mục tiêu:** loại hàng khỏi kho và cửa hàng. **Tiền điều kiện:** sản phẩm tồn tại. **Kích hoạt:** chọn xóa.

1. Hệ thống yêu cầu xác nhận.
2. ADMIN xác nhận hoặc hủy thao tác.
3. Nếu xác nhận, máy chủ xóa hàng cùng màu, ảnh và size; giao diện cập nhật danh sách.

**Ngoại lệ:** hủy thì không đổi dữ liệu; hàng không còn trả 404; sai quyền bị từ chối. **Hậu điều kiện:** hàng không còn trong danh mục; lịch sử và báo cáo vẫn đọc snapshot đã lưu. **Liên kết:** FR-INV-06, BR-04.

### UC-09 Tra cứu kho và cảnh báo

**Tác nhân:** ADMIN. **Mục tiêu:** tìm hàng và phát hiện biến thể ít tồn. **Tiền điều kiện:** phiên quản trị hợp lệ. **Kích hoạt:** mở kho hoặc đổi từ khóa, trang.

1. Hệ thống trả tối đa 20 hàng và thông tin phân trang.
2. ADMIN tìm theo tên, loại, chất liệu hoặc lưu ý, có thể nhập không dấu.
3. Hệ thống hiển thị tồn và cảnh báo size đạt hoặc thấp hơn ngưỡng.
4. ADMIN chuyển trang hoặc mở sửa để điều chỉnh kho.

**Ngoại lệ:** query sai trả 422; không có kết quả hiển thị rỗng; trang vượt cuối được xử lý trên giao diện. **Hậu điều kiện:** thao tác đọc không thay tồn. **Liên kết:** FR-INV-01, FR-INV-07.

### UC-10 Quản trị viên tạo tài khoản

**Tác nhân:** ADMIN. **Mục tiêu:** tạo CUSTOMER hoặc ADMIN. **Tiền điều kiện:** người tạo có quyền quản trị. **Kích hoạt:** mở /admin/users/new.

1. ADMIN chọn vai trò và nhập thông tin đăng ký.
2. Nếu tạo ADMIN, nhập thêm ngày sinh, điện thoại và địa chỉ.
3. Máy chủ kiểm tra quyền, dữ liệu và email duy nhất.
4. Hệ thống băm mật khẩu, lưu tài khoản cùng hồ sơ nếu cần và trả kết quả.

**Ngoại lệ:** thiếu hồ sơ, vai trò sai hoặc dữ liệu sai trả 422; email trùng trả 409. **Hậu điều kiện:** tài khoản mới có đúng vai trò, phiên người tạo không đổi. **Liên kết:** FR-ID-05.

### UC-11 Khách xem lịch sử mua hàng

**Tác nhân:** CUSTOMER. **Mục tiêu:** tra cứu các đơn đã đặt. **Tiền điều kiện:** có phiên khách. **Kích hoạt:** chọn lịch sử mua hàng.

1. Hệ thống mở /account/orders và lấy đơn của tài khoản hiện tại.
2. Khách chọn từ ngày, đến ngày hoặc chuyển trang.
3. Hệ thống hiển thị danh sách và tổng số đơn theo bộ lọc.
4. Khách mở một đơn; hệ thống trả chi tiết snapshot và thông tin nhận hàng.

**Ngoại lệ:** chưa đăng nhập chuyển /account; API trả 401. Đơn không có hoặc thuộc người khác trả 404. Ngày sai, khoảng đảo, query customerId tại API khách trả 422. **Hậu điều kiện:** không thay đơn, tiền hoặc tồn. **Liên kết:** FR-HIS-01, FR-HIS-03–05.

### UC-12 Quản trị viên tra cứu đơn

**Tác nhân:** ADMIN. **Mục tiêu:** đối chiếu đơn toàn cửa hàng hoặc theo khách. **Tiền điều kiện:** có phiên quản trị. **Kích hoạt:** mở /admin/orders.

1. Hệ thống hiển thị đơn toàn cửa hàng và bộ lọc khách.
2. ADMIN chọn khách, khoảng ngày và trang cần xem.
3. Hệ thống áp dụng bộ lọc tại máy chủ.
4. ADMIN mở chi tiết, xem riêng tài khoản người đặt và người nhận.

**Ngoại lệ:** tài khoản lọc không có đơn trả danh sách rỗng; query sai trả 422; CUSTOMER gọi API quản trị trả 403. **Hậu điều kiện của UC-12:** thao tác tra cứu chỉ đọc, không thay trạng thái, tiền hoặc tồn. Từ màn hình này ADMIN có thể thực hiện các thao tác riêng theo UC-19–21. **Liên kết:** FR-HIS-02–05; UC-19–21.

### UC-13 Xem báo cáo bán hàng

**Tác nhân:** ADMIN. **Mục tiêu:** xem kết quả bán theo thời gian. **Tiền điều kiện:** phiên quản trị hợp lệ. **Kích hoạt:** mở /admin hoặc áp dụng bộ lọc.

1. Hệ thống mặc định ngày hiện tại theo Việt Nam.
2. ADMIN chọn ngày, tháng, năm hoặc khoảng và cách nhóm.
3. Máy chủ đọc snapshot đơn, tính tổng và các nhóm bằng cùng quy tắc.
4. Giao diện trình bày chỉ số, phí, tổng đơn, bảng thời gian và trang sản phẩm.
5. ADMIN chuyển trang sản phẩm mà không làm đổi tổng toàn khoảng.

**Ngoại lệ:** khoảng sai trả 422; không có đơn trả tổng 0; vượt giới hạn số nguyên trả 500 REPORT_TOTAL_OVERFLOW; lỗi đọc có thông báo và thử lại. **Hậu điều kiện:** dữ liệu đơn, tồn không đổi; doanh thu thể hiện theo đơn đặt. **Liên kết:** FR-REP-01–06, BR-05–08.

### UC-14 Xuất báo cáo PDF

**Tác nhân:** ADMIN. **Mục tiêu:** tải báo cáo đầy đủ để lưu hoặc đối chiếu. **Tiền điều kiện:** bộ lọc đã áp dụng và màn hình không đang tải hoặc lỗi. **Kích hoạt:** chọn Xuất PDF.

1. Giao diện gửi bộ lọc và cách nhóm, không gửi page.
2. Máy chủ kiểm tra quyền và tạo báo cáo toàn bộ sản phẩm của khoảng.
3. Dịch vụ PDF tạo file tiếng Việt với ghi chú, bảng và số trang.
4. Trình duyệt tải file, rồi tải lại số liệu màn hình.

**Ngoại lệ:** hết phiên trả 401; sai vai trò trả 403; page hoặc query không hỗ trợ trả 422; lỗi tạo file thông báo và cho thử lại. **Hậu điều kiện:** file được tải, dữ liệu nghiệp vụ không thay đổi. **Liên kết:** FR-PDF-01–04.

### UC-15 Tạo và sửa Event giảm giá

**Tác nhân:** ADMIN. **Mục tiêu:** thiết lập chương trình theo sản phẩm và lịch. **Tiền điều kiện:** có phiên quản trị. **Kích hoạt:** chọn thêm hoặc sửa tại /admin/events.

1. ADMIN nhập tên, giới thiệu, giờ bắt đầu và kết thúc theo Việt Nam, trạng thái bật.
2. ADMIN tải banner hoặc giữ ảnh cũ khi sửa.
3. Khi tạo hoặc bật Event, ADMIN tìm chọn 1–100 sản phẩm, nhập phần trăm riêng và xem trước giá sau giảm; khi sửa để tắt Event rỗng do xóa hàng, được để danh sách rỗng.
4. Máy chủ kiểm tra dữ liệu, ảnh, sản phẩm tồn tại và rà các Event đang bật trùng lịch để lập cảnh báo.
5. Hệ thống ghi Event cùng liên kết, ảnh trong một giao dịch; trả kết quả kèm `warnings` (nếu có trùng lịch) và cập nhật danh sách.

**Ngoại lệ:** dữ liệu, ảnh, phần trăm hoặc ID sản phẩm sai trả 422; Event không tồn tại khi sửa trả 404. Nếu trùng lịch với Event đang bật khác, vẫn lưu thành công và hiển thị cảnh báo nêu tên sản phẩm và Event trùng. Lỗi ghi rollback toàn bộ. **Hậu điều kiện:** cấu hình hợp lệ được lưu, giá kho và tồn không đổi; Event hiệu lực mới áp dụng giá theo quy tắc mức giảm cao nhất. **Liên kết:** FR-EVT-01–06, FR-EVT-13–14.

### UC-16 Bật tắt hoặc xóa Event

**Tác nhân:** ADMIN. **Mục tiêu:** dừng, khôi phục hoặc loại chương trình. **Tiền điều kiện:** Event tồn tại; thuộc phạm vi bổ sung. **Kích hoạt:** sửa enabled hoặc chọn xóa.

1. ADMIN tắt Event để ngừng ưu đãi hoặc bật lại Event đã cấu hình.
2. Máy chủ yêu cầu ít nhất một sản phẩm hợp lệ khi bật và rà trùng lịch để trả cảnh báo không chặn lưu; Event rỗng vẫn được tắt, trạng thái hiển thị được suy từ giờ và enabled.
3. Nếu chọn xóa, hệ thống yêu cầu xác nhận tên.
4. Xác nhận xóa sẽ loại Event, banner và liên kết, rồi tải lại danh sách.

**Ngoại lệ:** bật lại trùng lịch vẫn lưu và hiện cảnh báo nêu sản phẩm/Event trùng; hủy xác nhận xóa không đổi dữ liệu; sai quyền bị từ chối. **Hậu điều kiện:** tắt giữ cấu hình; xóa loại chương trình; cả hai không đổi giá kho, tồn hoặc đơn cũ. Nếu Event vừa tắt/xóa là Event đang thắng, giá và banner tự chuyển về Event còn lại có mức cao nhất hoặc giá gốc; checkout kiểm tra lại trên máy chủ. **Liên kết:** FR-EVT-01, FR-EVT-04–05, FR-EVT-14.

### UC-17 Xem Event và sản phẩm giảm giá

**Tác nhân:** mọi người truy cập. **Mục tiêu:** xem ưu đãi hiệu lực. **Tiền điều kiện:** phần mở rộng Event được triển khai; có thể chưa có Event đang chạy. **Kích hoạt:** chọn Giảm giá, banner hoặc mở URL ưu đãi trực tiếp.

1. Catalog trả sản phẩm cùng giá hiệu lực, banner, serverTime và nextChangeAt.
2. Khách chọn Giảm giá để xem toàn bộ ưu đãi hoặc banner để lọc theo Event.
3. Khách tinh chỉnh loại, giới tính, tên và sắp giá trong danh sách.
4. Khách mở chi tiết, chọn biến thể và thêm giỏ theo giá ưu đãi hiện tại.
5. Giao diện tải lại ở mốc đổi lịch hoặc lấy lại focus, phục hồi bộ lọc khi Back hoặc Forward.

**Ngoại lệ:** Event sai hoặc hết hạn cho kết quả rỗng cùng lối xem mọi ưu đãi; không có giảm hiển thị thông báo; hết tồn không thêm giỏ. Tới mốc hết hiệu lực mà chưa tải được phải bỏ nhãn cũ và khóa xác nhận checkout chờ tải lại. **Hậu điều kiện:** giỏ dùng giá hiệu lực, chưa giữ chỗ tồn hoặc cam kết giữ giá. **Liên kết:** FR-EVT-06–07, FR-EVT-10–12.

### UC-18 Xác nhận lại đơn khi giá thay đổi

**Tác nhân:** CUSTOMER. **Mục tiêu:** biết và chấp nhận đúng đơn giá thực bán. **Tiền điều kiện:** checkout mới của phần Event gửi expectedUnitPrice; chưa có replay thành công cho khóa đang gửi. **Kích hoạt:** Event hoặc giá kho thay đổi giữa lúc xem và gửi đơn.

1. Khách xác nhận giỏ; giao diện gửi đơn giá đang hiển thị trên mỗi dòng cùng khóa đặt.
2. Máy chủ đối chiếu giá hiệu lực trong snapshot tạo đơn.
3. Khi có lệch, máy chủ trả 409 PRICE_CHANGED, không lưu đơn và không trừ tồn.
4. Giao diện tải lại giá, phí và tổng, thông báo thay đổi cho khách.
5. Khách xem và xác nhận lại; giao diện tạo khóa idempotency mới và gửi giá kỳ vọng mới.

**Ngoại lệ:** nếu đơn trước đã thành công nhưng mất phản hồi, phải thử lại nguyên payload và khóa cũ, nhận biên nhận snapshot dù Event đã kết thúc; không chuyển sang tạo khóa mới khi kết quả chưa rõ. Khi mạng lỗi hoặc chưa có giá mới, giữ khóa xác nhận bị vô hiệu hóa. Caller cũ không gửi expectedUnitPrice giữ hợp đồng giá máy chủ. **Hậu điều kiện:** chỉ tạo đơn khi kiểm tra giá và tồn thành công hoặc trả đơn đã có, không tự chốt giá mới khi khách chưa xác nhận. **Liên kết:** FR-EVT-08–09, FR-EVT-12, BR-12.

### UC-19 Quản trị vòng đời COD

**Actor:** ADMIN. **Tiền điều kiện:** đơn tồn tại, đúng orderStatus nguồn. **Luồng:** mở chi tiết → chọn bước kế tiếp từ orderStatus=PENDING/CONFIRMED/SHIPPING → máy chủ kiểm quyền/trạng thái trong giao dịch → cập nhật và tải lại chi tiết. **Ngoại lệ:** guest401, CUSTOMER403, đơn không có404, nhảy/lùi trạng thái409; không sửa tồn hoặc snapshot khi chỉ chuyển bước. **Liên kết:** FR-ORD-08, BR-16.

### UC-20 Hủy đơn và hoàn tồn

**Actor:** CUSTOMER chủ đơn hoặc ADMIN. **Tiền điều kiện:** khách hủy PENDING của mình; admin hủy PENDING/CONFIRMED. **Luồng:** mở chi tiết → xác nhận hủy → server kiểm quyền/trạng thái/đủ biến thể nhận lại tồn → trong một giao dịch hoàn từng size, cập nhật tổng/phiên bản và CANCELLED → tải lại lịch sử/báo cáo. **Ngoại lệ:** đơn người khác ở API khách404; bước không hợp lệ409; biến thể thiếu vẫn hủy, lưu/hiện ghi chú và không tạo lại hàng; vượt giới hạn khi hoàn phần còn tồn hoặc lỗi ghi rollback toàn bộ. Retry đơn đã hủy không hoàn lần2. **Liên kết:** FR-ORD-09, FR-REP-10, BR-14,16–17.

### UC-21 Xác nhận COD đã thu

**Actor:** ADMIN. **Tiền điều kiện:** đơn DELIVERED. **Luồng:** xác nhận thu tiền → server kiểm quyền → ghi PAID → lịch sử thể hiện trạng thái thanh toán riêng. **Ngoại lệ:** trước DELIVERED hoặc CANCELLED bị từ chối; retry không cộng doanh thu lần2; không có hoàn tiền. **Liên kết:** FR-ORD-10, BR-16–17.

## 6 Đặc tả dữ liệu

### 6.1 Thực thể và quan hệ

| Thực thể | Nội dung và ràng buộc chính |
| --- | --- |
| users | id khóa chính; full_name; email duy nhất không phân biệt hoa thường; password_hash; role CUSTOMER/ADMIN; created_at |
| sessions | token_hash khóa chính; user_id khóa ngoại; expires_at; created_at; xóa theo người dùng |
| admin_profiles | user_id vừa là khóa chính vừa là khóa ngoại; birth_date; phone; address |
| login_attempts | email_hash khóa chính; failures; window_started_at; blocked_until |
| inventory | id khóa chính; name; category; quantity; price; fabric; care; search_text |
| inventory_colors | id khóa chính; inventory_id khóa ngoại; name; hex; image BLOB; quantity và warning_quantity tương thích cũ |
| inventory_color_sizes | Khóa chính ghép color_id và size; color_id khóa ngoại; quantity; warning_quantity |
| orders | id khóa chính; user_id khóa ngoại; idempotency_key; request_hash; full_name, phone, address người nhận; payment_method; payment_status; subtotal; shipping; total; created_at |
| order_items | order_id khóa ngoại; product_id; product_name; color; size; quantity; unit_price; không khai báo khóa chính riêng trong schema hiện tại |

Một user có nhiều sessions và nhiều orders; user quản trị có thể có một admin_profile. Một inventory có nhiều inventory_colors; một màu có nhiều inventory_color_sizes. Một order có nhiều order_items. product_id trong order_items chỉ nhận diện snapshot, không là khóa ngoại trỏ kho.

### 6.2 Ràng buộc toàn vẹn

- Các bảng MySQL dùng InnoDB, `utf8mb4`, khóa ngoại và CHECK constraint; các định danh/idempotency dùng collation nhị phân. Email duy nhất dùng collation không phân biệt hoa thường; cặp user_id và idempotency_key trong orders duy nhất.
- Tồn và ngưỡng không âm; số lượng mua từ 1 tới 10; đơn giá dương; subtotal dương; shipping không âm; total bằng subtotal cộng shipping.
- orders lưu CASH hoặc VNPAY cùng payment_status và paid_at. COD chỉ chuyển PAID khi admin xác nhận sau giao; chuyển khoản giả lập chỉ chuyển PAID khi chủ đơn xác nhận hợp lệ trong hạn trên trang demo. Vòng đời giao hàng vẫn độc lập với thanh toán.
- Timestamp lưu epoch milliseconds. DTO API dùng camelCase; cột cơ sở dữ liệu dùng snake_case.
- Xóa hàng kéo theo màu và size, không kéo theo dòng đơn; khóa ngoại user_id của đơn không thiết lập xóa đơn dây chuyền.
- Index phục vụ phiên theo người dùng, màu theo hàng, dòng theo đơn và lịch sử theo user_id, created_at, id hoặc created_at, id.
- Báo cáo không cần bảng giá vốn mới; giá vốn được suy từ unit_price snapshot. Ảnh sản phẩm được lưu dạng BLOB trong MySQL, không có ảnh snapshot ở order_items.
- Tiền và timestamp dùng `BIGINT`; driver phải trả số lớn dưới dạng chuỗi và lớp nghiệp vụ chỉ chuyển sang số sau khi kiểm tra miền an toàn. Các thao tác cạnh tranh về tồn, phiên bản kho, idempotency và hoàn tồn dùng transaction InnoDB cùng khóa dòng phù hợp.
- Migration `.up.sql` phải chạy lặp lại an toàn trên schema hiện hành. Down migration không được chạy trên database phát triển hoặc production; reset fixture chỉ được nhận `TEST_DATABASE_URL` riêng và không được fallback sang `DATABASE_URL`.

### 6.3 Dữ liệu trao đổi chính

**Người dùng công khai:** id, fullName, email, role; không có hash mật khẩu, token, ngày sinh, điện thoại hoặc địa chỉ hồ sơ ADMIN.

**Yêu cầu đặt:** idempotencyKey, paymentMethod, fullName, phone, address, items. Mỗi item gồm productId, color, size, quantity. Phản hồi có order và replayed; order gồm id, subtotal, shipping, total, paymentMethod, paymentStatus.

**Danh sách đơn:** orders, total, page, totalPages. Tóm tắt đơn có id, createdAt, itemQuantity, subtotal, shipping, total, paymentMethod, paymentStatus. ADMIN có thêm customer gồm id, fullName, email. Chi tiết thêm recipient và items; mỗi dòng gồm productId, productName, color, size, quantity, unitPrice, lineTotal.

**Báo cáo:** topProducts chứa tối đa 10 nhóm sản phẩm toàn khoảng độc lập products.page. filters gồm from, to, groupBy, timezone; generatedAt; recognition=ORDER_CREATED; costModel ghi tỷ lệ 60% và làm tròn theo đơn vị. totals gồm orderCount, unitsSold, revenue, shipping, orderTotal, estimatedCost, estimatedProfit; periods chứa các nhóm thời gian; products chứa items cùng thông tin phân trang.

### 6.4 Dữ liệu bổ sung cho Event

Các bảng và trường trao đổi dưới đây là schema và hợp đồng hiện hành của phần Event.

| Bảng đề xuất | Trường và ràng buộc |
| --- | --- |
| sale_events | id khóa chính; title; description; starts_at; ends_at; enabled thuộc 0/1; banner BLOB; created_at; CHECK starts_at < ends_at |
| sale_event_products | Khóa chính ghép event_id và product_id; event_id tham chiếu sale_events, product_id tham chiếu inventory, đều ON DELETE CASCADE; discount_percent nguyên 1–99 |

Hai bảng đề xuất dùng InnoDB, `utf8mb4`, khóa ngoại và CHECK constraint theo quy ước schema MySQL hiện hành; thêm index theo sản phẩm và Event để đọc giá, kiểm tra trùng. Một Event có nhiều sản phẩm, một sản phẩm có thể thuộc nhiều Event đang bật và trùng lịch theo FR-EVT-05. Migration không thay dữ liệu giá, tồn hay nội dung đơn cũ. Trạng thái Event được suy ra, không lưu cột tự cập nhật.

**DTO Event quản trị:** id, title, description, startsAt, endsAt, enabled, products, bannerUrl và trạng thái suy ra; products gồm productId, discountPercent. Danh sách có events, total, page, totalPages, serverTime; không có BLOB banner trong JSON.

**Catalog mở rộng:** giữ data.products; thêm data.events chỉ gồm id, title, description, bannerUrl, endsAt của Event đang công khai; data.serverTime và data.nextChangeAt. Sản phẩm giảm thật có original và saleEvent gồm id, title, discountPercent, endsAt; price là giá thực bán.

**Đầu vào đơn mở rộng:** items[].expectedUnitPrice tùy chọn ở API, luôn gửi từ checkout mới. Chỉ đưa trường này vào chuẩn hóa và hash khi caller có gửi để giữ yêu cầu cũ. order_items.unit_price lưu giá thực bán sau giảm; không bổ sung trường Event, giá trước giảm hoặc giá vốn cho dòng đơn.

## 7 Giao diện và hợp đồng tích hợp

### 7.1 Danh sách màn hình

| Đường dẫn | Màn hình và thành phần chính |
| --- | --- |
| / | Cửa hàng; tìm, lọc, sắp xếp, danh sách, hộp thoại chi tiết, chọn biến thể |
| /account | Đăng nhập, đăng ký, trạng thái tài khoản sau đăng ký và chuyển hướng theo phiên |
| /cart | Dòng giỏ, điều chỉnh số lượng, tiền dự kiến, biểu mẫu nhận hàng và xác nhận đơn |
| /account/orders | Lịch sử khách; ngày, phân trang, chi tiết đơn |
| /admin | Báo cáo; bộ lọc thời gian, tổng, bảng thời gian, bảng sản phẩm, xuất PDF |
| /admin/inventory | Danh sách kho, tìm, phân trang, thêm, sửa, xóa và cảnh báo |
| /admin/users/new | Tạo tài khoản, chọn vai trò, hồ sơ bổ sung cho ADMIN |
| /admin/orders | Lịch sử toàn cửa hàng, lọc khách, ngày, phân trang, chi tiết |

Header và menu dùng chung. Menu khách có Cửa hàng, Lịch sử mua hàng, Giỏ hàng, Đăng xuất; menu ADMIN có Báo cáo bán hàng, Thêm nhân viên, Kho hàng, Lịch sử mua hàng, Cửa hàng, Đăng xuất. Header Khám phá/Nữ/Nam đưa tới danh sách và áp dụng nhóm tương ứng. Menu đóng khi chuyển trang, bấm ngoài hoặc Escape, khóa cuộn nền và giữ vòng focus khi mở.

Phần Event cung cấp /admin/events với danh sách, cấu hình, chọn sản phẩm và preview banner; menu ADMIN có “Event giảm giá”. SiteHeader và menu khách mobile có “Giảm giá”. Trang / hiển thị banner tĩnh và nhận sale=1, eventId theo FR-EVT-10–11.

### 7.2 Danh sách API

| Phương thức và đường dẫn | Quyền | Chức năng |
| --- | --- | --- |
| POST /api/auth/register | Công khai, cùng nguồn | Tạo CUSTOMER và phiên; thành công 201 |
| POST /api/auth/login | Công khai, cùng nguồn | Đăng nhập; thành công 200 |
| POST /api/auth/logout | Cùng nguồn | Xóa phiên hiện tại và cookie |
| GET /api/auth/session | Công khai | Đọc user công khai hoặc null |
| POST /api/admin/users | ADMIN, cùng nguồn | Tạo tài khoản theo vai trò; 201 |
| GET /api/catalog | Công khai | Danh mục từ kho |
| GET /api/catalog/images/{id} | Công khai | Ảnh WebP theo ID màu |
| GET /api/admin/inventory | ADMIN | Danh sách kho, q và page |
| POST /api/admin/inventory | ADMIN, cùng nguồn | Thêm hàng; multipart hoặc JSON tương thích; 201 |
| PATCH /api/admin/inventory/{id} | ADMIN, cùng nguồn | Cập nhật đầy đủ thông tin hàng |
| DELETE /api/admin/inventory/{id} | ADMIN, cùng nguồn | Xóa sản phẩm |
| GET /api/admin/inventory/images/{id} | ADMIN | Đọc ảnh quản trị |
| POST /api/orders | CUSTOMER, cùng nguồn | Tạo đơn 201; trả đơn đã tạo 200 khi replay |
| GET /api/orders | CUSTOMER | Danh sách đơn của mình |
| GET /api/orders/{id} | CUSTOMER, chủ đơn | Chi tiết đơn của mình |
| GET /api/admin/orders | ADMIN | Danh sách mọi đơn hoặc lọc khách |
| GET /api/admin/orders/{id} | ADMIN | Chi tiết bất kỳ đơn hợp lệ |
| GET /api/admin/reports/sales | ADMIN | Tổng hợp và phân trang sản phẩm |
| GET /api/admin/reports/sales/pdf | ADMIN | Tải toàn bộ báo cáo PDF |

### 7.3 Bộ lọc và mã phản hồi

Lịch sử nhận from, to và page; ADMIN được thêm customerId. from/to có thể vắng một hoặc cả hai. customerId nếu có phải không rỗng sau cắt khoảng trắng và tối đa 100 ký tự. Chi tiết đơn không nhận query.

Báo cáo JSON nhận from, to, groupBy và page; PDF nhận from, to, groupBy. from/to bắt buộc; groupBy thuộc day, month, year và mặc định day. page mặc định 1, số nguyên an toàn 1–1.000.000. Bộ lọc lịch sử và báo cáo từ chối tham số lặp hoặc không hỗ trợ bằng 422. Không áp quy tắc từ chối query không hỗ trợ này cho mọi endpoint khác nếu hợp đồng riêng không quy định.

Phản hồi JSON nghiệp vụ thông thường có ok=true và data; lỗi có ok=false, error.code và error.message. Logout chỉ trả ok=true. Lỗi danh mục có thể chỉ có error.message; ảnh là binary và lỗi ảnh công khai có thể có body rỗng. Không giả định toàn bộ API cùng một kiểu body.

| HTTP | Ý nghĩa cần xử lý |
| --- | --- |
| 200 | Đọc, cập nhật, xóa hoặc replay đơn thành công |
| 201 | Tạo tài khoản, sản phẩm hoặc đơn mới thành công |
| 401 | Chưa có phiên hợp lệ hoặc đăng nhập sai |
| 403 | Sai quyền hoặc Origin không khớp ở API ghi |
| 404 | Không tìm thấy tài nguyên; bao gồm đơn người khác ở API khách |
| 409 | Xung đột tạo tài khoản, thiếu tồn hoặc khóa đơn khác nội dung |
| 422 | Đầu vào, bộ lọc hoặc tệp không hợp lệ theo từng endpoint |
| 429 | Đăng nhập bị giới hạn; có Retry-After |
| 500 | Lỗi hệ thống, đọc, ghi, xuất hoặc tổng báo cáo vượt số nguyên an toàn |

Các API ghi yêu cầu Origin khớp chính xác origin của URL, thiếu Origin cũng bị từ chối. GET không cần Origin nhưng vẫn kiểm tra phiên và vai trò khi có bảo vệ. JSON tài khoản mặc định tối đa 4.096 byte. Body sai hoặc quá giới hạn được xử lý theo validation của endpoint, không cam kết chung mã 413.

### 7.4 Hợp đồng mở rộng Event

| Phương thức và đường dẫn đề xuất | Quyền | Chức năng |
| --- | --- | --- |
| GET /api/admin/events | ADMIN | Danh sách, sản phẩm, phần trăm và trạng thái; page mặc định 1, 20 Event mỗi trang |
| POST /api/admin/events | ADMIN, cùng nguồn | Tạo cấu hình, banner, sản phẩm; thành công 201 |
| PATCH /api/admin/events/{id} | ADMIN, cùng nguồn | Sửa toàn bộ cấu hình và danh sách sản phẩm; giữ hoặc thay ảnh |
| DELETE /api/admin/events/{id} | ADMIN, cùng nguồn | Xóa Event, giữ nguyên kho và đơn cũ |
| GET /api/admin/events/{id}/banner | ADMIN | Preview ảnh kể cả chưa bắt đầu hoặc đã kết thúc |
| GET /api/events/{id}/banner | Công khai có điều kiện | Chỉ trả ảnh Event đang công khai |

GET /api/catalog giữ endpoint hiện tại và mở rộng DTO theo mục 6.4. POST /api/orders giữ quyền CUSTOMER, cùng nguồn, CASH/PENDING và giới hạn body hiện có; bổ sung kiểm tra expectedUnitPrice và phản hồi PRICE_CHANGED.

POST và PATCH Event nhận multipart gồm data JSON và file banner. Toàn bộ body tối đa 6 × 1024 × 1024 byte; metadata tối đa 32.000 byte UTF-8. Khi sửa hoặc tắt mà giữ ảnh, cho phép JSON theo cùng giới hạn metadata. Khi tạo bắt buộc có banner; khi sửa không upload thì giữ ảnh hiện tại, không nhận ID ảnh của Event khác.

Tạo và sửa trả ok=true, data.event và data.warnings (danh sách cảnh báo trùng lịch, rỗng nếu không trùng); danh sách trả data gồm events, total, page, totalPages, serverTime; xóa trả data.id. page là số nguyên an toàn 1–1.000.000, mặc định 1; API Event từ chối query lặp hoặc không hỗ trợ bằng 422. Đọc, sửa và xóa thành công trả 200; tạo trả 201. Lỗi gồm 401 chưa đăng nhập, 403 sai quyền hoặc Origin, 422 sai dữ liệu hoặc quá giới hạn, 404 không thấy Event hoặc ảnh, 500 lỗi đọc hoặc ghi an toàn.

409 PRICE_CHANGED thuộc endpoint đặt hàng, báo giá hiệu lực khác đơn giá kỳ vọng và không lưu đơn hoặc trừ tồn. Không còn trả 409 EVENT_OVERLAP khi trùng lịch Event. Giữ các mã lỗi tồn và idempotency hiện có.

JSON Event có Cache-Control: no-store. Ảnh là image/webp, X-Content-Type-Options: nosniff và no-store; ảnh preview ADMIN thêm private. Ảnh công khai phải kiểm tra lại điều kiện Event đang công khai, không chỉ tra ID BLOB.

### 7.5 Hợp đồng cảnh báo tồn hiện tại

GET /api/admin/reports/stock-alerts?page=1 yêu cầu ADMIN. Query chỉ nhận page không lặp, mặc định 1, số nguyên an toàn 1–1.000.000; ngày/tham số không hỗ trợ trả 422. GET không yêu cầu Origin. Phản hồi ok=true, data gồm items, total, page, totalPages, generatedAt (epoch milliseconds); item gồm productId, productName, color, size, quantity, warningQuantity. 401 chưa đăng nhập; 403 sai quyền; 500 STOCK_ALERT_FAILED thông báo chung, không SQL. Mọi phản hồi private, no-store. Thứ tự ưu tiên tồn thấp và ổn định; không sửa dữ liệu khi đọc.

### 7.6 Hợp đồng API thay đổi ngày 27/10

Hợp đồng cập nhật kho bổ sung version/gender. Đơn bổ sung orderStatus và PAID. Endpoint chuyển trạng thái/hủy/thu tiền và mã lỗi chính xác phải đối chiếu code cuối do agent chính bàn giao; không suy ra từ endpoint đọc lịch sử. Trong lúc chưa chốt artifact triển khai, các TC mới ở trạng thái Not run. API ghi mới tiếp tục same-origin, kiểm quyền phía server, no-store và không lộ SQL.

## 8 Yêu cầu phi chức năng

### 8.1 Bảo mật và riêng tư

**NFR-SEC-01.** Mật khẩu phải băm bằng scrypt có salt, so sánh bằng cơ chế timing-safe; không lưu hoặc phản hồi mật khẩu rõ. Token phiên chỉ lưu hash trong database.

**NFR-SEC-02.** Kiểm tra quyền tại máy chủ trước thao tác dữ liệu được bảo vệ. Chi tiết đơn khách phải ràng buộc đồng thời ID đơn và ID người dùng trong truy vấn. Không dùng userId từ client làm căn cứ phân quyền.

**NFR-SEC-03.** SQL dùng tham số cho giá trị đầu vào. Ảnh phải được kiểm tra nội dung thực, kích thước và dung lượng. Lỗi nghiệp vụ không phản hồi SQL hoặc stack nội bộ.

**NFR-SEC-04.** Cookie, kiểm tra cùng nguồn và các header CSP, nosniff, chống nhúng frame, Referrer-Policy, Permissions-Policy phải được giữ. Production bật HSTS và cần HTTPS. Dữ liệu tài khoản, kho, đơn và báo cáo dùng no-store; ảnh quản trị và báo cáo dùng private, no-store.

**NFR-SEC-05.** Danh mục công khai không lộ ngưỡng hoặc hồ sơ; lịch sử khách không lộ đơn người khác hay giá vốn; báo cáo tổng hợp và PDF không chứa dữ liệu nhận hàng hoặc tài khoản khách.

### 8.2 Độ tin cậy và toàn vẹn

**NFR-REL-01.** Ghi kho, đặt đơn, hủy đơn và cập nhật vòng đời phải dùng transaction InnoDB để bảo đảm tất cả thành công hoặc rollback. Các đường cạnh tranh khóa dòng bằng `SELECT ... FOR UPDATE` hoặc cập nhật có điều kiện; không bán vượt, ghi đè phiên bản kho mới hơn hoặc hoàn tồn hai lần.

**NFR-REL-02.** Chống gửi lại phải dựa vào khóa theo tài khoản và nội dung chuẩn hóa. Mất phản hồi không được khiến thao tác thử lại trừ tồn hoặc tính doanh thu hai lần.

**NFR-REL-03.** Các bảng báo cáo phải nhất quán trong cùng lần đọc; `BIGINT` từ MySQL không được âm thầm mất chính xác khi qua JavaScript. Thay đổi sản phẩm không làm hỏng dữ liệu đơn cũ.

**NFR-REL-04.** Phần Event phải kiểm tra trùng lịch và ghi cấu hình trong cùng giao dịch; đọc giá kho và ưu đãi cùng snapshot đặt đơn. Dùng một giờ máy chủ mỗi lần xử lý để tránh hai dòng cùng đơn thuộc hai trạng thái lịch khác nhau. Timer trình duyệt hỗ trợ hiển thị, không thay kiểm tra giá của máy chủ.

### 8.3 Khả dụng và khả năng tiếp cận

**NFR-UX-01.** Giao diện tiếng Việt, tiền định dạng VNĐ, lịch sử và báo cáo thể hiện giờ Việt Nam. Biểu mẫu có nhãn và thông báo lỗi rõ; màn hình có trạng thái đang tải, rỗng và thử lại phù hợp.

**NFR-UX-02.** Menu và dialog thao tác được bằng bàn phím, đóng bằng Escape và có focus rõ. Nội dung nền không chiếm tương tác khi dialog modal mở. Thông báo dùng status hoặc alert phù hợp; tôn trọng reduced motion.

**NFR-UX-03.** Bố cục phải sử dụng được ở chiều rộng 320, 768, 1024 và 1440 pixel. Bảng rộng có vùng cuộn ngang điều khiển được; không làm mất nút hoặc nội dung chính. Đây là tiêu chí kiểm tra, không phải tuyên bố hệ thống đã được chứng nhận WCAG.

**NFR-UX-04.** Banner Event phải giữ tỷ lệ và có alt theo tiêu đề, kèm tiêu đề và nút dạng văn bản. Không dùng carousel tự chạy. Giảm giá phải truy cập được cả desktop và menu mobile, có trạng thái active, hỗ trợ URL trực tiếp và Back/Forward. Lỗi tải lại giá phải giữ khách biết rằng checkout chưa được xác nhận.

### 8.4 Hiệu năng và bảo trì

**NFR-PERF-01.** Kho, lịch sử và sản phẩm báo cáo phân trang 20 bản ghi theo hợp đồng. Chỉ mục phải hỗ trợ truy vấn lịch sử theo khách và thời gian. Không có cam kết định lượng đã chốt về thời gian đáp ứng, số người đồng thời hoặc độ sẵn sàng.

**NFR-MAINT-01.** Giữ tách biệt HTTP, nghiệp vụ, repository, xử lý ảnh và tạo PDF; DTO công khai chỉ có trường cần thiết. Dùng chung quy tắc tiền và thời gian giữa các cách xuất dữ liệu.

**NFR-OPS-01.** URL, tài khoản và mật khẩu MySQL không đưa vào mã nguồn công khai. Runtime lấy kết nối từ `DATABASE_URL`; test phá dữ liệu chỉ dùng `TEST_DATABASE_URL` trỏ database riêng có hậu tố `_test` và khác database phát triển. Migration tăng dần phải chạy lặp lại được; down migration cần cờ cho phép cùng xác nhận đúng database test. Triển khai production phải có lưu trữ bền vững, giới hạn pool, quản lý secret, sao lưu và thử phục hồi. Giỏ, sessionStorage và file SQLite cũ không phải bản sao lưu của dữ liệu MySQL mới.

## 9 Tiêu chí nghiệm thu và truy vết

### 9.1 Ma trận kiểm tra

Các dòng dưới đây mô tả điều kiện phải kiểm tra khi nghiệm thu; không phải báo cáo kết quả thực thi.

| Mã | Yêu cầu và ca sử dụng | Điều kiện đạt |
| --- | --- | --- |
| AC-01 | FR-ID-01; UC-01 | Đăng ký hợp lệ tạo CUSTOMER; tự gửi ADMIN không nâng quyền; dữ liệu sai hoặc email trùng bị từ chối |
| AC-02 | FR-ID-02–04; UC-02 | Đăng nhập chuyển đúng trang; cookie được bảo vệ; phiên hết hạn và logout không còn dùng được |
| AC-03 | FR-ID-03; UC-02 | Sau 10 lần sai, lần tiếp theo bị 429 kèm Retry-After; thông báo không phân biệt email chưa có |
| AC-04 | FR-ID-05; UC-10 | Chỉ ADMIN tạo tài khoản; thiếu hồ sơ ADMIN bị từ chối; phiên người tạo không đổi |
| AC-05 | FR-CAT-01–03; UC-03 | Hàng có ảnh từ kho hiện đúng; Unisex thuộc hai bộ lọc; chọn màu đổi đúng ảnh và tồn size |
| AC-06 | FR-CAT-04; UC-03 | Có tải, lỗi, thử lại; focus lại cập nhật kho; hết hàng không thêm được |
| AC-07 | FR-CART-01–02; UC-04 | Gộp đúng biến thể, giới hạn 10 và tồn; dữ liệu lưu sai bị loại; storage lỗi vẫn thao tác được |
| AC-08 | FR-CART-03; BR-01 | Tiền hàng 698.999đ có phí 30.000đ; 699.000đ miễn phí; giỏ rỗng phí 0 |
| AC-09 | FR-ORD-01–02; UC-05 | Chặn khách chưa đăng nhập, ADMIN, sai Origin; bỏ qua giá và userId giả do client gửi |
| AC-10 | FR-ORD-03; BR-02–03 | Một dòng thiếu tồn hoặc lỗi ghi làm rollback toàn đơn; cạnh tranh không tạo tồn âm |
| AC-11 | FR-ORD-04–05; UC-05 | Đơn mới paymentMethod=CASH, orderStatus=PENDING, paymentStatus=PENDING; cùng khóa cùng nội dung trả đơn cũ và tồn không giảm thêm; khác nội dung bị 409 |
| AC-12 | FR-ORD-06; UC-05 | Mô phỏng mất phản hồi: giữ khóa và payload, khóa chỉnh sửa; thử lại nhận đúng kết quả cũ |
| AC-13 | FR-INV-01,07; UC-09 | Tìm kho không dấu đúng; 21 hàng chia 20+1; quantity bằng ngưỡng cũng cảnh báo |
| AC-14 | FR-INV-02–05; UC-06–07 | Từ chối size hoặc màu trùng, tồn sai, tổng vượt giới hạn, ảnh giả và ảnh của sản phẩm khác |
| AC-15 | FR-INV-06,08; UC-08 | Xóa giữ đơn cũ; migration sang M giữ tổng, ảnh, ngưỡng và chạy lại không ghi đè size |
| AC-16 | FR-HIS-01,05; UC-11 | Hai khách chỉ đọc đơn của mình; đổi ID đơn khách khác trả 404; query customerId ở API khách bị 422 |
| AC-17 | FR-HIS-02–04; UC-11–12 | ADMIN lọc khách đúng; 21 đơn chia 20+1; trùng thời gian vẫn ổn định; chi tiết giữ snapshot |
| AC-18 | BR-05; FR-HIS-03 | Biên đầu, cuối ngày UTC+7 đúng; ngày không thật, khoảng đảo và query lặp hoặc lạ bị từ chối |
| AC-19 | FR-REP-01–03; UC-13 | Ví dụ mục 4.5 đúng mọi tổng; PENDING vẫn được tính; nhiều dòng không nhân số đơn hoặc phí |
| AC-20 | FR-REP-04–05; BR-07 | Tổng nhóm thời gian và toàn bộ sản phẩm khớp; 3 × 101đ có giá vốn 183đ; phân trang không đổi tổng |
| AC-21 | FR-REP-06; NFR-REL-03 | Khoảng rỗng trả 0; đổi giá hoặc xóa hàng không đổi báo cáo cũ; tổng quá an toàn trả lỗi rõ |
| AC-22 | FR-PDF-01–04; UC-14 | Chỉ ADMIN tải PDF; tiếng Việt đúng; có ghi chú, thời gian, số trang và toàn bộ hơn 20 sản phẩm |
| AC-23 | FR-PDF-02–03 | PDF nhiều trang không mất nội dung, lặp header; dùng cùng dữ liệu tính, màn hình tải lại sau xuất |
| AC-24 | NFR-SEC-02,05 | API JSON và PDF chặn sai quyền; DTO không lộ hash, token, ngưỡng hoặc thông tin ngoài phạm vi |
| AC-25 | NFR-UX-01–03 | Hoàn thành luồng bằng Tab, Shift+Tab, Enter, Escape; không mất chức năng ở bốn kích thước màn hình |
| AC-26 | FR-EVT-01,13; UC-15–16 | ADMIN tạo, sửa, bật, tắt, xóa Event; CUSTOMER và vãng lai bị chặn API quản trị, preview; ghi sai Origin bị 403 |
| AC-27 | FR-EVT-02–03; UC-15 | Từ chối sản phẩm trùng hoặc không tồn tại, phần trăm âm, 0, 100, lẻ hoặc chuỗi; thời gian sai hoặc đảo; mỗi hàng có phần trăm riêng |
| AC-28 | FR-EVT-13–14; UC-15 | Ảnh giả, sai MIME, quá dung lượng hoặc pixel bị từ chối; giữ đúng ảnh cũ; lỗi ghi rollback Event, banner và liên kết |
| AC-29 | FR-EVT-04,10; BR-09 | Trước bắt đầu, đúng bắt đầu, đúng kết thúc và khi tắt cho giá, trạng thái, banner đúng; diễn giải giờ Việt Nam đúng |
| AC-30 | FR-EVT-05,10; UC-15–16 | Cho phép lưu nhiều Event bật trùng lịch cùng sản phẩm kèm cảnh báo tên sản phẩm và Event trùng (không chặn 409); chọn mức giảm cao nhất (`discount_percent DESC, starts_at DESC, id DESC`), tự chuyển về mức còn lại khi Event thắng kết thúc/tắt/xóa; sản phẩm trùng chỉ thuộc `eventId` của Event thắng và ẩn banner Event không thắng sản phẩm nào; giá catalog bằng giá đặt hàng |
| AC-31 | FR-EVT-06–07; UC-17 | Ví dụ 25% và làm tròn đúng; giá tối thiểu 1đ; không giảm thật thì không nhãn; thẻ, chi tiết, giỏ và sắp giá nhất quán |
| AC-32 | FR-EVT-10–11; UC-17 | Giảm giá và banner đúng từ trang chủ, tài khoản, giỏ, URL trực tiếp, Back/Forward, mobile; Event hết không hiện hàng thường như hàng giảm |
| AC-33 | FR-EVT-09; UC-18 | Giá đổi trả PRICE_CHANGED, không lưu đơn hoặc trừ tồn; tải lại xong khách xác nhận với khóa mới; caller cũ vẫn dùng được |
| AC-34 | FR-EVT-08–09; BR-12 | Giả giá, phần trăm hoặc Event không đổi giá máy chủ; snapshot là giá giảm; replay sau khi Event hết trả đúng đơn cũ |
| AC-35 | FR-EVT-08; UC-05 | Thiếu tồn hoặc lỗi ghi vẫn rollback; tranh tồn không âm; phí miễn giao tính từ tiền hàng sau giảm, không từ giá gốc |
| AC-36 | FR-EVT-08,14; UC-11–14 | Lịch sử, báo cáo và PDF dùng giá giảm snapshot; giá vốn 60% từ giá thực bán; sửa hoặc xóa Event không đổi đơn cũ |
| AC-37 | FR-EVT-03,10,14 | Hàng bị xóa hoặc chưa công khai không lọt catalog; không còn hàng phù hợp thì ẩn banner; migration giữ kho, tồn, đơn; không Event giữ hành vi cũ |
| AC-38 | FR-EVT-12–13; NFR-UX-04 | Timer và focus cập nhật lịch; mạng lỗi không xác nhận giá cũ; label, alt, focus, bàn phím, trạng thái lỗi và bố cục dùng được |

| AC-39 | FR-REP-07; UC-13; NFR-UX-01–03 | Chuyển Doanh thu/Lợi nhuận/Sản phẩm; cột doanh thu tối đa 30 kỳ gần nhất, bảng vẫn đủ; biểu đồ tròn khớp số tiền làm tròn và có chú giải |
| AC-40 | FR-REP-08; FR-REP-05; UC-13 | Top10 toàn khoảng không đổi khi chuyển trang 20+1; đúng thứ tự; biểu đồ dùng topProducts, không lấy trang bảng |
| AC-41 | FR-REP-09; FR-INV-07; UC-09,13 | Cảnh báo theo màu/size hiện tại, gồm bằng ngưỡng/0; không nhận ngày; phân trang 20 ổn định, đổi tồn cập nhật kết quả |
| AC-42 | FR-REP-09; FR-PDF-02,04; UC-13–14 | Chỉ ADMIN đọc cảnh báo, private/no-store, không ảnh/PII; có tải/lỗi/thử lại/rỗng/mở kho; nút PDF ghi tổng hợp, không xuất cảnh báo |

| AC-43 | FR-INV-09; BR-14; UC-07 | Mở sửa tồn5, checkout còn4; lưu colors/version cũ bị409, không phục hồi5; reload/sửa lại hợp lệ; metadata giữ tồn |
| AC-44 | FR-CAT-05; FR-INV-02; UC-03,06–07 | Nam/Nữ/Unisex được lưu độc lập tên; migrate đúng một lần; tìm ao/đ hoặc d khớp không dấu; lọc vẫn đúng |
| AC-45 | FR-CART-04; BR-15; UC-04 | Guest merge một lần theo cap/tồn; A logout/B login không chuyển giỏ; nhãn tạo tài khoản đúng CUSTOMER/ADMIN |
| AC-46 | FR-ORD-07; BR-15; UC-05 | Mất phản hồi rồi reload khôi phục nguyên key/payload theo user; retry không tạo/trừ lần2; B không thấy pending của A |
| AC-47 | FR-ORD-08; BR-16; UC-19 | Chỉ ADMIN chuyển đúng chuỗi; chặn nhảy/lùi; đơn cũ thiếu order_lifecycle được đọc mặc định orderStatus=PENDING mà không backfill, giữ snapshot; UI hiển thị orderStatus và paymentStatus riêng |
| AC-48 | FR-ORD-09; UC-20; BR-14,16 | Khách chỉ hủy own PENDING, ADMIN hủy PENDING/CONFIRMED; chặn SHIPPING/DELIVERED; hoàn đúng size/tổng/version một lần |
| AC-49 | FR-ORD-09; NFR-REL-01; UC-20 | Hủy retry không hoàn2 lần; thiếu biến thể vẫn hủy, có ghi chú và không tái tạo; lỗi ghi/quá giới hạn rollback toàn trạng thái/tồn |
| AC-50 | FR-ORD-10; BR-16; UC-21 | Chỉ ADMIN thu khi DELIVERED, chuyển PAID; retry không tạo tiền/lần ghi nhận2; khách/trạng thái khác bị chặn |
| AC-51 | FR-REP-10; BR-17; UC-13–14 | JSON/PDF bỏ CANCELLED ở mọi tổng/nhóm/top10; vẫn tính PENDING chưa hủy và giữ60%; lịch sử giữ đơn hủy |
| AC-52 | FR-EVT-15; BR-18; UC-15–16 | Xóa hàng cuối ẩn banner; Event rỗng xem, lưu enabled=false với products rỗng, tắt hoặc xóa được; bật/lưu enabled=true bị từ chối khi chưa có hàng hợp lệ |
| AC-53 | FR-REP-05; UC-13 | Bảng sản phẩm hiển thị giá vốn/lợi nhuận khớp backend và phí không gộp lợi nhuận |
| AC-54 | NFR-REL-01,03; NFR-OPS-01 | MySQL tạo schema từ migration và chạy lại an toàn; định danh/idempotency phân biệt hoa thường còn email không phân biệt; down/reset bị chặn ngoài database `_test`; fixture MySQL tái lập đúng và giao dịch lỗi rollback toàn bộ |

### 9.2 Cách kiểm tra

Kiểm tra hàm và dịch vụ tập trung vào validation, phân quyền, tiền, ngày, idempotency và snapshot. Kiểm tra tích hợp dùng database MySQL riêng từ `TEST_DATABASE_URL` để chứng minh migration lặp lại, collation, `BIGINT`, giao dịch, khóa cạnh tranh, rollback, ràng buộc và truy vấn chủ đơn. Không dùng database phát triển/vận hành để chạy các tình huống reset, down migration, xóa hoặc thay đổi tồn.

Kiểm tra giao diện cần trình duyệt thật cho chọn biến thể, giỏ, lỗi mạng, menu, dialog, lịch sử, bộ lọc và tải PDF. PDF cần đối chiếu số liệu, trích xuất chữ tiếng Việt và xem bố cục nhiều trang. Kiểm tra bằng mã hoặc unit test không thay thế bằng chứng thao tác giao diện.

Các tệp kiểm tra hiện có tham chiếu theo nhóm: auth, catalog, inventory, orders, reports, `mysql-database`, `inventory-migrations` và `test-database` trong `project-support/tests/`. Quy trình chuẩn reset `forme_test` bằng `npm run db:test:reset`, chạy Node tuần tự bằng `npm test`, rồi `npm run typecheck`, `npm run build` và `npm run test:e2e`. Chưa có script lint.

Phần Event có fixture và kiểm tra tự động cho AC-26–38: clock truyền vào dịch vụ, biên startsAt/endsAt, giao dịch chồng lịch đồng thời, migration bảo toàn dữ liệu, tương thích caller cũ, giá kỳ vọng, replay, điều hướng banner/timer và xác nhận lại giá. Đối chiếu chi tiết tại RUN-20261102-SALE-EVENTS và ma trận truy vết.

## 10 Giới hạn và điều kiện vận hành

### 10.1 Giới hạn nghiệp vụ hiện hành

- Chỉ hỗ trợ COD và vòng đời tối thiểu FR-ORD-08–10; chưa sửa nội dung đơn sau đặt, trả hàng/hoàn tiền hoặc tích hợp vận chuyển.
- Báo cáo ghi nhận theo thời điểm đặt, loại đơn đã hủy, vẫn gồm đơn chưa thu; không đồng nghĩa tiền đã thu. Giá vốn là quy ước60% giá bán snapshot.
- Giỏ theo tài khoản thuộc trình duyệt; recovery thuộc phiên tab, chưa đồng bộ thiết bị và không bảo đảm sau đóng tab/xóa dữ liệu phiên.
- Chỉ CUSTOMER/ADMIN; chưa có quyền nhân viên riêng hoặc quản lý vòng đời tài khoản. Khôi phục mật khẩu cho khách hàng được mô tả ở FR-ID-07.
- Event đã triển khai; Event rỗng, giá hiệu lực, banner, lịch, quyền quản trị và xác nhận lại giá có kiểm thử Node/MySQL và Chromium.

### 10.2 Giới hạn kỹ thuật

- Báo cáo hiện đọc toàn bộ các đơn và dòng phù hợp vào bộ nhớ để tổng hợp số nguyên chính xác; phân trang sản phẩm không giới hạn lượng dữ liệu máy chủ phải đọc. Dữ liệu lớn cần đánh giá lại bộ nhớ và thời gian xuất.
- MySQL cần backup/restore, quản lý secret, giới hạn connection pool và theo dõi lock/deadlock phù hợp với môi trường triển khai; kế hoạch hiện tại mới kiểm chứng local/test, chưa provision production.
- Bộ test nằm tại `project-support/tests/` và được version cùng mã; dữ liệu sinh ra, báo cáo Playwright và cấu hình bí mật cục bộ vẫn bị loại khỏi Git.
- Không có mục tiêu SLA, tải đồng thời hoặc coverage được phê duyệt. Không suy diễn kết quả chạy local thành chứng nhận hiệu năng hoặc an toàn triển khai.

## 11 Tài liệu tham chiếu

| Mã | Tài liệu hoặc nhóm mã | Vai trò tham chiếu |
| --- | --- | --- |
| REF-01 | SPEC.md | Nền yêu cầu tài khoản, kho, cửa hàng, giỏ và đặt COD |
| REF-02 | CAPABILITY-MAP.md | Phạm vi lịch sử, báo cáo; quyết định doanh thu theo đơn và giá vốn 60% |
| REF-03 | SPEC-purchase-history.md | Chi tiết lịch sử, phân quyền, lọc ngày, phân trang và tiêu chí kiểm tra |
| REF-04 | SPEC-sales-reports.md | Quy tắc tổng hợp, làm tròn, hợp đồng báo cáo và xuất PDF |
| REF-05 | README.md; docs/backend-architecture.md | Vận hành, cấu trúc dự án, phân lớp và nguyên tắc backend |
| REF-06 | package.json; lib/database.ts; next.config.ts | Công nghệ, schema, ràng buộc và cấu hình bảo vệ |
| REF-07 | lib/auth*, lib/inventory*, lib/catalog*, lib/store-catalog.ts, lib/orders.ts, lib/order-* | Hành vi tài khoản, sản phẩm, kho, đặt đơn và lịch sử |
| REF-08 | lib/sales-reports.ts; lib/sales-report-*; components/SalesReports.tsx | Công thức hiện hành, bộ lọc, quyền và PDF |
| REF-09 | app, components, tests | Trang, điều hướng, giỏ, đặt hàng và bộ kiểm tra tương ứng |
| REF-10 | SPEC-sale-events.md | Nguồn thiết kế lịch sử cho quản trị Event, lịch, ảnh, phần trăm theo sản phẩm, giá hiệu lực và checkout đã triển khai |
| REF-11 | database/migrations; compose.yaml; project-support/docs/test-database.md; docs/superpowers/specs/2026-10-29-mysql-cutover-design.md | Schema MySQL, môi trường local/test, quy tắc migration, seed/reset và quyết định cutover |

Nền tài liệu 1.1 được giữ trong SRS 1.7, áp dụng cho ứng dụng FORME 0.1.0 và phạm vi Event đề xuất trong đồ án SE102. Thay đổi phương thức thanh toán, vai trò, vòng đời đơn, phí giao hàng, cơ chế ưu đãi, nền dữ liệu hoặc cách tính giá vốn cần được phản ánh vào các yêu cầu và ca kiểm tra liên quan.

## 12 Nguồn và điểm còn mở

FR-REP-07–09/AC-39–42 định danh hóa yêu cầu giao diện đã có trong SPEC-sales-reports.md/README, không thêm tính năng. UC-13 bước 4 bao gồm ba hạng mục/biểu đồ/top10; UC-09,13 bao gồm cảnh báo tồn hiện tại; UC-14 vẫn xuất tổng hợp.

ID lịch sử HIS-AC-01–09 đối chiếu AC-16–18,24–25; REP-AC-01–08 đối chiếu AC-19–21,24; PDF-AC-01–03 đối chiếu AC-22–24; UI-AC-01 đối chiếu AC-25,39–42. EVT-AC-01–13 đối chiếu lần lượt AC-26–38. Quy tắc HIS-01–06, REP-01–07, PDF-01–04, EVT-01–09 vẫn giữ nguyên tại nguồn lịch sử. SPEC.md 14/10 có vài ID FR trùng tên khác (FR-ID-02 là validation, FR-INV-04 là cảnh báo); SRS dùng định nghĩa bản tổng hợp 1.1, không diễn giải ID lịch sử ngoài ngữ cảnh nguồn/ngày.

### 12.1 Nhật ký thay đổi được yêu cầu ngày 27/10/2026

| ID nguồn | Nội dung/tác động | Tiêu chí thay đổi đã được yêu cầu, cần kiểm chứng |
| --- | --- | --- |
| OD-01 | Chống biểu mẫu kho cũ ghi đè tồn checkout; cần chính sách xung đột/version hoặc điều chỉnh tồn | Dùng expectedVersion; stale409 INVENTORY_CHANGED; tải lại trước lưu |
| OD-02 | Retry qua reload/rời trang; lưu khóa/payload và riêng tư | sessionStorage theo user trong cùng phiên tab; retry nguyên payload/key, không chuyển A→B |
| OD-03 | Vòng đời COD/giao/hủy/hoàn; tác động tồn/quyền/doanh thu | Đã chọn vòng đời COD tối thiểu; xem FR-ORD-08–10 và FR-REP-10 |
| OD-04 | Giới tính riêng; migration/UI/filter | Nam/Nữ/Unisex; backfill hậu tố một lần, tên đổi không đổi gender |
| OD-05 | Giỏ theo user; tác động đăng nhập/xuất/giỏ vãng lai | Giỏ mỗi user; guest gộp một lần theo cap/tồn rồi xóa nguồn |
| OD-06 | Event mất hàng cuối; cho phép rỗng/tự tắt/chặn xóa | Event rỗng được xem/tắt/xóa; chỉ bật hoặc lưu enabled=true khi còn >=1 sản phẩm hợp lệ |

### 12.2 Khoảng cách quan sát được

SPEC-sales-reports mục 2 yêu cầu bảng sản phẩm có giá vốn/lợi nhuận; FR-REP-05/DTO giữ quy tắc này. components/SalesReports.tsx có các cột tên/ID, số lượng, doanh thu, giá vốn quy ước và lợi nhuận ước tính. AC-53/TC-253 đã Pass trên Chromium với fixture ngày 14/10/2026.

Người dùng đã yêu cầu áp dụng các đề xuất và đã chọn bổ sung vòng đời COD tối thiểu. OD-01–06 chuyển thành yêu cầu thay đổi tại mục3.10/4.6; trạng thái triển khai/kiểm chứng tiếp tục tách biệt. Các chi tiết Event khác còn mang nhãn Proposed/Draft giữ nguyên. RUN-20261027-01 chỉ là baseline trước thay đổi, không chứng minh các yêu cầu mới.


### 12.3 Chốt trạng thái ngày 28/10/2026

Kho có version/expectedVersion và gender; giỏ tách tài khoản và pending checkout theo sessionStorage; COD có API PATCH khách/quản trị và bảng order_lifecycle; báo cáo loại đơn hủy. Event có migration, API quản trị/công khai, pricing catalog/checkout và UI. Xem RUN02, RUN-20261102-SALE-EVENTS và RUN-20261122-HARDENING; vẫn chưa có SLA tải lớn hoặc nghiệm thu production.

Bảng order_lifecycle lưu order_id (PK/FK), status, updated_at, updated_by, updated_source và cancellation_note. Trạng thái và thời điểm thanh toán đọc trực tiếp từ orders; migration 004 chuyển thời điểm thu COD cũ mà không đổi snapshot. Hủy ghi chú biến thể mất và không tự tái tạo.

Checkout gửi X-Checkout-Customer-Id; lệch phiên trả409 CHECKOUT_ACCOUNT_CHANGED. Không tạo lần đặt mới khi IDEMPOTENCY_CONFLICT còn chưa xác minh. Lỗi mạng, 5xx và thay phiên giữ yêu cầu cũ; storage phiên không ghi được thì không gửi đơn mới. Đóng phiên tab hoặc xóa storage có thể mất recovery; cần đối chiếu lịch sử trước đặt lại.

### 12.4 Chốt chuyển nền dữ liệu ngày 30/10/2026

Runtime, repository, seed/reset và kiểm thử hiện hành dùng MySQL 8 qua `mysql2/promise`; không duy trì hai backend song song và không thêm ORM. Schema được tạo bởi migration đánh số trong `database/migrations/`; local/test có thể chạy MySQL 8 bằng `compose.yaml`. Dữ liệu SQLite cũ không được nhập, đọc hoặc đồng bộ ngược; các file `.db` được giữ nguyên làm bản lưu lịch sử theo quyết định cutover.

RUN-20261122-HARDENING ghi nhận fixture `forme_test`, bộ Node/MySQL tests, typecheck, production build và 33/33 Playwright Chromium đều đạt trên Next.js 16.4.6; npm audit không còn advisory. Backup safety và vòng backup/restore 12 bảng đã Pass trên database thử. Kết quả chứng minh môi trường local/test; chưa chứng minh backup/PITR do hạ tầng production quản lý, tải lớn hoặc Firefox/WebKit.

### 12.5 Thanh toán VNPay Sandbox trong các bản trước

Các yêu cầu FR-PAY-01–07 dưới đây ghi lại phạm vi Sandbox cũ. Yêu cầu thanh toán đang áp dụng nằm ở mục 12.6.

- **FR-PAY-01:** Checkout cho CUSTOMER chọn COD hoặc VNPay Sandbox; giá, phí và tồn được máy chủ tính. Đơn VNPay và attempt giữ tồn trong cùng transaction; retry cùng mã và payload trả lại cùng URL đã lưu.
- **FR-PAY-02:** Chỉ IPN VNPay có chữ ký, merchant, số tiền và mã giao dịch hợp lệ được ghi PAID. Return chỉ đọc; ID giao dịch và trạng thái chỉ trả cho chủ đơn.
- **FR-PAY-03:** Sau hạn, QueryDR phải được xác minh trước khi hủy và hoàn tồn. Kết quả mơ hồ hoặc thành công chưa có IPN chuyển REVIEW_REQUIRED và giữ tồn; callback thành công đến sau hủy cũng chuyển REVIEW_REQUIRED.
- **FR-PAY-04:** VNPay chưa trả không được chuyển giao; đơn VNPay không cho hủy thủ công hoặc xác nhận thu COD. Báo cáo chỉ tính VNPay PAID không hủy; COD giữ quy tắc trước đây.
- **FR-PAY-05:** Return có trạng thái chờ, thành công, hết hạn và cần kiểm tra; khi hết hạn khách có thể thêm lại hàng vào giỏ theo giá và tồn hiện tại.
- **FR-PAY-06:** Mỗi lần đối soát qua CLI/HTTP ghi nguồn, thời điểm, trạng thái và bộ đếm; lỗi chỉ lưu mã tổng quát. Scheduler bên ngoài gọi định kỳ, ứng dụng không tự chạy timer nền.
- **FR-PAY-07:** ADMIN xem và lọc hàng đợi REVIEW_REQUIRED, chi tiết sản phẩm và lịch sử đối soát; giải quyết bằng `NO_CHARGE_CONFIRMED` hoặc `SANDBOX_REFUND_RECORDED` cùng mã hồ sơ không chứa PII. Actor lấy từ session, thao tác lặp cùng dữ liệu không hoàn tồn hai lần. Kết quả hoàn tiền chỉ là ghi nhận thao tác bên ngoài Sandbox.

Sandbox thật và HTTPS tunnel cần người vận hành cung cấp; chưa có refund hoặc nghiệm thu nhận tiền production. Hướng dẫn: [vnpay-sandbox.md](vnpay-sandbox.md).

### 12.6 Hiện trạng trên w4t10 tại commit 6f83ca9

- **FR-ID-06 Đăng nhập Google.** Khi OAuth được cấu hình, khách có thể dùng Gmail đã xác minh. Email trùng liên kết với tài khoản hiện có và giữ vai trò. Tài khoản tạo mới qua Google có vai trò CUSTOMER.
- **FR-ID-07 Đặt lại mật khẩu.** CUSTOMER bật đăng nhập bằng mật khẩu có thể nhận link SMTP dùng một lần, hết hạn sau 15 phút. Đặt lại thành công thu hồi các phiên hiện có. Luồng này loại trừ ADMIN và tài khoản chỉ dùng Google.
- **FR-PAY-08 Chuyển khoản giả lập.** Chỉ bật với MySQL loopback, theo một trong hai chế độ: `VNPAY_DEMO=1` trên database có tên kết thúc bằng `_test`, hoặc `VNPAY_DEMO=dev` trên database có tên kết thúc bằng `_dev` khi chạy `next dev`. Bản build production không nhận chế độ `dev`. Khách xem QR minh họa, bấm xác nhận hoặc hủy trực tiếp trên localhost. Sau 5 phút, đơn chờ hết hạn; tiến trình demo hoặc máy chủ `next dev` xử lý hết hạn và hoàn tồn kể cả khi tab đã đóng. Chủ đơn được xác thực và các cập nhật lặp không hoàn tồn hai lần. Trang hiển thị kết quả cuối rồi tự về trang chủ sau 5 giây. Không có tích hợp ngân hàng thật trong luồng này.
- **FR-ORD-11 Vòng đời đơn chuyển khoản.** Đơn chuyển khoản cần PAID trước khi ADMIN đưa vào giao hàng. Đơn PENDING đã PAID đi thẳng đến SHIPPING; đơn cũ CONFIRMED đã PAID vẫn có thể chuyển SHIPPING. Quy tắc thu COD áp dụng riêng cho CASH.
- **FR-ORD-12 Email đơn hàng.** Hệ thống ghi outbox cùng transaction ở mốc tạo đơn COD, chuyển khoản lần đầu PAID hoặc chuyển đơn lần đầu sang SHIPPING. Worker gửi SMTP và dùng thông tin chủ đơn. Khóa theo đơn và loại sự kiện ngăn enqueue trùng.
- **Kiểm thử self-healing.** Self-healing thuộc bộ Playwright thử nghiệm. Phương pháp, số liệu và giới hạn được ghi trong [báo cáo vòng đầu](self-healing-comparison.md) và [báo cáo vòng ca khó](self-healing-comparison-hard.md).
