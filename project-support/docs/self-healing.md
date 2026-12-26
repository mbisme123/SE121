# Self-healing test cho FORME

Bộ thử nghiệm tạo Event giảm 25% bằng API Admin, mở trang mua hàng, rồi thay đổi markup trong trình duyệt để mô phỏng cập nhật giao diện. Source ứng dụng và test Event baseline không bị sửa. Locator cũ hỏng thì engine gửi tối đa 30 phần tử hiển thị đã rút gọn cho LLM; LLM chỉ trả `candidateId`. Engine kiểm tra confidence, text, tag, khả năng tương tác và phạm vi sản phẩm trước khi dùng phần tử đó. Assertion giá cuối cùng vẫn kiểm tra giá gốc của Event.

## Chạy

1. Chuẩn bị database thử theo [test-database.md](test-database.md), build ứng dụng và mở `npm run demo:vnpay` tại cổng 3100. Với `npm run test:app`, hai ca chuyển khoản sẽ được bỏ qua. Database thử không được có Event nào khác đang bật.
2. Chạy `npm run test:self-healing`. Lệnh này dùng fake LLM, không cần key hay mạng. Kết quả JSON nằm ở `project-support/self-healing-results/<run-id>/`.
3. Muốn thử LLM thật, đặt `SELF_HEALING_MODE=heal`, base URL, model ID và API key trong `.env.local`, dựa trên `.env.example`. Chạy `npm run demo:self-healing`; lệnh kiểm tra kết nối trước khi chạy E2E. Không đưa `.env.local` vào git.

Nếu health check Pass nhưng demo Event báo `LLM request timed out`, tăng `SELF_HEALING_LLM_TIMEOUT_MS` trong `.env.local` lên `90000` rồi chạy lại. Thời gian phản hồi của provider có thể dao động; test Playwright sẽ chờ thêm thời gian tương ứng. Mỗi lần heal vẫn chỉ gọi LLM một lần.

Nếu Playwright chưa có Chromium, chạy `npx playwright install chromium`. Trên máy đã cài Chrome, đặt `PLAYWRIGHT_USE_SYSTEM_CHROME=1` để E2E dùng Chrome hệ thống.

Các tình huống: đổi class, đổi tag, lồng layout, đổi nhãn link, giá gây nhiễu ngoài sản phẩm, giá nghiệp vụ sai, và 3 kịch bản Event trùng sản phẩm (hai banner gần giống nhau, đổi cấu trúc ô giá sản phẩm trùng, lỗi nghiệp vụ hiển thị mức giảm thấp hơn). Báo cáo phân biệt `HEALED`, `FALSE_HEALING` và `BUSINESS_FAIL`. `HEALED` chỉ được ghi sau khi assertion nghiệp vụ đạt; self-healing chỉ tìm lại phần tử, không quyết định giá đúng. Bộ test dùng một tài khoản Admin và database thử nên chạy tuần tự.

`self-healing-site.spec.ts` mở rộng ra ngoài Event với 12 ca: đăng nhập (2), giỏ hàng và thanh toán (4), quản trị (2) và tình huống xấu (4: phần tử bị xóa, LLM không chắc chắn, LLM quá thời gian, hai nút giống hệt nhau). Các ca này chỉ đổi nhãn hoặc thuộc tính trong trình duyệt. Ca số điện thoại tạo đơn COD rồi tự hủy; ca xác nhận QR tạo một đơn đã thanh toán giả lập trong database thử.

## Tổng hợp báo cáo

Sau khi chạy fake E2E, dùng `npm run self-healing:summary -- project-support/self-healing-results/<run-id>`. Lệnh chỉ đọc thư mục trong gốc report và không đưa các record `PASS` vào mẫu số locator hỏng. Healing success rate là số `HEALED` chia số lần locator hỏng; false healing rate dùng các record được đánh dấu `accepted` hoặc có trạng thái `HEALED`/`BUSINESS_FAIL`; refusal accuracy chỉ tính các record có cả `refusalExpected` và `refused`. Giá trị `null` nghĩa là chưa có dữ liệu hoặc mẫu số phù hợp. Median và p95 dùng `timings.totalMs`; token trung bình chỉ tính record có trường `tokens`.

Khi LLM trả `candidateId: null`, engine ghi `FAIL` với mã `LLM_REFUSED` và `refused=true`; đó không phải lựa chọn sai. Test chủ động kiểm tra tình huống không có phần tử phù hợp có thể đặt `refusalExpected=true` trong request để đo Refusal Accuracy.

Nếu biết đơn giá, đặt `SELF_HEALING_USD_PER_MILLION_TOKENS` bằng USD cho một triệu token trước khi chạy lệnh tổng hợp. `estimatedCostUsd` là tổng token đã ghi nhân với đơn giá; nếu provider không trả usage hoặc chưa đặt đơn giá, chỉ số là `null`. Đây là ước tính theo một đơn giá chung, chưa tách giá input và output.

Giá sai được kiểm tra bằng cùng assertion giá kỳ vọng sau khi locator đã được tìm lại; khi assertion lỗi, lifecycle ghi `BUSINESS_FAIL` và giữ nguyên lỗi. Với `observe`, engine ghi đề xuất nếu được truyền reporter nhưng không trả locator đã heal. Dữ liệu hiện được phép ghi trong report là các trường định danh, trạng thái, timing và kết quả xác thực; reporter bỏ các trường ngoài danh sách cho phép.

## Giới hạn hiện tại

