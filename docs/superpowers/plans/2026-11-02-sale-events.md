# Sale Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng đầy đủ module Event giảm giá để ADMIN quản lý lịch/ảnh/sản phẩm, storefront hiển thị giá đang hiệu lực và checkout từ chối giá đã thay đổi.

**Architecture:** Thực hiện theo sáu lát dọc đã duyệt: event-core, event-pricing, event-checkout, event-admin-ui, event-storefront và event-verification. Logic thời gian/giá/validation nằm trong module thuần; MySQL repository chịu transaction và khóa dòng; Next Route Handlers chỉ làm auth, parse và ánh xạ HTTP; UI dùng catalog API làm nguồn sự thật.

**Tech Stack:** Next.js 16.4.3 App Router, React 19.2, TypeScript 5, Node.js 24+, MySQL 8/mysql2, Sharp 0.35.5, Node test runner, Playwright 1.64.1.

**Spec:** `docs/superpowers/specs/2026-11-02-sale-events-design.md`

## Global Constraints

- Trước khi sửa Route Handler, dynamic route, form hoặc search params, đọc guide tương ứng trong `node_modules/next/dist/docs/`; API `context.params` là Promise theo Next.js 16.4.3.
- Không thêm dependency mới; không dùng cron, voucher, stacking Event hoặc URL ảnh từ client.
- Mọi phép tính giá dùng số nguyên/BigInt: `max(1, round(basePrice × (100 - discountPercent) / 100))`.
- Event hiệu lực theo khoảng nửa mở `[startsAt, endsAt)`; một request chỉ lấy một `now` từ clock được inject.
- Không tin giá, phần trăm hoặc eventId từ client; không sửa giá kho và không thêm metadata Event vào `order_items`.
- Giữ tương thích caller checkout cũ không gửi `expectedUnitPrice`; replay idempotency phải chạy trước kiểm tra giá hiện tại.
- Mọi ghi ADMIN kiểm tra ADMIN và same-origin trước parse/body/DB; JSON Event và catalog dùng `no-store`.
- Dev dùng `forme_dev`; test chỉ dùng database có hậu tố `_test`; down migration phải giữ guard hiện có.
- Không sửa hoặc xóa bằng chứng verification lịch sử; chỉ tạo run mới và cập nhật traceability hiện hành.

## Review Focus

- Hai request đồng thời tạo Event bật cho cùng sản phẩm phải chỉ có một request thành công; Task 1 có test concurrency và kiểm tra `EVENT_OVERLAP` ổn định.
- Biên đúng `startsAt` và đúng `endsAt` phải lần lượt bật rồi tắt giá; Task 3 có clock matrix cho hai biên và Event disabled/rỗng.
- Replay đơn cũ sau khi Event hết hạn phải trả receipt cũ, không báo đổi giá và không trừ tồn lần nữa; Task 4 có integration test riêng.
- Catalog refresh thất bại sau `nextChangeAt` không được checkout bằng metadata giá cũ; Task 6 có unit/E2E test cho trạng thái stale-locked.
- Xóa sản phẩm cuối bằng cascade phải để lại Event rỗng có thể xem/tắt/xóa nhưng không bật lại hoặc công khai banner; Tasks 1, 2 và 3 cùng khóa hành vi này bằng test.

---

### Task 1: Domain, schema và transaction Event cốt lõi

**Files:**
- Create: `database/migrations/003_sale_events.up.sql`
- Create: `database/migrations/003_sale_events.down.sql`
- Create: `lib/sale-events.ts`
- Create: `lib/sale-event-repository.ts`
- Create: `lib/sale-event-service.ts`
- Modify: `lib/backend-contracts.ts`
- Modify: `lib/image-encoder.ts`
- Modify: `project-support/tests/inventory-migrations.test.mjs`
- Create: `project-support/tests/sale-events.test.mjs`

