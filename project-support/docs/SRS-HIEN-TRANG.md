# ĐẶC TẢ YÊU CẦU PHẦN MỀM — FORME

**Đồ án:** Website cửa hàng quần áo FORME và kiểm thử self-healing bằng LLM

**Phiên bản:** 2.3 — Bản mô tả hiện trạng triển khai

**Ngày đối chiếu:** 26/12/2026

**Ứng dụng:** `forme-storefront` 0.1.0 (w4t10, sau commit `192f650`, gồm chế độ chuyển khoản giả lập trên `next dev`)

## 1. Giới thiệu

### 1.1. Mục tiêu tài liệu

Tài liệu mô tả yêu cầu của những chức năng quan sát được trong mã nguồn đồ án tại thời điểm đối chiếu, làm cơ sở trình bày đồ án, phát triển, kiểm thử và đánh giá. Các yêu cầu dùng từ “phải” là hành vi cần bảo toàn khi tiếp tục phát triển; việc tồn tại mã nguồn không tự chứng minh mọi tình huống đã được nghiệm thu.

Tài liệu này là bản SRS hiện trạng độc lập, đối chiếu Google OAuth, đặt lại mật khẩu, chuyển khoản giả lập, email đơn hàng, Event và self-healing với mã nguồn hiện hành; kế thừa các yêu cầu nghiệp vụ của [SRS chuẩn](SRS.md). Các mã yêu cầu trong bản này có tiền tố `HT-` để không làm thay đổi ý nghĩa mã FR/UC/AC trong SRS và ma trận truy vết cũ. Kế hoạch trong `docs/superpowers/plans/` là nguồn tham khảo mục tiêu, không được xem là bằng chứng đã triển khai.

### 1.2. Mục tiêu hệ thống

- Cung cấp website mua quần áo bằng tiếng Việt, cho phép tìm sản phẩm và chọn đúng màu, size.
- Quản lý thống nhất sản phẩm, tồn kho, giá ưu đãi và đơn hàng trên MySQL.
- Cho khách đặt COD và trình diễn QR chuyển khoản giả lập trong môi trường cục bộ, theo dõi đơn và hủy COD trong điều kiện cho phép.
- Cho quản trị viên quản lý kho, Event, tài khoản, vòng đời đơn, báo cáo và xuất PDF.
- Áp dụng LLM trong công cụ kiểm thử để tìm lại phần tử khi locator giao diện bị thay đổi, đồng thời giữ nguyên assertion nghiệp vụ.

### 1.3. Phạm vi

Phạm vi ứng dụng gồm tài khoản, phiên đăng nhập, đăng nhập Google có điều kiện, đặt lại mật khẩu qua SMTP, thông báo email đơn hàng, danh mục, giỏ, checkout, quản lý đơn, kho, Event giảm giá, lịch sử và báo cáo. Phần thanh toán QR trong phạm vi đồ án là QR chuyển khoản giả lập: người dùng xem QR minh họa và xác nhận thanh toán trên màn hình; không chuyển tiền thật hoặc kết nối cổng thanh toán bên ngoài. Mã UC-07/HT-FR-07 cũ được ngừng sử dụng; giữ các ID còn lại để tránh thay đổi truy vết.

Phạm vi hỗ trợ phát triển gồm migration, dữ liệu mẫu, sao lưu/khôi phục local/test, kiểm thử tự động, self-healing với fake LLM hoặc API tương thích OpenAI. Self-healing chạy trong bộ kiểm thử, không phải chức năng người mua sử dụng trên website.

Ngoài phạm vi đã làm: đơn vị vận chuyển bên ngoài, trả hàng/hoàn tiền thật, voucher, tích điểm, đánh giá, yêu thích, đổi mật khẩu trong hồ sơ, sửa hồ sơ, đồng bộ giỏ đa thiết bị và vai trò nhân viên riêng. Các API quản trị hàng đợi review/đối soát thanh toán cùng scheduler không hiện diện trong workspace được đối chiếu, dù tài liệu lịch sử có đề cập; không tính là chức năng hiện tại.

### 1.4. Đối tượng đọc

| Đối tượng | Mục đích sử dụng |
| --- | --- |
| Giảng viên, người đánh giá | Hiểu phạm vi, quy tắc, giới hạn và căn cứ kiểm chứng |
| Thành viên thực hiện đồ án | Phát triển và bảo toàn hành vi nghiệp vụ |
| Người kiểm thử | Xây dựng dữ liệu, ca kiểm tra và tiêu chí nghiệm thu |
| Người vận hành | Chuẩn bị cấu hình, database, tích hợp và backup |

### 1.5. Thuật ngữ

| Thuật ngữ | Định nghĩa |
| --- | --- |
| CUSTOMER / ADMIN | Hai vai trò tài khoản được lưu trong hệ thống |
| Khách vãng lai | Người chưa đăng nhập, không phải vai trò lưu trữ thứ ba |
| Biến thể | Một sản phẩm kết hợp một màu và một size |
| COD / CASH | Thanh toán tiền mặt khi nhận hàng / mã phương thức lưu trữ |
| Snapshot | Bản chụp tên, màu, size, đơn giá tại lúc tạo dòng đơn |
| Idempotency key | Mã UUID giúp gửi lại cùng yêu cầu mà không tạo đơn/trừ tồn lần nữa |
| Event | Chương trình giảm phần trăm theo sản phẩm, có lịch và banner |
| QR chuyển khoản giả lập | Luồng xác nhận thanh toán trên màn hình localhost với QR minh họa; không phát sinh chuyển tiền thật |
| OAuth | Luồng ủy quyền đăng nhập thông qua Google |
| Locator / Candidate | Cách xác định phần tử giao diện / phần tử ứng viên cho healing |
| LLM | Mô hình ngôn ngữ lớn được công cụ kiểm thử gọi để chọn candidate |
| Assertion nghiệp vụ | Kiểm tra giá, sản phẩm, điều hướng hoặc kết quả thực tế của chức năng |
| VNĐ | Tiền Việt Nam; số tiền nghiệp vụ xử lý bằng số nguyên |

### 1.6. Tài liệu tham khảo

| Mã | Nguồn | Giá trị sử dụng |
| --- | --- | --- |
| REF-01 | [README](../../README.md), [package.json](../../package.json) | Khả năng ứng dụng, script, công nghệ |
| REF-02 | [SRS 1.6](SRS.md), [ma trận cũ](REQUIREMENTS-TRACEABILITY.md) | Nền nghiệp vụ và ID lịch sử |
| REF-03 | [Kiến trúc backend](backend-architecture.md), [database test](test-database.md) | Phân lớp và môi trường dữ liệu |
| REF-04 | README mục trình diễn QR và các module/trang thanh toán giả lập | Chức năng giả lập bằng QR trong phạm vi hiện tại |
| REF-05 | [Self-healing](self-healing.md), `project-support/self-healing/` | Công cụ healing, báo cáo và giới hạn |
| REF-06 | `app/`, `components/`, `lib/`, `database/migrations/` | Nguồn đối chiếu chức năng, API, dữ liệu |
| REF-07 | `project-support/tests/`, `project-support/e2e/` | Ca kiểm thử hiện có |
| REF-08 | [Production readiness](production-readiness.md) | Rủi ro vận hành; các kết luận lịch sử cần đối chiếu mã mới |

## 2. Yêu cầu mức tổng thể

### 2.1. Mô hình tổng quan

Ứng dụng dùng Next.js App Router 16.4.6, React 19, TypeScript, Node.js 24+ và MySQL 8.0.16+. Giao diện gọi API; máy chủ kiểm tra phiên/quyền, xử lý nghiệp vụ qua service và repository. Ảnh sản phẩm được Sharp chuyển thành WebP và lưu trong MySQL; PDFKit tạo báo cáo tiếng Việt. Google và LLM cần cấu hình tương ứng; QR chuyển khoản giả lập chạy trong môi trường demo test.

```mermaid
flowchart LR
    V[Khách vãng lai] --> UI[Giao diện FORME]
    C[Khách hàng] --> UI
    A[Quản trị viên] --> UI
    UI --> API[Next.js API và server]
    API --> S[Dịch vụ nghiệp vụ]
    S --> DB[(MySQL)]
    API <--> G[Google OAuth]
    API <--> P[QR chuyển khoản giả lập nội bộ]
    T[Người kiểm thử] --> PW[Playwright và self-healing]
    PW --> UI
    PW <--> L[LLM tương thích OpenAI]
    PW --> R[Báo cáo JSON]
```

### 2.2. Quy trình tổng quát