Core đã được tách thành các module và mutation Event dùng helper riêng. 21 ca `@real-llm` (chạy qua kênh OpenAI-compatible trong `.env.local`) mô tả mục đích của phần tử, không nêu class, nhãn hay thuộc tính mới, và không truyền `expectedText` vì trường này lọc danh sách ứng viên còn đúng đáp án. Kết quả đo nằm ở mục dưới. Engine gửi yêu cầu định dạng JSON ở HTTP request. Mỗi lần heal chỉ gửi một request. Kết quả demo thật phụ thuộc độ sẵn sàng của model/kênh bên ngoài; khi timeout hoặc provider trả lỗi, test báo Fail và report ghi mã lỗi. Token usage được thu thập nếu provider trả `usage.total_tokens`.

## Kết quả với LLM thật

Ngày 26/12/2026, `gpt-6-luna`, 21 ca × 3 lần = 63 lượt, giới hạn 90 giây mỗi lượt, không chạy lại lượt lỗi:

| Kết quả | Số lượt |
|---|---|
| Đạt | 49/63 (77,8%) |
| Quá 90 giây (`LLM_TIMEOUT`) | 12 |
| Provider trả HTTP 503 (`LLM_HTTP_ERROR`) | 2 |
| Chọn sai phần tử | 0 |

Trong 49 lượt có câu trả lời, cả 49 đều đúng: gồm 43 lượt tìm lại đúng phần tử, 5 lượt tìm đúng phần tử nhưng phát hiện giá sai (`BUSINESS_FAIL` đúng như mong đợi) và 1 lượt từ chối đúng khi nút đã bị xóa. Confidence từ 0,96 đến 1; tổng 47.504 token (337–3.195 mỗi lượt); thời gian phản hồi trung vị 11,4 giây tính riêng các lượt có trả lời.

- Ca số điện thoại khi thanh toán (`SH-CHECKOUT-phone-real`) quá thời gian cả 3 lần, nên chưa có bằng chứng model này xử lý được.
- Ca nút bị xóa chỉ có 1/3 lượt có câu trả lời; ca chọn chuyển khoản cũng 1/3.
- Ba bộ thử chạy song song, mỗi bộ một database và một cổng. Việc này có thể làm provider chậm thêm; lần kiểm tra kết nối chạy riêng ngay trước đó cũng mất 54,7 giây.
- Phạm vi tìm kiếm đã được khoanh sẵn ở hầu hết ca, nên số liệu này không nói lên khả năng tìm trên toàn trang. Không gộp với benchmark.

Lượt trước đó trong cùng ngày với `gpt-6.1-terra` đạt 6/6, mỗi ca một lần; mẫu nhỏ nên không dùng để so sánh hai model.

## Truy vết kịch bản

| Yêu cầu | Test ID / tên test | Report |
|---|---|---|
| Locator gốc còn dùng được, không gọi LLM | `original path avoids the LLM` | `PASS` |
| Giá gốc: class, tag, layout | `SH-EVT-class-only`, `SH-EVT-tag-and-class`, `SH-EVT-nested-layout` | `HEALED`, `businessAssertion=PASS` |
| Giá giảm, banner, nút sản phẩm, link ưu đãi | `SH-EVT-discount`, `SH-EVT-banner`, `SH-EVT-product`, `SH-EVT-link` | `HEALED`, `businessAssertion=PASS` |
| Hai giá giống nhau, một ngoài card | `SH-EVT-equal-price` | `FALSE_HEALING` với `SCOPE_MISMATCH`; lần chọn trong card `HEALED` |
| Giá Event sai | `SH-EVT-business` | `BUSINESS_FAIL`, `businessAssertion=FAIL` |
| Hai banner Event trùng gần giống nhau (đổi nhãn nút) | `SH-EVT-overlap-banner` | Chọn nhầm nút Event A → `FALSE_HEALING` (`SCOPE_MISMATCH`); chọn đúng nút Event B → `HEALED`, `businessAssertion=PASS` |
| Ô giá sản phẩm trùng Event đổi cấu trúc HTML | `SH-EVT-overlap-price-max` | `HEALED`, `businessAssertion=PASS` (assert giá theo mức giảm cao nhất) |
| Sản phẩm trùng hiển thị mức giảm thấp hơn (lỗi nghiệp vụ) | `SH-EVT-overlap-price-defect` | Tìm lại được phần tử nhưng ghi `BUSINESS_FAIL`, `businessAssertion=FAIL` |
| Đăng nhập: ô email, nút gửi | `SH-LOGIN-email`, `SH-LOGIN-submit` | `HEALED`, phiên đăng nhập đúng tài khoản |
| Giỏ và thanh toán | `SH-CART-add`, `SH-CHECKOUT-phone`, `SH-CHECKOUT-transfer`, `SH-QR-confirm` | `HEALED`, đúng giỏ, số điện thoại, phương thức và trạng thái `PAID` |
| Quản trị Event | `SH-ADMIN-create-event`, `SH-ADMIN-product-search` | `HEALED`, mở biểu mẫu và tìm đúng sản phẩm |
| Phần tử bị xóa | `SH-BAD-removed` | `FAIL` với `LLM_REFUSED`, `refused=true` |
| LLM không chắc chắn, quá thời gian | `SH-BAD-low-confidence`, `SH-BAD-timeout` | `LOW_CONFIDENCE`, `LLM_TIMEOUT`; trang vẫn dùng được |
| Hai nút xóa giống hệt nhau | `SH-BAD-twin-buttons` | Chọn nhầm sản phẩm → `SCOPE_MISMATCH`; chọn đúng → `HEALED` |
| Model thật | 21 ca có hậu tố `-real`, cùng `SH-EVT-real-link` | `model`, `candidateId`, `confidence`, `timings`, `tokens` nếu provider trả usage |

Report chỉ nhận trường trong allowlist của reporter; không ghi DOM đầy đủ, cookie, key hoặc header xác thực. Report của lần Pass có thể ghi locator gốc, candidate ID, lý do, validation, business assertion và timing. Chỉ số token là `null` khi provider không trả usage.
