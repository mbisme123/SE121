# VNPay Sandbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bổ sung VNPay Sandbox song song với COD, giữ tồn trước redirect, xác nhận bằng IPN, đối chiếu QueryDR trước hoàn tồn và hiển thị trạng thái nhất quán trong checkout, lịch sử và báo cáo.

**Architecture:** Tách payment khỏi order lifecycle bằng trạng thái trên `orders` và bảng `payment_attempts`. Checkout tạo order + snapshot + giữ tồn + payment URL trong một transaction; IPN là writer thanh toán duy nhất, Return chỉ đọc; worker QueryDR xử lý attempt quá hạn và dùng primitive hoàn tồn chung với cancellation.

**Tech Stack:** Next.js 16.4.6 App Router, React 19, TypeScript 5, Node.js 24 `crypto`/`fetch`, MySQL 8 qua `mysql2/promise`, Node test runner, Playwright Chromium, VNPay PAY/QueryDR 2.1.0 Sandbox.

**Spec:** `docs/superpowers/specs/2026-11-22-vnpay-sandbox-design.md`

## Global Constraints

- Trước khi sửa App Router/Route Handler, đọc đầy đủ `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md`, `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/page.md` và `node_modules/next/dist/docs/01-app/02-guides/environment-variables.md`; không dùng API Next từ trí nhớ.
- Giữ Next.js đúng `16.4.6`; không thêm package nếu Node `crypto`, `URLSearchParams` và `fetch` đáp ứng.
- VNPay dùng PAY/QueryDR `2.1.0`, HMAC-SHA512, GMT+7; số tiền lưu VNĐ nguyên và chỉ nhân `100` ở protocol boundary.
- `VNPAY_HASH_SECRET` và `PAYMENT_CRON_SECRET` chỉ ở server, không log, không trả API, không mang tiền tố `NEXT_PUBLIC_`.
- COD phải tương thích ngược ở API, schema, lịch sử, báo cáo và toàn bộ 142 Node/MySQL + 33 Chromium tests hiện có.
- Return URL không được ghi payment; client không có endpoint tự đánh dấu `PAID`.
- Không hoàn tồn VNPay chỉ dựa vào hết 15 phút; QueryDR phải xác nhận trạng thái cuối không thành công. Kết quả mơ hồ thành `REVIEW_REQUIRED` và giữ tồn.
- Mọi write payment/order/lifecycle/stock liên quan một order phải cùng transaction; retry và callback lặp không được trừ/hoàn tồn hai lần.
- Migration mới là `004`; không sửa migration 001–003. Down migration chỉ được chạy trên database `_test` với guard hiện hành.

## Review Focus

- IPN thành công đến đồng thời hoặc sau QueryDR/expiry: Task 5 thêm race tests và yêu cầu `PAID` thắng trước khi hoàn tồn.
- Callback hợp lệ bị lặp hoặc dùng cùng `vnp_TransactionNo` cho hai đơn: Task 4 kiểm idempotency + unique provider transaction.
- POST checkout commit thành công nhưng response mất: Task 3 kiểm replay trả đúng byte-for-byte `payment_url`, không trừ tồn lại.
- Event/giá/tồn đổi giữa cart và checkout: Task 3 giữ transaction/lock/`expectedUnitPrice` và chạy regression PRICE_CHANGED/OUT_OF_STOCK.
- QueryDR timeout, checksum sai, status `01/04/07` hoặc stock restore lỗi: Task 5 chuyển `REVIEW_REQUIRED`, giữ tồn và không chặn các order khác trong batch.

---

## File Structure

### Tạo mới

