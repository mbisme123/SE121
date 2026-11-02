# Thiết kế module Event giảm giá FORME

Ngày: 02/11/2026  
Nguồn yêu cầu: `project-support/docs/SRS.md` phiên bản 1.6, đặc biệt FR-EVT-01–15, BR-09–13, UC-15–18, AC-26–38 và AC-52. Tài liệu `SPEC-sale-events.md` được SRS nhắc đến nhưng không tồn tại trong repository; thiết kế này dùng phần Event đã được hợp nhất trong SRS làm nguồn chuẩn.

## Ý định

Cho ADMIN cấu hình chương trình giảm giá theo lịch và phần trăm riêng cho từng sản phẩm; khách chỉ thấy giá ưu đãi đang có hiệu lực, có thể lọc theo Event, và checkout phải xác nhận lại nếu giá thay đổi. Event không được sửa giá gốc, tồn kho hoặc snapshot đơn cũ.

Thành công nghĩa là:

- ADMIN tạo, sửa, bật, tắt, xóa và xem banner Event theo đúng quyền, Origin và giới hạn dữ liệu.
- Cùng một sản phẩm không thể nằm trong hai Event bật có lịch giao nhau, kể cả hai yêu cầu ghi đồng thời.
- Catalog, giỏ, checkout, lịch sử, báo cáo và PDF thống nhất trên đơn giá thực bán.
- Giá đổi giữa lúc xem và xác nhận trả `PRICE_CHANGED`, không lưu đơn và không trừ tồn.
- Event rỗng sau khi xóa sản phẩm vẫn xem/tắt/xóa được nhưng không thể bật lại nếu chưa có sản phẩm hợp lệ.
- Khi không có Event, hành vi cũ và `data.products` vẫn tương thích.

## Phạm vi và capability map

| Module id | Trách nhiệm | Phụ thuộc |
| --- | --- | --- |
| `event-core` | Migration, model, validation, ảnh, trạng thái, overlap, repository/service và API ADMIN | auth, inventory, database |
| `event-pricing` | Quy tắc giá hiệu lực dùng chung, catalog metadata, banner công khai | event-core, catalog |
| `event-checkout` | `expectedUnitPrice`, `PRICE_CHANGED`, snapshot giá giảm và replay | event-pricing, orders |
| `event-admin-ui` | `/admin/events`, picker sản phẩm, preview giá/banner, bật/tắt/xóa | event-core |
| `event-storefront` | Banner, menu Giảm giá, URL filter, timer/focus, trạng thái mất mạng | event-pricing, event-checkout |
| `event-verification` | Node/MySQL tests, Playwright, build, traceability | tất cả module trên |

Thứ tự lát dọc đã chọn: `event-core` → `event-pricing` → `event-checkout` → `event-admin-ui` → `event-storefront` → `event-verification`. Mỗi lát phải có test xanh trước khi sang lát tiếp theo.

## Mục tiêu, không mục tiêu và điều cần tránh

### Mục tiêu

- Triển khai đầy đủ phạm vi Event trong SRS hiện hành, không chỉ demo giao diện.
- Dùng MySQL 8, transaction và khóa dòng theo kiến trúc hiện có.
- Giữ API cũ tương thích và không thay đổi snapshot đơn đã lưu.
- Dùng tài nguyên ảnh cục bộ; không thêm dependency mới.

### Không mục tiêu

- Không có mã giảm giá, voucher, stacking nhiều Event, cron, notification, email marketing hoặc giữ chỗ tồn.
- Không seed Event đang chạy.
- Không thêm trường Event/giá gốc/giá vốn vào `order_items`.
- Không thay đổi công thức báo cáo/PDF; chúng tiếp tục đọc `unit_price` snapshot.

### Anti-goals

- Không tin `discountPercent`, `eventId` hoặc giá client gửi để tính tiền.
- Không dùng timer trình duyệt làm nguồn sự thật.
- Không dùng `forme_test` cho dev hoặc làm migration phá dữ liệu hiện có.
- Không giấu lỗi mạng bằng cách tiếp tục checkout với giá cũ.

## Các hướng đã cân nhắc

1. **Lát dọc end-to-end — đã chọn.** Mỗi capability được nối từ schema/service đến API và test trước khi đi tiếp. Rủi ro tích hợp thấp nhất và phát hiện sớm xung đột với order/catalog hiện tại.
2. **Backend trước, UI sau.** Dễ hoàn thiện API sớm nhưng dồn lỗi hợp đồng UI, timer và navigation về cuối.
3. **MVP admin + banner.** Bị loại vì thiếu `expectedUnitPrice` và `PRICE_CHANGED`, có thể chốt giá khách chưa xác nhận và không đạt SRS.

## Kiến trúc

