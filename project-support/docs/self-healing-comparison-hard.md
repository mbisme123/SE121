# So sánh bốn phương án self-healing · Vòng ca khó

Benchmark dùng bốn fixture Chromium theo [giao thức vòng ca khó](../self-healing/benchmark/PROTOCOL-hard.md).
A dùng locator gốc. B dùng luật cố định. C dùng lựa chọn của LLM. D dùng cùng lựa chọn với C rồi kiểm tra bằng validator hiện tại.
C và D dùng chung dữ liệu và phản hồi. B và LLM đều nhận dấu vân tay trước mutation.
C vẫn kiểm tra định dạng JSON và ID ứng viên hợp lệ. D áp dụng thêm validator của FORME. Benchmark dùng chung bộ trích ứng viên, nên phần so sánh C với D đo tác động của bước validator sau khi LLM trả lời.

- Model gpt-6-luna. Pilot 0 lượt, đo chính 20 lượt. Không thử lại lỗi API.
- Lỗi API LLM_TIMEOUT 1/20.
- API báo 11008 token trên 19/20 lượt đo. Mỗi lượt chỉ tính một lần cho C/D.
- Phép đo bị ngắt theo yêu cầu người dùng và tiếp tục ở phiên khác. Giữ nguyên 13 kết quả đầu, ghi thêm 7 kết quả còn thiếu. 1 slot đã giữ chỗ không có kết quả (56), vẫn tính vào ngân sách, không đưa vào bảng và không có thống kê token.
- Độ trễ có thể khác giữa hai phiên. Median của C theo thứ tự là 5817,9 ms và 4215,8 ms. Hai phiên có cùng các kịch bản nhưng số lượt của từng kịch bản khác nhau, nên không thể dùng hai median này để kết luận phiên nào nhanh hơn.

## Tổng hợp

| Cách | Tìm đúng / còn đích | Chọn sai / tổng | Từ chối đúng / mất đích | Từ chối thừa / còn đích | Lỗi API / tổng | Đạt giả / chọn sai | BUSINESS_FAIL / ca sai giá | ms median [min–max] (lượt) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A | 0/3 | 0/4 | 1/1 | 3/3 | 0/4 | 0/0 | 0/1 | 2,0 [1,3–5,3] (20) |
| B | 0/3 | 0/4 | 1/1 | 3/3 | 0/4 | 0/0 | 0/1 | 5,0 [3,3–16,5] (20) |
| C | 14/15 | 0/20 | 5/5 | 0/15 | 1/20 | 0/0 | 5/5 | 5466,9 [2819,8–90012,6] (20) |
| D | 13/15 | 0/20 | 5/5 | 1/15 | 1/20 | 0/0 | 4/5 | 5500,5 [2820,0–90012,6] (20) |

A và B cho kết quả tất định. Tỷ lệ dùng một quan sát mỗi kịch bản. Thời gian dùng tất cả lần lặp. Ô 0/0 biểu thị chỉ số không có mẫu phù hợp.
Cả bốn kịch bản đều làm locator gốc mất hiệu lực theo thiết kế. Kết quả của A chỉ phản ánh nhóm lỗi được đưa vào benchmark.

![Tỷ lệ tìm đúng và chọn sai](./self-healing-comparison-hard.svg)

## Theo kịch bản

