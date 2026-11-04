# MySQL 8 Cutover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển FORME từ SQLite sang database MySQL 8 mới, seed lại dữ liệu development/test và giữ nguyên hành vi ứng dụng hiện tại.

**Architecture:** Dùng `mysql2/promise` với pool và transaction async; schema MySQL được quản lý bằng migration SQL đánh số thứ tự. Repository được chuyển tuần tự sang async, HTTP/API giữ nguyên response và mã lỗi. Local/test có MySQL 8 qua Docker Compose hoặc MySQL Server 8 do Workbench quản lý.

**Tech Stack:** Next.js 16.4, TypeScript, Node.js 24+, MySQL 8.0.16+, `mysql2/promise`, Docker Compose tùy chọn, Node test runner, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-29-mysql-cutover-design.md`

## Global Constraints

- Database mới và seed lại; không nhập dữ liệu từ `data/forme.db`.
- Không xóa hoặc sửa các file SQLite cũ.
- Không giữ adapter SQLite/MySQL song song và không thêm ORM.
- Seed mẫu chỉ chạy với database development/test có tên cho phép.
- Giữ nguyên URL, JSON, cookie, quyền, validation và mã HTTP hiện có.
- Giữ transaction của đăng ký/phiên, stale inventory, checkout/idempotency/oversell và hủy/hoàn tồn.
- Không triển khai Event trong kế hoạch này.
- Không commit/push/deploy nếu chưa được yêu cầu.

## Review Focus

- Hai checkout đồng thời cùng biến thể không làm tồn âm; test MySQL thật tại Task 5.
- Replay cùng idempotency key trả đơn cũ trước mọi kiểm tra mới; payload khác trả 409; test tại Task 5.
- Stale inventory update sau checkout/hủy trả `INVENTORY_CHANGED`; test tại Task 4.
- `BIGINT` tiền/timestamp không bị driver làm tròn; test báo cáo tại Task 6.
- Seed/reset từ chối database không mang tên development/test; test tại Task 2.

---

### Task 1: MySQL connection and initial schema

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `compose.yaml`
- Create: `.env.example`
- Create: `database/migrations/001_initial.up.sql`
- Create: `database/migrations/001_initial.down.sql`
- Modify: `lib/database.ts`
- Test: `project-support/tests/mysql-database.test.mjs`

**Interfaces:**
- Produces: `getPool(): Pool`, `withTransaction<T>(work: (connection: PoolConnection) => Promise<T>): Promise<T>`, `runMigrations(pool?: Pool): Promise<void>`.
- Configuration: `DATABASE_URL`, `TEST_DATABASE_URL`; driver configured to preserve `BIGINT` as strings.

- [ ] **Step 1: Write failing connection/schema tests**

Add tests named `MySQL migration creates the current FORME schema and is repeatable` and `MySQL down migration is restricted to an explicit test database`. Assert all current tables, foreign keys/indexes, `utf8mb4`, repeatable up migration and guarded down migration.

- [ ] **Step 2: Run focused test and confirm failure**

Run: `node --experimental-strip-types --test project-support/tests/mysql-database.test.mjs`

Expected: FAIL because MySQL adapter/migrations do not exist.

- [ ] **Step 3: Add dependency, local configuration and migration**

Install `mysql2`; add MySQL 8 service to `compose.yaml` with port 3306 and development-only credentials. Create the initial up/down SQL for all current tables and indexes. Replace SQLite connection code with the async pool/transaction interface; no SQLite compatibility branch.

- [ ] **Step 4: Run focused test**

Run: `docker compose up -d mysql` then the focused test above.

Expected: PASS; running migration twice changes nothing.

### Task 2: Test database lifecycle and safe seed boundary

**Files:**
- Modify: `scripts/prepare-test-db.mjs`
- Modify: `scripts/run-test-app.mjs`
- Modify: `project-support/tests/test-database.test.mjs`
- Modify: `package.json`
- Create: `scripts/reset-test-db.mjs`

**Interfaces:**
- Consumes: `runMigrations`, `TEST_DATABASE_URL` from Task 1.
- Produces: repeatable `npm run db:test:setup` and `npm run db:test:reset` for MySQL only.

- [ ] **Step 1: Rewrite test database expectations first**

Assert setup/reset require `TEST_DATABASE_URL`, refuse database names outside an allow-list suffix such as `_test`/`_dev`, and produce the same deterministic accounts, inventory, history and report totals as current fixtures.

- [ ] **Step 2: Run focused test and confirm failure**

Run: `node --experimental-strip-types --test project-support/tests/test-database.test.mjs`

Expected: FAIL while scripts still use SQLite files and `AUTH_DB_PATH`.

- [ ] **Step 3: Implement MySQL reset and fixture setup**

Reset tables in foreign-key-safe order inside the test database, run migrations, seed fixtures and remove `node:sqlite.backup`/file-copy behavior. Pass `TEST_DATABASE_URL` to the production test app as `DATABASE_URL`.

- [ ] **Step 4: Run setup/reset twice**

Run: `npm run db:test:reset` twice, then the focused test.

Expected: both resets succeed and focused test PASS.

### Task 3: Authentication repositories and callers become async

**Files:**
- Modify: `lib/auth-repository.ts`
- Modify: `lib/auth-service.ts`
- Modify: `lib/backend.ts`
- Modify: `lib/auth-api.ts`
- Modify: `lib/auth-server.ts`
- Modify: `scripts/create-admin.mjs`
- Test: `project-support/tests/auth-api.test.mjs`
- Test: `project-support/tests/auth-concurrency.test.mjs`
- Test: `project-support/tests/backend-services.test.mjs`

**Interfaces:**
- Consumes: MySQL pool/transaction from Task 1.
- Produces: async repository/service methods while preserving HTTP cookies, public user DTO and generic errors.

- [ ] **Step 1: Convert auth tests to await repository/service calls**

Keep exact assertions for public registration, managed account permissions, throttling order, transaction rollback and session rotation.

- [ ] **Step 2: Run focused auth tests and confirm failure**

Run: `node --experimental-strip-types --test project-support/tests/auth*.test.mjs project-support/tests/backend-services.test.mjs`

Expected: FAIL until auth repository and callers are async MySQL.

- [ ] **Step 3: Convert auth SQL and call chain**

Use `INSERT ... ON DUPLICATE KEY UPDATE`, `affectedRows`, transaction connections and `await` through service/API/server helpers. Preserve constant-time unknown-user password verification and login-attempt semantics.

- [ ] **Step 4: Run focused auth tests**

Expected: PASS with no SQLite import in auth/runtime callers.

### Task 4: Inventory, catalog and image repositories become async

**Files:**
- Modify: `lib/inventory-repository.ts`
- Modify: `lib/inventory-service.ts`
- Modify: `lib/inventory-api.ts`
- Modify: `lib/catalog-service.ts`
- Modify: `lib/store-catalog.ts`
- Modify: `scripts/seed-catalog.mjs`
- Test: `project-support/tests/inventory-api.test.mjs`
- Test: `project-support/tests/inventory-concurrency.test.mjs`
- Test: `project-support/tests/inventory-sizes.test.mjs`
- Test: `project-support/tests/catalog.test.mjs`

**Interfaces:**
- Consumes: async MySQL database API and auth service from Tasks 1/3.
- Produces: same inventory/catalog DTO, stable explicit ordering, transactional color/size/image writes and stale-version checks.

- [ ] **Step 1: Convert focused tests to MySQL and add explicit-order assertion**

Assert stable inventory/color/size order without `rowid`, image BLOB round-trip, rollback on color failure, and version conflict after a competing stock change.

- [ ] **Step 2: Run inventory/catalog tests and confirm failure**

Run the four test files above.

- [ ] **Step 3: Convert repository and service chain**

Replace `PRAGMA`, `instr`, `rowid`, `.changes` and SQLite prepare APIs. Use explicit `created_at`/sort columns, MySQL string search behavior, transaction connection propagation and conditional `UPDATE ... WHERE version = ?`.

- [ ] **Step 4: Convert catalog seed and run focused tests**

Expected: PASS; seeding twice does not duplicate sample inventory.

### Task 5: Orders and COD lifecycle preserve concurrency guarantees

**Files:**
- Modify: `lib/order-repository.ts`
- Modify: `lib/orders.ts`
- Modify: `lib/order-api.ts`
- Modify: `lib/order-lifecycle-repository.ts`
- Modify: `lib/order-lifecycle-api.ts`
- Test: `project-support/tests/orders.test.mjs`
- Test: `project-support/tests/order-lifecycle.test.mjs`

**Interfaces:**
- Consumes: transaction API from Task 1 and async auth/catalog/inventory dependencies.
- Produces: async `orderService.place` and `orderLifecycleService.change` with unchanged receipts/errors.

- [ ] **Step 1: Port order tests and add real MySQL concurrency cases**

Assert two simultaneous checkout requests cannot oversell; same key/same payload replays; same key/different payload conflicts; failed line rolls back earlier deductions; cancel retry restores at most once.

- [ ] **Step 2: Run focused order tests and confirm failure**

Run: `node --experimental-strip-types --test project-support/tests/orders.test.mjs project-support/tests/order-lifecycle.test.mjs`

- [ ] **Step 3: Implement MySQL transaction locking**

Use one connection per transaction, lock idempotency/order/inventory rows with `FOR UPDATE`, retain conditional stock updates, use `ON DUPLICATE KEY UPDATE` only where existing semantics are idempotent, and propagate `await` through APIs.

- [ ] **Step 4: Run focused tests repeatedly under concurrency**

Expected: PASS with final stock and receipt counts exact.

### Task 6: History, reports, alerts and seeds become async

**Files:**
- Modify: `lib/order-history-repository.ts`
- Modify: `lib/order-history.ts`
- Modify: `lib/order-history-api.ts`
- Modify: `lib/sales-report-repository.ts`
- Modify: `lib/sales-reports.ts`
- Modify: `lib/sales-report-api.ts`
- Modify: `lib/stock-alert-api.ts`
- Modify: `scripts/seed-orders.mjs`
- Test: `project-support/tests/order-history.test.mjs`
- Test: `project-support/tests/sales-reports.test.mjs`
- Test: `project-support/tests/stock-alerts.test.mjs`
- Test: `project-support/tests/seed-orders.test.mjs`

**Interfaces:**
- Consumes: MySQL pool and async services from prior tasks.
- Produces: unchanged history/report/alert JSON and PDF inputs with exact BigInt arithmetic.

- [ ] **Step 1: Port focused tests and add BIGINT precision assertion**

Keep Vietnam date boundaries, stable pagination, cancelled exclusion, immutable snapshot and PDF totals. Assert values above `Number.MAX_SAFE_INTEGER` fail before JSON/PDF rounding.

- [ ] **Step 2: Run focused tests and confirm failure**

Run the four test files above.

- [ ] **Step 3: Convert queries and aggregation inputs**

Replace `rowid`, SQLite snapshot methods and statement APIs; use explicit ordering and MySQL transaction reads. Convert driver BIGINT strings directly to `BigInt` before arithmetic.

- [ ] **Step 4: Convert order seed and run focused tests**

Expected: PASS; repeated seed preserves existing rows and report totals.

### Task 7: Remove active SQLite references and verify the full application

**Files:**
- Modify: `README.md`
- Modify: `project-support/docs/test-database.md`
- Modify: `project-support/docs/SRS.md`
- Modify: `project-support/docs/backend-architecture.md`
- Modify: `project-support/docs/REQUIREMENTS-TRACEABILITY.md`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: current MySQL setup/runbook and verification evidence.

- [ ] **Step 1: Find remaining active SQLite assumptions**

Run: `rg -n "node:sqlite|DatabaseSync|AUTH_DB_PATH|PRAGMA|BEGIN IMMEDIATE|ON CONFLICT|INSERT OR IGNORE|rowid|SQLite" lib scripts app components project-support/tests README.md project-support/docs`

Expected: only explicitly marked historical migration notes may remain.

- [ ] **Step 2: Update documentation and ignore rules**

Document Workbench/MySQL Server 8 setup, Docker alternative, `DATABASE_URL`/`TEST_DATABASE_URL`, migration/seed/reset commands and the fact that old `.db` files are backups only.

- [ ] **Step 3: Run complete verification**

Run: `npm test`, `npm run typecheck`, `npm run build`, `npm run db:test:reset`, start the test app, then `npm run test:e2e`.

Expected: all commands exit 0 against MySQL test database; no test uses SQLite files or in-memory SQLite.

- [ ] **Step 4: Record evidence and limitations**

Add a new verification run under `project-support/docs/verification/2026-10-29/` with logs, source fingerprint and explicit note that SQLite data was not imported and no production deployment occurred.

## Self-review

- Spec coverage: foundation, schema, auth, inventory/catalog/images, orders/COD, history/reports/alerts, seed/test harness and documentation are assigned; Event is intentionally excluded.
- Type consistency: every repository/service becomes Promise-based; `getPool`, `withTransaction` and `runMigrations` are defined once in Task 1.
- Dependency order: database → test lifecycle → auth → inventory/catalog → orders → read/report paths → cleanup/full verification.
- Risk tests: concurrency, idempotency, stale version, BIGINT and seed safety are attached to their owning tasks.
- Proportion: steps define signatures, commands and required assertions without prescribing full function bodies.