1. Quản trị viên nhập sản phẩm, ảnh, màu, size và tồn; có thể tạo Event.
2. Khách xem danh mục, lọc/tìm kiếm, mở chi tiết và thêm biến thể vào giỏ.
3. Khách đăng nhập, kiểm tra giỏ, nhập thông tin nhận hàng và chọn COD hoặc QR chuyển khoản giả lập khi chạy demo.
4. Máy chủ kiểm tra lại tài khoản, giá, lịch Event, tồn và idempotency trong giao dịch tạo đơn.
5. Với COD, quản trị viên xử lý giao hàng và xác nhận thu tiền. Với QR chuyển khoản giả lập, khách chọn Xác nhận thanh toán hoặc Hủy trên màn hình; ứng dụng ghi nhận trạng thái mô phỏng trong hệ thống.
6. Khách tra cứu đơn của mình; quản trị viên tra cứu toàn cửa hàng và xem báo cáo/PDF.
7. Người kiểm thử chạy baseline hoặc mutation; self-healing tìm lại phần tử nhưng assertion vẫn quyết định nghiệp vụ đúng hay sai.

### 2.3. Tác nhân

| Mã | Tác nhân | Trách nhiệm |
| --- | --- | --- |
| ACT-01 | Khách vãng lai | Xem sản phẩm, lập giỏ, đăng ký/đăng nhập |
| ACT-02 | Khách hàng CUSTOMER | Đặt hàng, thanh toán, xem và hủy đơn hợp lệ của mình |
| ACT-03 | Quản trị viên ADMIN | Quản trị sản phẩm, Event, tài khoản, đơn và báo cáo |
| ACT-04 | Google | Xác thực tài khoản Gmail qua OAuth khi cấu hình |
| ACT-05 | Bộ xử lý QR chuyển khoản giả lập | Hiển thị QR/trang xác nhận và ghi nhận kết quả mô phỏng; không phải dịch vụ ngân hàng bên ngoài |
| ACT-06 | Người kiểm thử/vận hành | Chuẩn bị test DB, chạy test/healing, đọc kết quả, backup |
| ACT-07 | Provider LLM | Chọn candidate từ danh sách được công cụ cung cấp |

### 2.4. Giả định, phụ thuộc và ràng buộc

| Mã | Nội dung |
| --- | --- |
| HT-GT-01 | Người dùng có trình duyệt hỗ trợ JavaScript, cookie, localStorage/sessionStorage và dialog. Khi localStorage không dùng được, giỏ có thể tồn tại trong bộ nhớ trang. |
| HT-GT-02 | Máy chủ có MySQL hoạt động và migration phù hợp; database phát triển và test được tách riêng. |
| HT-GT-03 | Chỉ có CUSTOMER và ADMIN; đăng ký công khai không tạo ADMIN. |
| HT-GT-04 | Giá và tồn do máy chủ quyết định; thêm vào giỏ không giữ chỗ tồn. |
| HT-GT-05 | Thời gian hiển thị/lọc lịch sử và báo cáo dùng giờ Việt Nam; lịch Event dùng thời điểm máy chủ. |
| HT-GT-06 | Google, SMTP và LLM cần cấu hình tương ứng. Demo chuyển khoản chạy với MySQL trên cùng máy theo một trong hai chế độ: `VNPAY_DEMO=1` với database có tên kết thúc bằng `_test` (`npm run demo:vnpay`, cổng 3100), hoặc `VNPAY_DEMO=dev` với database có tên kết thúc bằng `_dev` khi chạy `next dev` (cổng 3000). Chế độ `dev` không hoạt động trong bản build production. |
| HT-GT-07 | Chưa có SLA, tải đồng thời, RPO/RTO hoặc ngưỡng coverage được xác lập bằng đo lường. |
| HT-GT-08 | Mã, tài liệu và dữ liệu có thể thay đổi; bản SRS này chỉ phản ánh snapshot ngày đối chiếu. |

## 3. Đặc tả Use Case và yêu cầu chức năng

Mỗi UC dưới đây có mã yêu cầu tương ứng `HT-FR-xx`. Luồng phụ/lỗi không được tạo dữ liệu một phần hoặc vượt quyền. “Kết quả” là hậu điều kiện khi thành công; lỗi phải bảo toàn dữ liệu theo quy tắc liên quan.

### UC-01 — Đăng ký khách hàng (HT-FR-01)

- **Tác nhân:** Khách vãng lai. **Tiền điều kiện:** Truy cập trang tài khoản.
- **Luồng chính:** (1) Nhập họ tên, Gmail, mật khẩu và xác nhận. (2) Máy chủ kiểm tra hợp lệ, email duy nhất. (3) Băm mật khẩu, tạo CUSTOMER và phiên. (4) Trả thông tin công khai của tài khoản.
- **Luồng phụ/lỗi:** Thiếu dữ liệu, email không phải Gmail, mật khẩu không trùng hoặc email đã dùng: báo lỗi; không tạo tài khoản. Giá trị role do client thêm không được nâng quyền.
- **Kết quả:** Có một tài khoản CUSTOMER và phiên đăng nhập hợp lệ.
- **Nghiệm thu:** Họ tên 2–100 ký tự; mật khẩu 8–128 ký tự; database không chứa mật khẩu thô.

**Activity diagram UC-01**

```mermaid
flowchart TD
    %% UC-01
    S((Bắt đầu)) --> A["Nhập thông tin đăng ký"]
    A --> B["Gửi biểu mẫu đăng ký"]
    B --> Q{"Dữ liệu hợp lệ và email chưa dùng?"}
    Q -->|Có| C["Băm mật khẩu, tạo CUSTOMER"]
    C --> D["Tạo phiên, trả thông tin tài khoản"]
    Q -->|Không| E["Báo lỗi, không tạo tài khoản"]
    D --> F((Kết thúc))
    E --> F
```


### UC-02 — Đăng nhập, khôi phục phiên và đăng xuất (HT-FR-02)

- **Tác nhân:** CUSTOMER, ADMIN; khách chưa đăng nhập. **Tiền điều kiện:** Có tài khoản khi đăng nhập bằng mật khẩu.
- **Luồng chính:** (1) Nhập email/mật khẩu. (2) Kiểm tra giới hạn thất bại và mật khẩu. (3) Thay token phiên đang gửi bằng token mới. (4) CUSTOMER chuyển đến cửa hàng, ADMIN đến quản trị. (5) Tải lại trang khôi phục phiên. (6) Đăng xuất xóa phiên hiện tại và cookie.
- **Luồng phụ/lỗi:** Sai email/mật khẩu dùng thông báo chung; sau 10 lần sai trong cửa sổ 15 phút theo email đã băm, từ chối các lần tiếp theo với 429. Phiên hết hạn được coi là chưa đăng nhập.
- **Kết quả:** Quyền trên giao diện và API tương ứng tài khoản; đăng xuất không thu hồi mọi phiên trên thiết bị khác.

**Activity diagram UC-02**

```mermaid
flowchart TD
    %% UC-02
    S((Bắt đầu)) --> A["Nhập email và mật khẩu"]
    A --> B["Kiểm tra giới hạn và mật khẩu"]
    B --> Q{"Thông tin và giới hạn hợp lệ?"}
    Q -->|Có| C["Đổi token, điều hướng theo vai trò"]
    C --> D["Khôi phục phiên; đăng xuất khi yêu cầu"]
    Q -->|Không| E["Báo lỗi chung hoặc HTTP 429"]
    D --> F((Kết thúc))
    E --> F
```


### UC-03 — Đăng nhập Google (HT-FR-03)

- **Tác nhân:** Khách, Google. **Tiền điều kiện:** Có cấu hình client ID/secret và callback phù hợp.
- **Luồng chính:** (1) Chọn Google. (2) Sinh state và chuyển tới Google. (3) Callback xác minh state, đổi code lấy token và đọc userinfo. (4) Chấp nhận Gmail đã xác minh. (5) Tìm/liên kết tài khoản có email tương ứng hoặc tạo CUSTOMER mới; thiết lập phiên.
- **Luồng phụ/lỗi:** Hủy đăng nhập, sai state, code lỗi, Gmail chưa xác minh, email ngoài phạm vi hoặc dịch vụ lỗi: không cấp phiên. Nếu email đã thuộc ADMIN, giữ vai trò sẵn có; Google không cấp quyền ADMIN cho tài khoản mới.
- **Kết quả:** Phiên FORME gắn với tài khoản phù hợp. **Giới hạn kiểm chứng:** Test giả lập callback không chứng minh đăng nhập Google thật với cấu hình vận hành.