- `database/migrations/004_vnpay_payments.up.sql`: migrate payment khỏi lifecycle, tạo `payment_attempts`, constraint/index/lease đối soát.
- `database/migrations/004_vnpay_payments.down.sql`: test-only guarded rollback khi không còn order VNPay.
- `lib/payment.ts`: payment domain types, transition/invariant và service contracts.
- `lib/vnpay.ts`: protocol PAY/IPN/Return/QueryDR thuần, cấu hình, canonical encoding, HMAC.
- `lib/payment-repository.ts`: status read, IPN apply, claim/apply reconciliation trên MySQL.
- `lib/payment-api.ts`: IPN, status và internal reconcile HTTP adapters.
- `lib/order-stock.ts`: hoàn tồn order dùng chung, chạy trên `PoolConnection` có transaction bên ngoài.
- `app/api/payments/vnpay/ipn/route.ts`: GET IPN public.
- `app/api/payments/vnpay/status/route.ts`: GET status theo CUSTOMER.
- `app/api/payments/vnpay/availability/route.ts`: GET cờ cấu hình an toàn, không lộ secret.
- `app/api/internal/payments/reconcile/route.ts`: POST bearer-secret worker.
- `app/payment/vnpay/return/page.tsx`: server page kiểm Return signature.
- `components/VnpayReturnStatus.tsx`: polling, trạng thái và “Thêm lại vào giỏ”.
- `scripts/reconcile-vnpay-payments.mjs`: CLI sandbox/local gọi cùng service.
- `project-support/tests/vnpay.test.mjs`: protocol/config/crypto vectors.
- `project-support/tests/vnpay-payments.test.mjs`: MySQL integration, IPN, QueryDR, expiry/races.
- `project-support/e2e/vnpay-payment.spec.ts`: checkout/redirect/callback/return/history/report acceptance.
- `project-support/docs/vnpay-sandbox.md`: cấu hình, tunnel, tài khoản test và runbook sandbox.

### Sửa

- `.env.example`, `package.json`: biến/lệnh sandbox và reconcile.
- `lib/orders.ts`, `lib/backend-contracts.ts`, `lib/order-api.ts`, `lib/order-repository.ts`, `lib/order-backend.ts`: mở payment method và trả redirect.
- `lib/order-lifecycle.ts`, `lib/order-lifecycle-repository.ts`: COD paid trên `orders`, guard VNPay và dùng stock primitive.
- `lib/order-history.ts`, `lib/order-history-repository.ts`: đọc payment trực tiếp từ order, thêm method/status/expiry.
- `lib/sales-report-repository.ts`: COD không hủy + VNPay paid không hủy.
- `lib/cart-recovery.ts`, `components/CheckoutForm.tsx`, `app/cart/page.tsx`, CSS liên quan: chọn VNPay, redirect/recovery, add-back.
- Các test hiện có: `orders.test.mjs`, `order-lifecycle.test.mjs`, `order-history.test.mjs`, `sales-reports.test.mjs`, `backend-services.test.mjs`, `cart-recovery.test.mjs`, `mysql-database.test.mjs`.
- `README.md`, `project-support/docs/SRS.md`, `project-support/docs/TEST-CASES.md`, `project-support/docs/REQUIREMENTS-TRACEABILITY.md`: đặc tả/truy vết/bằng chứng.

---

### Task 1: VNPay protocol, configuration and cryptographic contract

**Files:**
- Create: `lib/vnpay.ts`
- Create: `project-support/tests/vnpay.test.mjs`
- Modify: `.env.example`

**Interfaces:**
- Produces: `VnpayConfig`, `loadVnpayConfig(env)`, `formatVnpayDate(epochMs)`, `buildVnpayPaymentUrl(config, input)`, `verifyVnpayCallback(config, searchParams)`, `buildVnpayQueryRequest(config, input)`, `verifyVnpayQueryResponse(config, body)`.
- Consumes: Node `createHmac`, `timingSafeEqual`, `URL`, `URLSearchParams`; không phụ thuộc database/Next.

- [ ] **Step 1: Viết các failing protocol tests**

  Trong `project-support/tests/vnpay.test.mjs`, pin các assertions:
  - `formatVnpayDate(Date.parse('2026-11-22T05:34:56Z')) === '20261122123456'` (GMT+7).
  - PAY URL có `vnp_Version=2.1.0`, `vnp_Command=pay`, VND, locale `vn`, `vnp_Amount=61000000`, `vnp_ExpireDate` sau create đúng 15 phút và HMAC SHA-512 128 hex.
  - Canonical parameters sort theo key; khoảng trắng/Unicode được encode theo vector cố định đã ghi trong test.
  - Callback đúng chữ ký parse thành normalized result; hash sai/độ dài sai/duplicate key/merchant sai/amount không nguyên bị từ chối.
  - QueryDR request checksum đúng chuỗi pipe chính thức; response phải verify checksum và phân biệt `00`, `91`, transaction `00/01/02/04/07`.
  - `loadVnpayConfig` trả `null` nếu thiếu toàn bộ cấu hình, nhưng ném lỗi cấu hình nếu chỉ thiếu một phần hoặc URL không phải HTTPS sandbox.
  - Amount dưới 5.000 VNĐ, không nguyên, âm hoặc `amount * 100` vượt safe integer bị từ chối trước khi ký.
  - Chỉ đọc `X-Forwarded-For` khi `TRUST_PROXY=1`; QueryDR bắt buộc `VNPAY_SERVER_IP` là IPv4/IPv6 hợp lệ.

