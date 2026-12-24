# Giao thức benchmark self-healing

Chốt trước khi gọi API. Mỗi tình huống dùng fixture HTML riêng trong Chromium, dựa trên cấu trúc sản phẩm và Event của FORME. Đây là thí nghiệm có kiểm soát. Bộ Playwright của ứng dụng kiểm tra tích hợp trên MySQL riêng.

| Kịch bản | Thay đổi |
| --- | --- |
| class | Đổi class giá bán |
| tag | Đổi thẻ chứa giá |
| layout | Bọc giá trong khối mới |
| label | Đổi nhãn liên kết Event |
| banners | Đổi class liên kết của một trong hai banner tương tự |
| distractor | Đổi bố cục giá và giữ giá giống hệt ngoài thẻ sản phẩm |
| business | Đổi bố cục và hiển thị giá 160.000 ₫ khi giá kỳ vọng là 140.000 ₫ |
| deleted | Xóa giá đích và giữ giá gốc khác giá trị |

Trước mutation, DOM phải có đúng một phần tử khớp locator. Sau mutation, locator cũ phải mất. Trình chạy giữ tham chiếu DOM bằng Playwright và chuyển tham chiếu khi thay thẻ. Tham chiếu dùng riêng để chấm. Intent và giá hoặc nhãn kỳ vọng được xác định từ giao diện và nghiệp vụ trước mutation. Trình chạy ghi chỉ số, mã lỗi và thứ tự ứng viên đã chọn. Prompt, HTML, bí mật, nội dung phản hồi tự do và tiêu đề HTTP không được lưu.

- A dừng khi locator cũ không khớp. B, C, D dùng một lần trích ứng viên từ extractor hiện có và cùng dấu vân tay gốc. Các thuộc tính liên kết được trích theo đúng các quy tắc của extractor hiện có. B chấm Jaccard theo bộ từ của text 0,35, so khớp tag 0,15, role (lấy tag khi không có role) 0,10, Jaccard thuộc tính 0,15 và Jaccard chữ ký ba tổ tiên gần nhất 0,25. Với click, B lọc thẻ hoặc role có thể click. Điểm tối thiểu 0,65 và chênh ít nhất 0,10 so với ứng viên thứ hai. Hòa hoặc sát ngưỡng chênh lệch thì từ chối. Hai tập rỗng có điểm tương đồng 0.
- C và D dùng nguyên một lần gọi OpenAI-compatible qua client hiện có. Prompt hệ thống từ `prompt.ts`, yêu cầu JSON đúng schema; payload gồm intent, action, fingerprint và candidates. C dùng candidateId sau khi client đọc JSON. D chạy validator hiện tại với confidence 0,80, scope và các yêu cầu được định nghĩa trước mutation. Client dùng model và timeout từ cấu hình cục bộ. Không cấu hình temperature riêng trên client. Nếu API lỗi, cả hai ghi lỗi của cùng lượt thay vì gửi lại.
- Baseline A/B được lặp để kiểm tra tính tất định. Báo một quan sát đại diện mỗi kịch bản cho tỷ lệ. Thời gian A gồm truy vấn locator, B thêm trích và chấm, C thêm thời gian API, D thêm kiểm tra validator. Không tính dựng fixture, chấm điểm, hoặc browser startup. Báo median và min–max của các lượt thực thi, kể cả lượt lỗi. Số token là tổng token báo bởi API, tính một lần cho cặp C/D và ghi số lượt có dữ liệu.
- Chạy hai pilot (class và deleted), sau đó chạy một lượt đo gồm năm vòng qua tám kịch bản. Pilot để kiểm tra harness và tính vào ngân sách, ngoài mẫu báo cáo. Giữ file của các lần cũ khi phải sửa lỗi harness, ghi rõ nguyên nhân. Ledger `.tmp/self-healing-benchmark-budget/` đặt tại checkout chung và cấp một slot trước mỗi lần gọi, gồm pilot và yêu cầu thất bại. Chạy lệnh thật tại checkout chung, thống nhất với người review và dùng cùng ledger. Không xóa ledger khi tiếp tục.
- Chọn đúng, chọn sai, từ chối đúng, từ chối thừa và lỗi LLM là các nhóm riêng. Ca xóa đích tính từ chối đúng nếu phương án kết thúc mà không chọn và không có lỗi API. Assertion giá so sánh với nghiệp vụ cố định; assertion liên kết kiểm tra đích click từ trước mutation. Chọn sai nhưng assertion đạt là đạt giả. Với ca business, chọn đúng rồi thấy giá sai là BUSINESS_FAIL. Báo tử số/mẫu số và không suy luận ý nghĩa thống kê.

Lệnh `npm run benchmark:self-healing -- check` dùng fake để kiểm tra harness. Lệnh `npm run benchmark:self-healing -- pilot` và `npm run benchmark:self-healing -- measure` gọi LLM thật riêng. Chạy tuần tự, không chạy tải nặng cùng lúc.