**Activity diagram UC-03**

```mermaid
flowchart TD
    %% UC-03
    S((Bắt đầu)) --> A["Chọn đăng nhập Google"]
    A --> B["Sinh state, nhận code từ Google"]
    B --> Q{"State và Gmail xác minh hợp lệ?"}
    Q -->|Có| C["Liên kết tài khoản hoặc tạo CUSTOMER"]
    C --> D["Tạo phiên, chuyển theo vai trò"]
    Q -->|Không| E["Từ chối cấp phiên, báo lỗi"]
    D --> F((Kết thúc))
    E --> F
```


### UC-04 — Xem, tìm, lọc và xem chi tiết sản phẩm (HT-FR-04)

- **Tác nhân:** Mọi người dùng. **Tiền điều kiện:** Catalog có dữ liệu công khai.
- **Luồng chính:** (1) Tải catalog. (2) Tìm tên không phân biệt hoa thường/dấu, lọc giới tính/loại và sắp xếp giá. (3) Mở dialog. (4) Chọn màu để đổi ảnh và danh sách size. (5) Xem giá gốc/giá ưu đãi khi có Event.
- **Luồng phụ/lỗi:** Không có kết quả: hiển thị trạng thái trống; lỗi tải: cho thử lại. Size hết hàng bị vô hiệu hóa. Hàng hết tồn vẫn có thể hiển thị nếu đáp ứng điều kiện ảnh/màu.
- **Kết quả:** Hiển thị đúng thông tin và biến thể; sản phẩm Unisex xuất hiện trong bộ lọc Nam và Nữ.

**Activity diagram UC-04**

```mermaid
flowchart TD
    %% UC-04
    S((Bắt đầu)) --> A["Mở danh mục và tải catalog"]
    A --> B["Tìm, lọc, sắp xếp sản phẩm"]
    B --> Q{"Tải dữ liệu thành công?"}
    Q -->|Có| C["Mở chi tiết, chọn màu và size"]
    C --> D["Hiển thị ảnh, giá và tồn phù hợp"]
    Q -->|Không| E["Hiển thị lỗi và nút thử lại"]
    D --> F((Kết thúc))
    E --> F
```


### UC-05 — Quản lý giỏ hàng (HT-FR-05)

- **Tác nhân:** Mọi người dùng. **Tiền điều kiện:** Có sản phẩm/biến thể hợp lệ.
- **Luồng chính:** (1) Chọn màu, size, số lượng. (2) Thêm vào giỏ theo khóa sản phẩm–màu–size. (3) Gộp dòng cùng biến thể. (4) Tăng/giảm/xóa. (5) Tính tiền tạm tính và phí giao hàng dự kiến. (6) Phục hồi giỏ theo scope người dùng.
- **Luồng phụ/lỗi:** Mỗi dòng tối đa 10, không vượt tồn biến thể. Dữ liệu lưu sai bị loại/làm sạch. Giỏ guest được gộp một lần khi đăng nhập; giỏ tài khoản A không chuyển sang B.
- **Kết quả:** Giỏ hợp lệ trong trình duyệt; không bảo đảm đồng bộ sang thiết bị khác.

**Activity diagram UC-05**

```mermaid
flowchart TD
    %% UC-05
    S((Bắt đầu)) --> A["Chọn sản phẩm, màu và size"]
    A --> B["Nhập số lượng thêm vào giỏ"]
    B --> Q{"Biến thể và số lượng hợp lệ?"}
    Q -->|Có| C["Gộp hoặc tạo dòng đúng biến thể"]
    C --> D["Lưu giỏ theo tài khoản, cập nhật tổng"]
    Q -->|Không| E["Chặn thêm hoặc giới hạn theo tồn"]
    D --> F((Kết thúc))
    E --> F
```


### UC-06 — Đặt đơn COD và thử lại an toàn (HT-FR-06)

- **Tác nhân:** CUSTOMER. **Tiền điều kiện:** Đăng nhập đúng CUSTOMER, giỏ không rỗng, có thông tin nhận hàng hợp lệ.
- **Luồng chính:** (1) Nhập tên, điện thoại, địa chỉ. (2) Chọn CASH. (3) Lưu UUID và payload pending theo tài khoản trong sessionStorage. (4) Gửi đơn kèm định danh tài khoản checkout. (5) Máy chủ khóa dữ liệu, kiểm tra giá/tồn, tạo snapshot và trừ tồn trong cùng transaction. (6) Trả receipt; xóa giỏ sau thành công xác nhận.
- **Luồng phụ/lỗi:** Hết tồn hoặc giá đổi: không tạo đơn, không trừ tồn; giá đổi yêu cầu khách xác nhận lại. Mất phản hồi: giữ khóa/payload để gửi lại. Cùng khóa/nội dung trả lại đơn cũ; nội dung khác trả xung đột. Đổi tài khoản trong checkout phải bị chặn; storage pending không ghi được thì không gửi đơn mới.
- **Kết quả:** Một đơn CASH, trạng thái đơn và thanh toán đều PENDING; tồn giảm đúng một lần.
- **Nghiệm thu:** Tối đa 50 lựa chọn, mỗi lựa chọn 1–10; JSON tối đa 20 KB; client không quyết định tổng tiền.

**Activity diagram UC-06**

```mermaid
flowchart TD
    %% UC-06
    S((Bắt đầu)) --> A["Nhập thông tin nhận, chọn COD"]
    A --> B["Lưu khóa và payload; gửi đặt đơn"]
    B --> Q{"Phiên, giá và tồn hợp lệ?"}
    Q -->|Có| C["Tạo đơn và trừ tồn trong transaction"]
    C --> D["Trả receipt, xóa giỏ đã xác nhận"]
    Q -->|Không| E["Rollback; giữ yêu cầu hoặc xác nhận lại giá"]
    D --> F((Kết thúc))
    E --> F
```


### UC-08 — QR chuyển khoản giả lập (HT-FR-08)

- **Tác nhân:** CUSTOMER/người trình diễn. **Tiền điều kiện:** Bật demo tường minh bằng `VNPAY_DEMO=1` trên database MySQL cục bộ có tên kết thúc bằng `_test`, hoặc `VNPAY_DEMO=dev` trên database `_dev` khi chạy `next dev`.
- **Luồng chính:** (1) Tạo đơn với phương thức chuyển khoản giả lập. (2) Hiển thị QR minh họa và hạn 5 phút. (3) Khách bấm Xác nhận thanh toán hoặc Hủy ngay trên màn hình. (4) Máy chủ xác minh chủ đơn và ghi nhận kết quả đúng một lần. (5) Trình duyệt hiển thị kết quả và tự về trang chủ sau 5 giây.
- **Luồng phụ/lỗi:** Giao dịch quá hạn hoặc đã hủy không thể xác nhận. Khi hủy hoặc hết hạn, hệ thống hoàn tồn kho và giữ giỏ hàng. Tiến trình demo hoặc máy chủ `next dev` quét định kỳ các khoản quá hạn, kể cả khi khách đã đóng tab. Chỉ áp dụng ở môi trường demo cục bộ.
- **Kết quả:** Chứng minh luồng ứng dụng bằng dữ liệu giả; QR phục vụ luồng chuyển khoản giả lập, không phát sinh giao dịch ngân hàng thật.

**Activity diagram UC-08**

```mermaid
flowchart TD
    %% UC-08
    S((Bắt đầu)) --> A["Tạo đơn, hiển thị QR chuyển khoản giả lập"]
    A --> B["Bấm Xác nhận thanh toán hoặc Hủy"]
    B --> Q{"Chủ đơn hợp lệ và giao dịch còn chờ trong hạn?"}
    Q -->|Có| C["Ghi nhận kết quả mô phỏng một lần"]
    C --> D["Cập nhật trạng thái, máy tính đọc kết quả"]
    Q -->|Không| E["Từ chối kết quả giả lập"]
    D --> F((Kết thúc))
    E --> F
```


### UC-09 — Xem lịch sử và chi tiết đơn cá nhân (HT-FR-09)

- **Tác nhân:** CUSTOMER. **Tiền điều kiện:** Có phiên hợp lệ.
- **Luồng chính:** (1) Mở lịch sử. (2) Lọc thời gian, phân trang. (3) Chọn đơn. (4) Xem snapshot hàng, tiền hàng, phí, tổng, thông tin nhận và trạng thái.
- **Luồng phụ/lỗi:** Không có đơn: trạng thái trống; đơn của người khác hoặc không tồn tại: không công bố dữ liệu. ADMIN dùng lịch sử quản trị thay API khách.
- **Kết quả:** Khách chỉ đọc đơn thuộc chính mình, kể cả khi sản phẩm gốc đã thay đổi/xóa.