- [ ] **Step 2: Chạy test để xác nhận RED**

  Run: `node --env-file-if-exists=.env.local --experimental-strip-types --test project-support/tests/vnpay.test.mjs`

  Expected: FAIL vì `lib/vnpay.ts` chưa tồn tại.

- [ ] **Step 3: Cài pure protocol interfaces**

  `VnpayConfig` phải có `{ tmnCode, hashSecret, paymentUrl, returnUrl, queryUrl, serverIp, trustProxy }`. PAY input có `{ txnRef, amount, orderInfo, clientIp, createdAt, expiresAt }`. Query input có `{ requestId, txnRef, transactionDate, createdAt, serverIp }`. Không export secret qua bất kỳ DTO client nào.

- [ ] **Step 4: Bổ sung `.env.example` bằng placeholder không dùng được**

  Thêm tên biến, URL sandbox chính thức và comment; không thêm credential thật.

- [ ] **Step 5: Chạy protocol tests**

  Run: command Step 2.

  Expected: tất cả PASS.

- [ ] **Step 6: Commit**

  ```powershell
  git add .env.example lib/vnpay.ts project-support/tests/vnpay.test.mjs
  git commit -m "feat: add VNPay sandbox protocol"
  ```

### Task 2: Payment schema, migration and domain types

**Files:**
- Create: `database/migrations/004_vnpay_payments.up.sql`
- Create: `database/migrations/004_vnpay_payments.down.sql`
- Create: `lib/payment.ts`
- Modify: `lib/orders.ts`
- Modify: `lib/order-history.ts`
- Modify: `project-support/tests/mysql-database.test.mjs`
- Modify: `project-support/tests/inventory-migrations.test.mjs`

**Interfaces:**
- Produces: `PaymentMethod = 'CASH' | 'VNPAY'`, `PaymentStatus = 'PENDING' | 'PAID' | 'EXPIRED' | 'REVIEW_REQUIRED'`, `PaymentAttemptStatus` cùng miền, `PaymentRedirect`, `OrderPlacement`, `PaymentStatusView`, transition predicates.
- Produces schema: `orders.paid_at`; `payment_attempts`; lifecycle `updated_source` và nullable `updated_by`; lifecycle không còn `paid_at`.
- Consumes: Task 1 protocol types only as type imports if needed; không gọi gateway.

- [ ] **Step 1: Viết migration/domain failing tests**

  Assert trong `mysql-database.test.mjs`/`inventory-migrations.test.mjs`:
  - Migrate 001→004 hai lần không đổi dữ liệu.
  - COD paid cũ trong `order_lifecycle.paid_at` được copy sang `orders.payment_status='PAID'` + `orders.paid_at` chính xác.
  - `orders.payment_method` nhận CASH/VNPAY và từ chối giá trị khác; payment status nhận đúng bốn giá trị.
  - `payment_attempts` unique `order_id`, `txn_ref`, `(provider, transaction_no)` khi transaction number khác null; index `(status, expires_at, id)` và lease columns tồn tại.
  - SYSTEM lifecycle yêu cầu `updated_by IS NULL`; USER yêu cầu user ID.
  - Down migration từ chối ngoài `_test`, từ chối khi còn order VNPay, và round-trip schema COD khi an toàn.
  - `parseOrderInput` nhận đúng CASH/VNPAY và receipt/placement types không hard-code CASH.

- [ ] **Step 2: Chạy targeted migration/domain tests để xác nhận RED**

  Run: `node --env-file-if-exists=.env.local --experimental-strip-types --test project-support/tests/mysql-database.test.mjs project-support/tests/inventory-migrations.test.mjs`

  Expected: FAIL vì migration/type chưa có.

- [ ] **Step 3: Viết migration 004 up/down**

  `payment_attempts` thêm `payment_url TEXT NOT NULL`, normalized callback fields, `reconcile_lease_until`, `reconcile_attempts`; `provider` bị check `VNPAY`. Migration copy paid COD trước khi drop lifecycle `paid_at`, và dùng tên constraint ổn định để test/repeat.