**Interfaces:**
- Consumes: `withTransaction`, `PoolConnection`, inventory row locks, `ImageEncoder` và conventions migration 001/002.
- Produces: `SaleEventInput`, `SaleEventProductInput`, `AdminSaleEvent`, `SaleEventStatus`, `EventOverlapError`, `SaleEventNotFoundError`, `parseSaleEventInput(value, mode)`, `saleEventStatus(event, now)`, `calculateSalePrice(basePrice, discountPercent)`, `SaleEventRepository`, và `createSaleEventService({ repository, encodeBanner, generateId, clock })`.

- [ ] **Step 1: Đọc hướng dẫn Next.js và conventions dữ liệu trước khi sửa mã**

Run: `Get-Content node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md; Get-Content node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/dynamic-routes.md; Get-Content database/migrations/001_initial.up.sql; Get-Content database/migrations/002_inventory_order.up.sql`

Expected: xác nhận dynamic `params` là Promise, Route Handler dùng Web `Request`/`Response`, và tên bảng inventory/FK đúng schema hiện tại.

- [ ] **Step 2: Viết migration tests đang đỏ**

Trong `inventory-migrations.test.mjs`, thêm assertions: chạy migration 003 hai lần không lỗi; hai bảng/index/FK/CHECK tồn tại; inventory/orders không đổi; down chỉ chạy khi đủ ba guard test và xóa bảng theo thứ tự con-trước-cha.

Run: `npm test -- --test-name-pattern="sale event migration"`

Expected: FAIL vì migration 003 chưa tồn tại.

- [ ] **Step 3: Tạo migration 003 add-only và down có guard**

Tạo `sale_events(id, title, description, starts_at, ends_at, enabled, banner, created_at)` và `sale_event_products(event_id, product_id, discount_percent)` đúng kiểu, index, CHECK, collation nhị phân và `ON DELETE CASCADE` trong thiết kế; mọi DDL dùng `information_schema` guard để chạy lặp lại.

- [ ] **Step 4: Chạy migration tests tới xanh**

Run: `npm test -- --test-name-pattern="sale event migration"`

Expected: PASS; database ngoài `_test` vẫn từ chối down.

- [ ] **Step 5: Viết domain/service tests đang đỏ**

Trong `sale-events.test.mjs`, thêm tests cho trim/độ dài/epoch an toàn/sản phẩm 1–100/percent 1–99/duplicate; POST thiếu `enabled` mặc định bật và PATCH bắt buộc cấu hình đầy đủ; trạng thái bốn nhánh; phép tính 200000@25%=150000, 101@25%=76, giá tối thiểu 1; Event rỗng chỉ hợp lệ khi disabled; overlap/adjacent/reenable; cascade sản phẩm cuối; rollback lỗi ghi; hai transaction đồng thời cùng sản phẩm chỉ một thành công và IDs lỗi được sort trong `EventOverlapError.productIds`.

Run: `npm test -- --test-name-pattern="sale event domain|sale event repository|sale event concurrency"`

Expected: FAIL vì module chưa tồn tại.

- [ ] **Step 6: Cài domain types, parser, status, price và error classes**

Trong `lib/sale-events.ts`, export đúng interfaces đã nêu; `parseSaleEventInput(value, "create" | "replace")` trả `SaleEventInput | null`; `calculateSalePrice` dùng BigInt và làm tròn half-up; không nhận enrichment `productName/basePrice` từ input.

- [ ] **Step 7: Mở rộng encoder thay vì sao chép xử lý ảnh**

Đổi `ImageEncoder.encode(file, options?: { maxWidth?: number; maxHeight?: number })`; giữ hành vi inventory mặc định 1600×1600 và cho banner truyền cùng giới hạn tường minh, vẫn xác thực MIME thật, 5 MiB, 20 triệu pixel, một trang.

- [ ] **Step 8: Cài repository/service với khóa theo thứ tự ổn định**