**Activity diagram UC-09**

```mermaid
flowchart TD
    %% UC-09
    S((Bắt đầu)) --> A["Mở lịch sử mua hàng"]
    A --> B["Lọc thời gian, chọn đơn"]
    B --> Q{"Phiên và quyền sở hữu hợp lệ?"}
    Q -->|Có| C["Đọc snapshot và trạng thái đơn"]
    C --> D["Hiển thị chi tiết đơn của khách"]
    Q -->|Không| E["Yêu cầu đăng nhập hoặc không tìm thấy"]
    D --> F((Kết thúc))
    E --> F
```


### UC-10 — Hủy đơn COD của khách (HT-FR-10)

- **Tác nhân:** CUSTOMER. **Tiền điều kiện:** Đơn CASH của mình còn PENDING.
- **Luồng chính:** (1) Chọn hủy. (2) Máy chủ khóa đơn, kiểm tra chủ đơn/trạng thái. (3) Chuyển CANCELLED và hoàn tồn biến thể còn tồn tại trong cùng transaction.
- **Luồng phụ/lỗi:** Đơn đã xác nhận/giao hoặc đơn QR chuyển khoản giả lập: từ chối; lặp thao tác không hoàn tồn hai lần. Biến thể bị xóa được ghi nhận, không tự tái tạo sản phẩm.
- **Kết quả:** Đơn hủy được giữ trong lịch sử và loại khỏi báo cáo bán hàng.

**Activity diagram UC-10**

```mermaid
flowchart TD
    %% UC-10
    S((Bắt đầu)) --> A["Khách chọn hủy đơn của mình"]
    A --> B["Khóa đơn và kiểm tra trạng thái"]
    B --> Q{"Đơn CASH còn PENDING?"}
    Q -->|Có| C["Chuyển CANCELLED, hoàn tồn một lần"]
    C --> D["Giữ lịch sử, trả kết quả hủy"]
    Q -->|Không| E["Từ chối, không hoàn tồn"]
    D --> F((Kết thúc))
    E --> F
```


### UC-11 — Quản trị viên tạo tài khoản (HT-FR-11)

- **Tác nhân:** ADMIN. **Tiền điều kiện:** Phiên ADMIN hợp lệ.
- **Luồng chính:** (1) Chọn CUSTOMER hoặc ADMIN. (2) Nhập dữ liệu tài khoản; ADMIN cần thêm ngày sinh, điện thoại, địa chỉ. (3) Máy chủ xác minh và lưu. (4) Trả thông tin tài khoản vừa tạo.
- **Luồng phụ/lỗi:** Trùng Gmail, mật khẩu hoặc hồ sơ sai: từ chối; người không phải ADMIN không được gọi API.
- **Kết quả:** Tài khoản đúng vai trò; phiên người tạo được giữ nguyên.

**Activity diagram UC-11**

```mermaid
flowchart TD
    %% UC-11
    S((Bắt đầu)) --> A["ADMIN chọn loại tài khoản"]
    A --> B["Nhập thông tin và hồ sơ cần thiết"]
    B --> Q{"Quyền, email và dữ liệu hợp lệ?"}
    Q -->|Có| C["Băm mật khẩu, lưu đúng vai trò"]
    C --> D["Thông báo thành công, giữ phiên ADMIN"]
    Q -->|Không| E["Báo lỗi, không tạo tài khoản"]
    D --> F((Kết thúc))
    E --> F
```


### UC-12 — Quản lý kho và tồn biến thể (HT-FR-12)

- **Tác nhân:** ADMIN. **Tiền điều kiện:** Đăng nhập ADMIN.
- **Luồng chính:** (1) Tìm không dấu/phân trang kho. (2) Thêm hoặc mở sửa sản phẩm. (3) Nhập tên, loại, giới tính, giá, chất liệu, lưu ý, màu/ảnh và sizes. (4) Gửi dữ liệu cùng expectedVersion khi sửa. (5) Kiểm tra, chuẩn hóa ảnh và lưu transaction. (6) Xóa sản phẩm sau xác nhận khi cần.
- **Luồng phụ/lỗi:** Ảnh sai, size trùng, số lượng sai: từ chối. Dữ liệu stale trả 409 INVENTORY_CHANGED và yêu cầu tải lại; không ghi đè tồn đã bị checkout thay đổi. Không gửi màu khi sửa metadata phải giữ tồn hiện có.
- **Kết quả:** Tổng tồn được tính từ size, ảnh/màu và thứ tự được bảo toàn; catalog phản ánh dữ liệu sau tải lại/focus.
- **Nghiệm thu:** Size S/M/L/XL; ít nhất một size mỗi màu. Số lượng/ngưỡng 0–1.000.000, tổng sản phẩm không quá 1.000.000. Ảnh JPEG/PNG/WebP tối đa 5 MB/tệp và tổng tệp dưới 25 MB.

**Activity diagram UC-12**

```mermaid
flowchart TD
    %% UC-12
    S((Bắt đầu)) --> A["ADMIN mở kho, thêm hoặc sửa"]
    A --> B["Nhập hàng, màu, ảnh, size và version"]
    B --> Q{"Dữ liệu và version hợp lệ?"}
    Q -->|Có| C["Chuẩn hóa ảnh, lưu transaction"]
    C --> D["Cập nhật kho và catalog"]
    Q -->|Không| E["Báo lỗi hoặc 409, yêu cầu tải lại"]
    D --> F((Kết thúc))
    E --> F
```


### UC-13 — Quản lý Event (HT-FR-13)

- **Tác nhân:** ADMIN. **Tiền điều kiện:** Có sản phẩm hợp lệ nếu bật Event.
- **Luồng chính:** (1) Tạo/sửa tiêu đề, mô tả, lịch, banner. (2) Chọn sản phẩm và tỷ lệ giảm riêng. (3) Lưu, bật hoặc tắt Event. Nếu trùng lịch trên cùng sản phẩm, máy chủ lưu và trả cảnh báo. (4) Xem danh sách và trạng thái; xóa khi cần.
- **Luồng phụ/lỗi:** startsAt không trước endsAt, giảm ngoài 1–99%, hoặc lặp sản phẩm trong cùng một Event: từ chối. Event mất hết sản phẩm vẫn xem/tắt/xóa được nhưng không bật hoặc lưu enabled=true khi rỗng.
- **Kết quả:** Event được lưu nhất quán; cảnh báo nêu sản phẩm và các Event trùng lịch.

**Activity diagram UC-13**

```mermaid
flowchart TD
    %% UC-13
    S((Bắt đầu)) --> A["ADMIN nhập Event và banner"]
    A --> B["Chọn sản phẩm, giảm giá và lịch"]
    B --> Q{"Dữ liệu hợp lệ?"}
    Q -->|Có| C["Lưu Event và cảnh báo nếu trùng lịch"]
    C --> D["Hiển thị trạng thái, cho bật hoặc tắt"]
    Q -->|Không| E["Từ chối lưu hoặc bật Event"]
    D --> F((Kết thúc))
    E --> F
```


### UC-14 — Mua hàng với giá Event (HT-FR-14)

- **Tác nhân:** Người mua. **Tiền điều kiện:** Có Event enabled đang hiệu lực.
- **Luồng chính:** (1) Xem banner. (2) Chọn liên kết ưu đãi để lọc qua URL sale/eventId. (3) Xem giá gốc, giá giảm. (4) Giỏ nhận giá hiệu lực. (5) Checkout tính lại theo thời gian máy chủ.
- **Luồng phụ/lỗi:** Event hết hạn/tắt hoặc giá thay đổi: tải lại catalog và yêu cầu xác nhận giá mới trước khi đặt; lỗi refresh không được tiếp tục checkout bằng dữ liệu stale. Back/Forward phải khôi phục bộ lọc URL.
- **Kết quả:** Catalog và checkout chọn cùng một ưu đãi theo HT-BR-02.

**Activity diagram UC-14**

```mermaid
flowchart TD
    %% UC-14
    S((Bắt đầu)) --> A["Khách mở banner ưu đãi"]
    A --> B["Lọc Event, chọn sản phẩm vào giỏ"]
    B --> Q{"Giá còn đúng tại lúc checkout?"}
    Q -->|Có| C["Tính giá hiệu lực ở máy chủ"]
    C --> D["Tiếp tục đặt đơn theo giá đã xác nhận"]
    Q -->|Không| E["Refresh và yêu cầu xác nhận giá mới"]
    D --> F((Kết thúc))
    E --> F
```