- [ ] **Step 4: Cài payment/order/history domain types**

  `OrderReceipt` dùng `PaymentMethod/PaymentStatus`; `OrderPlacement = { order, replayed, payment?: PaymentRedirect }`; `PaymentRedirect = { provider:'VNPAY', txnRef, paymentUrl, expiresAt }`.

- [ ] **Step 5: Chạy targeted tests**

  Run: command Step 2.

  Expected: PASS.

- [ ] **Step 6: Commit**

  ```powershell
  git add database/migrations/004_vnpay_payments.*.sql lib/payment.ts lib/orders.ts lib/order-history.ts project-support/tests/mysql-database.test.mjs project-support/tests/inventory-migrations.test.mjs
  git commit -m "feat: add online payment schema"
  ```

### Task 3: Atomic VNPay checkout and exact idempotent replay

**Files:**
- Modify: `lib/backend-contracts.ts`
- Modify: `lib/orders.ts`
- Modify: `lib/order-api.ts`
- Modify: `lib/order-repository.ts`
- Modify: `lib/order-backend.ts`
- Modify: `project-support/tests/orders.test.mjs`
- Modify: `project-support/tests/backend-services.test.mjs`

**Interfaces:**
- Consumes: `VnpayConfig`, `buildVnpayPaymentUrl` from Task 1; `OrderPlacement`, `PaymentMethod` from Task 2.
- Produces: `OrderPlacementContext = { now:number; clientIp:string; vnpay:VnpayConfig | null }`; `OrderRepository.place(customerId, input, context): Promise<OrderPlacement>`.
- API: `POST /api/orders` remains COD-compatible; VNPay response adds `data.payment`.

- [ ] **Step 1: Viết failing checkout tests**

  Add tests:
  - VNPAY thiếu config trả `503 PAYMENT_UNAVAILABLE` trước write.
  - VNPay checkout tạo order/items/lifecycle/attempt, trừ đúng size/color/product một lần, lưu total và URL đã ký trong cùng transaction.
  - `vnp_Amount` lấy server total ×100, không lấy client total; Event/expected price/stock rules giống COD.
  - Mất response rồi replay cùng idempotency trả đúng cùng order, txnRef và byte-for-byte payment URL; khác payload vẫn `IDEMPOTENCY_CONFLICT`.
  - Replay một attempt đã `EXPIRED/REVIEW_REQUIRED` trả đúng trạng thái hiện có, không tạo attempt hoặc giữ tồn mới âm thầm.
  - Lỗi insert attempt/payment URL rollback order/items/stock.
  - `txn_ref` chỉ gồm ngày GMT+7 + random hex, unique; amount ×100 vẫn safe integer.
  - Trusted client IP normalization không nhận tùy ý chuỗi nhiều IP; fallback hợp lệ cho local test.

- [ ] **Step 2: Chạy order tests để xác nhận RED**

  Run: `node --env-file-if-exists=.env.local --experimental-strip-types --test project-support/tests/orders.test.mjs project-support/tests/backend-services.test.mjs`

  Expected: FAIL ở VNPAY cases.

- [ ] **Step 3: Mở parser/service/repository cho VNPay**

  API load config server-side, chuẩn hóa IP và truyền context. Repository giữ lock order hiện có, tạo lifecycle PENDING cho order mới và lưu signed URL trước commit. COD response/status giữ nguyên.

- [ ] **Step 4: Cập nhật error mapping**

  Thêm `PAYMENT_UNAVAILABLE`, giữ generic 500/no-store cho storage/crypto failure và không để secret/config lọt response.

- [ ] **Step 5: Chạy order regression**

  Run: command Step 2.

  Expected: PASS gồm COD hiện có và VNPay mới.

- [ ] **Step 6: Commit**

  ```powershell
  git add lib/backend-contracts.ts lib/orders.ts lib/order-api.ts lib/order-repository.ts lib/order-backend.ts project-support/tests/orders.test.mjs project-support/tests/backend-services.test.mjs
  git commit -m "feat: create VNPay checkout attempts"
  ```

### Task 4: IPN, owned status and payment state writer

**Files:**
- Create: `lib/payment-repository.ts`
- Create: `lib/payment-api.ts`
- Create: `app/api/payments/vnpay/ipn/route.ts`
- Create: `app/api/payments/vnpay/status/route.ts`
- Create: `project-support/tests/vnpay-payments.test.mjs`
- Modify: `lib/backend-contracts.ts`
- Modify: `lib/order-backend.ts`

