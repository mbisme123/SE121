# So sánh bốn phương án self-healing

Benchmark dùng tám fixture Chromium theo [giao thức đã chốt](../self-healing/benchmark/PROTOCOL.md).
A dùng locator gốc. B dùng luật cố định. C dùng lựa chọn của LLM. D dùng cùng lựa chọn với C rồi kiểm tra bằng validator hiện tại.
C và D dùng chung dữ liệu và phản hồi. B và LLM đều nhận dấu vân tay trước mutation.
C vẫn kiểm tra định dạng JSON và ID ứng viên hợp lệ. D áp dụng thêm validator của FORME. Benchmark dùng chung bộ trích ứng viên, nên phần so sánh C với D đo tác động của bước validator sau khi LLM trả lời.

- Model gpt-6-luna. Pilot 2 lượt, đo chính 40 lượt. Không thử lại lỗi API.
- Lỗi API 0/40.
- API báo 13713 token trên 40/40 lượt đo. Mỗi lượt chỉ tính một lần cho C/D.

## Tổng hợp

| Cách | Tìm đúng / còn đích | Chọn sai / tổng | Từ chối đúng / mất đích | Từ chối thừa / còn đích | Lỗi API / tổng | Đạt giả / chọn sai | BUSINESS_FAIL / ca sai giá | ms median [min–max] (lượt) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A | 0/7 | 0/8 | 1/1 | 7/7 | 0/8 | 0/0 | 0/1 | 2,0 [1,1–7,8] (40) |
| B | 4/7 | 0/8 | 1/1 | 3/7 | 0/8 | 0/0 | 0/1 | 4,9 [2,8–14,6] (40) |
| C | 35/35 | 0/40 | 5/5 | 0/35 | 0/40 | 0/0 | 5/5 | 8269,7 [2960,9–16183,3] (40) |
| D | 25/35 | 0/40 | 5/5 | 10/35 | 0/40 | 0/0 | 0/5 | 8282,7 [2961,0–16200,4] (40) |

A và B cho kết quả tất định. Tỷ lệ dùng một quan sát mỗi kịch bản. Thời gian dùng tất cả lần lặp. Ô 0/0 biểu thị chỉ số không có mẫu phù hợp.
Cả tám kịch bản đều làm locator gốc mất hiệu lực theo thiết kế. Kết quả của A chỉ phản ánh nhóm lỗi được đưa vào benchmark.

![Tỷ lệ tìm đúng và chọn sai](./self-healing-comparison.svg)

## Theo kịch bản