Giữ cấu trúc hiện có:

```text
Next route → event-api / catalog/order adapter
           → event-service / pricing service
           → interface nhỏ trong backend-contracts
           → MySQL repository + image encoder
```

Các file dự kiến:

- `database/migrations/003_sale_events.up.sql` và `.down.sql`
- `lib/sale-events.ts`: type, validation, status, rounding và lỗi nghiệp vụ thuần
- `lib/sale-event-repository.ts`: SQL/transaction/locking
- `lib/sale-event-service.ts`: orchestration và clock injection
- `lib/sale-event-api.ts`: auth, same-origin, multipart/query, HTTP mapping
- `lib/sale-event-backend.ts`: composition root riêng để tránh route công khai tải dependency quản trị không cần thiết
- route ADMIN/public dưới `app/api/...`
- `app/admin/events/page.tsx` và component nhỏ khi cần
- tích hợp có giới hạn vào catalog, orders, cart/checkout, header và storefront hiện có

Không tạo framework DI hoặc tầng chung mới ngoài các interface cần cho test và transaction.

## Schema và migration

### `sale_events`

- `id VARCHAR(100)` collation nhị phân, khóa chính.
- `title VARCHAR(100)`; `description VARCHAR(500)` nullable.
- `starts_at BIGINT`, `ends_at BIGINT`, `enabled TINYINT(1)`.
- `banner MEDIUMBLOB`.
- `created_at BIGINT`.
- CHECK: `starts_at < ends_at`, `enabled IN (0,1)`.
- Index danh sách: `(created_at DESC, id DESC)`; index lịch: `(enabled, starts_at, ends_at, id)`.

### `sale_event_products`

- `event_id VARCHAR(100)`, `product_id VARCHAR(100)`, `discount_percent INT`.
- Khóa chính `(event_id, product_id)`.
- FK tới Event và inventory, đều `ON DELETE CASCADE`.
- CHECK `discount_percent BETWEEN 1 AND 99`.
- Index tra giá/overlap `(product_id, event_id)`.

Migration tăng dần và chạy lặp lại an toàn trên schema hiện hành. Down migration giữ guard `_test` đang dùng; không chạy trên dev/production. Migration không sửa inventory, orders hoặc order items.

## Quy tắc thời gian và trạng thái

- API dùng epoch milliseconds nguyên an toàn, năm 0001–9999, `startsAt < endsAt`.
- UI nhập/hiển thị theo `Asia/Ho_Chi_Minh` bằng helper chuyển đổi tường minh, không phụ thuộc timezone máy.
- Một request lấy đúng một `now` từ clock được inject.
- Trạng thái: `DISABLED`, `UPCOMING`, `ACTIVE`, `ENDED` theo FR-EVT-04.
- Hiệu lực dùng khoảng nửa mở `[startsAt, endsAt)`.
- `nextChangeAt` là mốc bắt đầu/kết thúc tương lai gần nhất của **mọi** Event `enabled=true`, hoặc `null`, kể cả Event rỗng sau cascade hoặc chỉ có hàng chưa công khai. Cách này bám đúng hợp đồng SRS; refresh thừa ở các biên đó được chấp nhận để giữ semantics đơn giản và dự đoán được.

## Quy tắc overlap và đồng thời

Khi tạo/sửa/bật Event:

1. Chuẩn hóa và sắp `productId` nhị phân ổn định.
2. Mở transaction.
3. Khóa các dòng inventory được chọn theo thứ tự cố định bằng `SELECT ... FOR UPDATE`; bước này đồng thời xác nhận sản phẩm còn tồn tại và tuần tự hóa hai yêu cầu mới cùng sản phẩm.
4. Nếu Event đang sửa, khóa dòng Event hiện tại.
5. Nếu `enabled=true`, truy vấn các Event bật khác có cùng sản phẩm và điều kiện `other.starts_at < endsAt AND startsAt < other.ends_at`, khóa các dòng liên quan.
6. Có xung đột: rollback và ném `EventOverlapError` mang danh sách productId; API trả 409 `EVENT_OVERLAP` với danh sách ổn định tại `error.details.productIds`.
7. Ghi Event, banner và thay toàn bộ liên kết trong cùng transaction.

Event `enabled=false` không giữ lịch. Event rỗng chỉ lưu được khi tắt. Khóa inventory theo cùng thứ tự với checkout để giảm deadlock; retry deadlock không được tự thêm nếu codebase chưa có chính sách retry chung.

## Validation và ảnh