### UC-15 — Quản lý vòng đời đơn (HT-FR-15)

- **Tác nhân:** ADMIN. **Tiền điều kiện:** Phiên ADMIN, đơn tồn tại; đơn QR chuyển khoản giả lập phải có trạng thái PAID mô phỏng nếu chuyển tiếp giao hàng.
- **Luồng chính:** (1) Xem/lọc đơn toàn cửa hàng. (2) Xem chi tiết. (3) Đơn CASH đi qua PENDING → CONFIRMED → SHIPPING → DELIVERED, sau đó ADMIN xác nhận đã thu tiền. (4) Đơn chuyển khoản đã PAID có thể đi từ PENDING → SHIPPING → DELIVERED; đơn cũ ở CONFIRMED vẫn chuyển được sang SHIPPING.
- **Luồng phụ/lỗi:** ADMIN được hủy CASH ở PENDING/CONFIRMED; trạng thái khác hoặc bỏ bước bị chặn. Thao tác lặp cùng trạng thái hợp lệ không tạo tác động tồn/tiền lần nữa. Không xác nhận thu COD cho đơn QR chuyển khoản giả lập.
- **Kết quả:** Trạng thái đơn, người/thời gian cập nhật và thu tiền phù hợp; orderStatus và paymentStatus được phân biệt.

**Activity diagram UC-15**

```mermaid
flowchart TD
    %% UC-15
    S((Bắt đầu)) --> A["ADMIN chọn đơn và thao tác"]
    A --> B["Khóa đơn, kiểm quyền và trạng thái"]
    B --> Q{"Chuyển trạng thái được phép?"}
    Q -->|Có| C["Cập nhật vòng đời hoặc thu COD"]
    C --> D["Lưu người và thời điểm cập nhật"]
    Q -->|Không| E["Từ chối, yêu cầu tải lại đơn"]
    D --> F((Kết thúc))
    E --> F
```


### UC-16 — Xem báo cáo, bán chạy và cảnh báo tồn (HT-FR-16)

- **Tác nhân:** ADMIN. **Tiền điều kiện:** Có phiên ADMIN; có thể chưa có dữ liệu.
- **Luồng chính:** (1) Mở báo cáo. (2) Chọn ngày/tháng/năm hoặc khoảng thời gian, nhóm kỳ. (3) Xem doanh thu hàng hóa, số lượng, giá vốn quy ước và lợi nhuận ước tính. (4) Xem biểu đồ, top bán chạy và bảng sản phẩm phân trang 20. (5) Xem biến thể tồn thấp theo ngưỡng.
- **Luồng phụ/lỗi:** Bộ lọc sai/bị tràn số an toàn: báo lỗi; không có dữ liệu: kết quả rỗng. Báo cáo loại đơn hủy; đơn QR chuyển khoản giả lập chỉ tính đơn PAID trong dữ liệu demo, CASH giữ quy tắc theo đơn đặt.
- **Kết quả:** Tổng và biểu đồ dùng cùng bộ lọc; cảnh báo tồn phản ánh kho hiện tại, không phải tồn lịch sử của kỳ báo cáo.

**Activity diagram UC-16**

```mermaid
flowchart TD
    %% UC-16
    S((Bắt đầu)) --> A["ADMIN chọn kỳ và nhóm báo cáo"]
    A --> B["Đọc đơn hợp lệ và dữ liệu tồn"]
    B --> Q{"Bộ lọc và tổng số hợp lệ?"}
    Q -->|Có| C["Tính doanh thu, giá vốn và lợi nhuận"]
    C --> D["Hiển thị biểu đồ, bán chạy, tồn thấp"]
    Q -->|Không| E["Báo lỗi bộ lọc hoặc tràn số"]
    D --> F((Kết thúc))
    E --> F
```


### UC-17 — Xuất PDF (HT-FR-17)

- **Tác nhân:** ADMIN. **Tiền điều kiện:** Bộ lọc báo cáo hợp lệ.
- **Luồng chính:** (1) Chọn xuất. (2) Máy chủ kiểm tra quyền và tính dữ liệu. (3) Tạo PDF với font tiếng Việt. (4) Trình duyệt tải file.
- **Luồng phụ/lỗi:** Không đủ quyền, bộ lọc sai hoặc lỗi xuất: phản hồi lỗi; không gửi dữ liệu quản trị cho người không có quyền.
- **Kết quả:** PDF phản ánh bộ lọc và quy tắc tính của báo cáo; bố cục nhiều trang cần được kiểm tra trực quan riêng.

**Activity diagram UC-17**

```mermaid
flowchart TD
    %% UC-17
    S((Bắt đầu)) --> A["ADMIN chọn xuất PDF"]
    A --> B["Kiểm tra quyền và bộ lọc"]
    B --> Q{"Yêu cầu và dữ liệu hợp lệ?"}
    Q -->|Có| C["Tổng hợp số liệu, tạo PDF tiếng Việt"]
    C --> D["Trả file để trình duyệt tải xuống"]
    Q -->|Không| E["Trả lỗi, không tiết lộ dữ liệu"]
    D --> F((Kết thúc))
    E --> F
```


### UC-18 — Chạy self-healing Event (HT-FR-18)

- **Tác nhân:** Người kiểm thử, provider LLM hoặc fake client. **Tiền điều kiện:** Test app và test DB; với LLM thật cần bật heal/observe và đủ cấu hình.
- **Luồng chính:** (1) Fixture tạo Event giảm 25%. (2) Áp dụng mutation giao diện trong trình duyệt. (3) Thử locator gốc: nếu đúng một phần tử visible, trả PASS và không gọi LLM. (4) Nếu hỏng, lấy candidate đã làm sạch trong scope, tối đa 30; chỉ fallback body khi scope không tồn tại. (5) Gọi LLM một lần chọn candidateId. (6) Validator kiểm tra confidence, existence, uniqueness, visibility, action, tag, role, text và scope. (7) Chế độ heal trả locator cho assertion. (8) Ghi HEALED chỉ khi assertion nghiệp vụ đạt, dọn marker và Event.
- **Luồng phụ/lỗi:** off không áp dụng healing; observe không trả locator đã heal. Candidate vi phạm điều kiện kiểm tra bị từ chối; khi assertion được chạy và phát hiện giá sai, ghi BUSINESS_FAIL. Null ghi LLM_REFUSED; HTTP, timeout và JSON lỗi có mã ổn định. Cleanup lỗi làm test thất bại và giữ cả lỗi chính nếu đồng thời xảy ra.
- **Kết quả:** Report phân biệt PASS/HEALED/FAIL/FALSE_HEALING/BUSINESS_FAIL; không sửa source website hoặc tự cập nhật test baseline.
- **Nghiệm thu:** Có ca giá gốc, giá giảm, banner, link và nút mở sản phẩm; class/tag/layout/label mutations; ca ngoài scope, giá nghiệp vụ sai; fake test không cần key/mạng.

**Activity diagram UC-18**

```mermaid
flowchart TD
    %% UC-18
    S((Bắt đầu)) --> A["Thử locator gốc trước"]
    A --> B["Nếu hỏng: extract, gọi LLM một lần"]
    B --> Q{"Candidate vượt qua validator?"}
    Q -->|Có| C["Chạy assertion nghiệp vụ, phân loại"]
    C --> D["Ghi report, dọn marker và Event"]
    Q -->|Không| E["Ghi FAIL hoặc FALSE_HEALING, cleanup"]
    D --> F((Kết thúc))
    E --> F
```


### UC-19 — Tổng hợp kết quả self-healing (HT-FR-19)

- **Tác nhân:** Người kiểm thử. **Tiền điều kiện:** Có report JSON trong gốc thư mục cho phép.
- **Luồng chính:** (1) Chỉ định thư mục run. (2) Đọc record. (3) Tổng hợp tỷ lệ healing, false healing, refusal accuracy, median/p95 latency và tokens. (4) Ước tính chi phí khi có đơn giá token.
- **Luồng phụ/lỗi:** Thư mục vượt gốc report hoặc đơn giá sai bị từ chối. Thiếu dữ liệu/mẫu số/usage thì trả null; không suy thành 0.
- **Kết quả:** Thống kê theo định nghĩa tại Phụ lục; baseline PASS không tính vào locator hỏng.

**Activity diagram UC-19**