`SaleEventRepository` phải cung cấp `list`, `create`, `replace`, `remove`, `banner`; mutation khóa inventory IDs đã sort bằng `FOR UPDATE`, khóa Event khi sửa, kiểm tra overlap bằng `other.starts_at < endsAt AND startsAt < other.ends_at`, và thay toàn bộ product links trong một transaction. `createSaleEventService` lấy đúng một `clock()` cho mỗi call và giữ banner khi PATCH không gửi file.

- [ ] **Step 9: Chạy tests core và toàn bộ suite**

Run: `npm test -- --test-name-pattern="sale event|inventory image"`

Expected: PASS.

Run: `npm test`

Expected: toàn bộ tests PASS.

- [ ] **Step 10: Commit lát event-core data**

```bash
git add database/migrations/003_sale_events.up.sql database/migrations/003_sale_events.down.sql lib/sale-events.ts lib/sale-event-repository.ts lib/sale-event-service.ts lib/backend-contracts.ts lib/image-encoder.ts project-support/tests/inventory-migrations.test.mjs project-support/tests/sale-events.test.mjs
git commit -m "feat: add sale event domain and persistence"
```

### Task 2: API quản trị Event và banner riêng tư

**Files:**
- Create: `lib/sale-event-api.ts`
- Create: `lib/sale-event-backend.ts`
- Create: `app/api/admin/events/route.ts`
- Create: `app/api/admin/events/[id]/route.ts`
- Create: `app/api/admin/events/[id]/banner/route.ts`
- Modify: `project-support/tests/sale-events.test.mjs`

**Interfaces:**
- Consumes: `createSaleEventService`, `AdminSaleEvent`, `EventOverlapError`, `SaleEventNotFoundError`, `authService`, `sameOrigin`, `cookieValue`, `error`.
- Produces: `listSaleEvents`, `createSaleEvent`, `replaceSaleEvent`, `deleteSaleEvent`, `adminSaleEventBanner`; JSON `{ ok: true, data }` hoặc `{ ok: false, error: { code, message, details? } }`.

- [ ] **Step 1: Viết API tests đang đỏ**

Thêm tests cho 401/403 trước parse, same-origin writes, query chỉ có một `page` trong 1–1.000.000, multipart body 6 MiB/metadata 32.000 byte, banner bắt buộc khi POST và giữ nguyên khi PATCH, ảnh giả/quá lớn/nhiều trang, list 20 theo created/id, enrichment sản phẩm, 201/200/404/409/422/500 và headers no-store/nosniff.

Run: `npm test -- --test-name-pattern="sale event admin API"`

Expected: FAIL vì API/routes chưa tồn tại.

- [ ] **Step 2: Cài parser multipart giới hạn và HTTP mapping**

Trong `lib/sale-event-api.ts`, đọc stream có hard limit 6 MiB trước `formData()`, giới hạn UTF-8 của field `data`, authorize trước đọc body, map overlap thành 409 `EVENT_OVERLAP` với `error.details.productIds`, và không lộ exception trong 500.

- [ ] **Step 3: Cài composition root và Route Handlers mỏng**

`sale-event-backend.ts` nối repository, encoder, `randomUUID`, `Date.now`; các route export `runtime = "nodejs"`, dùng `context.params: Promise<{ id: string }>` và chỉ re-export handler tương ứng.

- [ ] **Step 4: Chạy tests API và typecheck**

Run: `npm test -- --test-name-pattern="sale event admin API"`

Expected: PASS.