**Interfaces:**
- Produces `PaymentRepository.applyIpn(input, now)`, `.ownedStatus(customerId, txnRef)`, `.claimDue(now, limit, leaseUntil)`, `.applyReconciliation(...)`.
- Produces `vnpayIpnGET(request)`, `paymentStatusGET(request)` và `vnpayAvailabilityGET()`.
- Consumes Task 1 verified callback; Task 2 schema/types.

- [ ] **Step 1: Viết failing IPN/status tests**

  Assert:
  - Signature/merchant/format sai → JSON VNPay `RspCode=97`, không write.
  - TxnRef không tồn tại → `01`; amount mismatch → `04`; storage failure → `99`; no secret leaks.
  - `00/00` hợp lệ cập nhật attempt + order `PAID/paid_at` atomic, normalized callback only.
  - Callback lặp không đổi paidAt; callback khác transaction number sau final không đảo trạng thái.
  - Cùng `(provider, transaction_no)` không thể pay hai order.
  - Status API yêu cầu CUSTOMER, chỉ đọc attempt thuộc customer, không phân biệt foreign/missing ngoài 404; response private no-store và không có payment URL/secret/raw callback.
  - Availability API public/no-store chỉ trả `{ available:boolean }`; config thiếu/sai không lộ tên biến hay secret.

- [ ] **Step 2: Chạy test để xác nhận RED**

  Run: `node --env-file-if-exists=.env.local --experimental-strip-types --test project-support/tests/vnpay-payments.test.mjs`

  Expected: FAIL vì routes/repository chưa có.

- [ ] **Step 3: Cài repository transactions và HTTP mapping**

  Lock attempt rồi order theo một thứ tự cố định. Exact IPN result mapping: success `00`; not found `01`; final/duplicate `02`; amount/merchant mismatch `04`; checksum `97`; unexpected `99`. Route luôn Node runtime và không dùng session/Origin cho IPN.

- [ ] **Step 4: Cài owned status**

  DTO `{ txnRef, orderId, paymentMethod, paymentStatus, orderStatus, expiresAt, paidAt }`; không trả dữ liệu order khác.

- [ ] **Step 5: Chạy tests**

  Run: command Step 2.

  Expected: PASS.

- [ ] **Step 6: Commit**

  ```powershell
  git add lib/payment-repository.ts lib/payment-api.ts lib/backend-contracts.ts lib/order-backend.ts app/api/payments/vnpay project-support/tests/vnpay-payments.test.mjs
  git commit -m "feat: process VNPay payment notifications"
  ```

### Task 5: QueryDR reconciliation, expiry and shared stock restoration

**Files:**
- Create: `lib/order-stock.ts`
- Create: `app/api/internal/payments/reconcile/route.ts`
- Create: `scripts/reconcile-vnpay-payments.mjs`
- Modify: `lib/vnpay.ts`
- Modify: `lib/payment.ts`
- Modify: `lib/payment-repository.ts`
- Modify: `lib/payment-api.ts`
- Modify: `lib/order-lifecycle-repository.ts`
- Modify: `package.json`
- Modify: `project-support/tests/vnpay.test.mjs`
- Modify: `project-support/tests/vnpay-payments.test.mjs`
- Modify: `project-support/tests/order-lifecycle.test.mjs`

**Interfaces:**
- Produces `restoreOrderStock(db: PoolConnection, orderId: string): Promise<{ skipped:number; note:string|null }>`.
- Produces `VnpayGateway.query(attempt): Promise<VnpayQueryResult>` and `reconcileDuePayments({ now, limit, leaseMs, gateway }): Promise<ReconcileSummary>`.
- HTTP/CLI both call same service; route auth header `Authorization: Bearer <PAYMENT_CRON_SECRET>`.