```mermaid
flowchart TD
    %% UC-19
    S((Bắt đầu)) --> A["Chọn thư mục report trong gốc"]
    A --> B["Đọc JSON và kiểm tra đơn giá"]
    B --> Q{"Đường dẫn và cấu hình hợp lệ?"}
    Q -->|Có| C["Tính tỷ lệ, latency, token và chi phí"]
    C --> D["In thống kê; thiếu dữ liệu trả null"]
    Q -->|Không| E["Từ chối thư mục hoặc cấu hình sai"]
    D --> F((Kết thúc))
    E --> F
```


### UC-20 — Sao lưu và khôi phục dữ liệu thử (HT-FR-20)

- **Tác nhân:** Người vận hành. **Tiền điều kiện:** Có quyền database, file backup tin cậy; dừng tiến trình dùng DB đích trước restore.
- **Luồng chính:** (1) Chạy backup logic lưu schema/data/BLOB và checksum. (2) Chọn database `_test` hoặc `_dev`. (3) Restore và kiểm tra dữ liệu sau phục hồi.
- **Luồng phụ/lỗi:** Đích không an toàn hoặc file sai bị từ chối. Seed/reset phá dữ liệu không dùng database vận hành.
- **Kết quả:** Có công cụ diễn tập local/test; chưa thay thế backup tự động/PITR production.

**Activity diagram UC-20**

```mermaid
flowchart TD
    %% UC-20
    S((Bắt đầu)) --> A["Chọn backup hoặc restore test"]
    A --> B["Kiểm DB đích và file trước phục hồi"]
    B --> Q{"Đích và file phục hồi an toàn?"}
    Q -->|Có| C["Sao lưu hoặc khôi phục dữ liệu"]
    C --> D["Đối chiếu checksum và dữ liệu"]
    Q -->|Không| E["Dừng, không ghi vào DB không an toàn"]
    D --> F((Kết thúc))
    E --> F
```


### UC-21 — Đặt lại mật khẩu qua email (HT-FR-21)

- **Tác nhân:** CUSTOMER có tài khoản bật đăng nhập bằng mật khẩu.
- **Luồng chính:** Khách mở /account/forgot-password, gửi email tài khoản và nhận phản hồi chung. Với tài khoản đủ điều kiện, hệ thống gửi link đến /account/reset-password qua SMTP. Link có hiệu lực 15 phút và dùng một lần. Khi đặt lại thành công, hệ thống lưu mật khẩu mới, thu hồi các phiên hiện có và yêu cầu đăng nhập lại.
- **Luồng phụ/lỗi:** Tài khoản ADMIN và tài khoản chỉ dùng Google nằm ngoài luồng này. Hệ thống giới hạn yêu cầu và từ chối dùng lại link hết hạn hoặc đã sử dụng.
- **Nghiệm thu:** API không tiết lộ việc tài khoản có tồn tại qua phản hồi yêu cầu; token chỉ lưu dạng băm.

### UC-22 — Nhận thông báo email đơn hàng (HT-FR-22)

- **Tác nhân:** Chủ đơn, hệ thống gửi email SMTP.
- **Luồng chính:** Hệ thống ghi yêu cầu gửi vào MySQL cùng giao dịch khi tạo đơn COD mới, khi đơn chuyển khoản lần đầu sang PAID và khi đơn lần đầu sang SHIPPING. Worker gửi email tiếng Việt kèm liên kết đến lịch sử mua hàng của chủ đơn.
- **Luồng phụ/lỗi:** Đơn chuyển khoản đang chờ, bị hủy hoặc hết hạn không nhận email thanh toán thành công. Khóa theo mã đơn và loại sự kiện ngăn ghi trùng khi xử lý lại. Việc gửi phụ thuộc trạng thái worker và SMTP; lỗi gửi được xử lý ngoài giao dịch đơn hàng.

### 3.1. Quy tắc nghiệp vụ dùng chung

| Mã | Quy tắc |
| --- | --- |
| HT-BR-01 | Phí giao hàng 30.000 VNĐ; miễn phí khi tiền hàng từ 699.000 VNĐ. |
| HT-BR-02 | Giá Event bằng giá kho nhân (100 − phần trăm giảm)/100, làm tròn VNĐ và tối thiểu 1 VNĐ; Event active khi enabled và startsAt ≤ now < endsAt. Nếu nhiều Event cùng áp dụng cho một sản phẩm, lấy mức giảm cao nhất; nếu bằng nhau, ưu tiên startsAt muộn hơn rồi id lớn hơn. Khi Event ưu tiên kết thúc, bị tắt hoặc bị xóa, áp dụng ưu đãi đủ điều kiện tiếp theo hoặc giá gốc. |
| HT-BR-03 | Mọi dòng đơn lưu snapshot; xóa/sửa sản phẩm không được làm đổi đơn cũ. |
| HT-BR-04 | Tạo đơn, trừ tồn và lưu dữ liệu liên quan phải atomic; thiếu một biến thể rollback toàn đơn. |
| HT-BR-05 | Hoàn tồn chỉ một lần và chỉ về biến thể còn tồn tại; không tự tạo lại hàng đã xóa. |
| HT-BR-06 | Báo cáo dùng tiền hàng; phí/tổng đơn trình bày riêng. Giá vốn quy ước mỗi đơn vị = round(đơn giá snapshot × 3/5); lợi nhuận ước tính = tiền hàng − giá vốn quy ước. Không đồng nghĩa giá mua thực tế/lợi nhuận ròng. |
| HT-BR-07 | Order status mô tả xử lý/giao hàng; payment status mô tả thanh toán, không suy trạng thái này từ trạng thái kia. |
| HT-BR-08 | Giữ khóa checkout và payload khi chưa biết kết quả; không tự tạo lần đặt mới để né xung đột idempotency. |

## 4. Yêu cầu bảo mật

### 4.1. Phân quyền truy cập

| Chức năng | Vãng lai | CUSTOMER | ADMIN |
| --- | --- | --- | --- |
| Catalog, ảnh bán hàng, Event công khai | Có | Có | Có |
| Giỏ trên trình duyệt | Có | Có | Có |
| Đặt COD/QR chuyển khoản giả lập và đọc trạng thái cá nhân | Không | Có | Không |
| Lịch sử/hủy COD cá nhân | Không | Chỉ đơn của mình và đúng trạng thái | Dùng API quản trị |
| Kho, ảnh quản trị, Event, tạo tài khoản | Không | Không | Có |
| Toàn bộ đơn, cập nhật vòng đời, báo cáo, PDF | Không | Không | Có |
| Script DB/self-healing | Không qua quyền web | Không qua quyền web | Quyền OS/DB của người chạy, không tự cấp từ vai trò ADMIN |

| Mã | Yêu cầu |
| --- | --- |
| HT-SEC-01 | Máy chủ phải xác thực và kiểm tra role/ownership trên mỗi API bảo vệ; ẩn menu không thay kiểm tra quyền. |
| HT-SEC-02 | Mật khẩu phải băm scrypt có salt; so sánh bằng cơ chế phù hợp, không ghi mật khẩu thô vào log/response. |
| HT-SEC-03 | Token phiên ngẫu nhiên; database lưu hash SHA-256. Cookie phiên HttpOnly, SameSite=Lax, Path=/, hạn 7 ngày; bật Secure ở production/HTTPS, ngoại lệ local/demo chỉ trong điều kiện tường minh. |
| HT-SEC-04 | Yêu cầu ghi dựa trên cookie phải kiểm tra same-origin. Callback OAuth và yêu cầu xác nhận QR giả lập dùng cơ chế xác minh tương ứng. |
| HT-SEC-05 | Không trả hash mật khẩu, token, hồ sơ quản trị, ngưỡng cảnh báo hoặc thông tin đơn người khác trong API công khai. |
| HT-SEC-06 | SQL dùng tham số; giới hạn kích thước/kiểu đầu vào, ảnh, số tiền và ID; lỗi lưu trữ trả thông báo chung. |
| HT-SEC-07 | OAuth phải xác minh state và email_verified; client secret/token Google chỉ xử lý trên server. |
| HT-SEC-08 | Kết quả mô phỏng phải được kiểm tra và xử lý lặp an toàn; yêu cầu cập nhật phải cùng origin và do chủ đơn gửi trong luồng có hạn 5 phút. Trang kết quả không tự ghi PAID; chỉ bật QR chuyển khoản giả lập với MySQL trên cùng máy, trên database `_test` hoặc trên database `_dev` khi chạy `next dev`. Chế độ `VNPAY_DEMO=1` và database `_test` chặn SMTP ra ngoài; chế độ `dev` dùng cấu hình SMTP của môi trường phát triển. |
| HT-SEC-09 | Cấu hình bí mật trong môi trường; không đưa `.env.local`, API key hoặc backup chứa dữ liệu cá nhân lên Git. |
| HT-SEC-10 | Áp dụng CSP, nosniff, frame deny, referrer/permissions policy và HSTS production theo cấu hình; không suy thành đã kiểm toán bảo mật production. |
| HT-SEC-11 | LLM chỉ nhận dữ liệu candidate rút gọn; không gửi password values, cookie, authorization, DOM đầy đủ hay query nhạy cảm. Nội dung trang là dữ liệu không tin cậy, không được làm theo prompt injection. |
| HT-SEC-12 | Report healing chỉ ghi trường allowlist; giới hạn đường dẫn summary trong gốc report. Backup phải bảo vệ quyền đọc vì chứa PII và password hash; checksum không thay mã hóa/chữ ký. |