- Title trim 2–100; description trim 0–500, text thuần.
- 1–100 productId duy nhất khi bật/tạo bật; phần trăm nguyên 1–99.
- POST mặc định `enabled=true` khi bỏ trường; PATCH yêu cầu cấu hình đầy đủ.
- Body tối đa 6 MiB; metadata `data` tối đa 32.000 byte UTF-8.
- POST bắt buộc file `banner`; PATCH không có file thì giữ BLOB hiện tại.
- Chỉ nhận JPEG/PNG/WebP thật, tối đa 5 MiB, 20 triệu pixel, một trang; chuyển WebP trong khung 1600×1600, giữ tỷ lệ bằng encoder Sharp hiện có được cấu hình lại bằng tham số kích thước thay vì sao chép validation.
- Không nhận URL hoặc banner ID phía client.

## API quản trị

- `GET /api/admin/events?page=1`
- `POST /api/admin/events`
- `PATCH /api/admin/events/{id}`
- `DELETE /api/admin/events/{id}`
- `GET /api/admin/events/{id}/banner`

Tất cả kiểm tra ADMIN; ghi kiểm tra cùng Origin. Query chỉ cho `page`, không lặp, 1–1.000.000. JSON `Cache-Control: private, no-store`; ảnh preview `image/webp`, `private, no-store`, `nosniff`.

DTO Event giữ các trường SRS và bổ sung `productName`/`basePrice` chỉ trong item sản phẩm ADMIN để màn hình sửa có thể hiển thị tên, giá kho và preview mà không phát sinh tối đa 100 request phụ. Hai trường này là read-only, không được POST/PATCH tin cậy; hợp đồng tối thiểu `productId`/`discountPercent` vẫn giữ nguyên.

Danh sách 20 Event theo `created_at DESC, id DESC`, gồm `events`, `total`, `page`, `totalPages`, `serverTime`. Tạo 201; đọc/sửa/xóa 200. Lỗi validation 422, quyền 401/403, mất Event 404, overlap 409, lỗi lưu/đọc chung 500 không lộ SQL.

## Giá hiệu lực và catalog

Pure helper duy nhất tính:

```text
salePrice = max(1, round(basePrice × (100 - discountPercent) / 100))
```

Thực thi bằng số nguyên/BigInt để không có sai số floating point. Chỉ xem là giảm khi `salePrice < basePrice`.

Catalog lấy một `now`, đọc inventory và Event trong cùng snapshot đọc. Với mỗi sản phẩm tối đa một Event có hiệu lực nhờ overlap rule. DTO:

- `price`: giá thực bán.
- `original`: giá kho, chỉ khi thực giảm.
- `saleEvent`: `{ id, title, discountPercent, endsAt }`, chỉ khi thực giảm.
- `data.events`: banner công khai có ít nhất một sản phẩm catalog thực giảm.
- `data.serverTime`, `data.nextChangeAt`.

Route `GET /api/events/{id}/banner` chỉ trả ảnh nếu Event đang công khai tại một `now` chung và còn sản phẩm catalog thực giảm; nếu không trả 404. Không Event vẫn trả `data.products` như trước, thêm metadata theo cách cộng dồn.

## Checkout và idempotency

- `OrderLine` thêm `expectedUnitPrice?: number`, miền 1–1.000.000.000.
- Parser chỉ giữ trường này khi caller gửi; canonical payload/hash không tự chèn mặc định cho caller cũ.
- Replay theo customer + idempotency key được nhận diện và trả snapshot cũ **trước** khi đọc giá/Event hiện tại.
- Với đơn mới, transaction khóa inventory theo thứ tự hiện có, đọc Event hiệu lực ở cùng connection và cùng `now`, tính giá bằng helper chung.
- Nếu một dòng có `expectedUnitPrice` và khác giá máy chủ: rollback, ném `PriceChangedError`, API trả 409 `PRICE_CHANGED`; không tạo order/order_items, không trừ tồn.
- Nếu không gửi expectedUnitPrice, giữ tương thích caller cũ và dùng giá máy chủ.
- `order_items.unit_price`, subtotal, shipping và total dùng giá sau giảm; ngưỡng miễn phí 699.000đ áp dụng subtotal sau giảm.
- Không lưu eventId hoặc original price vào order item. History/report/PDF tự đúng vì đọc snapshot.

Client checkout luôn gửi giá đang hiển thị. `PRICE_CHANGED` là kết quả chắc chắn: giữ giỏ/recipient, xóa pending request cũ, tải lại catalog, báo giá đã đổi và chỉ cho xác nhận lại bằng khóa mới sau khi refresh thành công. Lỗi mạng/5xx vẫn giữ nguyên payload và khóa cũ để replay.

## UI quản trị

`/admin/events` dùng cùng ngôn ngữ giao diện hiện có:

