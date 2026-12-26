# Truy vết yêu cầu → testcase → kết quả FORME

Mốc bằng chứng 22/11/2026 · Nguồn chuẩn hiện hành: [SRS 1.7](SRS.md) · [Given/When/Then](TEST-CASES.md). Đây là bản theo dõi, không phải giấy phê duyệt nghiệp vụ.

## Quy ước

- Implementation: Observed/Partial/Not implemented/Change requested. Chỉ đối chiếu code, không phải Pass.
- Verification TC: **Pass** chỉ khi exact tên test và assertions có kết quả thực chạy; **Fail** khi assertion thất bại; **Not run** khi ca đã thiết kế chưa chạy; **Not covered** khi yêu cầu chưa có test thực thi đáp ứng; **Blocked** khi đã thử chạy nhưng thiếu môi trường/phụ thuộc (không dùng Blocked chỉ vì chưa chạy).
- Verification FR/AC: **Partial** có một phần assertions Pass, còn thiếu điều kiện/UI/biên; **Verified (baseline)** chỉ các điều kiện ghi rõ đã được test baseline, không chứng minh mã sau thay đổi. **Not covered** có thể có TC nghiệm thu thiết kế ở trạng thái Not run nhưng chưa có test thực thi cho yêu cầu.
- ID TC gán cố định theo tên test. Nguồn/test line ở bảng baseline là mốc lần chạy; mã có thể thay đổi sau đó, hãy dùng source-manifest.json để nhận diện đúng phiên bản. Không đổi TC chỉ do runner đổi số thứ tự.

## Kết quả hiện hành sau thay đổi

**RUN-20261122-HARDENING:** Next.js 16.4.3 → 16.4.6 theo policy `security`; `npm audit --omit=dev` 0 advisory; 142/142 Node/MySQL tests Pass; TypeScript exit 0; production build exit 0; Playwright Chromium 33/33 Pass. Các ca TC-243, TC-244, TC-247, TC-248, TC-250, TC-251 và TC-253 đã được nghiệm thu trên UI. [Bằng chứng](verification/2026-11-22/RUN-20261122-HARDENING/run-summary.md).

**RUN-20261102-SALE-EVENTS (module Event giảm giá):** migration 001→003, Node/MySQL, TypeScript, production build và Playwright được chạy lại trên database `forme_test`. Mapping chi tiết FR-EVT/BR/AC/TC cùng giới hạn browser nằm trong [run summary](verification/2026-11-02/RUN-20261102-SALE-EVENTS/run-summary.md) và [source manifest](verification/2026-11-02/RUN-20261102-SALE-EVENTS/source-manifest.md).

**RUN-20261030-MYSQL (cutover MySQL 8, lịch sử):** reset fixture `forme_test` đạt; 106/106 Node tests Pass tuần tự; migration 4/4 Pass; TypeScript exit 0; production build exit 0; 22/22 Playwright Chromium Pass với một worker. MySQL 8.0.46, Node 24.15.0. Cảnh báo dependency ở lần chạy này đã được xử lý bởi RUN-20261122-HARDENING. [Bằng chứng](verification/2026-10-30/RUN-20261030-MYSQL/run-summary.md).

**RUN-20261028-03 (MVC/SOLID, SRS 1.5):** 83/83 Node tests Pass, TypeScript exit 0, build exit 0. [Summary](verification/2026-10-28/RUN-20261028-03/run-summary.json), [test log](verification/2026-10-28/RUN-20261028-03/node-tests.tap), [build](verification/2026-10-28/RUN-20261028-03/build-final.log), [fingerprint](verification/2026-10-28/RUN-20261028-03/source-manifest.json). Chạy lại TC-001–081, bổ sung TC-082–083 về dependency lifecycle (NFR-MAINT-01). Không nâng trạng thái nghiệm thu FR/AC: browser/E2E và visual PDF chưa chạy. Hai lần build đầu lỗi quyền mkdir trong `.next`; lần có quyền đầy đủ sinh trang thành công nhưng dừng bởi cảnh báo SecurityFatalError của Next.js; lần chạy lại cuối exit 0. Cảnh báo dependency vẫn cần xử lý riêng, build Pass không xác nhận an toàn bảo mật. Các bảng RUN02 bên dưới giữ nguyên bằng chứng lịch sử theo từng TC.