## 5. Yêu cầu tích hợp và phi chức năng

### 5.1. Kết nối hệ thống ngoài

| Mã | Tích hợp | Hợp đồng/điều kiện và lỗi |
| --- | --- | --- |
| HT-INT-01 | MySQL | `mysql2/promise`, pool, transaction, khóa dòng, utf8mb4, migration SQL; lỗi kết nối không được tạo đơn một phần. |
| HT-INT-02 | Google OAuth | Authorization code → token → userinfo; scope openid/email/profile; timeout 8 giây cho mỗi lời gọi token và userinfo trong mã hiện tại. Thiếu cấu hình không được cấp phiên giả. |
| HT-INT-03 | QR chuyển khoản giả lập nội bộ | Trang demo trên localhost hiển thị QR minh họa và nút xác nhận hoặc hủy. API trạng thái kiểm tra chủ đơn. Cần bật demo tường minh và dùng MySQL cục bộ: database `_test` với `VNPAY_DEMO=1`, hoặc database `_dev` với `VNPAY_DEMO=dev` trên `next dev`. |
| HT-INT-04 | LLM | HTTPS endpoint tương thích `/chat/completions`, JSON decision có candidateId/confidence/reason; API key phía runner. Mỗi attempt một request, không retry vô hạn; timeout cấu hình được. ShopAIKey là provider đã dùng thử, không bắt buộc cho mọi triển khai. |
| HT-INT-06 | SMTP | Gửi link đặt lại mật khẩu và thông báo đơn hàng. Thông báo đơn hàng cần worker riêng đọc bảng outbox. |
| HT-INT-05 | Ảnh/PDF | Sharp kiểm tra/chuyển WebP; PDFKit và font Noto Sans cục bộ cho báo cáo tiếng Việt. |

### 5.2. Hiệu năng, tin cậy và khả năng bảo trì

| Mã | Yêu cầu và giới hạn |
| --- | --- |
| HT-NFR-01 | Danh sách quản trị/lịch sử và bảng sản phẩm báo cáo có phân trang; không tuyên bố đã đáp ứng tải lớn. |
| HT-NFR-02 | Checkout đồng thời phải bảo toàn tồn, không oversell do đọc tồn cũ; xung đột được trả có kiểm soát. |
| HT-NFR-03 | Thử lại checkout/callback/lifecycle không tạo tác động nghiệp vụ hai lần. |
| HT-NFR-04 | Báo cáo kiểm soát tràn số nguyên an toàn. Tổng hợp đang có thể đọc toàn bộ đơn phù hợp vào bộ nhớ; cần đo thêm khi dữ liệu lớn. |
| HT-NFR-05 | LLM phải kết thúc bằng thành công hoặc mã lỗi trong timeout. Mặc định core 15 giây; cấu hình demo cục bộ đã tăng 90 giây do provider dao động; đây không phải SLA. |
| HT-NFR-06 | Phân lớp HTTP/service/repository và module healing hỗ trợ fake dependency/test; thay LLM không được bỏ validation nghiệp vụ. |
| HT-NFR-07 | Bộ test DB phá dữ liệu dùng database riêng; không chạy migration/reset suite đồng thời với app E2E dùng cùng DB. |
| HT-NFR-08 | Không mặc định có scheduler, cảnh báo vận hành, tự backup, CI/CD hay HA khi chưa cấu hình và kiểm chứng riêng. |

### 5.3. Giao diện người dùng

- **HT-UI-01:** Giao diện tiếng Việt, tiền VNĐ, ngày giờ Việt Nam; phong cách FORME thống nhất cho cửa hàng, tài khoản, giỏ và quản trị.
- **HT-UI-02:** Bố cục thích ứng desktop/mobile; menu và dialog dùng được bằng bàn phím, Escape đóng, quản lý focus; tôn trọng reduced motion.
- **HT-UI-03:** Có trạng thái đang tải, rỗng, lỗi/thử lại; hiển thị lỗi validation/xung đột gần thao tác, không coi request chưa rõ kết quả là thành công.
- **HT-UI-04:** Xóa hàng/hủy đơn phải thể hiện rõ tác động và bước xác nhận phù hợp; size hết hàng và checkout stale bị khóa.
- **HT-UI-05:** Link bộ lọc giữ trạng thái URL và hỗ trợ Back/Forward. Mở/focus trang phải tải lại dữ liệu phù hợp để hạn chế giá/tồn cũ.
- **HT-UI-06:** Trạng thái QR chuyển khoản giả lập phải ghi rõ môi trường; không trình bày demo thành thanh toán ngân hàng thật.

### 5.4. Yêu cầu dữ liệu

| Nhóm dữ liệu | Thành phần chính | Ràng buộc |
| --- | --- | --- |
| Tài khoản | users, sessions, admin_profiles, login_attempts | Email Gmail duy nhất; CUSTOMER/ADMIN; token hash; hồ sơ riêng |
| Khôi phục mật khẩu | password_reset_tokens | Token băm, hết hạn sau 15 phút, dùng một lần |
| Email đơn hàng | order_email_outbox | Khóa duy nhất theo mã đơn và loại sự kiện |
| Kho | inventory, inventory_colors, inventory_color_sizes | Màu có ảnh, size duy nhất trong màu, tồn/ngưỡng nguyên không âm, version chống stale |
| Đơn | orders, order_items, order_lifecycle | Chủ đơn, thông tin nhận, phương thức/trạng thái, khóa idempotency, snapshot và audit cập nhật |
| Ưu đãi | sale_events, sale_event_products | Lịch hợp lệ, quan hệ sản phẩm, phần trăm 1–99; cho phép trùng lịch và áp dụng HT-BR-02 |
| Thanh toán | payment_attempts | Order liên kết, txnRef, số tiền, hạn, trạng thái và thông tin callback; không suy có chức năng review UI từ cột dữ liệu |
| Trình duyệt | localStorage giỏ, sessionStorage checkout | Tách tài khoản; dữ liệu phải kiểm lại, không là nguồn giá/tồn tin cậy |
| Kiểm thử | Healing JSON, fixture test | Theo run/test; trạng thái, decision, validation, timing và assertion; không chứa secret |

## 6. Phụ lục

### 6.1. Biểu đồ trạng thái đơn và luồng healing

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> CONFIRMED: Admin xác nhận COD
    PENDING --> SHIPPING: Chuyển khoản đã PAID
    PENDING --> CANCELLED: Demo bị hủy hoặc hết hạn
    CONFIRMED --> SHIPPING: Admin giao hàng
    SHIPPING --> DELIVERED: Admin hoàn tất
    PENDING --> CANCELLED: Khách chủ đơn hoặc Admin, CASH
    CONFIRMED --> CANCELLED: Admin, CASH
```

Đơn QR chuyển khoản giả lập chỉ đi tiếp vòng đời giao hàng khi có trạng thái PAID mô phỏng. CASH được ghi PAID sau DELIVERED. CANCELLED không xóa lịch sử. Diagram mô tả các chuyển trạng thái nghiệp vụ chính của COD và chuyển khoản giả lập.

```mermaid
flowchart TD
    A[Thử locator gốc] --> B{Đúng một phần tử visible?}
    B -->|Có| C[PASS, không gọi LLM]
    B -->|Không| D{Chế độ}
    D -->|off| E[FAIL]
    D -->|heal hoặc observe| F[Extract candidate và gọi LLM một lần]
    F --> G{Validator đạt?}
    G -->|Không| H[FAIL hoặc FALSE_HEALING theo mã lỗi]
    G -->|Có| I{Chế độ heal?}
    I -->|Không| E
    I -->|Có| J[Chạy assertion nghiệp vụ]
    J -->|Đạt| K[HEALED]
    J -->|Sai| L[BUSINESS_FAIL]