- [ ] **Step 1: Viết failing stock primitive + QueryDR tests**

  Cover Review Focus:
  - Primitive hoàn đúng size/color/product/version, idempotency do caller lock/state, missing variant note, cap overflow rollback.
  - Claim tối đa 100 due attempts bằng short transaction + lease; hai workers không claim cùng attempt.
  - QueryDR `00 + transactionStatus=00` khi chưa có IPN chuyển `REVIEW_REQUIRED`, giữ tồn; chỉ IPN hợp lệ được ghi `PAID`.
  - Verified final failure `00/02` của giao dịch khớp dữ liệu sau expiry áp `EXPIRED+CANCELLED`, hoàn tồn đúng một lần. `91` chỉ cho biết không tìm thấy, chưa chứng minh giao dịch không thể hoàn tất: chuyển `REVIEW_REQUIRED`, giữ tồn.
  - `01/04/07`, checksum sai, timeout, HTTP/JSON lỗi hoặc restore lỗi → `REVIEW_REQUIRED`, giữ tồn.
  - IPN thắng trước apply QueryDR: re-read `PAID`, bỏ expire. QueryDR expire thắng nhưng IPN success mâu thuẫn: không bán lại âm thầm, giữ `REVIEW_REQUIRED` evidence.
  - Một order lỗi không rollback 99 order khác; batch summary tách paid/expired/review/errors.
  - Route/CLI thiếu hoặc sai secret không gọi DB/gateway; comparison constant-time.

- [ ] **Step 2: Chạy targeted tests để xác nhận RED**

  Run: `node --env-file-if-exists=.env.local --experimental-strip-types --test project-support/tests/vnpay.test.mjs project-support/tests/vnpay-payments.test.mjs project-support/tests/order-lifecycle.test.mjs`

  Expected: FAIL.

- [ ] **Step 3: Extract `restoreOrderStock` và giữ COD behavior**

  Di chuyển đúng logic lock/order/cap/missing-variant từ lifecycle repository; lifecycle caller vẫn bọc transaction và assertions cũ phải không đổi.

- [ ] **Step 4: Cài QueryDR gateway và reconcile service**

  Network call diễn ra ngoài DB transaction sau claim lease. Mỗi apply dùng transaction riêng, re-read state trước write; clear/finish lease trong mọi nhánh. QueryDR request ID mới cho mỗi network call và không retry cùng request ID trong 5 phút.

- [ ] **Step 5: Cài route, CLI và package script**

  Thêm `payments:vnpay:reconcile`; output chỉ count/status, không URL/secret/customer data.

- [ ] **Step 6: Chạy targeted tests**

  Run: command Step 2.

  Expected: PASS.

- [ ] **Step 7: Commit**

  ```powershell
  git add lib/order-stock.ts lib/vnpay.ts lib/payment.ts lib/payment-repository.ts lib/payment-api.ts lib/order-lifecycle-repository.ts app/api/internal/payments/reconcile/route.ts scripts/reconcile-vnpay-payments.mjs package.json project-support/tests/vnpay.test.mjs project-support/tests/vnpay-payments.test.mjs project-support/tests/order-lifecycle.test.mjs
  git commit -m "feat: reconcile expired VNPay payments"
  ```

### Task 6: Lifecycle guards, history and reports

**Files:**
- Modify: `lib/order-lifecycle.ts`
- Modify: `lib/order-lifecycle-repository.ts`
- Modify: `lib/order-history.ts`
- Modify: `lib/order-history-repository.ts`
- Modify: `lib/sales-report-repository.ts`
- Modify: `components/OrderHistory.tsx`
- Modify: `project-support/tests/order-lifecycle.test.mjs`
- Modify: `project-support/tests/order-history.test.mjs`
- Modify: `project-support/tests/sales-reports.test.mjs`
- Modify: `project-support/e2e/admin-workflows.spec.ts`

**Interfaces:**
- Consumes: Task 2 payment fields and Task 5 stock primitive.
- Produces history DTO labels/expiry and report eligibility predicate embodied in SQL.

- [ ] **Step 1: Viết failing lifecycle/history/report tests**

  Assert:
  - COD paid writes `orders.payment_status/paid_at`, only after DELIVERED, retry giữ paidAt.
  - VNPay PENDING không confirm/ship/cancel/mark paid; VNPay PAID cho admin lifecycle nhưng không cho CUSTOMER/ADMIN cancel vì chưa có refund.
  - History reads order payment fields directly; labels COD/VNPay, pending/paid/expired/review; old migrated COD remains correct.
  - Reports include non-cancelled COD regardless PENDING, include VNPay only PAID, exclude VNPay PENDING/EXPIRED/REVIEW and all CANCELLED.
  - VNPay order created 23:59 and paid 00:01 groups by `orders.created_at` ngày trước.
  - Admin UI hides COD collection button for VNPay and explains blocked cancellation.

