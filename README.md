# SE102 — FORME Clothing Store

Ứng dụng cửa hàng quần áo tiếng Việt dùng Next.js App Router, TypeScript, CSS và SQLite. Dữ liệu sản phẩm mẫu nằm trong `lib/catalog.ts`; phần thanh toán vẫn chỉ là bản xem trước.

## Chạy

Yêu cầu Node.js 24+.

```sh
npm install
npm run dev
```

Mở http://localhost:3000. Bản production: `npm run build`, sau đó `npm start`.

## Đã có

- Lọc nam/nữ và loại sản phẩm, tìm tên, sắp xếp theo giá.
- Xem sản phẩm trong dialog, chọn size/màu, thêm vào giỏ.
- Giỏ lưu localStorage; tăng/giảm/xóa, phí giao hàng dự kiến và ngưỡng miễn phí.
- Đăng ký khách hàng, đăng nhập/đăng xuất và khôi phục phiên bằng SQLite.
- Hai quyền `CUSTOMER`/`ADMIN`; `/admin` kiểm tra quyền ở server và hiển thị dashboard minh họa.
- Admin tạo tài khoản khách hàng/admin tại `/admin/users/new`; email phải có đuôi `@gmail.com`, mật khẩu tối thiểu 8 ký tự.
- Kho hàng tại `/admin/inventory`: thêm, sửa, xóa có xác nhận, tìm kiếm không dấu và phân trang; lưu tên, loại, số lượng, giá VNĐ, vải may và lưu ý sử dụng vào SQLite.
- Mật khẩu băm bằng scrypt, phiên cookie HttpOnly, giới hạn đăng nhập sai, kiểm tra same-origin và security headers.
- Thanh điều hướng dùng chung luôn hiển thị khi cuộn; tài khoản ở `/account`, giỏ hàng ở `/cart`.
- Form xem trước đặt hàng, không gửi/lưu thông tin khách, không tạo đơn hoặc thu tiền.
- Layout desktop/mobile, keyboard focus, native modal dialog và reduced motion.

Ảnh minh họa từ Unsplash và font Google Fonts cần kết nối Internet; font có fallback hệ thống. Ảnh/màu là dữ liệu demo, không phải SKU bán thật. Giỏ hàng phía client không được dùng làm nguồn giá/tồn kho khi tích hợp backend.

## Tạo tài khoản quản trị

Đăng ký trên web luôn tạo khách hàng. Tạo quản trị viên từ máy chủ bằng biến môi trường:

```powershell
$env:ADMIN_NAME="Quản trị FORME"
$env:ADMIN_EMAIL="forme.demo.admin@gmail.com"
$env:ADMIN_PASSWORD="thay-bang-mat-khau-dai-an-toan"
npm run create-admin
Remove-Item Env:ADMIN_PASSWORD
```

Dữ liệu nằm trong `data/forme.db` và đã được loại khỏi Git. Khi triển khai thật, bắt buộc dùng HTTPS và sao lưu database an toàn.

Kho hàng chỉ dành cho admin. Trang bán hàng và giỏ hàng lấy tên, giá, tồn kho, màu và ảnh trực tiếp từ kho qua API đọc công khai `/api/catalog`. Hàng có ít nhất một màu/ảnh sẽ hiện trên cửa hàng; hàng hết tồn được hiển thị nhưng không thể thêm vào giỏ. Khi chọn màu, ảnh chi tiết và ảnh trong giỏ đổi đúng màu đó. Thay đổi kho được tải lại khi mở trang hoặc khi quay lại cửa sổ trình duyệt. API `/api/admin/inventory` hỗ trợ GET (tham số `q`, `page`) và POST; `/api/admin/inventory/[id]` hỗ trợ PATCH (toàn bộ thông tin hàng) và DELETE. Các API ghi vẫn yêu cầu admin và kiểm tra cùng nguồn.

Biểu mẫu thêm/sửa hàng có danh sách 7 màu: Đen, Trắng, Đỏ, Xanh dương, Xanh lá, Hồng và Vàng. Mỗi màu có một ảnh JPEG/PNG/WebP tối đa 5 MB, tổng tệp dưới 25 MB. Ảnh được kiểm tra, chuyển sang WebP và lưu trong SQLite. Ảnh bán hàng có đường dẫn đọc công khai `/api/catalog/images/[id]`; đường dẫn quản trị vẫn được bảo vệ. Khi sửa, ảnh cũ được giữ nếu không tải ảnh mới. POST/PATCH nhận multipart với trường `data` chứa JSON và các tệp `image-0`, `image-1`…; yêu cầu JSON cũ vẫn được hỗ trợ.

Tạo 30 hàng mẫu với 34 ảnh studio tạo bằng công cụ Imagegen tích hợp: `npm run seed-catalog`. Ảnh WebP và toàn bộ prompt nằm trong `assets/catalog/`; dữ liệu được nhập vào SQLite. Lệnh chạy lại sẽ bỏ qua mã hàng mẫu đã có, giữ nguyên hàng và tài khoản hiện tại. Bản sao database vẫn cần sao lưu riêng, không đưa lên Git.

Kích cỡ S/M/L/XL hiện là lựa chọn mẫu, tồn kho quản lý tổng theo hàng; phân loại Nam/Nữ dựa vào hậu tố tên hàng, các hàng khác là Unisex. Giỏ hàng chỉ là bản xem trước: chưa tạo đơn, thu tiền hoặc trừ tồn kho. Khi tích hợp đặt hàng thật cần kiểm tra lại giá/tồn kho trên máy chủ và trừ tồn trong giao dịch.

## Kiểm tra

```sh
npm run typecheck
npm run build
```

Kiểm tra thủ công: lọc → tìm kiếm → mở chi tiết → chọn size/màu → thêm giỏ → đổi số lượng → tải lại → điền thông tin mẫu → hoàn tất bản xem trước. Kiểm tra dialog với Tab/Escape và màn hình 320px/768px/1024px/1440px.