```

### 6.2. Mô hình quan hệ dữ liệu rút gọn

```mermaid
erDiagram
    users ||--o{ sessions : has
    users ||--o| admin_profiles : has
    users ||--o{ orders : places
    inventory ||--o{ inventory_colors : has
    inventory_colors ||--o{ inventory_color_sizes : has
    orders ||--|{ order_items : contains
    orders ||--o| order_lifecycle : tracks
    orders ||--o{ payment_attempts : pays
    sale_events ||--o{ sale_event_products : contains
    inventory ||--o{ sale_event_products : participates
```

Đây là sơ đồ quan hệ nghiệp vụ rút gọn, không thay thế DDL migration. Dòng đơn giữ snapshot; không bắt buộc còn sản phẩm gốc để đọc lịch sử. `login_attempts` phục vụ giới hạn đăng nhập theo email đã băm, không được vẽ trong sơ đồ rút gọn.

### 6.3. Dữ liệu mẫu minh họa

Các ID dưới đây là placeholder, phải thay bằng ID fixture thật khi gọi API; không chứa tài khoản hoặc secret thật.

```json
{
  "idempotencyKey": "614b62f4-c362-48cf-945a-1ddbb5ac8e01",
  "paymentMethod": "CASH",
  "fullName": "Nguyễn Văn Mẫu",
  "phone": "0900000000",
  "address": "Địa chỉ minh họa, TP. Hồ Chí Minh",
  "items": [{ "productId": "PRODUCT_ID_FROM_FIXTURE", "color": "Đen", "size": "M", "quantity": 2 }]
}
```

Với giá hiệu lực 200.000 VNĐ/sản phẩm: tiền hàng 400.000, phí 30.000, tổng 430.000 VNĐ. Nếu giá gốc 200.000 và Event giảm 25%, giá hiệu lực là 150.000 VNĐ. Client không được gửi tổng tiền để thay kết quả tính từ máy chủ.

Record healing minh họa tối giản:

```json
{
  "testId": "SH-EVT-class-only",
  "status": "HEALED",
  "mutation": "class-only",
  "confidence": 0.95,
  "validation": "PASS",
  "businessAssertion": "PASS"
}
```

### 6.4. Định nghĩa metrics self-healing

| Chỉ số | Định nghĩa hiện hành |
| --- | --- |
| brokenLocators | Số record HEALED/BUSINESS_FAIL/FALSE_HEALING/FAIL; không gồm baseline PASS |
| healingSuccessRate | Số HEALED chia brokenLocators |
| falseHealingRate | Số record FALSE_HEALING có accepted=true chia số record được accepted hoặc trạng thái HEALED/BUSINESS_FAIL; candidate bị validator chặn không tự tính là đã chấp nhận sai |
| refusalAccuracy | Trong record có refusalExpected và refused dạng boolean, tỷ lệ hai giá trị bằng nhau |
| medianLatencyMs / p95LatencyMs | Trung vị/phân vị 95 theo timings.totalMs hợp lệ |
| averageTokens | Trung bình tokens trong những record có usage hợp lệ |
| estimatedCostUsd | Tổng tokens × đơn giá một triệu token / 1.000.000; chưa tách giá input/output |

Không đủ mẫu số hoặc chưa có dữ liệu thì null. Metrics phản ánh dataset/run hiện có, không đủ để kết luận độ chính xác tổng quát của LLM.

### 6.5. Truy vết tới triển khai và kiểm thử

| Yêu cầu | Mã nguồn chính | Test liên quan |
| --- | --- | --- |
| HT-FR-01–03 | `lib/auth*`, `lib/google-auth.ts`, `app/api/auth/` | auth*, google-auth |
| HT-FR-04–05 | `lib/catalog*`, `lib/store-catalog.ts`, `components/use-cart.ts`, thành phần storefront/cart | cart*, catalog*, storefront E2E |
| HT-FR-06, 09–10, 15 | `lib/orders.ts`, `lib/order-*`, API orders | orders, order-history, order-lifecycle, checkout E2E |
| HT-FR-08 | Các module, API và trang payment/demo hiện hành | Test thanh toán/QR demo và payment/demo E2E |
| HT-FR-11–12 | auth API/service, `lib/inventory*` | auth-api, inventory*, inventory E2E |
| HT-FR-13–14 | `lib/sale-event*`, catalog/checkout, admin events | sale-events, sale-events-storefront E2E |
| HT-FR-16–17 | `lib/sales-report*`, `lib/stock-alert*`, reports components | sales-reports, stock-alerts, reports E2E |
| HT-FR-18–19 | `project-support/self-healing/`, `scripts/summarize-self-healing.mjs` | self-healing-*.test.mjs, self-healing.test.mjs, self-healing-event.spec.ts, self-healing-site.spec.ts (đăng nhập, giỏ hàng, thanh toán, quản trị và tình huống LLM lỗi) |
| HT-FR-21 | `lib/password-reset*`, `lib/mail.ts`, migration 007 | Kiểm thử password reset và SMTP |
| HT-FR-22 | `lib/order-email*`, migration 008 | Kiểm thử outbox, lifecycle và SMTP |
| HT-FR-20 | `scripts/backup-database.mjs`, `scripts/restore-database.mjs` | database-backup, test-database |

Tên test theo nhóm dùng để tìm file hiện hành, không phải xác nhận tất cả ca trong nhóm đã chạy tại thời điểm viết SRS.

### 6.6. Trạng thái kiểm chứng và điểm còn mở

TypeScript và build đạt, cùng 237/237 kiểm thử Node/MySQL và 21/21 ca Chromium thuộc nhóm thanh toán và khôi phục giỏ. Bộ kiểm thử này dùng mốc thời gian mô phỏng cho các ca hết hạn.

Kiểm thử bổ sung trên Chromium với MySQL riêng đã chờ đủ 5 phút theo đồng hồ thật. Máy chủ đặt hạn đúng 300 giây từ lúc tạo giao dịch, bộ đếm ban đầu hiển thị 05:00 và ảnh QR biến mất khoảng 0,14 giây sau hạn. Xác nhận muộn bị từ chối, tồn kho được hoàn, giỏ hàng được giữ và trang tự trở về trang chủ sau 5 giây.

Chế độ `VNPAY_DEMO=dev` được kiểm tra riêng bằng Chromium trên `next dev` với MySQL tạm: xác nhận ghi đơn PAID và trừ kho một lần; hủy hoàn kho; giao dịch quá hạn khi đã đóng tab tự chuyển EXPIRED và hoàn kho. Ca quá hạn này lùi mốc hết hạn trong database, không chờ đủ 5 phút.

Chưa xác nhận gửi email thanh toán thành công qua Gmail thật. Google OAuth cần kiểm chứng với cấu hình triển khai. Thanh toán thật nằm ngoài phạm vi đồ án. Firefox/WebKit, tải lớn, khả năng tiếp cận toàn diện và vận hành production chưa được nghiệm thu ở các lượt trên.

### 6.7. So sánh phương án self-healing

Hai vòng dùng 12 kịch bản trên trang mẫu Chromium và một model, với 60 lượt đo LLM chính. A và B tính một quan sát mỗi kịch bản vì kết quả tất định. C và D dùng chung phản hồi LLM trong từng lượt. C vẫn kiểm tra cấu trúc phản hồi và ID hợp lệ; D áp dụng thêm bước kiểm tra phần tử của FORME.

| Phương án | Tìm đúng khi có đích | Chọn nhầm | Phát hiện sai giá |
| --- | --- | --- | --- |
| A. Playwright không self-healing | 0/10 | 0/12 | 0/2 |
| B. Tìm lại bằng luật cố định | 4/10 | 0/12 | 0/2 |
| C. LLM | 49/50 | 0/60 | 10/10 |
| D. LLM và validator FORME | 38/50 | 0/60 | 4/10 |

Validator từ chối 11 lựa chọn đúng của C. Trong phép đo LLM thật, không quan sát được lựa chọn sai nào để validator chặn. Đối chứng offline với phần tử sai được gán sẵn cho thấy validator chặn lỗi ngoài phạm vi DOM mong đợi. Vòng ca khó giữ một lượt timeout trong mẫu. Kết quả phản ánh bộ trang mẫu và model đã dùng.

- [Báo cáo vòng đầu](self-healing-comparison.md)
- [Báo cáo vòng ca khó](self-healing-comparison-hard.md)