- danh sách 20 Event, trạng thái suy ra, lịch VN, tải/lỗi/thử lại/rỗng;
- tạo/sửa với title, description, datetime VN, enabled, banner/preview;
- tìm sản phẩm qua API kho hiện có, thêm tối đa 100, không trùng, nhập phần trăm và xem giá preview;
- tắt Event rỗng được; bật Event rỗng bị chặn cả client và server;
- xóa yêu cầu xác nhận có tên Event;
- menu ADMIN thêm “Event giảm giá”.

Mọi input có label, lỗi có `role=alert`, dialog/form dùng bàn phím và focus theo pattern hiện có. Không tạo carousel.

## Storefront

- Header desktop và menu khách thêm “Giảm giá” luôn hiện, link `/?sale=1#collection`.
- Banner tĩnh theo `startsAt DESC, id DESC`, ảnh `object-fit: contain`, alt theo title, có title/description/nút riêng.
- Banner link `/?sale=1&eventId={id}#collection`.
- URL là nguồn sự thật của toàn bộ bộ lọc `sale`, `eventId`, `gender`, `category`, từ khóa và `sort` để Back/Forward/direct URL phục hồi đúng; state UI chỉ phản chiếu search params.
- Chế độ sale chỉ giữ sản phẩm có `saleEvent`; eventId lọc tiếp đúng Event. Event sai/hết hạn cho rỗng và lối “Xem mọi ưu đãi”.
- “Giảm giá” xóa eventId/gender/category/query; Khám phá/Nam/Nữ xóa sale/event theo SRS.
- Timer dùng chênh lệch `nextChangeAt - serverTime`, tải lại tại mốc và khi focus.
- Nếu mốc đã qua nhưng refresh lỗi, client bỏ metadata giá giảm cũ khỏi khả năng checkout, hiển thị lỗi và khóa nút xác nhận cho đến khi tải catalog mới thành công.

## Bảo mật và lỗi

- Auth/role/same-origin được kiểm tra trước parse hoặc DB write ở API quản trị.
- SQL tham số hóa; ID/giá client không quyết định giá máy chủ.
- BLOB không xuất hiện trong JSON; ảnh công khai kiểm tra điều kiện mỗi request.
- Mọi phản hồi Event JSON no-store; lỗi 500 không có SQL/stack/PII.
- Không log banner, session token hoặc DATABASE_URL.

## Testing strategy

### Node/MySQL integration

- Migration lên/lặp lại/down guard và bảo toàn inventory/orders.
- Validation, quyền, Origin, query, ảnh thật/giả/biên và transaction rollback.
- Clock cố định cho trước start, đúng start, đúng end, disabled và `nextChangeAt`.
- Overlap, khoảng liền kề, bật lại và hai transaction đồng thời cùng sản phẩm.
- Rounding 200.000/25%, 101/25%, giá 1; catalog metadata/banner/event rỗng.
- `expectedUnitPrice`, caller cũ, `PRICE_CHANGED`, phí sau giảm, replay sau Event hết, tranh tồn và lỗi ghi.
- Xóa/sửa Event không đổi history/report/PDF snapshot.
- Xóa sản phẩm cuối cascade, ẩn banner, Event rỗng tắt/xóa/bật lại.

### Browser/Playwright

- ADMIN CRUD/preview/quyền và picker sản phẩm.
- Banner, menu desktop/mobile, direct URL, Back/Forward, eventId sai/hết hạn.
- Card/detail/cart hiển thị cùng giá; timer/focus refresh.
- Checkout price change: thông báo, khóa khi refresh lỗi, xác nhận lại khóa mới.
- Keyboard, focus, alt/label và responsive 320/768/1024/1440.

### Cổng hoàn tất

```text
npm run db:test:reset
npm test
npm run typecheck
npm run build
npm run test:e2e
```

Kết quả cập nhật `REQUIREMENTS-TRACEABILITY.md` và một thư mục verification mới; không sửa bằng chứng lịch sử.

## Rollout và rollback

- Migration add-only chạy trước deploy code.
- Không tạo Event tự động nên sau deploy hành vi giá giữ nguyên đến khi ADMIN tạo/bật Event.
- Rollback code an toàn vì bảng mới không được runtime cũ đọc. Down migration chỉ dùng database test và xóa dữ liệu Event, không thuộc rollback production.
- Dev hiện dùng `forme_dev`; test tiếp tục dùng `forme_test` riêng.

## Các quyết định của builder

- Tên class/error/file nhỏ có thể điều chỉnh theo pattern code hiện có.
- Có thể chia component UI miễn giữ một nguồn state và không tạo abstraction dùng một lần.
- Có thể gom test theo capability thay vì một file cho mỗi AC, nhưng mỗi AC phải có bằng chứng rõ.
- Không thay đổi yêu cầu nghiệp vụ, schema công khai hoặc mã lỗi nếu chưa quay lại xin duyệt.
