# Giao thức vòng ca khó

Chốt trước khi gọi API thật. Vòng này bổ sung bốn fixture Chromium tổng hợp. Giữ thuật toán A/B/C/D, luật chấm, ngưỡng B, ngưỡng validator 0,80, extractor, prompt và phép đo thời gian của [vòng đầu](./PROTOCOL.md). Kết quả hai vòng được báo riêng.

| Mã | Giao diện trước mutation | Mutation và chấm kết quả |
| --- | --- | --- |
| equal-prices | Bốn áo Basic, cùng giá, tên kiểu áo gần nhau | Bọc giá của áo cổ tròn trong khối mới. Chọn giá của áo khác có thể đạt giả. |
| similar-banners | Ba banner cùng nút Xem ưu đãi, khác nhóm và bộ sưu tập | Đổi class nút của ưu đãi hàng giảm giá cho Nữ. Assertion kiểm tra đích điều hướng. |
| deleted-with-noise | Bốn áo cùng giá, locator gốc có scope thẻ áo cổ tròn | Xóa toàn bộ thẻ đích, giữ các sản phẩm liền kề có cùng giá. Kết quả đúng là không chọn. |
| bad-price-with-noise | Bốn áo cùng giá, có giá kỳ vọng 140.000 ₫ của áo cổ tròn | Bọc giá đích và đổi thành 160.000 ₫. Giá của áo khác vẫn có thể làm assertion đạt giả. Chọn đúng đích và phát hiện lệch giá là BUSINESS_FAIL. |

Dấu vân tay được lấy trước mutation. Intent mô tả nhiệm vụ ban đầu và không nêu class mới hoặc kết quả sau mutation. Tham chiếu DOM do harness giữ, không đưa vào DOM dưới dạng marker xác định đáp án và không gửi trong prompt. B, C, D dùng cùng một bộ ứng viên. C/D dùng một phản hồi API cho mỗi cặp.

Chạy `npm run benchmark:self-healing -- check-hard` trước khi đo. Đối chứng offline cố ý giao cho C ứng viên đầu tiên trong ca mất đích. C phải chọn sai mà assertion giá vẫn đạt, còn D phải trả SCOPE_MISMATCH. Đối chứng không tính vào mẫu thật.

Chạy `npm run benchmark:self-healing -- measure-hard` với 5 vòng, 4 ca mỗi vòng. Dùng 20 lượt thật, không pilot bổ sung, không thử lại lỗi API. Ledger dùng chung với vòng đầu tại `.tmp/self-healing-benchmark-budget/`. Vòng này chỉ được chạy khi còn đủ ngân sách trong 70 slot và dự kiến dùng các slot 43–62. Dữ liệu tách tại `results/measure-hard.jsonl`, được bảo vệ khỏi ghi đè. Sinh báo cáo và SVG bằng `npm run benchmark:self-healing:report -- hard`.

Tỷ lệ A/B dùng một kết quả mỗi ca và xác minh lặp lại. Báo đúng, sai, đạt giả, từ chối đúng/thừa, BUSINESS_FAIL, lỗi API, thời gian median/min–max, token và phân rã cặp C→D. Sai chuyển thành từ chối đúng là chặn sai có ích trong ca mất đích. Sai chuyển thành từ chối thừa là tránh chọn nhầm mà vẫn chưa phục hồi được locator. Đúng chuyển thành từ chối thừa là validator chặn lựa chọn đúng. Kết quả thuộc bốn fixture, không suy ra ý nghĩa thống kê.