- [ ] **Step 2: Chạy targeted tests để xác nhận RED**

  Run: `node --env-file-if-exists=.env.local --experimental-strip-types --test project-support/tests/order-lifecycle.test.mjs project-support/tests/order-history.test.mjs project-support/tests/sales-reports.test.mjs`

  Expected: FAIL.

- [ ] **Step 3: Cập nhật repository/service/UI**

  History query dùng `o.payment_status/o.paid_at`. Report SQL dùng điều kiện `(o.payment_method='CASH' OR (o.payment_method='VNPAY' AND o.payment_status='PAID'))` cùng non-cancelled lifecycle.

- [ ] **Step 4: Chạy tests và admin UI targeted**

  Run Node: command Step 2.  
  Run UI sau reset/start app: `npx playwright test --config project-support/playwright.config.ts --project=chromium project-support/e2e/admin-workflows.spec.ts`

  Expected: PASS.

- [ ] **Step 5: Commit**

  ```powershell
  git add lib/order-lifecycle.ts lib/order-lifecycle-repository.ts lib/order-history.ts lib/order-history-repository.ts lib/sales-report-repository.ts components/OrderHistory.tsx project-support/tests project-support/e2e/admin-workflows.spec.ts
  git commit -m "feat: integrate prepaid orders with lifecycle reports"
  ```

### Task 7: Checkout choice, Return page, polling and add-back cart

**Files:**
- Create: `app/payment/vnpay/return/page.tsx`
- Create: `components/VnpayReturnStatus.tsx`
- Modify: `components/CheckoutForm.tsx`
- Modify: `app/cart/page.tsx`
- Modify: `lib/cart-recovery.ts`
- Modify: `app/globals.css` or the existing stylesheet owning checkout/history classes
- Modify: `project-support/tests/cart-recovery.test.mjs`
- Create: `project-support/e2e/vnpay-payment.spec.ts`

**Interfaces:**
- Consumes: `OrderPlacement`, `PaymentStatusView`, Task 1 Return verifier, status/availability API Task 4.
- Produces: `rebuildCartFromOrder(currentCart, orderItems, products)` returning `{ cart, added, skipped, changedPrice }`; Return UI states.

- [ ] **Step 1: Viết failing cart/UI contract tests**

  Node assertions:
  - Add-back merges with current cart, caps per-line 10 and live stock, skips removed product/color/size, never overwrites unrelated items, flags changed price.
  - Existing pending checkout recovery retains exact VNPAY method/idempotency after reload.

  Playwright assertions:
  - Checkout shows COD default and VNPay Sandbox choice/copy; button changes to “Thanh toán qua VNPay”.
  - VNPay option disabled với thông báo chung khi availability false; không render hoặc fetch secret/config chi tiết.
  - POST success clears cart only after order created and navigates to exact sandbox URL; lost response/reload retries same request.
  - Return signature cannot mark paid; pending polls owned status; signed IPN moves to success and history shows VNPay/paid.
  - Expired result shows “Thêm lại vào giỏ”; click reconciles live catalog and keeps any new cart item.
  - Foreign/invalid txnRef/signature shows generic state without order leak.

- [ ] **Step 2: Chạy tests để xác nhận RED**

  Run Node: `node --env-file-if-exists=.env.local --experimental-strip-types --test project-support/tests/cart-recovery.test.mjs`  
  Run UI: `npx playwright test --config project-support/playwright.config.ts --project=chromium project-support/e2e/vnpay-payment.spec.ts`

  Expected: FAIL vì UI/page chưa có.

- [ ] **Step 3: Cài checkout redirect behavior**

  `CheckoutForm` đọc radio value vào payload. COD gọi existing success; VNPay gọi callback placement riêng. `CartPage` clear cart/retry catalog rồi `window.location.assign(paymentUrl)`; nếu response chưa rõ giữ pending/session khóa như hiện tại.

- [ ] **Step 4: Cài Return server page + client status**

  Server page await `searchParams` theo Next 16 docs, verify signature nhưng không write. Client polls có deadline/backoff, fetch status private, render pending/paid/expired/review và add-back.

- [ ] **Step 5: Cài add-back pure helper và accessible styling**

  Radio group có `fieldset/legend`; status dùng `role=status/alert`; focus heading khi return state đổi; responsive không overflow.

- [ ] **Step 6: Chạy Node + targeted Playwright**

  Run: commands Step 2 sau `npm run db:test:reset` và `npm run test:app`.

  Expected: PASS.