Run: `npm run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit API quản trị**

```bash
git add lib/sale-event-api.ts lib/sale-event-backend.ts app/api/admin/events project-support/tests/sale-events.test.mjs
git commit -m "feat: add sale event admin API"
```

### Task 3: Giá hiệu lực, catalog metadata và banner công khai

**Files:**
- Modify: `lib/backend-contracts.ts`
- Modify: `lib/catalog.ts`
- Modify: `lib/catalog-service.ts`
- Modify: `lib/inventory-backend.ts`
- Modify: `lib/store-catalog.ts`
- Modify: `lib/sale-event-repository.ts`
- Create: `app/api/events/[id]/banner/route.ts`
- Create: `project-support/tests/sale-event-pricing.test.mjs`

**Interfaces:**
- Consumes: `calculateSalePrice`, sale-event tables và `CatalogReader.published()`.
- Produces: `Product.saleEvent?: { id: string; title: string; discountPercent: number; endsAt: number }`, `CatalogPayload { products, events, serverTime, nextChangeAt }`, `getCatalogSnapshot(now)`, `publicSaleEventBanner(id, now)`.

- [ ] **Step 1: Viết pricing/catalog tests đang đỏ**

Thêm clock matrix cho trước start/đúng start/đúng end/disabled; nhiều sản phẩm với percent khác nhau; chỉ thêm `original` khi thực giảm; public events chỉ có banner chứa sản phẩm published thực giảm; `nextChangeAt` vẫn tính mọi Event enabled kể cả rỗng/unpublished; Event rỗng sau cascade ẩn banner; no-Event vẫn trả `data.products` tương thích.

Run: `npm test -- --test-name-pattern="sale event pricing|sale event catalog|public sale event banner"`

Expected: FAIL vì catalog chưa có metadata Event.

- [ ] **Step 2: Cài một snapshot đọc catalog + Event tại cùng `now`**

Mở rộng contract/repository để đọc inventory published, active event rows và mọi enabled boundaries trên cùng connection/snapshot; `createCatalogService(repository, clock)` tạo giá, `events`, `serverTime`, `nextChangeAt` bằng helper dùng chung và thứ tự banner `startsAt DESC, id DESC`.

- [ ] **Step 3: Mở rộng DTO nhưng giữ hợp đồng cũ**

Trong `lib/catalog.ts`, thêm types Event tùy chọn; `store-catalog.ts` tiếp tục trả `{ data: { products } }` cùng metadata cộng dồn và `Cache-Control: no-store`; route banner công khai trả 404 nếu Event không còn công khai ở cùng `now`.

- [ ] **Step 4: Chạy pricing tests, catalog regressions và typecheck**

Run: `npm test -- --test-name-pattern="sale event pricing|sale event catalog|public sale event banner|catalog"`

Expected: PASS.

Run: `npm run typecheck`

Expected: exit 0.

- [ ] **Step 5: Commit event-pricing**

```bash
git add lib/backend-contracts.ts lib/catalog.ts lib/catalog-service.ts lib/inventory-backend.ts lib/store-catalog.ts lib/sale-event-repository.ts app/api/events project-support/tests/sale-event-pricing.test.mjs
git commit -m "feat: apply sale event pricing to catalog"
```

### Task 4: Checkout xác nhận giá và snapshot giá giảm

**Files:**
- Modify: `lib/orders.ts`
- Modify: `lib/order-repository.ts`
- Modify: `lib/order-api.ts`
- Modify: `lib/cart-recovery.ts`
- Modify: `project-support/tests/orders.test.mjs`
- Modify: `project-support/tests/cart-recovery.test.mjs`

**Interfaces:**
- Consumes: `calculateSalePrice`, active Event query trên transaction order, idempotency/replay hiện có.
- Produces: `OrderLine.expectedUnitPrice?: number`, `PriceChangedError`, HTTP 409 `PRICE_CHANGED`; canonical pending payload bảo toàn field optional.

- [ ] **Step 1: Viết parser/idempotency/price-change tests đang đỏ**

Thêm assertions expected price là integer 1–1.000.000.000; caller cũ vẫn hợp lệ và hash không tự chèn field; đúng giá tạo đơn theo giá giảm; sai giá trả 409 không ghi/trừ tồn; phí ship dùng subtotal sau giảm; replay sau Event hết trả receipt cũ trước price check; cùng key nhưng payload giá khác là `IDEMPOTENCY_CONFLICT`; lỗi ghi rollback; sửa/xóa Event sau khi mua không đổi order history, sales report hoặc PDF vì cả ba tiếp tục đọc `order_items.unit_price`, và giá vốn báo cáo vẫn là 60% giá bán snapshot.

Run: `npm test -- --test-name-pattern="expected unit price|price changed|sale event checkout|checkout replay"`

Expected: FAIL vì `expectedUnitPrice` và `PRICE_CHANGED` chưa có.

- [ ] **Step 2: Mở rộng parser và pending-state serialization**

`parseOrderInput` chỉ copy `expectedUnitPrice` khi caller gửi; sort/hash giữ field đó; `cart-recovery` đọc/ghi payload mới nhưng vẫn đọc pending payload cũ.

- [ ] **Step 3: Tính giá trong transaction sau replay và inventory locks**

Trong `order-repository.place`, giữ lookup/replay hiện tại trước đọc Event; sau khi khóa product IDs theo thứ tự, đọc Event hiệu lực trên cùng connection và một `now`, tính server unit price, so expected, rồi mới tạo order/trừ tồn. `unit_price`, subtotal, shipping và total dùng server sale price.

- [ ] **Step 4: Ánh xạ lỗi HTTP có mã ổn định**

`order-api.ts` trả 409 `PRICE_CHANGED` với thông báo tiếng Việt; không biến nó thành `OUT_OF_STOCK` hoặc 500.

- [ ] **Step 5: Chạy order/cart tests và toàn suite**

Run: `npm test -- --test-name-pattern="order|checkout|cart recovery|sale event"`

Expected: PASS.

Run: `npm test`

Expected: toàn bộ tests PASS.

- [ ] **Step 6: Commit event-checkout**

```bash
git add lib/orders.ts lib/order-repository.ts lib/order-api.ts lib/cart-recovery.ts project-support/tests/orders.test.mjs project-support/tests/cart-recovery.test.mjs
git commit -m "feat: verify sale prices at checkout"
```

### Task 5: Màn hình ADMIN quản lý Event

**Files:**
- Create: `app/admin/events/page.tsx`
- Create: `components/SaleEventManager.tsx`
- Modify: `components/AdminShell.tsx`
- Modify: `app/globals.css`
- Create: `project-support/e2e/sale-events-admin.spec.ts`

**Interfaces:**
- Consumes: admin Event API, inventory search API và enriched `AdminSaleEvent.products`.
- Produces: route `/admin/events` với list/form/picker/preview, focus/keyboard states và navigation “Event giảm giá”.

- [ ] **Step 1: Đọc Next form guide và pattern UI hiện có**

Run: `Get-Content node_modules/next/dist/docs/01-app/02-guides/forms.md; Get-Content app/admin/inventory/page.tsx; Get-Content components/AdminShell.tsx`

Expected: xác nhận client component boundaries, form event pattern và style/navigation conventions hiện tại.

- [ ] **Step 2: Viết Playwright tests ADMIN đang đỏ**

Test quyền CUSTOMER bị chặn; ADMIN list/loading/error/retry/empty; tạo/sửa/tắt/bật/xóa; banner preview; inventory search và max 100/không trùng; preview giá; chặn bật Event rỗng; confirm xóa có title; labels, `role=alert`, Escape/focus return và viewport 320/768/1024/1440.

Run: `npm run test:e2e -- sale-events-admin.spec.ts`

Expected: FAIL vì `/admin/events` chưa tồn tại.

- [ ] **Step 3: Cài page shell và state machine màn hình**

`page.tsx` chỉ render `SaleEventManager`; component dùng API làm nguồn dữ liệu, datetime-local được chuyển tường minh theo `Asia/Ho_Chi_Minh`, submit multipart, không gửi `productName/basePrice`, và giữ form khi API trả lỗi.

- [ ] **Step 4: Thêm picker, preview, dialog/focus và navigation**

Picker tái dùng `/api/admin/inventory?q=&page=`; preview dùng `calculateSalePrice` tương đương bằng integer client display nhưng server vẫn quyết định; thêm mục “Event giảm giá” trong `AdminShell`; CSS responsive bám token/class hiện có.

- [ ] **Step 5: Chạy typecheck và E2E ADMIN**

Run: `npm run typecheck`

Expected: exit 0.

Run: `npm run test:e2e -- sale-events-admin.spec.ts`

Expected: PASS trên các viewport/assertions đã nêu.

- [ ] **Step 6: Commit event-admin-ui**

```bash
git add app/admin/events/page.tsx components/SaleEventManager.tsx components/AdminShell.tsx app/globals.css project-support/e2e/sale-events-admin.spec.ts
git commit -m "feat: add sale event admin interface"
```

### Task 6: Storefront Event, URL filters, timer và checkout refresh

**Files:**
- Modify: `app/page.tsx`
- Modify: `app/cart/page.tsx`
- Modify: `components/SiteHeader.tsx`
- Modify: `components/use-cart.ts`
- Modify: `components/CheckoutForm.tsx`
- Modify: `lib/catalog.ts`
- Modify: `lib/cart-recovery.ts`
- Modify: `app/globals.css`
- Modify: `project-support/tests/store.test.mjs`
- Modify: `project-support/tests/cart-recovery.test.mjs`
- Create: `project-support/e2e/sale-events-storefront.spec.ts`

**Interfaces:**
- Consumes: `CatalogPayload`, `Product.saleEvent`, `expectedUnitPrice`, 409 `PRICE_CHANGED`.
- Produces: URL-backed filters `sale,eventId,gender,category,query,sort`; banner/timer/focus refresh; stale catalog lock; price-change retry flow với idempotency key mới.

- [ ] **Step 1: Đọc search params guide và viết filter-state tests đang đỏ**

Run: `Get-Content node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md`

Expected: xác nhận `useSearchParams` read-only và navigation update dùng router/history phù hợp Next 16.

Thêm pure helpers trong `lib/catalog.ts` và tests: parse/serialize đủ sáu filter; “Giảm giá” xóa eventId/gender/category/query; Khám phá/Nam/Nữ xóa sale/event; eventId sai cho rỗng; Back/Forward/direct URL khôi phục cùng state.

Run: `npm test -- --test-name-pattern="sale filters|catalog freshness|price change recovery"`

Expected: FAIL vì helpers/flow chưa có.

- [ ] **Step 2: Mở rộng catalog hook với freshness state**

`use-cart.ts` lưu `events/serverTime/nextChangeAt`, tính deadline bằng `nextChangeAt - serverTime`, refresh đúng mốc và `focus`; nếu deadline qua mà fetch lỗi thì trả `pricingFresh: false`, bỏ khả năng submit giá cũ nhưng giữ giỏ và hiển thị retry.

- [ ] **Step 3: Cài header, banner và URL-backed storefront**

Thêm link “Giảm giá” desktop/mobile luôn hiện; `app/page.tsx` phản chiếu search params thay vì state filter riêng, render banner tĩnh theo order API, `object-fit: contain`, alt/title/description/nút riêng, sale/event filtering và lối “Xem mọi ưu đãi”.

- [ ] **Step 4: Hiển thị giá nhất quán trên card/cart và gửi expected price**

Card và cart render sale price + original khi có; `CheckoutForm` nhận product prices hiện tại và map mỗi line thành `expectedUnitPrice`; disable submit khi `pricingFresh=false`.

- [ ] **Step 5: Cài luồng `PRICE_CHANGED` xác định**

Khi 409 `PRICE_CHANGED`, giữ cart/recipient, xóa pending request cũ, gọi catalog refresh; nếu thành công hiển thị giá mới và lần xác nhận sau tạo UUID mới; nếu thất bại khóa checkout đến khi retry thành công. Network/5xx khác vẫn giữ nguyên payload/key để replay.

- [ ] **Step 6: Viết và chạy E2E storefront đang đỏ rồi xanh**

Test banner/menu từ trang chủ, tài khoản và giỏ trên desktop-mobile; direct URL/Back/Forward; sale/eventId invalid/expired; hàng giảm hết tồn vẫn được xem nhưng không thêm giỏ; giá card-cart-checkout/sort giống nhau; timer/focus refresh; `PRICE_CHANGED` giữ form và buộc xác nhận lại; refresh lỗi khóa submit; keyboard/alt và viewport 320/768/1024/1440.

Run: `npm test -- --test-name-pattern="sale filters|catalog freshness|price change recovery"`

Expected: PASS.

Run: `npm run test:e2e -- sale-events-storefront.spec.ts`

Expected: PASS.

- [ ] **Step 7: Chạy regressions và commit event-storefront**

Run: `npm run typecheck; npm test; npm run test:e2e -- forme.spec.ts cart-recovery.spec.ts sale-events-storefront.spec.ts`

Expected: tất cả PASS.

```bash
git add app/page.tsx app/cart/page.tsx components/SiteHeader.tsx components/use-cart.ts components/CheckoutForm.tsx lib/catalog.ts lib/cart-recovery.ts app/globals.css project-support/tests/store.test.mjs project-support/tests/cart-recovery.test.mjs project-support/e2e/sale-events-storefront.spec.ts
git commit -m "feat: add sale events to storefront"
```

### Task 7: Verification, traceability và whole-branch review

**Files:**
- Modify: `project-support/docs/REQUIREMENTS-TRACEABILITY.md`
- Create: `project-support/docs/verification/2026-11-02/RUN-20261102-SALE-EVENTS/run-summary.md`
- Create: `project-support/docs/verification/2026-11-02/RUN-20261102-SALE-EVENTS/source-manifest.md`
- Modify: only files identified by final review findings.

**Interfaces:**
- Consumes: toàn bộ module/tasks 1–6 và AC-26–38, AC-52, TC-226–238, TC-252 trong SRS 1.6.
- Produces: bằng chứng cổng hoàn tất, mapping requirement→test→result và branch đã được review.

- [ ] **Step 1: Reset test DB và chạy cổng hoàn tất nguyên vẹn**

Run: `npm run db:test:reset`

Expected: migration 001→003 hoàn tất trên database `_test`.

Run: `npm test`

Expected: toàn bộ Node/MySQL tests PASS.

Run: `npm run typecheck`

Expected: exit 0.

Run: `npm run build`

Expected: Next.js production build thành công, gồm routes Event mới.

Run: `npm run test:e2e`

Expected: toàn bộ Playwright tests PASS.

- [ ] **Step 2: Kiểm tra thủ công các invariants khó thấy trong happy path**

Xác nhận DB không có Event overlap enabled; order lịch sử/PDF trước Event không đổi; JSON không chứa BLOB/SQL/stack; API ghi cross-origin không chạm DB; không có dependency mới; `git diff --check` sạch.

- [ ] **Step 3: Cập nhật traceability và tạo run evidence mới**

Map FR-EVT-01–15, BR-09–13, AC-26–38, AC-52 và TC-226–238/252 tới test names và kết quả thực tế; `source-manifest.md` ghi commit SHA và file implementation, không chỉnh run 2026-10-30.

- [ ] **Step 4: Yêu cầu whole-branch code review và sửa findings được xác minh**

Dùng `superpowers:requesting-code-review`; reviewer đối chiếu design + plan, tập trung concurrency, auth/origin, idempotency, stale pricing và regression. Với mỗi finding hợp lệ, thêm test đỏ trước fix rồi chạy lại cổng liên quan.

- [ ] **Step 5: Chạy lại cổng sau review và commit verification**

Run: `npm run db:test:reset; npm test; npm run typecheck; npm run build; npm run test:e2e; git diff --check`

Expected: tất cả PASS/exit 0, không whitespace errors.

```bash
git add project-support/docs/REQUIREMENTS-TRACEABILITY.md project-support/docs/verification/2026-11-02/RUN-20261102-SALE-EVENTS
git commit -m "test: verify sale events module"
```