**RUN-20261028-02:** 81/81 Node test Pass; 0 Fail/Skipped/Cancelled/Todo; TypeScript exit 0. [Summary](verification/2026-10-28/RUN-20261028-02/run-summary.json), [TAP](verification/2026-10-28/RUN-20261028-02/node-tests.tap), [kết quả từng TC](verification/2026-10-28/RUN-20261028-02/test-results.json), [fingerprint](verification/2026-10-28/RUN-20261028-02/source-manifest.json). Chạy từ root với các tệp project-support/tests/*.test.mjs; database bộ nhớ/fixture riêng.

Các ma trận RUN01 nằm trong phụ lục lịch sử. Ma trận yêu cầu thay đổi và bảng 81 ca RUN02 ở phần chính là bằng chứng hiện hành. UI/Playwright, build và bố cục PDF chưa chạy trong RUN02; mọi TC nghiệm thu cần các bằng chứng đó tiếp tục Not run/Partial.

## Ma trận hiện hành — yêu cầu thay đổi sau baseline

Mỗi TC tự động dưới đây đã Pass trong RUN02 theo đúng assertions của nó. TC-252 đã Pass trong RUN-20261102-SALE-EVENTS; TC-243, TC-244, TC-247, TC-248, TC-250, TC-251 và TC-253 đã Pass trong RUN-20261122-HARDENING. TC-245, TC-246 và TC-249 vẫn Not run. Với FR/AC khác, dùng các dòng truy vết nguồn trong phụ lục RUN01 và bằng chứng TC-001–062 chạy lại trong RUN02; không kế thừa nhãn “Verified (baseline)” như kết quả nghiệm thu hiện hành.

## Module Event - requirement → test → result

| TC / yêu cầu | Exact executable evidence | Kết quả RUN-20261102-SALE-EVENTS |
| --- | --- | --- |
| TC-226 · FR-EVT-01,13 · AC-26 | `sale event admin API authorizes before parsing and enforces same-origin writes`; `sale event admin API creates, lists, replaces, previews and deletes events`; `CUSTOMER không thể mở màn hình Event`; `ADMIN tạo, xem giá, sửa trạng thái và xóa Event` | Pass |
| TC-227 · FR-EVT-02–03 · AC-27 | `sale event domain normalizes create input and requires complete replace input`; `sale event domain rejects invalid text, time, products and enabled empty events` | Pass |
| TC-228 · FR-EVT-13–14 · AC-28 | `sale event banner encoding reuses image validation with a configurable bounding box`; `sale event repository rejects missing products and rolls back failed child writes`; admin API multipart tests | Pass |
| TC-229 · FR-EVT-04,10 · BR-09 · AC-29 | `sale event pricing uses half-open clock boundaries and per-product discounts`; `public sale event banner is available only while the event has a published real discount` | Pass |
| TC-230 · FR-EVT-05 · BR-10 · AC-30 | `sale event repository allows adjacent schedules and rejects stable overlap IDs`; `sale event concurrency serializes competing enabled schedules for one product` | Pass (bản cũ) |
| TC-231 · FR-EVT-06–07 · BR-11 · AC-31 | pricing/domain/catalog tests; card/cart prices in `Event hiển thị banner, giá giảm và bộ lọc URL phục hồi bằng Back/Forward` | Pass |
| TC-232 · FR-EVT-10–11 · AC-32 | `Event hiển thị banner, giá giảm và bộ lọc URL phục hồi bằng Back/Forward`; URL state asserts product/empty UI and sale links on home/cart/account/mobile | Pass (Chromium) |
| TC-233 · FR-EVT-09 · AC-33 | `price changed rejects atomically while correct and legacy callers use server sale prices`; `PRICE_CHANGED giữ form, gửi expectedUnitPrice và dùng mã mới sau refresh` | Pass |
| TC-234 · FR-EVT-08–09 · BR-12 · AC-34 | `checkout replay wins before current event price and changed expected payload conflicts`; storefront retry asserts new displayed price, expected price and new idempotency key | Pass |
| TC-235 · FR-EVT-08 · AC-35 | sale shipping threshold, rollback, oversell and storage failure tests | Pass |
| TC-236 · FR-EVT-08,14 · AC-36 | `sale event checkout snapshot survives event deletion in history reports and PDF`; PDF renderer rows assert 150.000đ revenue, 90.000đ cost, 60.000đ profit | Pass |
| TC-237 · FR-EVT-03,10,14 · AC-37 | migration repeatability; cascade/empty Event; unpublished product/banner and no-Event compatibility tests | Pass |
| TC-238 · FR-EVT-12–13 · NFR-UX-04 · AC-38 | `timer và focus bỏ giá stale, khóa checkout rồi phục hồi sau retry`; responsive/admin keyboard/banner image tests | Pass (Chromium) |
| TC-252 · FR-EVT-15 · AC-52 | enabled empty cascade repository/catalog tests; admin form blocks enabled empty Event and permits management | Pass |

## Ma trận RUN02 và thay đổi sau baseline

| Yêu cầu hiện hành | TC tự động Pass RUN02 | TC nghiệm thu | Triển khai | Kiểm chứng yêu cầu còn thiếu |
| --- | --- | --- | --- | --- |
| FR-INV-09 / AC-43 | TC-070, TC-071, TC-073 | TC-243 Pass | Observed | Verified trên UI Chromium: thêm/sửa/xóa màu-size và ngưỡng tồn |
| FR-CAT-05 / AC-44 | TC-072, TC-074 | TC-244 Pass | Observed | Verified trên UI Chromium: tìm không dấu và hiển thị kết quả |
| FR-CART-04 / AC-45 | TC-063, TC-064, TC-068, TC-069 | TC-245 Not run | Observed | Partial; cần chuyển tài khoản trên browser |
| FR-ORD-07 / AC-46 | TC-065, TC-066, TC-067, TC-081 | TC-246 Not run | Observed | Partial; cần reload/mất mạng trên browser |
| FR-ORD-08 / AC-47 | TC-075, TC-076 | TC-247 Pass | Observed | Verified trên UI Chromium: PENDING → CONFIRMED → SHIPPING → DELIVERED |
| FR-ORD-09 / AC-48 | TC-077, TC-078 | TC-248 Pass | Observed | Verified trên UI Chromium: CUSTOMER hủy PENDING và không thu tiền |
| FR-ORD-09 / AC-49 | TC-079, TC-080 | TC-249 Not run | Observed | Partial; cần dữ liệu biến thể mất và rollback ở luồng nghiệm thu |
| FR-ORD-10 / AC-50 | TC-075, TC-076 | TC-250 Pass | Observed | Verified trên UI Chromium: xác nhận thu COD sau khi giao |
| FR-REP-10 / AC-51 | TC-077 | TC-251 Pass | Observed | Verified trên UI Chromium: số liệu fixture, biểu đồ, sản phẩm, cảnh báo và PDF |
| FR-EVT-15 / AC-52 | sale event repository/catalog/admin UI tests | TC-252 Pass | Observed | Verified trong RUN-20261102-SALE-EVENTS |
| FR-REP-05 / AC-53 | TC-045, TC-046, TC-048 | TC-253 Pass | Observed | Verified trên UI Chromium: doanh thu, phí giao, giá vốn/lợi nhuận và sản phẩm |
| NFR-REL-01,03; NFR-OPS-01 / AC-54 | TC-084–091; database backup tests | Backup safety + round-trip Pass | Observed | Verified local/test gồm backup/restore 12 bảng; production vẫn chưa chứng minh |

## Từng testcase tự động — kết quả hiện hành RUN02

ID TC-001–062 giữ nguyên theo exact test name; các test mới nối TC-063 trở đi. Đây là kết quả assertions thực, không là công nhận toàn bộ AC cùng số.

| TC | Source hiện hành | Exact test name | Bằng chứng RUN02 | Kết quả |
| --- | --- | --- | --- | --- |
| TC-001 | [project-support/tests/auth-api.test.mjs:25](../tests/auth-api.test.mjs#L25) | auth lifecycle creates only customers and uses an opaque HttpOnly session | [TAP:3](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L3) | Pass |
| TC-002 | [project-support/tests/auth-api.test.mjs:56](../tests/auth-api.test.mjs#L56) | auth rejects cross-origin and duplicate registration without leaking internals | [TAP:9](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L9) | Pass |
| TC-003 | [project-support/tests/auth-api.test.mjs:80](../tests/auth-api.test.mjs#L80) | login throttling blocks the eleventh failure for an account | [TAP:15](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L15) | Pass |
| TC-004 | [project-support/tests/auth-api.test.mjs:86](../tests/auth-api.test.mjs#L86) | only an admin can create a managed account, and admin details remain private | [TAP:21](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L21) | Pass |
| TC-005 | [project-support/tests/auth-concurrency.test.mjs:15](../tests/auth-concurrency.test.mjs#L15) | parallel invalid logins reserve the limit before password verification | [TAP:27](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L27) | Pass |
| TC-006 | [project-support/tests/auth-concurrency.test.mjs:33](../tests/auth-concurrency.test.mjs#L33) | registration rolls back the account when session storage fails and can be retried | [TAP:33](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L33) | Pass |
| TC-007 | [project-support/tests/auth-concurrency.test.mjs:44](../tests/auth-concurrency.test.mjs#L44) | failed session rotation preserves the old session and returns a generic no-store error | [TAP:39](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L39) | Pass |
| TC-008 | [project-support/tests/auth.test.mjs:12](../tests/auth.test.mjs#L12) | registration rejects different passwords | [TAP:45](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L45) | Pass |
| TC-009 | [project-support/tests/auth.test.mjs:19](../tests/auth.test.mjs#L19) | registration accepts matching passwords | [TAP:51](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L51) | Pass |
| TC-010 | [project-support/tests/auth.test.mjs:23](../tests/auth.test.mjs#L23) | registration validates the boundary and never accepts a client role | [TAP:57](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L57) | Pass |
| TC-011 | [project-support/tests/auth.test.mjs:42](../tests/auth.test.mjs#L42) | admin account input requires a real past birth date, phone and address | [TAP:63](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L63) | Pass |
| TC-012 | [project-support/tests/auth.test.mjs:69](../tests/auth.test.mjs#L69) | all account flows require Gmail and passwords of at least eight characters | [TAP:69](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L69) | Pass |
| TC-013 | [project-support/tests/auth.test.mjs:88](../tests/auth.test.mjs#L88) | password hashes are salted and verifiable without storing plaintext | [TAP:75](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L75) | Pass |
| TC-014 | [project-support/tests/backend-services.test.mjs:7](../tests/backend-services.test.mjs#L7) | auth service works with independent repositories and preserves session ownership | [TAP:81](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L81) | Pass |
| TC-015 | [project-support/tests/backend-services.test.mjs](../tests/backend-services.test.mjs) | inventory service and parser work without a storage driver, HTTP handlers or Sharp | Bằng chứng mới ghi tại RUN-20261030-MYSQL | Pass |
| TC-016 | [project-support/tests/backend-services.test.mjs:70](../tests/backend-services.test.mjs#L70) | catalog uses a read-only repository and does not publish internal color fields | [TAP:93](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L93) | Pass |
| TC-017 | [project-support/tests/inventory-concurrency.test.mjs](../tests/inventory-concurrency.test.mjs) | failed child replacement rolls back metadata, version, colors, sizes and image bytes | Bằng chứng mới ghi tại RUN-20261030-MYSQL | Pass |
| TC-018 | [project-support/tests/backend-services.test.mjs:101](../tests/backend-services.test.mjs#L101) | auth service throttles before credential lookup and still hashes unknown-user passwords | [TAP:105](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L105) | Pass |
| TC-063 | [project-support/tests/cart-recovery.test.mjs:8](../tests/cart-recovery.test.mjs#L8) | guest legacy migrates once, merges with limits, and never transfers account A cart to B | [TAP:111](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L111) | Pass |
| TC-064 | [project-support/tests/cart-recovery.test.mjs:19](../tests/cart-recovery.test.mjs#L19) | corrupt carts are ignored and unavailable storage retains separate in-memory scopes | [TAP:117](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L117) | Pass |
| TC-065 | [project-support/tests/cart-recovery.test.mjs:26](../tests/cart-recovery.test.mjs#L26) | pending reload restores exact payload despite sold-out catalog, stays isolated, and clears only explicitly | [TAP:123](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L123) | Pass |
| TC-066 | [project-support/tests/cart-recovery.test.mjs:34](../tests/cart-recovery.test.mjs#L34) | corrupt, malformed or foreign pending data blocks new checkout instead of silently permitting a new key | [TAP:129](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L129) | Pass |
| TC-067 | [project-support/tests/cart-recovery.test.mjs:39](../tests/cart-recovery.test.mjs#L39) | pending persistence failure prevents sending an unrecoverable request | [TAP:135](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L135) | Pass |
| TC-068 | [project-support/tests/cart-recovery.test.mjs:42](../tests/cart-recovery.test.mjs#L42) | a failed storage write does not replace the current session cart with stale disk data | [TAP:141](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L141) | Pass |
| TC-069 | [project-support/tests/cart-recovery.test.mjs:50](../tests/cart-recovery.test.mjs#L50) | guest catalog reconciliation persists removals so restocking does not resurrect discarded items | [TAP:147](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L147) | Pass |
| TC-019 | [project-support/tests/catalog.test.mjs:9](../tests/catalog.test.mjs#L9) | public storefront reflects inventory and color images without exposing protected data | [TAP:153](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L153) | Pass |
| TC-020 | [project-support/tests/catalog.test.mjs:46](../tests/catalog.test.mjs#L46) | legacy catalogs with only color totals still cap stock across sizes | [TAP:159](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L159) | Pass |
| TC-021 | [project-support/tests/catalog.test.mjs:56](../tests/catalog.test.mjs#L56) | live catalog cart restores string IDs, rejects removed colors, and caps aggregate inventory | [TAP:165](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L165) | Pass |
| TC-022 | [project-support/tests/inventory-api.test.mjs:30](../tests/inventory-api.test.mjs#L30) | inventory validates category, integer quantity and whole-dong price | [TAP:171](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L171) | Pass |
| TC-023 | [project-support/tests/inventory-api.test.mjs:36](../tests/inventory-api.test.mjs#L36) | inventory denies guests, customers and cross-origin writes | [TAP:177](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L177) | Pass |
| TC-024 | [project-support/tests/inventory-api.test.mjs:47](../tests/inventory-api.test.mjs#L47) | inventory stores, searches without accents, edits, paginates and deletes | [TAP:183](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L183) | Pass |
| TC-025 | [project-support/tests/inventory-api.test.mjs:81](../tests/inventory-api.test.mjs#L81) | multiple color images are validated, retained, replaced and removed atomically | [TAP:189](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L189) | Pass |
| TC-070 | [project-support/tests/inventory-concurrency.test.mjs:20](../tests/inventory-concurrency.test.mjs#L20) | stale edit cannot restore stock sold after editor opened | [TAP:195](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L195) | Pass |
| TC-071 | [project-support/tests/inventory-concurrency.test.mjs:29](../tests/inventory-concurrency.test.mjs#L29) | two editors conflict; invalid or missing stock revision cannot bypass protection | [TAP:201](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L201) | Pass |
| TC-072 | [project-support/tests/inventory-concurrency.test.mjs:42](../tests/inventory-concurrency.test.mjs#L42) | gender is explicit and validated independently of product name | [TAP:207](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L207) | Pass |
| TC-073 | [project-support/tests/inventory-concurrency.test.mjs:49](../tests/inventory-concurrency.test.mjs#L49) | stale image references after another editor replaces photos return a conflict | [TAP:213](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L213) | Pass |
| TC-074 | [project-support/tests/inventory-concurrency.test.mjs:56](../tests/inventory-concurrency.test.mjs#L56) | historical gender migration backfills once and keeps explicit changes | [TAP:219](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L219) | Pass |
| TC-026 | [project-support/tests/inventory-sizes.test.mjs:9](../tests/inventory-sizes.test.mjs#L9) | old color stock and warning migrate once to M without changing totals or images | [TAP:225](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L225) | Pass |
| TC-027 | [project-support/tests/inventory-sizes.test.mjs:29](../tests/inventory-sizes.test.mjs#L29) | every color needs valid unique sizes with its own integer stock and warning | [TAP:231](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L231) | Pass |
| TC-028 | [project-support/tests/inventory-sizes.test.mjs:36](../tests/inventory-sizes.test.mjs#L36) | size stock connects admin edits, public catalog, cart and atomic cash orders | [TAP:237](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L237) | Pass |
| TC-029 | [project-support/tests/inventory-stock.test.mjs:6](../tests/inventory-stock.test.mjs#L6) | existing stock is split once between colors without changing totals or images | [TAP:243](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L243) | Pass |
| TC-030 | [project-support/tests/order-history.test.mjs:29](../tests/order-history.test.mjs#L29) | admin customer options are plain objects serializable by React server components | [TAP:249](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L249) | Pass |
| TC-031 | [project-support/tests/order-history.test.mjs:35](../tests/order-history.test.mjs#L35) | history checks authentication/role before filters and rejects choosing another customer | [TAP:255](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L255) | Pass |
| TC-032 | [project-support/tests/order-history.test.mjs:49](../tests/order-history.test.mjs#L49) | customer list/detail are scoped in SQL; foreign and missing IDs both return 404 | [TAP:261](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L261) | Pass |
| TC-033 | [project-support/tests/order-history.test.mjs:72](../tests/order-history.test.mjs#L72) | admin sees all buyers, filters correctly, and does not duplicate multi-line totals | [TAP:267](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L267) | Pass |
| TC-034 | [project-support/tests/order-history.test.mjs:86](../tests/order-history.test.mjs#L86) | calendar filters use inclusive Vietnam dates and exclude next midnight | [TAP:273](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L273) | Pass |
| TC-035 | [project-support/tests/order-history.test.mjs:101](../tests/order-history.test.mjs#L101) | 20-per-page stable tie ordering and page beyond last returns empty | [TAP:279](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L279) | Pass |
| TC-036 | [project-support/tests/order-history.test.mjs:116](../tests/order-history.test.mjs#L116) | checkout retries and deleted inventory preserve a single immutable history snapshot | [TAP:285](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L285) | Pass |
| TC-037 | [project-support/tests/order-history.test.mjs:133](../tests/order-history.test.mjs#L133) | service uses independent reader and derives customer scope from authenticated actor | [TAP:291](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L291) | Pass |
| TC-038 | [project-support/tests/order-history.test.mjs:146](../tests/order-history.test.mjs#L146) | history storage failures return generic no-store error, not SQL or secrets | [TAP:297](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L297) | Pass |
| TC-075 | [project-support/tests/order-lifecycle.test.mjs:33](../tests/order-lifecycle.test.mjs#L33) | lifecycle guards role, origin, ownership and input before changing orders | [TAP:303](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L303) | Pass |
| TC-076 | [project-support/tests/order-lifecycle.test.mjs:44](../tests/order-lifecycle.test.mjs#L44) | COD follows allowed transitions, confirms cash only after delivery, and retries safely | [TAP:309](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L309) | Pass |
| TC-077 | [project-support/tests/order-lifecycle.test.mjs:64](../tests/order-lifecycle.test.mjs#L64) | customer cancellation restores exact stock once and excludes cancelled sales while retaining history | [TAP:315](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L315) | Pass |
| TC-078 | [project-support/tests/order-lifecycle.test.mjs:77](../tests/order-lifecycle.test.mjs#L77) | only admin cancels confirmed orders and nobody cancels orders already shipping | [TAP:321](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L321) | Pass |
| TC-079 | [project-support/tests/order-lifecycle.test.mjs:90](../tests/order-lifecycle.test.mjs#L90) | cancellation tolerates deleted variants, records a note and never recreates inventory | [TAP:327](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L327) | Pass |
| TC-080 | [project-support/tests/order-lifecycle.test.mjs:99](../tests/order-lifecycle.test.mjs#L99) | failed cancellation rolls back stock and state, then a retry restores only once | [TAP:333](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L333) | Pass |
| TC-081 | [project-support/tests/order-lifecycle.test.mjs:112](../tests/order-lifecycle.test.mjs#L112) | checkout account binding blocks a request created under a different customer | [TAP:339](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L339) | Pass |
| TC-039 | [project-support/tests/orders.test.mjs:30](../tests/orders.test.mjs#L30) | checkout requires customer session and same-origin, validates untrusted inputs | [TAP:345](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L345) | Pass |
| TC-040 | [project-support/tests/orders.test.mjs:42](../tests/orders.test.mjs#L42) | cash order uses server prices, decrements exact colors across sizes and saves unpaid receipt | [TAP:351](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L351) | Pass |
| TC-041 | [project-support/tests/orders.test.mjs:72](../tests/orders.test.mjs#L72) | insufficient or removed colors roll back the whole order, including earlier deductions | [TAP:357](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L357) | Pass |
| TC-042 | [project-support/tests/orders.test.mjs:84](../tests/orders.test.mjs#L84) | competing requests cannot oversell; retries after sold-out still return original receipt | [TAP:363](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L363) | Pass |
| TC-043 | [project-support/tests/orders.test.mjs:101](../tests/orders.test.mjs#L101) | storage failure rolls back stock and receipt; same request can succeed after repair | [TAP:369](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L369) | Pass |
| TC-044 | [project-support/tests/orders.test.mjs:118](../tests/orders.test.mjs#L118) | order service accepts a separate repository and blocks admin without calling it | [TAP:375](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L375) | Pass |
| TC-045 | [project-support/tests/sales-reports.test.mjs:27](../tests/sales-reports.test.mjs#L27) | spec totals include pending orders once and keep shipping outside profit | [TAP:381](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L381) | Pass |
| TC-046 | [project-support/tests/sales-reports.test.mjs:35](../tests/sales-reports.test.mjs#L35) | old orders and per-unit rounding use immutable price and latest snapshot names | [TAP:387](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L387) | Pass |
| TC-047 | [project-support/tests/sales-reports.test.mjs:47](../tests/sales-reports.test.mjs#L47) | validates dates, year extremes, leap days, group/page and repeated queries | [TAP:393](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L393) | Pass |
| TC-048 | [project-support/tests/sales-reports.test.mjs:58](../tests/sales-reports.test.mjs#L58) | product paging retains totals and complete export; month/year boundary groups are Vietnam dates | [TAP:399](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L399) | Pass |
| TC-049 | [project-support/tests/sales-reports.test.mjs:71](../tests/sales-reports.test.mjs#L71) | integer totals beyond MAX_SAFE_INTEGER fail before JSON or PDF can round them | [TAP:405](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L405) | Pass |
| TC-050 | [project-support/tests/sales-reports.test.mjs:75](../tests/sales-reports.test.mjs#L75) | both endpoints guard before filters, reject PDF page and return private no-store | [TAP:411](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L411) | Pass |
| TC-051 | [project-support/tests/sales-reports.test.mjs:89](../tests/sales-reports.test.mjs#L89) | real PDF embeds Vietnamese font, exports all products and supports empty reports | [TAP:417](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L417) | Pass |
| TC-052 | [project-support/tests/sales-reports.test.mjs:102](../tests/sales-reports.test.mjs#L102) | PDF generation does not request fonts or images from the Internet | [TAP:423](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L423) | Pass |
| TC-053 | [project-support/tests/sales-reports.test.mjs:108](../tests/sales-reports.test.mjs#L108) | storage failures are generic and do not leak SQL, stack or customer data | [TAP:429](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L429) | Pass |
| TC-054 | [project-support/tests/sales-reports.test.mjs:120](../tests/sales-reports.test.mjs#L120) | checkout replay, failed checkout and edited/deleted inventory cannot change reported sales | [TAP:435](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L435) | Pass |
| TC-055 | [project-support/tests/seed-orders.test.mjs:8](../tests/seed-orders.test.mjs#L8) | order seed preserves existing orders/accounts/stock, backs up, and does not duplicate on rerun | [TAP:441](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L441) | Pass |
| TC-056 | [project-support/tests/stock-alerts.test.mjs:17](../tests/stock-alerts.test.mjs#L17) | stock alert API checks admin before query and always uses private no-store | [TAP:447](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L447) | Pass |
| TC-057 | [project-support/tests/stock-alerts.test.mjs:23](../tests/stock-alerts.test.mjs#L23) | warnings use current per-size thresholds, include sold-out and equality; paging is stable | [TAP:453](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L453) | Pass |
| TC-058 | [project-support/tests/stock-alerts.test.mjs:36](../tests/stock-alerts.test.mjs#L36) | storage errors return generic failure without SQL details | [TAP:459](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L459) | Pass |
| TC-059 | [project-support/tests/store.test.mjs:5](../tests/store.test.mjs#L5) | cart keeps variants separate, merges quantities, caps at 10 and removes at zero | [TAP:465](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L465) | Pass |
| TC-060 | [project-support/tests/store.test.mjs:20](../tests/store.test.mjs#L20) | persisted cart rejects invalid input and merges duplicate variants | [TAP:471](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L471) | Pass |
| TC-061 | [project-support/tests/test-database.test.mjs:10](../tests/test-database.test.mjs#L10) | test database has reproducible accounts, stock cases, history and exact report fixtures | [TAP:477](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L477) | Pass |
| TC-062 | [project-support/tests/test-database.test.mjs:41](../tests/test-database.test.mjs#L41) | fixture failure rolls back clearing the previous baseline | [TAP:483](verification/2026-10-28/RUN-20261028-02/node-tests.tap#L483) | Pass |

## Phụ lục lịch sử — ma trận và kết quả RUN01

Các trạng thái Change requested, Not run, Not covered và các nhận xét ở phụ lục phản ánh ngày 27/10 trước thay đổi; không dùng làm trạng thái hiện hành. Đường dẫn nguồn ở bảng TC RUN01 là vị trí lịch sử, xem bảng RUN02 phía trên để đọc nguồn hiện tại.

## Lần chạy và tính hiệu lực

**RUN-20261027-01 = BEFORE CHANGE.** Nodev24.15.0, Windows, bắt đầu2026-10-27T14:42:48.591Z, kết thúc14:42:58.771Z (21:42 giờVN). [Summary](verification/2026-10-27/RUN-20261027-01/run-summary.json), [TAP](verification/2026-10-27/RUN-20261027-01/node-tests.tap), [exact name/source/result](verification/2026-10-27/RUN-20261027-01/test-results.json), [fingerprint](verification/2026-10-27/RUN-20261027-01/source-manifest.json). 62tests Pass,0Fail/skip/cancel/todo; typecheck tsc --noEmit --incremental false exit0. Log typecheck rỗng là hợp lệ vì exit code ghi trong summary.

Không chạy build, HTTP server, browser/Playwright hoặc visualPDF. e2e/example.spec.ts thử playwright.dev, không là coverage FORME. QA20/10 chỉ Historical. Các thay đổi được yêu cầu sau RUN01 cần lần chạy mới; chưa được suy ra Pass từ RUN01. Chưa có ca Blocked do thiếu phụ thuộc trong lần này.

## Ma trận FR/NFR

Mỗi dòng liệt kê TC tự động (bằng chứng chi tiết bảng dưới), AC và TC nghiệm thu. Cột kết quả dưới đây là **baseline RUN01**, chưa là nghiệm thu phiên bản sau thay đổi27/10.

| ID | AC → TC nghiệm thu | TC tự động RUN01 | Implementation | Verification baseline | Khoảng trống/điều kiện còn thiếu |
| --- | --- | --- | --- | --- | --- |
| FR-ID-01 | AC-01 → TC-201 | TC-001, TC-002, TC-006, TC-008, TC-009, TC-010, TC-012 | Observed | Verified (baseline) | Đúng phạm vi assertions RUN01; cần re-run sau thay đổi liên quan |
| FR-ID-02 | AC-02 → TC-202 | TC-001, TC-014 | Observed | Partial | Chưa browser redirect theo vai trò |
| FR-ID-03 | AC-02 → TC-202, AC-03 → TC-203 | TC-003, TC-005, TC-018 | Observed | Partial | Test reserve/service, chưa HTTP429/Retry-After và hết cửa sổ15phút |
| FR-ID-04 | AC-02 → TC-202 | TC-001, TC-007, TC-014 | Observed | Partial | Chưa expiry7ngày/Secure production/hash token trực tiếp |
| FR-ID-05 | AC-04 → TC-204 | TC-004, TC-011, TC-014 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-CAT-01 | AC-05 → TC-205 | TC-017, TC-019, TC-028 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-CAT-02 | AC-05 → TC-205, AC-44 → TC-244 | TC-017, TC-019 | Observed | Partial | Baseline không kiểm UI lọc/sort; gender/search đổi ngày27/10 |
| FR-CAT-03 | AC-05 → TC-205 | TC-019, TC-028 | Observed | Partial | Chưa dialog/ảnh thay đổi và ưu tiênM bằng browser |
| FR-CAT-04 | AC-06 → TC-206 | — | Observed | Not covered | Chưa focus/retry/loading bằng browser |
| FR-CART-01 | AC-07 → TC-207 | TC-020, TC-021, TC-028, TC-059 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-CART-02 | AC-07 → TC-207, AC-45 → TC-245 | TC-020, TC-021, TC-060 | Observed | Partial | readCart chưa chứng minh localStorage lỗi; scope user thay đổi27/10 |
| FR-CART-03 | AC-08 → TC-208 | — | Observed | Not covered | Không có ca biên chính xác698999/699000/giỏrỗng |
| FR-ORD-01 | AC-09 → TC-209 | TC-039, TC-044 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-ORD-02 | AC-09 → TC-209 | TC-040 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-ORD-03 | AC-10 → TC-210 | TC-016, TC-028, TC-041, TC-042, TC-043 | Observed | Verified (baseline) | Đúng phạm vi assertions RUN01; cần re-run sau thay đổi liên quan |
| FR-ORD-04 | AC-11 → TC-211 | TC-040, TC-042 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-ORD-05 | AC-11 → TC-211 | TC-040, TC-042 | Observed | Verified (baseline) | Đúng phạm vi assertions RUN01; cần re-run sau thay đổi liên quan |
| FR-ORD-06 | AC-12 → TC-212, AC-46 → TC-246 | — | Observed | Not covered | Chưa mô phỏng browser mất phản hồi/khóa form |
| FR-INV-01 | AC-13 → TC-213 | TC-024 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-INV-02 | AC-14 → TC-214 | TC-022, TC-025, TC-028 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-INV-03 | AC-14 → TC-214 | TC-025, TC-027, TC-028 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-INV-04 | AC-14 → TC-214 | TC-025 | Observed | Partial | Chưa ảnh nhiều trang/>20MP/metadata/body multipart biên |
| FR-INV-05 | AC-14 → TC-214 | TC-015, TC-025, TC-028 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-INV-06 | AC-15 → TC-215 | TC-025, TC-036 | Observed | Partial | Chưa dialog xác nhận/hủy |
| FR-INV-07 | AC-13 → TC-213, AC-41 → TC-241 | TC-028, TC-057 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-INV-08 | AC-15 → TC-215 | TC-026, TC-029 | Observed | Verified (baseline) | Đúng phạm vi assertions RUN01; cần re-run sau thay đổi liên quan |
| FR-HIS-01 | AC-16 → TC-216 | TC-031, TC-032, TC-037 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-HIS-02 | AC-17 → TC-217 | TC-033 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| FR-HIS-03 | AC-17 → TC-217, AC-18 → TC-218 | TC-031, TC-034, TC-035 | Observed | Partial | Chưa UI reset trang khi đổi filter/định dạng giờ |
| FR-HIS-04 | AC-17 → TC-217 | TC-032, TC-036 | Observed | Partial | Chưa dialog/PENDING label bằng browser |
| FR-HIS-05 | AC-16 → TC-216, AC-24 → TC-224 | TC-032, TC-038 | Observed | Partial | DTO covered; loading/error/retry UI chưa chạy |
| FR-REP-01 | AC-19 → TC-219 | TC-045, TC-050 | Observed | Partial | Số liệu backend covered; nhãn UI chưa chạy; quy tắc bỏ hủy mới |
| FR-REP-02 | AC-19 → TC-219 | TC-047, TC-048 | Observed | Partial | Parser/service covered; UI mặc định/ngày/tháng/năm chưa chạy |
| FR-REP-03 | AC-19 → TC-219 | TC-045, TC-046 | Observed | Partial | Backend covered; ghi chú/thẻ UI chưa chạy |
| FR-REP-04 | AC-20 → TC-220 | TC-045, TC-048 | Observed | Partial | Backend groups covered; UI chưa chạy |
| FR-REP-05 | AC-20 → TC-220, AC-40 → TC-240, AC-53 → TC-253 | TC-046, TC-048 | Partial | Partial | Backend nhóm/tên/top covered; UI thiếucost/profit đang được sửa |
| FR-REP-06 | AC-21 → TC-221 | TC-049, TC-054 | Observed | Verified (baseline) | Đúng phạm vi assertions RUN01; cần re-run sau thay đổi liên quan |
| FR-REP-07 | AC-39 → TC-239 | — | Observed | Not covered | Chưa browser30kỳ/pie/chú giải/3hạng mục |
| FR-REP-08 | AC-40 → TC-240 | TC-048 | Observed | Partial | Top10 API covered; chưa browser biểu đồ |
| FR-REP-09 | AC-41 → TC-241, AC-42 → TC-242 | TC-056, TC-057, TC-058 | Observed | Partial | API covered; chưa UI tải/rỗng/retry/mởkho |
| FR-PDF-01 | AC-22 → TC-222 | TC-050, TC-051 | Observed | Partial | Magic/fontfile covered; chưa extract chữ/tênfile đủfields/visual |
| FR-PDF-02 | AC-22 → TC-222, AC-23 → TC-223 | TC-051 | Observed | Partial | Có PDF nhiều trang; chưa chứng minh đủ mọi hàng/header/chữ/dòng dài |
| FR-PDF-03 | AC-23 → TC-223 | TC-048, TC-051 | Observed | Partial | Service có chung; chưa UI disable/refetch sau xuất |
| FR-PDF-04 | AC-22 → TC-222, AC-24 → TC-224 | TC-050, TC-052, TC-053 | Observed | Partial | Auth/offline fetch covered; chưa extract PDF kiểmPII và mọi cách network |
| FR-EVT-01 | AC-26 → TC-226 | RUN-SALE TC-226 | Observed | Verified | ADMIN CRUD, quyền và origin Pass |
| FR-EVT-02 | AC-27 → TC-227 | RUN-SALE TC-227 | Observed | Verified | Validation cấu hình Pass |
| FR-EVT-03 | AC-27 → TC-227, AC-37 → TC-237 | RUN-SALE TC-227,237 | Observed | Verified | Products/discount/cascade Pass |
| FR-EVT-04 | AC-29 → TC-229 | RUN-SALE TC-229 | Observed | Verified | Half-open time/status Pass |
| FR-EVT-05 | AC-30 | RUN-SALE TC-230 áp dụng cho bản cũ | Observed | Baseline cũ | Mã hiện hành cho phép lưu kèm cảnh báo và chọn mức giảm cao nhất. Xem sale-events.test.mjs và sale-event-pricing.test.mjs. |
| FR-EVT-06 | AC-31 → TC-231 | RUN-SALE TC-231 | Observed | Verified | Integer pricing Pass |
| FR-EVT-07 | AC-31 → TC-231 | RUN-SALE TC-231 | Observed | Verified | Catalog/cart contract Pass |
| FR-EVT-08 | AC-34 → TC-234, AC-35 → TC-235, AC-36 → TC-236 | RUN-SALE TC-234–236 | Observed | Verified | Transaction, snapshot, report/PDF Pass |
| FR-EVT-09 | AC-33 → TC-233, AC-34 → TC-234 | RUN-SALE TC-233–234 | Observed | Verified | PRICE_CHANGED/replay/new key Pass |
| FR-EVT-10 | AC-29 → TC-229, AC-32 → TC-232, AC-37 → TC-237 | RUN-SALE TC-229,232,237 | Observed | Verified | Banner/public filtering Pass |
| FR-EVT-11 | AC-32 → TC-232 | RUN-SALE TC-232 | Observed | Verified | URL/Back/Forward/navigation Pass |
| FR-EVT-12 | AC-38 → TC-238 | RUN-SALE TC-238 | Observed | Verified | Timer/focus/stale lock Pass |
| FR-EVT-13 | AC-26 → TC-226, AC-28 → TC-228, AC-38 → TC-238 | RUN-SALE TC-226,228,238 | Observed | Verified | Image validation/private/public routes Pass |
| FR-EVT-14 | AC-28 → TC-228, AC-36 → TC-236, AC-37 → TC-237 | RUN-SALE TC-228,236,237 | Observed | Verified | Atomicity/compatibility/history Pass |
| FR-INV-09 | AC-43 → TC-243 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-CAT-05 | AC-44 → TC-244 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-CART-04 | AC-45 → TC-245 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-ORD-07 | AC-46 → TC-246 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-ORD-08 | AC-47 → TC-247 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-ORD-09 | AC-48 → TC-248, AC-49 → TC-249 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-ORD-10 | AC-50 → TC-250 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-REP-10 | AC-51 → TC-251 | — | Change requested | Not run | Tại RUN01 chưa có code; xem ma trận RUN02 hiện hành |
| FR-EVT-15 | AC-52 → TC-252 | RUN-SALE TC-252 | Observed | Verified | Empty Event cascade/admin recovery Pass |
| NFR-SEC-01 | AC-02 → TC-202, AC-24 → TC-224 | TC-013, TC-254 (Not run) | Observed | Partial | Salt/verify covered; chưa assert tokenhash/timing-safe thực thi |
| NFR-SEC-02 | AC-09 → TC-209, AC-16 → TC-216, AC-24 → TC-224 | TC-004, TC-023, TC-031, TC-032, TC-039, TC-050, TC-056 | Observed | Partial | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| NFR-SEC-03 | AC-14 → TC-214, AC-24 → TC-224 | TC-024, TC-025, TC-038, TC-043, TC-053, TC-058, TC-256 (Not run) | Observed | Partial | Có SQL-like/ảnh/error tests; chưa audit toàn SQL/ảnhbiên |
| NFR-SEC-04 | AC-02 → TC-202, AC-09 → TC-209, AC-24 → TC-224 | TC-001, TC-002, TC-023, TC-031, TC-050, TC-056, TC-255 (Not run) | Observed | Partial | Auth/origin/no-store covered; chưa server headers/HSTS thực chạy |
| NFR-SEC-05 | AC-16 → TC-216, AC-24 → TC-224, AC-42 → TC-242 | TC-017, TC-019, TC-032, TC-045, TC-053, TC-057 | Observed | Partial | JSON covered; chưa extract PDF chứng minh khôngPII |
| NFR-REL-01 | AC-10 → TC-210, AC-49 → TC-249 | TC-016, TC-041, TC-042, TC-043 | Observed | Verified (baseline) | Đúng phạm vi assertions RUN01; cần re-run sau thay đổi liên quan |
| NFR-REL-02 | AC-11 → TC-211, AC-12 → TC-212, AC-46 → TC-246 | TC-040, TC-042, TC-054 | Observed | Partial | Replay backend covered; recoveryreload thay đổi27/10 |
| NFR-REL-03 | AC-20 → TC-220, AC-21 → TC-221 | TC-036, TC-045, TC-048, TC-049, TC-054 | Observed | Partial | Sốliệu/overflow/snapshot có TC; chưa tranh đọc/ghi xuyên requests |
| NFR-REL-04 | AC-30 → TC-230, AC-34 → TC-234 | RUN-SALE TC-230,234 | Observed | Verified | Concurrency và replay Pass |
| NFR-UX-01 | AC-25 → TC-225 | — | Observed | Not covered | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| NFR-UX-02 | AC-25 → TC-225 | — | Observed | Not covered | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| NFR-UX-03 | AC-25 → TC-225 | — | Observed | Not covered | Assertions backend có bằng chứng; toàn yêu cầu/UI/biên chưa đủ |
| NFR-UX-04 | AC-32 → TC-232, AC-38 → TC-238 | RUN-SALE TC-232,238 | Observed | Verified | Chromium responsive/keyboard/timer/focus Pass |
| NFR-PERF-01 | AC-13 → TC-213, AC-17 → TC-217, AC-20 → TC-220, AC-41 → TC-241 | TC-024, TC-035, TC-048, TC-057, TC-259 (Not run) | Observed | Partial | Paging covered; chưa EXPLAIN/index/tải; không SLA |
| NFR-MAINT-01 | AC-20 → TC-220, AC-23 → TC-223 | TC-014, TC-015, TC-017, TC-037, TC-044, TC-048, TC-258 (Not run) | Observed | Partial | Service DI có TC; chưa toàn contract/sharedPDF text |
| NFR-OPS-01 | AC-25 → TC-225 | TC-055, TC-061, TC-062, TC-257 (Not run) | Observed | Partial | Seed backup/rollback có TC; chưa phục hồi backup vận hành/bí mật repo |

## Ma trận AC

| AC | FR/NFR/UC/BR gốc | TC tự động RUN01 | TC nghiệm thu | Implementation | Verification baseline | Giới hạn |
| --- | --- | --- | --- | --- | --- | --- |
| AC-01 | FR-ID-01; UC-01 | TC-001, TC-002, TC-008, TC-009, TC-010, TC-012 | TC-201 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-02 | FR-ID-02–04; UC-02 | TC-001, TC-007, TC-014 | TC-202 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-03 | FR-ID-03; UC-02 | TC-003, TC-005, TC-018 | TC-203 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-04 | FR-ID-05; UC-10 | TC-004, TC-011, TC-014 | TC-204 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-05 | FR-CAT-01–03; UC-03 | TC-017, TC-019, TC-028 | TC-205 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-06 | FR-CAT-04; UC-03 | — | TC-206 (Not run) | Observed | Not covered | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-07 | FR-CART-01–02; UC-04 | TC-020, TC-021, TC-028, TC-059, TC-060 | TC-207 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-08 | FR-CART-03; BR-01 | — | TC-208 (Not run) | Observed | Not covered | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-09 | FR-ORD-01–02; UC-05 | TC-039, TC-040 | TC-209 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-10 | FR-ORD-03; BR-02–03 | TC-041, TC-042, TC-043 | TC-210 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-11 | FR-ORD-04–05; UC-05 | TC-040, TC-042 | TC-211 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-12 | FR-ORD-06; UC-05 | — | TC-212 (Not run) | Observed | Not covered | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-13 | FR-INV-01,07; UC-09 | TC-024, TC-028, TC-057 | TC-213 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-14 | FR-INV-02–05; UC-06–07 | TC-025, TC-027, TC-028 | TC-214 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-15 | FR-INV-06,08; UC-08 | TC-026, TC-029, TC-036 | TC-215 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-16 | FR-HIS-01,05; UC-11 | TC-031, TC-032, TC-037 | TC-216 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-17 | FR-HIS-02–04; UC-11–12 | TC-033, TC-035, TC-036 | TC-217 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-18 | BR-05; FR-HIS-03 | TC-031, TC-034 | TC-218 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-19 | FR-REP-01–03; UC-13 | TC-045, TC-046 | TC-219 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-20 | FR-REP-04–05; BR-07 | TC-045, TC-046, TC-048 | TC-220 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-21 | FR-REP-06; NFR-REL-03 | TC-047, TC-049, TC-054 | TC-221 (Not run) | Observed | Verified (baseline) | Chỉ áp dụng điều kiện AC này trong baseline |
| AC-22 | FR-PDF-01–04; UC-14 | TC-050, TC-051 | TC-222 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-23 | FR-PDF-02–03 | TC-048, TC-051 | TC-223 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-24 | NFR-SEC-02,05 | TC-017, TC-023, TC-031, TC-032, TC-050, TC-056 | TC-224 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-25 | NFR-UX-01–03 | — | TC-225 (Not run) | Observed | Not covered | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-26 | FR-EVT-01,13; UC-15–16 | RUN-SALE TC-226 | TC-226 Pass | Observed | Verified | ADMIN CRUD/auth/origin/banner preview Pass |
| AC-27 | FR-EVT-02–03; UC-15 | RUN-SALE TC-227 | TC-227 Pass | Observed | Verified | Boundary validation Pass |
| AC-28 | FR-EVT-13–14; UC-15 | RUN-SALE TC-228 | TC-228 Pass | Observed | Verified | Image/atomic rollback Pass |
| AC-29 | FR-EVT-04,10; BR-09 | RUN-SALE TC-229 | TC-229 Pass | Observed | Verified | Time/status/banner Pass |
| AC-30 | FR-EVT-05; UC-15–16 | RUN-SALE TC-230 áp dụng cho bản cũ | TC-230 lịch sử | Observed | Baseline cũ | Hành vi hiện hành được mô tả ở FR-EVT-05. |
| AC-31 | FR-EVT-06–07; UC-17 | RUN-SALE TC-231 | TC-231 Pass | Observed | Verified | Pricing/display/sort Pass |
| AC-32 | FR-EVT-10–11; UC-17 | RUN-SALE TC-232 | TC-232 Pass | Observed | Verified | Chromium navigation/URL/UI Pass |
| AC-33 | FR-EVT-09; UC-18 | RUN-SALE TC-233 | TC-233 Pass | Observed | Verified | Atomic PRICE_CHANGED + client refresh Pass |
| AC-34 | FR-EVT-08–09; BR-12 | RUN-SALE TC-234 | TC-234 Pass | Observed | Verified | Server price/snapshot/replay Pass |
| AC-35 | FR-EVT-08; UC-05 | RUN-SALE TC-235 | TC-235 Pass | Observed | Verified | Rollback/stock/shipping Pass |
| AC-36 | FR-EVT-08,14; UC-11–14 | RUN-SALE TC-236 | TC-236 Pass | Observed | Verified | History/report/PDF renderer rows Pass |
| AC-37 | FR-EVT-03,10,14 | RUN-SALE TC-237 | TC-237 Pass | Observed | Verified | Cascade/published/migration compatibility Pass |
| AC-38 | FR-EVT-12–13; NFR-UX-04 | RUN-SALE TC-238 | TC-238 Pass | Observed | Verified | Chromium timer/focus/stale lock/a11y/responsive Pass |
| AC-39 | FR-REP-07; UC-13; NFR-UX-01–03 | — | TC-239 (Not run) | Observed | Not covered | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-40 | FR-REP-08; FR-REP-05; UC-13 | TC-048 | TC-240 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-41 | FR-REP-09; FR-INV-07; UC-09,13 | TC-056, TC-057 | TC-241 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-42 | FR-REP-09; FR-PDF-02,04; UC-13–14 | TC-056, TC-057, TC-058 | TC-242 (Not run) | Observed | Partial | Thiếu browser/visual hoặc một số điều kiện; xem Then TC tự động và TC nghiệm thu |
| AC-43 | FR-INV-09; BR-14; UC-07 | — | TC-243 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-44 | FR-CAT-05; FR-INV-02; UC-03,06–07 | — | TC-244 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-45 | FR-CART-04; BR-15; UC-04 | — | TC-245 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-46 | FR-ORD-07; BR-15; UC-05 | — | TC-246 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-47 | FR-ORD-08; BR-16; UC-19 | — | TC-247 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-48 | FR-ORD-09; UC-20; BR-14,16 | — | TC-248 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-49 | FR-ORD-09; NFR-REL-01; UC-20 | — | TC-249 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-50 | FR-ORD-10; BR-16; UC-21 | — | TC-250 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-51 | FR-REP-10; BR-17; UC-13–14 | — | TC-251 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |
| AC-52 | FR-EVT-15; BR-18; UC-15–16 | RUN-SALE TC-252 | TC-252 Pass | Observed | Verified | Empty Event cascade/admin recovery Pass |
| AC-53 | FR-REP-05; UC-13 | — | TC-253 (Not run) | Change requested | Not run | Tại RUN01 chưa thực thi; xem ma trận RUN02 hiện hành |

## Kết quả từng testcase tự động — RUN01

Pass chỉ áp dụng Then mô tả tại TEST-CASES. Đặc biệt TC-003 chỉ gọi helper, TC-051 chỉ kiểm cấu trúc/fontfile/page PDF, không chứng minh HTTP429 hoặc chữ/bố cục PDF.

| TC | Vị trí tại lần chạy | Tên test chính xác | Lần chạy/bằng chứng | Kết quả |
| --- | --- | --- | --- | --- |
| TC-001 | [tests/auth-api.test.mjs:25](../tests/auth-api.test.mjs#L25) | auth lifecycle creates only customers and uses an opaque HttpOnly session | [RUN01:TAP L3](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L3) | Pass |
| TC-002 | [tests/auth-api.test.mjs:56](../tests/auth-api.test.mjs#L56) | auth rejects cross-origin and duplicate registration without leaking internals | [RUN01:TAP L9](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L9) | Pass |
| TC-003 | [tests/auth-api.test.mjs:80](../tests/auth-api.test.mjs#L80) | login throttling blocks the eleventh failure for an account | [RUN01:TAP L15](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L15) | Pass |
| TC-004 | [tests/auth-api.test.mjs:86](../tests/auth-api.test.mjs#L86) | only an admin can create a managed account, and admin details remain private | [RUN01:TAP L21](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L21) | Pass |
| TC-005 | [tests/auth-concurrency.test.mjs:15](../tests/auth-concurrency.test.mjs#L15) | parallel invalid logins reserve the limit before password verification | [RUN01:TAP L27](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L27) | Pass |
| TC-006 | [tests/auth-concurrency.test.mjs:33](../tests/auth-concurrency.test.mjs#L33) | registration rolls back the account when session storage fails and can be retried | [RUN01:TAP L33](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L33) | Pass |
| TC-007 | [tests/auth-concurrency.test.mjs:44](../tests/auth-concurrency.test.mjs#L44) | failed session rotation preserves the old session and returns a generic no-store error | [RUN01:TAP L39](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L39) | Pass |
| TC-008 | [tests/auth.test.mjs:12](../tests/auth.test.mjs#L12) | registration rejects different passwords | [RUN01:TAP L45](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L45) | Pass |
| TC-009 | [tests/auth.test.mjs:19](../tests/auth.test.mjs#L19) | registration accepts matching passwords | [RUN01:TAP L51](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L51) | Pass |
| TC-010 | [tests/auth.test.mjs:23](../tests/auth.test.mjs#L23) | registration validates the boundary and never accepts a client role | [RUN01:TAP L57](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L57) | Pass |
| TC-011 | [tests/auth.test.mjs:42](../tests/auth.test.mjs#L42) | admin account input requires a real past birth date, phone and address | [RUN01:TAP L63](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L63) | Pass |
| TC-012 | [tests/auth.test.mjs:69](../tests/auth.test.mjs#L69) | all account flows require Gmail and passwords of at least eight characters | [RUN01:TAP L69](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L69) | Pass |
| TC-013 | [tests/auth.test.mjs:88](../tests/auth.test.mjs#L88) | password hashes are salted and verifiable without storing plaintext | [RUN01:TAP L75](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L75) | Pass |
| TC-014 | [tests/backend-services.test.mjs:7](../tests/backend-services.test.mjs#L7) | auth service works with independent repositories and preserves session ownership | [RUN01:TAP L81](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L81) | Pass |
| TC-015 | [tests/backend-services.test.mjs:37](../tests/backend-services.test.mjs#L37) | inventory service and parser work without SQLite, HTTP handlers or Sharp | [RUN01:TAP L87](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L87) | Pass |
| TC-016 | [tests/backend-services.test.mjs:70](../tests/backend-services.test.mjs#L70) | catalog uses a read-only repository and does not publish internal color fields | [RUN01:TAP L93](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L93) | Pass |
| TC-017 | [tests/backend-services.test.mjs:84](../tests/backend-services.test.mjs#L84) | SQLite inventory writes roll back both item fields and color blobs on failure | [RUN01:TAP L99](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L99) | Pass |
| TC-018 | [tests/backend-services.test.mjs:101](../tests/backend-services.test.mjs#L101) | auth service throttles before credential lookup and still hashes unknown-user passwords | [RUN01:TAP L105](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L105) | Pass |
| TC-019 | [tests/catalog.test.mjs:9](../tests/catalog.test.mjs#L9) | public storefront reflects inventory and color images without exposing protected data | [RUN01:TAP L111](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L111) | Pass |
| TC-020 | [tests/catalog.test.mjs:46](../tests/catalog.test.mjs#L46) | legacy catalogs with only color totals still cap stock across sizes | [RUN01:TAP L117](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L117) | Pass |
| TC-021 | [tests/catalog.test.mjs:56](../tests/catalog.test.mjs#L56) | live catalog cart restores string IDs, rejects removed colors, and caps aggregate inventory | [RUN01:TAP L123](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L123) | Pass |
| TC-022 | [tests/inventory-api.test.mjs:30](../tests/inventory-api.test.mjs#L30) | inventory validates category, integer quantity and whole-dong price | [RUN01:TAP L129](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L129) | Pass |
| TC-023 | [tests/inventory-api.test.mjs:36](../tests/inventory-api.test.mjs#L36) | inventory denies guests, customers and cross-origin writes | [RUN01:TAP L135](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L135) | Pass |
| TC-024 | [tests/inventory-api.test.mjs:47](../tests/inventory-api.test.mjs#L47) | inventory stores, searches without accents, edits, paginates and deletes | [RUN01:TAP L141](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L141) | Pass |
| TC-025 | [tests/inventory-api.test.mjs:81](../tests/inventory-api.test.mjs#L81) | multiple color images are validated, retained, replaced and removed atomically | [RUN01:TAP L147](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L147) | Pass |
| TC-026 | [tests/inventory-sizes.test.mjs:9](../tests/inventory-sizes.test.mjs#L9) | old color stock and warning migrate once to M without changing totals or images | [RUN01:TAP L153](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L153) | Pass |
| TC-027 | [tests/inventory-sizes.test.mjs:29](../tests/inventory-sizes.test.mjs#L29) | every color needs valid unique sizes with its own integer stock and warning | [RUN01:TAP L159](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L159) | Pass |
| TC-028 | [tests/inventory-sizes.test.mjs:36](../tests/inventory-sizes.test.mjs#L36) | size stock connects admin edits, public catalog, cart and atomic cash orders | [RUN01:TAP L165](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L165) | Pass |
| TC-029 | [tests/inventory-stock.test.mjs:6](../tests/inventory-stock.test.mjs#L6) | existing stock is split once between colors without changing totals or images | [RUN01:TAP L171](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L171) | Pass |
| TC-030 | [tests/order-history.test.mjs:29](../tests/order-history.test.mjs#L29) | admin customer options are plain objects serializable by React server components | [RUN01:TAP L177](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L177) | Pass |
| TC-031 | [tests/order-history.test.mjs:35](../tests/order-history.test.mjs#L35) | history checks authentication/role before filters and rejects choosing another customer | [RUN01:TAP L183](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L183) | Pass |
| TC-032 | [tests/order-history.test.mjs:49](../tests/order-history.test.mjs#L49) | customer list/detail are scoped in SQL; foreign and missing IDs both return 404 | [RUN01:TAP L189](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L189) | Pass |
| TC-033 | [tests/order-history.test.mjs:72](../tests/order-history.test.mjs#L72) | admin sees all buyers, filters correctly, and does not duplicate multi-line totals | [RUN01:TAP L195](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L195) | Pass |
| TC-034 | [tests/order-history.test.mjs:86](../tests/order-history.test.mjs#L86) | calendar filters use inclusive Vietnam dates and exclude next midnight | [RUN01:TAP L201](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L201) | Pass |
| TC-035 | [tests/order-history.test.mjs:101](../tests/order-history.test.mjs#L101) | 20-per-page stable tie ordering and page beyond last returns empty | [RUN01:TAP L207](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L207) | Pass |
| TC-036 | [tests/order-history.test.mjs:116](../tests/order-history.test.mjs#L116) | checkout retries and deleted inventory preserve a single immutable history snapshot | [RUN01:TAP L213](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L213) | Pass |
| TC-037 | [tests/order-history.test.mjs:133](../tests/order-history.test.mjs#L133) | service uses independent reader and derives customer scope from authenticated actor | [RUN01:TAP L219](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L219) | Pass |
| TC-038 | [tests/order-history.test.mjs:146](../tests/order-history.test.mjs#L146) | history storage failures return generic no-store error, not SQL or secrets | [RUN01:TAP L225](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L225) | Pass |
| TC-039 | [tests/orders.test.mjs:30](../tests/orders.test.mjs#L30) | checkout requires customer session and same-origin, validates untrusted inputs | [RUN01:TAP L231](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L231) | Pass |
| TC-040 | [tests/orders.test.mjs:42](../tests/orders.test.mjs#L42) | cash order uses server prices, decrements exact colors across sizes and saves unpaid receipt | [RUN01:TAP L237](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L237) | Pass |
| TC-041 | [tests/orders.test.mjs:72](../tests/orders.test.mjs#L72) | insufficient or removed colors roll back the whole order, including earlier deductions | [RUN01:TAP L243](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L243) | Pass |
| TC-042 | [tests/orders.test.mjs:84](../tests/orders.test.mjs#L84) | competing requests cannot oversell; retries after sold-out still return original receipt | [RUN01:TAP L249](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L249) | Pass |
| TC-043 | [tests/orders.test.mjs:101](../tests/orders.test.mjs#L101) | storage failure rolls back stock and receipt; same request can succeed after repair | [RUN01:TAP L255](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L255) | Pass |
| TC-044 | [tests/orders.test.mjs:118](../tests/orders.test.mjs#L118) | order service accepts a separate repository and blocks admin without calling it | [RUN01:TAP L261](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L261) | Pass |
| TC-045 | [tests/sales-reports.test.mjs:27](../tests/sales-reports.test.mjs#L27) | spec totals include pending orders once and keep shipping outside profit | [RUN01:TAP L267](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L267) | Pass |
| TC-046 | [tests/sales-reports.test.mjs:35](../tests/sales-reports.test.mjs#L35) | old orders and per-unit rounding use immutable price and latest snapshot names | [RUN01:TAP L273](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L273) | Pass |
| TC-047 | [tests/sales-reports.test.mjs:47](../tests/sales-reports.test.mjs#L47) | validates dates, year extremes, leap days, group/page and repeated queries | [RUN01:TAP L279](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L279) | Pass |
| TC-048 | [tests/sales-reports.test.mjs:58](../tests/sales-reports.test.mjs#L58) | product paging retains totals and complete export; month/year boundary groups are Vietnam dates | [RUN01:TAP L285](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L285) | Pass |
| TC-049 | [tests/sales-reports.test.mjs:71](../tests/sales-reports.test.mjs#L71) | integer totals beyond MAX_SAFE_INTEGER fail before JSON or PDF can round them | [RUN01:TAP L291](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L291) | Pass |
| TC-050 | [tests/sales-reports.test.mjs:75](../tests/sales-reports.test.mjs#L75) | both endpoints guard before filters, reject PDF page and return private no-store | [RUN01:TAP L297](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L297) | Pass |
| TC-051 | [tests/sales-reports.test.mjs:89](../tests/sales-reports.test.mjs#L89) | real PDF embeds Vietnamese font, exports all products and supports empty reports | [RUN01:TAP L303](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L303) | Pass |
| TC-052 | [tests/sales-reports.test.mjs:102](../tests/sales-reports.test.mjs#L102) | PDF generation does not request fonts or images from the Internet | [RUN01:TAP L309](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L309) | Pass |
| TC-053 | [tests/sales-reports.test.mjs:108](../tests/sales-reports.test.mjs#L108) | storage failures are generic and do not leak SQL, stack or customer data | [RUN01:TAP L315](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L315) | Pass |
| TC-054 | [tests/sales-reports.test.mjs:120](../tests/sales-reports.test.mjs#L120) | checkout replay, failed checkout and edited/deleted inventory cannot change reported sales | [RUN01:TAP L321](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L321) | Pass |
| TC-055 | [tests/seed-orders.test.mjs:8](../tests/seed-orders.test.mjs#L8) | order seed preserves existing orders/accounts/stock, backs up, and does not duplicate on rerun | [RUN01:TAP L327](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L327) | Pass |
| TC-056 | [tests/stock-alerts.test.mjs:17](../tests/stock-alerts.test.mjs#L17) | stock alert API checks admin before query and always uses private no-store | [RUN01:TAP L333](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L333) | Pass |
| TC-057 | [tests/stock-alerts.test.mjs:23](../tests/stock-alerts.test.mjs#L23) | warnings use current per-size thresholds, include sold-out and equality; paging is stable | [RUN01:TAP L339](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L339) | Pass |
| TC-058 | [tests/stock-alerts.test.mjs:36](../tests/stock-alerts.test.mjs#L36) | storage errors return generic failure without SQL details | [RUN01:TAP L345](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L345) | Pass |
| TC-059 | [tests/store.test.mjs:5](../tests/store.test.mjs#L5) | cart keeps variants separate, merges quantities, caps at 10 and removes at zero | [RUN01:TAP L351](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L351) | Pass |
| TC-060 | [tests/store.test.mjs:20](../tests/store.test.mjs#L20) | persisted cart rejects invalid input and merges duplicate variants | [RUN01:TAP L357](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L357) | Pass |
| TC-061 | [tests/test-database.test.mjs:10](../tests/test-database.test.mjs#L10) | test database has reproducible accounts, stock cases, history and exact report fixtures | [RUN01:TAP L363](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L363) | Pass |
| TC-062 | [tests/test-database.test.mjs:41](../tests/test-database.test.mjs#L41) | fixture failure rolls back clearing the previous baseline | [RUN01:TAP L369](verification/2026-10-27/RUN-20261027-01/node-tests.tap#L369) | Pass |

## Coverage tại RUN01 và việc còn thiếu lúc đó

- Định danh trong SRS: **67 FR, 16 NFR, 53 AC**; toàn bộ có dòng truy vết và TC nghiệm thu thiết kế (NFR chuyên biệt bổ sung TC-254–259). Đây là coverage tài liệu, không phải tỷ lệ test đã đạt.
- Baseline FR/NFR: Verified (baseline)=6; Partial=45; Not covered=24; Not run=8.
- Baseline AC: Verified (baseline)=8; Partial=16; Not covered=19; Not run=10.
- Test tự động:62/62 Pass theo từng exact testcase; TC nghiệm thu:59 Not run. Không suy ra53AC Pass, không gán ngưỡng coverage tự nghĩ.
- Thiếu: browser end-to-end, dialog/focus/keyboard/4width/reducedmotion, timer/lỗi mạng, phí698999/699000/rỗng, HTTP429/Retry-After/expiry/header production; PDF extract chữ/đối chiếu mọi hàng/visual nhiều trang và PII.
- Tại RUN01, các thay đổi27/10 còn chờ triển khai/kiểm chứng; xem ma trận RUN02 ở phần chính để biết trạng thái sau thay đổi.
- Kiểm tra vận hành: backup/restore thật và hiệu năng dữ liệu lớn chưa kiểm; không có SLA/tải/coverage threshold được duyệt. tại RUN01, tests còn bị loại khỏi Git theo chính sách cũ; nhận xét này không còn là trạng thái hiện hành.
- Trace nghiệp vụ: BR-01→AC08–11; BR-02–04→AC10–11,15,17; BR-05→AC18; BR-06–08→AC19–24; BR-09–13→AC29–38; BR-14–18→AC43–52. UC-01–18 nối trực tiếp ở bảng AC gốc; UC-19–21 nối AC47–51. Không thêm nguồn phê duyệt từ trạng thái test.

NFR bổ sung: NFR-SEC-01→TC-254; NFR-SEC-04→TC-255; NFR-SEC-03→TC-256; NFR-OPS-01→TC-257; NFR-MAINT-01→TC-258; NFR-PERF-01→TC-259. Sáu ca này đều Not run; không dùng test seed làm bằng chứng đã phục hồi backup vận hành.

## Truy vết VNPay Sandbox

Chi tiết ca kiểm thử và bằng chứng chạy: [VNPAY-TEST-CASES](VNPAY-TEST-CASES.md).

| Yêu cầu | Ca kiểm tra | Giới hạn |
| --- | --- | --- |
| FR-PAY-01 | TC-PAY-01, TC-PAY-06 | Cổng giả lập; cần thử Sandbox thật |
| FR-PAY-02 | TC-PAY-02, TC-PAY-04, TC-PAY-07 | IPN Internet chưa được chứng minh bởi test giả |
| FR-PAY-03 | TC-PAY-03, TC-PAY-07 | QueryDR 91 được giữ để kiểm tra thay vì tự nhả tồn |
| FR-PAY-04 | TC-PAY-05 | Không có refund |
| FR-PAY-05 | TC-PAY-04, TC-PAY-06 | Kiểm tra thông qua Chromium và unit test |
| FR-PAY-06 | `payment-operations.test.mjs`, `vnpay-scheduler.test.mjs` | Hai lần chạy Windows tự động: Not run khi chưa được phép/cấu hình |
| FR-PAY-07 | `payment-review.test.mjs`, `orders.test.mjs`, `vnpay-admin-operations.spec.ts` | Luồng tự động dùng dữ liệu giả; không chứng minh refund thật |