- [ ] **Step 7: Commit**

  ```powershell
  git add app/payment/vnpay components/CheckoutForm.tsx components/VnpayReturnStatus.tsx app/cart/page.tsx lib/cart-recovery.ts app/globals.css project-support/tests/cart-recovery.test.mjs project-support/e2e/vnpay-payment.spec.ts
  git commit -m "feat: add VNPay sandbox checkout experience"
  ```

### Task 8: Sandbox runbook, SRS traceability and full acceptance

**Files:**
- Create: `project-support/docs/vnpay-sandbox.md`
- Modify: `README.md`
- Modify: `project-support/docs/SRS.md`
- Modify: `project-support/docs/TEST-CASES.md`
- Modify: `project-support/docs/REQUIREMENTS-TRACEABILITY.md`
- Modify: `project-support/docs/production-readiness.md`
- Create: `project-support/docs/verification/<date>/RUN-<date>-VNPAY-SANDBOX/run-summary.md`

**Interfaces:**
- Consumes: completed functionality Tasks 1–7.
- Produces: operator setup/tunnel/reconcile instructions, acceptance IDs and final evidence.

- [ ] **Step 1: Viết sandbox runbook**

  Document đăng ký TmnCode/secret, HTTPS tunnel, Return/IPN URLs, test card/account link từ VNPay, `payments:vnpay:reconcile`, cách nhận biết `REVIEW_REQUIRED`, secret rotation và tuyệt đối không commit `.env.local`.

- [ ] **Step 2: Cập nhật SRS/test cases/trace**

  Thêm FR/BR/AC/TC cho online checkout, IPN signature, replay, QueryDR, expiry, no-refund cancellation guard, report eligibility và add-back. Giữ trạng thái Pass chỉ sau exact run.

- [ ] **Step 3: Chạy full static/unit/integration verification**

  ```powershell
  npm audit --omit=dev
  npm run typecheck
  npm test
  npm run build
  ```

  Expected: audit 0; typecheck/build exit 0; tất cả tests PASS, không skipped/cancelled/todo ngoài skip đã được đặc tả.

- [ ] **Step 4: Chạy full Chromium acceptance từ fixture sạch**

  ```powershell
  npm run db:test:reset
  npm run test:app
  npx playwright test --config project-support/playwright.config.ts --project=chromium
  ```

  Expected: toàn bộ suite cũ + VNPay PASS với 1 worker. Dừng test app sau run.

- [ ] **Step 5: Thử tay VNPay Sandbox thật**

  Qua HTTPS tunnel và credential do người vận hành cung cấp: tạo đơn → sandbox payment → IPN → Return → history → report; sau đó tạo giao dịch bỏ dở, chạy reconcile sau expiry và xác nhận tồn phục hồi. Không lưu credential/card data vào evidence. Nếu chưa có credential/tunnel, ghi `Not run` rõ ràng, không đổi thành Pass dựa trên mock.

- [ ] **Step 6: Ghi run evidence với số thực**

  Ghi phiên bản, lệnh, pass/fail, giới hạn sandbox thật và production. Không điền trước số test; lấy từ output cuối.

- [ ] **Step 7: Self-review và commit**

  Kiểm `git diff --check`, secret scan cho `VNPAY_HASH_SECRET` value, tài liệu không mâu thuẫn COD/VNPay, rồi:

  ```powershell
  git add README.md project-support/docs/vnpay-sandbox.md project-support/docs/SRS.md project-support/docs/TEST-CASES.md project-support/docs/REQUIREMENTS-TRACEABILITY.md project-support/docs/production-readiness.md project-support/docs/verification/<date>/RUN-<date>-VNPAY-SANDBOX/run-summary.md
  git commit -m "docs: document VNPay sandbox acceptance"
  ```

---

## Final Review Gate

- Đối chiếu từng mục 12–13 của spec với test/commit tương ứng.
- Review riêng lock order: checkout, cancel, IPN và reconcile phải có thứ tự lock nhất quán để không deadlock.
- Review secret/PII: không raw callback, payment URL, secret, customer address trong log/evidence.
- Review failure recovery: mọi nhánh `REVIEW_REQUIRED` giữ tồn; không có nhánh client hoặc Return tự ghi `PAID/EXPIRED`.
- Chỉ tuyên bố sandbox thật đạt khi đã nhận IPN qua HTTPS công khai; mock E2E được ghi riêng.