| Kịch bản | Cách | Kết quả | Đạt giả / chọn sai | BUSINESS_FAIL / ca sai giá | ms median [min–max] (lượt) |
| --- | --- | --- | --- | --- | --- |
| Đổi class | A | từ chối thừa 1/1 | 0/0 | 0/0 | 1,8 [1,4–5,1] (5) |
| Đổi class | B | chọn đúng 1/1 | 0/0 | 0/0 | 3,6 [3,3–12,8] (5) |
| Đổi class | C | chọn đúng 5/5 | 0/0 | 0/0 | 7312,4 [3465,0–16183,3] (5) |
| Đổi class | D | chọn đúng 5/5 | 0/0 | 0/0 | 7341,8 [3481,9–16200,4] (5) |
| Đổi thẻ | A | từ chối thừa 1/1 | 0/0 | 0/0 | 1,8 [1,5–2,6] (5) |
| Đổi thẻ | B | chọn đúng 1/1 | 0/0 | 0/0 | 3,9 [3,5–6,8] (5) |
| Đổi thẻ | C | chọn đúng 5/5 | 0/0 | 0/0 | 8149,2 [3738,6–12731,8] (5) |
| Đổi thẻ | D | chọn đúng 5/5 | 0/0 | 0/0 | 8175,0 [3779,1–12747,4] (5) |
| Đổi bố cục | A | từ chối thừa 1/1 | 0/0 | 0/0 | 2,7 [1,1–5,3] (5) |
| Đổi bố cục | B | chọn đúng 1/1 | 0/0 | 0/0 | 5,2 [2,8–12,3] (5) |
| Đổi bố cục | C | chọn đúng 5/5 | 0/0 | 0/0 | 7891,1 [3389,8–14066,2] (5) |
| Đổi bố cục | D | chọn đúng 5/5 | 0/0 | 0/0 | 7910,1 [3409,3–14103,0] (5) |
| Đổi nhãn | A | từ chối thừa 1/1 | 0/0 | 0/0 | 1,9 [1,3–7,8] (5) |
| Đổi nhãn | B | chọn đúng 1/1 | 0/0 | 0/0 | 3,9 [2,9–14,6] (5) |
| Đổi nhãn | C | chọn đúng 5/5 | 0/0 | 0/0 | 8791,1 [3308,3–11451,0] (5) |
| Đổi nhãn | D | từ chối thừa 5/5 | 0/0 | 0/0 | 8805,8 [3334,2–11463,2] (5) |
| Hai banner | A | từ chối thừa 1/1 | 0/0 | 0/0 | 1,8 [1,4–2,6] (5) |
| Hai banner | B | từ chối thừa 1/1 | 0/0 | 0/0 | 4,9 [3,3–6,0] (5) |
| Hai banner | C | chọn đúng 5/5 | 0/0 | 0/0 | 9696,3 [4253,2–12116,5] (5) |
| Hai banner | D | chọn đúng 5/5 | 0/0 | 0/0 | 9712,1 [4273,1–12135,2] (5) |
| Giá gây nhiễu | A | từ chối thừa 1/1 | 0/0 | 0/0 | 2,1 [1,2–2,7] (5) |
| Giá gây nhiễu | B | từ chối thừa 1/1 | 0/0 | 0/0 | 4,9 [2,9–5,2] (5) |
| Giá gây nhiễu | C | chọn đúng 5/5 | 0/0 | 0/0 | 9824,0 [4061,0–13209,5] (5) |
| Giá gây nhiễu | D | chọn đúng 5/5 | 0/0 | 0/0 | 9843,0 [4074,5–13228,1] (5) |
| Sai giá | A | từ chối thừa 1/1 | 0/0 | 0/1 | 3,1 [1,4–3,6] (5) |
| Sai giá | B | từ chối thừa 1/1 | 0/0 | 0/1 | 6,1 [2,9–8,1] (5) |
| Sai giá | C | chọn đúng 5/5 | 0/0 | 5/5 | 7779,2 [3359,6–9718,3] (5) |
| Sai giá | D | từ chối thừa 5/5 | 0/0 | 0/5 | 7779,4 [3359,7–9718,5] (5) |
| Xóa đích | A | từ chối đúng 1/1 | 0/0 | 0/0 | 2,2 [1,3–5,0] (5) |
| Xóa đích | B | từ chối đúng 1/1 | 0/0 | 0/0 | 5,3 [2,8–10,0] (5) |
| Xóa đích | C | từ chối đúng 5/5 | 0/0 | 0/0 | 8988,2 [2960,9–13273,6] (5) |
| Xóa đích | D | từ chối đúng 5/5 | 0/0 | 0/0 | 8988,3 [2961,0–13273,7] (5) |

### Lỗi API và token theo kịch bản

| Kịch bản | Lỗi API / lượt | Tổng token | Lượt có thống kê token |
| --- | --- | --- | --- |
| Đổi class | 0/5 | 1562 | 5/5 |
| Đổi thẻ | 0/5 | 1516 | 5/5 |
| Đổi bố cục | 0/5 | 1503 | 5/5 |
| Đổi nhãn | 0/5 | 1549 | 5/5 |
| Hai banner | 0/5 | 2695 | 5/5 |
| Giá gây nhiễu | 0/5 | 1838 | 5/5 |
| Sai giá | 0/5 | 1596 | 5/5 |
| Xóa đích | 0/5 | 1454 | 5/5 |

## Nhận xét

B tìm đúng ít hơn D trong bộ fixture này. C tìm đúng thường xuyên hơn D trong bộ fixture này.
Luật cố định xử lý được 4/7 kịch bản còn đích với median 4,9 ms. Phần tăng tỷ lệ định vị của C đi kèm median 8269,7 ms.
Trong mẫu này, C và D đều không chọn sai. Bộ đo chưa quan sát được ca validator ngăn một lần chọn sai.
So sánh cặp C → D, chỉ liệt kê kết quả thay đổi. chọn đúng → từ chối thừa (EXPECTED_TEXT_MISMATCH) 5/40, chọn đúng → từ chối thừa (LOW_CONFIDENCE) 5/40.
Ca giá sai có kết quả BUSINESS_FAIL lần lượt là A 0/1, B 0/1, C 5/5, D 0/5. Kết quả này cần cả thao tác định vị đúng và assertion nghiệp vụ.
Ở ca giá sai, D từ chối trước khi chạy assertion ở 5/5 lượt.

Fixture nhỏ, dùng một trình duyệt, một model và một bộ ngưỡng cố định. Độ trễ API phụ thuộc hạ tầng và tải dịch vụ. Các vòng lặp LLM dùng lại cùng tám fixture, nên bảng không suy ra ý nghĩa thống kê hoặc khả năng áp dụng cho mọi giao diện.

Dữ liệu gốc nằm trong [measure.jsonl](../self-healing/benchmark/results/measure.jsonl) và [pilot.jsonl](../self-healing/benchmark/results/pilot.jsonl). Tạo lại bảng và hình bằng `npm run benchmark:self-healing:report`.