| Kịch bản | Cách | Kết quả | Đạt giả / chọn sai | BUSINESS_FAIL / ca sai giá | ms median [min–max] (lượt) |
| --- | --- | --- | --- | --- | --- |
| Nhiều sản phẩm cùng giá | A | từ chối thừa 1/1 | 0/0 | 0/0 | 1,6 [1,3–5,3] (5) |
| Nhiều sản phẩm cùng giá | B | từ chối thừa 1/1 | 0/0 | 0/0 | 3,8 [3,3–16,5] (5) |
| Nhiều sản phẩm cùng giá | C | chọn đúng 5/5 | 0/0 | 0/0 | 3895,9 [3000,3–12022,9] (5) |
| Nhiều sản phẩm cùng giá | D | chọn đúng 5/5 | 0/0 | 0/0 | 3956,9 [3012,9–12034,7] (5) |
| Banner gần giống nhau | A | từ chối thừa 1/1 | 0/0 | 0/0 | 2,6 [1,3–4,9] (5) |
| Banner gần giống nhau | B | từ chối thừa 1/1 | 0/0 | 0/0 | 8,3 [3,8–12,3] (5) |
| Banner gần giống nhau | C | chọn đúng 4/5, lỗi 1/5 | 0/0 | 0/0 | 5115,8 [3484,0–90012,6] (5) |
| Banner gần giống nhau | D | chọn đúng 4/5, lỗi 1/5 | 0/0 | 0/0 | 5168,9 [3514,6–90012,6] (5) |
| Xóa đích có nhiễu | A | từ chối đúng 1/1 | 0/0 | 0/0 | 2,2 [1,6–3,5] (5) |
| Xóa đích có nhiễu | B | từ chối đúng 1/1 | 0/0 | 0/0 | 4,6 [3,7–8,5] (5) |
| Xóa đích có nhiễu | C | từ chối đúng 5/5 | 0/0 | 0/0 | 4215,8 [2819,8–9244,1] (5) |
| Xóa đích có nhiễu | D | từ chối đúng 5/5 | 0/0 | 0/0 | 4215,8 [2820,0–9244,1] (5) |
| Sai giá có nhiễu | A | từ chối thừa 1/1 | 0/0 | 0/1 | 2,0 [1,3–2,8] (5) |
| Sai giá có nhiễu | B | từ chối thừa 1/1 | 0/0 | 0/1 | 4,7 [3,9–5,6] (5) |
| Sai giá có nhiễu | C | chọn đúng 5/5 | 0/0 | 5/5 | 7096,4 [4267,3–10274,0] (5) |
| Sai giá có nhiễu | D | chọn đúng 4/5, từ chối thừa 1/5 | 0/0 | 4/5 | 7114,2 [4277,0–10283,5] (5) |

### Lỗi API và token theo kịch bản

| Kịch bản | Lỗi API / lượt | Tổng token | Lượt có thống kê token |
| --- | --- | --- | --- |
| Nhiều sản phẩm cùng giá | 0/5 | 2702 | 5/5 |
| Banner gần giống nhau | 1/5 | 2808 | 4/5 |
| Xóa đích có nhiễu | 0/5 | 2382 | 5/5 |
| Sai giá có nhiễu | 0/5 | 3116 | 5/5 |

## Nhận xét

B tìm đúng ít hơn D trong bộ fixture này. C tìm đúng thường xuyên hơn D trong bộ fixture này.
Luật cố định xử lý được 0/3 kịch bản còn đích với median 5,0 ms. C có median 5466,9 ms.
Trong mẫu này, C và D đều không chọn sai. Bộ đo chưa quan sát được ca validator ngăn một lần chọn sai.
So sánh cặp C → D, chỉ liệt kê kết quả thay đổi. chọn đúng → từ chối thừa (LOW_CONFIDENCE) 1/20.
Trong 20 lượt ghép cặp, D chặn 0 lựa chọn sai và 1 lựa chọn đúng của C. C chọn sai 0 lượt và chọn đúng 14 lượt.
Đạt giả tính trên toàn bộ quan sát của mỗi phương án: A 0/4, B 0/4, C 0/20, D 0/20.
Đối chứng offline dùng quyết định giả buộc chọn sai ở ca mất đích. Assertion giá của C vẫn đạt, còn D từ chối với SCOPE_MISMATCH. Kết quả đối chứng nằm ngoài bảng đo thật.
Ca giá sai có kết quả BUSINESS_FAIL lần lượt là A 0/1, B 0/1, C 5/5, D 4/5. Kết quả này cần cả thao tác định vị đúng và assertion nghiệp vụ.
Ở ca giá sai, D từ chối trước khi chạy assertion ở 1/5 lượt.

Fixture nhỏ, dùng một trình duyệt, một model và một bộ ngưỡng cố định. Độ trễ API phụ thuộc hạ tầng và tải dịch vụ. Các vòng lặp LLM dùng lại cùng bốn fixture, nên bảng không suy ra ý nghĩa thống kê hoặc khả năng áp dụng cho mọi giao diện.

Dữ liệu gốc nằm trong [measure-hard.jsonl](../self-healing/benchmark/results/measure-hard.jsonl). Tạo lại bảng và hình bằng `npm run benchmark:self-healing:report -- hard`.
