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
- Hai quyền `CUSTOMER`/`ADMIN`; `/admin` kiểm tra quyền ở server và hiện là trang chờ phát triển.
- Mật khẩu băm bằng scrypt, phiên cookie HttpOnly, giới hạn đăng nhập sai, kiểm tra same-origin và security headers.
- Thanh điều hướng dùng chung luôn hiển thị khi cuộn; tài khoản ở `/account`, giỏ hàng ở `/cart`.
- Form xem trước đặt hàng, không gửi/lưu thông tin khách, không tạo đơn hoặc thu tiền.
- Layout desktop/mobile, keyboard focus, native modal dialog và reduced motion.

Ảnh minh họa từ Unsplash và font Google Fonts cần kết nối Internet; font có fallback hệ thống. Ảnh/màu là dữ liệu demo, không phải SKU bán thật. Giỏ hàng phía client không được dùng làm nguồn giá/tồn kho khi tích hợp backend.

## Tạo tài khoản quản trị

Đăng ký trên web luôn tạo khách hàng. Tạo quản trị viên từ máy chủ bằng biến môi trường:

```powershell
$env:ADMIN_NAME="Quản trị FORME"
$env:ADMIN_EMAIL="admin@example.com"
$env:ADMIN_PASSWORD="thay-bang-mat-khau-dai-an-toan"
npm run create-admin
Remove-Item Env:ADMIN_PASSWORD
```

Dữ liệu nằm trong `data/forme.db` và đã được loại khỏi Git. Khi triển khai thật, bắt buộc dùng HTTPS và sao lưu database an toàn.

## Kiểm tra

```sh
npm run typecheck
npm run build
```

Kiểm tra thủ công: lọc → tìm kiếm → mở chi tiết → chọn size/màu → thêm giỏ → đổi số lượng → tải lại → điền thông tin mẫu → hoàn tất bản xem trước. Kiểm tra dialog với Tab/Escape và màn hình 320px/768px/1024px/1440px.
