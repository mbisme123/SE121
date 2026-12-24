# LLM Self-Healing Event Tests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng prototype Playwright tự phục hồi locator bằng LLM cho giao diện storefront sau khi tạo Event giảm giá, có validation chống heal nhầm và báo cáo đo lường phục vụ đồ án.

**Architecture:** Playwright thử locator gốc trước; khi thất bại, candidate extractor tạo tối đa 30 phần tử đã rút gọn và gắn ID tạm. LLM chỉ chọn một candidate ID theo intent, validator kiểm tra lại bằng quy tắc xác định trước rồi engine mới trả locator cho test; assertion nghiệp vụ vẫn giữ nguyên.

**Tech Stack:** Next.js 16.4.6, React 19, TypeScript 5, Node.js 24 `fetch`, Playwright 1.64.1, Node test runner, MySQL test fixture, Gemini API qua endpoint HTTP tương thích OpenAI.

**Spec:** `docs/superpowers/specs/2026-11-24-llm-self-healing-event-tests-design.md`

## Global Constraints

- Đọc guide phù hợp trong `node_modules/next/dist/docs/` trước khi sửa code Next.js; prototype MVP không sửa `app/page.tsx` nếu DOM mutation trong Playwright đủ dùng.
- Giữ nguyên `project-support/e2e/sale-events-storefront.spec.ts` làm baseline.
- Không thêm test framework hoặc dependency LLM SDK; dùng `fetch` và adapter nhỏ gọi Gemini API.
- Không gửi full DOM, cookie, token, input password hoặc secret tới LLM.
- Không tự sửa source test trong MVP và không thay đổi assertion nghiệp vụ sau healing.
- Mỗi lỗi locator chỉ gọi LLM tối đa một lần, timeout mặc định 15 giây, confidence mặc định `0.80`.
- Chromium E2E chạy tuần tự trên database test; không dùng production database.

## Review Focus

- LLM trả JSON sai, timeout hoặc HTTP lỗi: test phải fail có mã nguyên nhân, không treo và không retry vô hạn — Task 3 và 5 có test.
- DOM chứa nội dung giống prompt injection: nội dung chỉ là dữ liệu candidate, LLM không được chọn candidate ngoài allowlist — Task 2 và 3 có test.
- Candidate biến mất hoặc trở thành hidden sau khi LLM trả lời: validator phải từ chối — Task 4 có test.
- Có hai mức giá giống nhau hoặc distractor ngoài product card: scope/expected text phải ngăn heal nhầm — Task 4 và 7 có test.
- Giá nghiệp vụ sai nhưng locator mới hợp lệ: assertion phải báo `BUSINESS_FAIL`, không báo healing thành công — Task 7 có test.

---

## File map

### Tạo mới

- `project-support/self-healing/types.ts` — các contract dùng chung và error codes.
- `project-support/self-healing/config.ts` — đọc/validate biến môi trường.
- `project-support/self-healing/candidate-extractor.ts` — trích xuất, sanitize và gắn candidate ID.
- `project-support/self-healing/llm-client.ts` — interface, fake client và HTTP client tương thích OpenAI.
- `project-support/self-healing/prompt.ts` — system/user prompt và parser JSON.
- `project-support/self-healing/locator-validator.ts` — validation candidate trước khi dùng.
- `project-support/self-healing/heal-locator.ts` — orchestration locator gốc → extraction → LLM → validation.
- `project-support/self-healing/reporter.ts` — JSONL/JSON report đã loại secret.
- `project-support/self-healing/event-mutations.ts` — các mutation giao diện Event có kiểm soát.
- `project-support/self-healing/index.ts` — public exports.
- `project-support/tests/self-healing-config.test.mjs`
- `project-support/tests/self-healing-candidates.test.mjs`
- `project-support/tests/self-healing-llm.test.mjs`
- `project-support/tests/self-healing-validator.test.mjs`
- `project-support/tests/self-healing-reporter.test.mjs`
- `project-support/e2e/self-healing-event.spec.ts`
- `scripts/check-self-healing-llm.mjs` — kiểm tra cấu hình, kết nối và schema phản hồi của LLM thật.
- `scripts/summarize-self-healing.mjs` — tổng hợp metrics từ report.
- `project-support/docs/self-healing.md` — hướng dẫn thiết lập và chạy demo.

### Sửa

- `.env.example` — thêm biến môi trường không chứa secret.
- `.gitignore` — bỏ qua report raw và artifact self-healing.
- `package.json` — thêm lệnh targeted test, demo và summarize.
- `README.md` — liên kết tài liệu self-healing và lệnh chạy.

## Task 1: Contracts và cấu hình an toàn

**Files:**
- Create: `project-support/self-healing/types.ts`
- Create: `project-support/self-healing/config.ts`
- Test: `project-support/tests/self-healing-config.test.mjs`
- Modify: `.env.example`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `HealingAction`, `HealingStatus`, `HealingRequest`, `CandidateElement`, `HealingDecision`, `HealingOutcome`, `HealingError`, `LlmClient`, `SelfHealingConfig`, `loadSelfHealingConfig(env)`.

- [ ] **Step 1: Viết failing tests cho config**

Test `loadSelfHealingConfig` với các assertion: mặc định mode `off`, threshold `0.80`, timeout `15000`; mode `heal` thiếu base URL/model/API key phải ném error; threshold ngoài `[0,1]` bị từ chối; error không chứa giá trị API key.

- [ ] **Step 2: Chạy test config để xác nhận RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-config.test.mjs`

Expected: FAIL vì module/config chưa tồn tại.

- [ ] **Step 3: Định nghĩa contract trong `types.ts`**

Chữ ký bắt buộc:

```ts
export type HealingAction = "locate" | "click" | "fill";
export type HealingStatus = "PASS" | "HEALED" | "FAIL" | "FALSE_HEALING" | "BUSINESS_FAIL";
export interface LlmClient { decide(request: LlmDecisionRequest): Promise<HealingDecision>; }
export class HealingError extends Error { constructor(code: HealingErrorCode, message: string, cause?: unknown); }
```

`HealingRequest` phải có `testId`, `intent`, `action`, `originalLocator` và optional `expectedText`, `textMatch`, `expectedTag`, `expectedRole`, `scopeLocator`.

- [ ] **Step 4: Implement `loadSelfHealingConfig(env: NodeJS.ProcessEnv): SelfHealingConfig`**

Đọc sáu biến trong spec; không đưa API key vào thông báo lỗi hoặc object có thể serialize trực tiếp. `observe` và `heal` yêu cầu đủ cấu hình LLM; `off` không yêu cầu.

- [ ] **Step 5: Cập nhật `.env.example` và `.gitignore`**

Thêm tên biến với giá trị mẫu không bí mật; ignore `project-support/self-healing-results/` và file report raw.

- [ ] **Step 6: Chạy test config để xác nhận GREEN**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-config.test.mjs`

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add project-support/self-healing/types.ts project-support/self-healing/config.ts project-support/tests/self-healing-config.test.mjs .env.example .gitignore
git commit -m "feat: define self-healing contracts and config"
```

## Task 2: Candidate extraction và sanitization

**Files:**
- Create: `project-support/self-healing/candidate-extractor.ts`
- Test: `project-support/tests/self-healing-candidates.test.mjs`

**Interfaces:**
- Consumes: `CandidateElement`, `HealingRequest` từ Task 1.
- Produces: `extractCandidates(page: Page, request: HealingRequest, options?: { limit?: number }): Promise<CandidateExtraction>` và `clearCandidateMarkers(page: Page): Promise<void>`.

- [ ] **Step 1: Viết failing unit/browser-component tests cho extractor**

Dùng một trang Playwright `setContent` nhỏ để khẳng định: chỉ visible candidates được lấy; tối đa 30; password value/cookie/script/style không xuất hiện; text dài bị cắt; mỗi phần tử có ID duy nhất; expected text được xếp trước; prompt-injection text chỉ nằm trong trường `text`, không thay đổi cấu trúc request.

- [ ] **Step 2: Chạy test để xác nhận RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-candidates.test.mjs`

Expected: FAIL vì extractor chưa tồn tại.

- [ ] **Step 3: Implement selector tập ứng viên và sanitizer**

Selector bao gồm interactive elements cùng `del`, `strong`, `[class*='price']`, `[class*='sale']`, `[class*='event']`. Allowlist attributes: `id`, `class`, `role`, `aria-label`, `name`, `type`, `placeholder`, `data-testid`, `href` đã bỏ query nhạy cảm.

- [ ] **Step 4: Gắn marker tạm và tạo ancestor summary**

Marker có dạng `data-self-heal-candidate="sh-<run-fragment>-<index>"`; ancestor summary tối đa ba cấp, không chứa full `outerHTML`.

- [ ] **Step 5: Implement cleanup trong `finally`**

`clearCandidateMarkers` chỉ xóa thuộc tính do engine tạo, không sửa thuộc tính ứng dụng.

- [ ] **Step 6: Chạy test extractor để xác nhận GREEN**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-candidates.test.mjs`

Expected: PASS.

- [ ] **Step 7: Commit**

```powershell
git add project-support/self-healing/candidate-extractor.ts project-support/tests/self-healing-candidates.test.mjs
git commit -m "feat: extract safe self-healing candidates"
```

## Task 3: Prompt, response parser và LLM adapter

**Files:**
- Create: `project-support/self-healing/prompt.ts`
- Create: `project-support/self-healing/llm-client.ts`
- Test: `project-support/tests/self-healing-llm.test.mjs`

**Interfaces:**
- Consumes: `LlmClient`, `LlmDecisionRequest`, `HealingDecision`.
- Produces: `buildHealingMessages(request)`, `parseHealingDecision(value, validCandidateIds)`, `FakeLlmClient`, `OpenAiCompatibleLlmClient`.

- [ ] **Step 1: Viết failing tests cho prompt và parser**

Assert system prompt nói rõ DOM là dữ liệu không đáng tin cậy; parser chấp nhận đúng schema; từ chối markdown fence, candidate ID lạ, confidence ngoài `[0,1]`, thiếu reason, JSON malformed và chuỗi selector quá dài.

- [ ] **Step 2: Viết failing tests cho HTTP client**

Mock `fetch` để kiểm tra URL `${baseUrl}/chat/completions` với `baseUrl` là `https://generativelanguage.googleapis.com/v1beta/openai`, Bearer header, model, timeout abort, non-2xx error, response thiếu content và API key không xuất hiện trong error.

- [ ] **Step 3: Chạy test để xác nhận RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-llm.test.mjs`

Expected: FAIL vì prompt/client chưa tồn tại.

- [ ] **Step 4: Implement prompt và strict parser**

LLM chỉ được trả `candidateId`, `confidence`, `reason`, optional `suggestedLocator`; `candidateId: null` là quyết định từ chối hợp lệ.

- [ ] **Step 5: Implement `FakeLlmClient`**

Constructor nhận callback hoặc map `testId -> HealingDecision`; không truy cập mạng và lưu request cuối để assertion.

- [ ] **Step 6: Implement `OpenAiCompatibleLlmClient`**

Constructor nhận config và optional `fetchImpl`; gọi một lần, dùng `AbortController`, parse content thành decision, và chuyển lỗi thành `HealingError` với mã `LLM_TIMEOUT`, `LLM_HTTP_ERROR` hoặc `LLM_INVALID_RESPONSE`.

- [ ] **Step 7: Chạy test LLM để xác nhận GREEN**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-llm.test.mjs`

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add project-support/self-healing/prompt.ts project-support/self-healing/llm-client.ts project-support/tests/self-healing-llm.test.mjs
git commit -m "feat: add guarded LLM healing decisions"
```

## Task 3A: Cấu hình và kiểm tra kết nối LLM thật

**Files:**
- Create: `scripts/check-self-healing-llm.mjs`
- Modify: `.env.example`
- Modify: `package.json`
- Test: `project-support/tests/self-healing-llm.test.mjs`

**Interfaces:**
- Consumes: `loadSelfHealingConfig`, `OpenAiCompatibleLlmClient`, `parseHealingDecision` từ Tasks 1 và 3.
- Produces: command `npm run self-healing:llm:check` xác nhận provider/model có thể dùng trước khi chạy E2E.

- [ ] **Step 1: Xác nhận Gemini model cho lần demo**

Provider là Google Gemini API, base URL là `https://generativelanguage.googleapis.com/v1beta/openai`, model mẫu là `gemini-3.8-flash`. Kiểm tra model này xuất hiện trong Google AI Studio và tài khoản được phép gọi; nếu không, chọn model Flash khả dụng được Google công bố rồi ghi lại chính xác model ID trong report đồ án.

- [ ] **Step 2: Tạo API credential ở provider**

Tạo hoặc xem key tại [Google AI Studio API Keys](https://aistudio.google.com/apikey). Credential chỉ được lưu trong `.env.local`. Không dán key vào source, `package.json`, PowerShell history dùng chung, report hoặc screenshot đồ án.

- [ ] **Step 3: Thêm cấu hình thật vào `.env.local`**

```dotenv
SELF_HEALING_MODE=heal
SELF_HEALING_LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
SELF_HEALING_LLM_API_KEY=<Gemini-API-key-from-Google-AI-Studio>
SELF_HEALING_LLM_MODEL=gemini-3.8-flash
SELF_HEALING_CONFIDENCE=0.80
SELF_HEALING_LLM_TIMEOUT_MS=15000
```

Không commit `.env.local`. `.env.example` chỉ chứa placeholder tương ứng.

- [ ] **Step 4: Viết failing test cho health-check behavior**

Mock client để assert: thiếu env fail trước khi gọi mạng; request kiểm tra có hai candidate đơn giản; output chỉ gồm provider host đã rút gọn, model, status và latency; output/error không chứa API key hoặc Authorization header.

- [ ] **Step 5: Implement `scripts/check-self-healing-llm.mjs`**

Script đọc `.env.local` bằng `node --env-file-if-exists`, gọi Gemini qua `POST https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` đúng một lần với intent “Chọn nút gửi biểu mẫu”, xác nhận candidate trả về thuộc allowlist và exit khác 0 khi config/network/schema sai.

- [ ] **Step 6: Thêm command kiểm tra vào `package.json`**

```json
"self-healing:llm:check": "node --env-file-if-exists=.env.local --experimental-strip-types scripts/check-self-healing-llm.mjs"
```

- [ ] **Step 7: Chạy kiểm tra cấu hình**

Run: `npm run self-healing:llm:check`

Expected: in `LLM connection: PASS`, model ID và latency; không in secret. Nếu FAIL, dừng tại đây và sửa base URL/model/key trước khi chạy E2E.

- [ ] **Step 8: Chạy lại unit tests LLM**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-llm.test.mjs`

Expected: PASS và không có request mạng thật trong unit tests.

- [ ] **Step 9: Commit code cấu hình, không commit credential**

```powershell
git add scripts/check-self-healing-llm.mjs project-support/tests/self-healing-llm.test.mjs .env.example package.json
git commit -m "chore: add LLM configuration health check"
```

## Task 4: Locator validator

**Files:**
- Create: `project-support/self-healing/locator-validator.ts`
- Test: `project-support/tests/self-healing-validator.test.mjs`

**Interfaces:**
- Consumes: `HealingRequest`, `HealingDecision`, `CandidateExtraction`.
- Produces: `validateHealingDecision(page: Page, request: HealingRequest, extraction: CandidateExtraction, decision: HealingDecision, threshold: number): Promise<ValidatedCandidate>`.

- [ ] **Step 1: Viết failing tests cho validation matrix**

Bao phủ: candidate hợp lệ; ID ngoài list; confidence thấp; hidden; bị xóa sau decision; duplicate marker; action `fill` trên `div`; action `click` trên text thuần; exact/contains text; expected role/tag; hai giá giống nhau nhưng một giá ngoài scope.

- [ ] **Step 2: Chạy test để xác nhận RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-validator.test.mjs`

Expected: FAIL vì validator chưa tồn tại.

- [ ] **Step 3: Implement validation theo thứ tự xác định**

Kiểm tra schema/ID → threshold → existence/uniqueness → visibility → action compatibility → expected tag/role → expected text → scope relationship. Mỗi thất bại có error code riêng để báo cáo.

- [ ] **Step 4: Chạy test validator để xác nhận GREEN**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-validator.test.mjs`

Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add project-support/self-healing/locator-validator.ts project-support/tests/self-healing-validator.test.mjs
git commit -m "feat: validate healed Playwright locators"
```

## Task 5: Healing engine và report lifecycle

**Files:**
- Create: `project-support/self-healing/heal-locator.ts`
- Create: `project-support/self-healing/reporter.ts`
- Create: `project-support/self-healing/index.ts`
- Test: `project-support/tests/self-healing-reporter.test.mjs`
- Extend: `project-support/tests/self-healing-validator.test.mjs`

**Interfaces:**
- Consumes: config, extractor, `LlmClient`, validator.
- Produces: `healLocator(page: Page, request: HealingRequest, options: HealingOptions): Promise<HealingOutcome>`, `JsonHealingReporter.record(event)`, public exports.

- [ ] **Step 1: Viết failing engine tests**

Assert: locator gốc duy nhất/visible trả `PASS` và không gọi LLM; locator thiếu ở mode `off` fail; `observe` ghi decision nhưng không trả healed locator; `heal` gọi LLM đúng một lần; mọi đường đi đều cleanup marker; timeout/invalid response được giữ nguyên error code.

- [ ] **Step 2: Viết failing reporter tests**

Assert report có run/test ID, status, timings, decision, validation và mutation; redact key/token/cookie/password; tạo thư mục an toàn; nhiều record không ghi đè nhau; lỗi ghi report không biến test nghiệp vụ thành Pass.

- [ ] **Step 3: Chạy tests để xác nhận RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-validator.test.mjs project-support/tests/self-healing-reporter.test.mjs`

Expected: FAIL vì engine/reporter chưa tồn tại.

- [ ] **Step 4: Implement `healLocator` orchestration**

Đo riêng `originalLookupMs`, `extractionMs`, `llmMs`, `validationMs`; dùng `try/finally` cleanup; chỉ trả locator marker sau validator; không thực hiện click/fill bên trong resolver.

- [ ] **Step 5: Implement reporter và redaction**

Mặc định ghi vào `project-support/self-healing-results/<run-id>/<test-id>.json`; filename phải được sanitize, ghi UTF-8, không chứa DOM đầy đủ.

- [ ] **Step 6: Export API công khai qua `index.ts`**

Chỉ export contract, config loader, clients, `healLocator`, reporter; mutation helpers không thuộc API production.

- [ ] **Step 7: Chạy tests để xác nhận GREEN**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-*.test.mjs`

Expected: PASS.

- [ ] **Step 8: Commit**

```powershell
git add project-support/self-healing project-support/tests/self-healing-validator.test.mjs project-support/tests/self-healing-reporter.test.mjs
git commit -m "feat: orchestrate and report locator healing"
```

## Task 6: Controlled Event mutations và E2E đầu tiên

**Files:**
- Create: `project-support/self-healing/event-mutations.ts`
- Create: `project-support/e2e/self-healing-event.spec.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `healLocator`, `FakeLlmClient`, reporter.
- Produces: `applyEventMutation(page: Page, mutation: EventMutation): Promise<void>` và targeted E2E `test:self-healing`.

- [ ] **Step 1: Viết E2E baseline trong file mới**

Tái sử dụng setup API của Event test hiện tại: login Admin, lấy sản phẩm đầu tiên, tạo Event giảm 25%, clear cookies, mở storefront qua `eventId`, và xóa Event trong `finally`. Không copy assertion không liên quan đến self-healing.

- [ ] **Step 2: Thêm test RED cho mutation `tag-and-class`**

Sau render, mutation đổi `.product-card` → `.discount-product`, `.price` → `.event-pricing`, `del` → `span.previous-price`; xác nhận locator `.product-card .price del` có count 0 trước khi gọi engine.

- [ ] **Step 3: Chạy targeted E2E để xác nhận RED**

Run: `npx playwright test --config project-support/playwright.config.ts --project=chromium project-support/e2e/self-healing-event.spec.ts`

Expected: FAIL tại locator cũ hoặc helper mutation chưa tồn tại.

- [ ] **Step 4: Implement mutation helper**

Mutation phải giữ nguyên text giá, product identity và hành vi click; gắn `data-self-heal-mutation` để report biết scenario; chỉ chạy khi test gọi trực tiếp.

- [ ] **Step 5: Dùng fake LLM để heal giá gốc**

Request:

```ts
{
  testId: "SH-EVT-001",
  intent: "Giá gốc bị gạch ngang của sản phẩm thuộc Event giảm giá",
  action: "locate",
  originalLocator: ".product-card .price del",
  expectedText: money(product.price),
  textMatch: "contains"
}
```

Fake client chọn candidate có class `previous-price`; assertion cuối kiểm tra đúng giá gốc. Kết quả phải là `HEALED`.

- [ ] **Step 6: Thêm script package**

`test:self-healing` chạy file E2E Chromium; không ghi API key trong command.

- [ ] **Step 7: Chạy targeted E2E để xác nhận GREEN**

Run: `npm run test:self-healing`

Expected: `SH-EVT-001` PASS với report status `HEALED`.

- [ ] **Step 8: Chạy baseline Event test**

Run: `npx playwright test --config project-support/playwright.config.ts --project=chromium project-support/e2e/sale-events-storefront.spec.ts`

Expected: baseline vẫn PASS.

- [ ] **Step 9: Commit**

```powershell
git add project-support/self-healing/event-mutations.ts project-support/e2e/self-healing-event.spec.ts package.json
git commit -m "test: prove Event locator self-healing"
```

## Task 7: Mutation matrix, false-healing và business defects

**Files:**
- Modify: `project-support/self-healing/event-mutations.ts`
- Modify: `project-support/e2e/self-healing-event.spec.ts`

**Interfaces:**
- Consumes: engine/reporting từ Task 5 và Event fixture từ Task 6.
- Produces: kết quả có phân loại cho sáu mutation trong spec.

- [ ] **Step 1: Thêm table-driven tests RED cho mutation matrix**

Các test ID: `SH-EVT-002 class-only`, `SH-EVT-003 nested-layout`, `SH-EVT-004 semantic-label`, `SH-EVT-005 distractor`, `SH-EVT-006 business-defect`.

- [ ] **Step 2: Implement từng mutation tối thiểu**

Mỗi mutation chỉ thay một nhóm đặc tính đã mô tả trong spec; không thay API response hoặc database, ngoại trừ `business-defect` chỉ đổi text giá trong DOM để chứng minh assertion bắt lỗi.

- [ ] **Step 3: Thêm anti-false-healing assertions**

`distractor` thêm cùng giá ở ngoài product card; fake LLM cố chọn distractor phải bị validator từ chối. Sau đó fake LLM chọn candidate trong scope mới được `HEALED`.

- [ ] **Step 4: Thêm business defect assertion**

Locator mới hợp lệ nhưng expected price sai phải kết thúc `BUSINESS_FAIL`; report không được ghi trạng thái thành công.

- [ ] **Step 5: Chạy mutation matrix**

Run: `npm run test:self-healing`

Expected: positive mutations heal đúng; distractor sai bị từ chối; business defect được phát hiện; toàn suite exit 0 vì expected failures được assert bằng `rejects`/error code.

- [ ] **Step 6: Commit**

```powershell
git add project-support/self-healing/event-mutations.ts project-support/e2e/self-healing-event.spec.ts
git commit -m "test: cover Event healing mutation matrix"
```

## Task 8: Real-LLM demo gate

**Files:**
- Modify: `project-support/e2e/self-healing-event.spec.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `OpenAiCompatibleLlmClient`, environment config.
- Produces: opt-in E2E project/test block `@real-llm` và command `demo:self-healing`.

- [ ] **Step 1: Thêm test opt-in bị skip khi thiếu env**

Test chỉ chạy khi `SELF_HEALING_MODE=heal` và đủ base URL/model/key; CI mặc định không gọi mạng.

- [ ] **Step 2: Bắt buộc health check đạt trước real E2E**

Run: `npm run self-healing:llm:check`

Expected: `LLM connection: PASS`. Không chạy demo nếu check này thất bại.

- [ ] **Step 3: Thêm test real LLM cho `tag-and-class` và `semantic-label`**

Không hardcode candidate ID; LLM phải tự chọn từ request. Assertion kiểm tra outcome `HEALED`, đúng expected text/role và report có model/latency.

- [ ] **Step 4: Thêm command demo**

`demo:self-healing` reset test DB nếu cần, chạy test app và targeted Chromium theo pattern `@real-llm`. Command phải fail sớm với hướng dẫn nếu thiếu env.

- [ ] **Step 5: Chạy fake suite để bảo đảm không cần mạng**

Run: `npm run test:self-healing`

Expected: PASS, real-LLM tests SKIP.

- [ ] **Step 6: Chạy demo thật khi đã cấu hình API**

Run: `npm run demo:self-healing`

Expected: hai test `@real-llm` PASS hoặc tạo failure report có mã rõ ràng; không có secret trong stdout/report.

- [ ] **Step 7: Commit**

```powershell
git add project-support/e2e/self-healing-event.spec.ts package.json
git commit -m "feat: add opt-in real LLM healing demo"
```

## Task 9: Metrics, tài liệu và full verification

**Files:**
- Create: `scripts/summarize-self-healing.mjs`
- Create: `project-support/docs/self-healing.md`
- Modify: `package.json`
- Modify: `README.md`

**Interfaces:**
- Consumes: report schema từ Task 5.
- Produces: `npm run self-healing:summary [-- report-dir]` và hướng dẫn tái lập thí nghiệm.

- [ ] **Step 1: Viết failing tests cho metric calculations trong script**

Fixture report nhỏ phải cho kết quả chính xác cho Healing Success Rate, False Healing Rate, refusal accuracy, median, p95 và average tokens; report thiếu optional token usage vẫn tổng hợp được.

- [ ] **Step 2: Implement summary script**

Xuất cả bảng console và JSON summary; không đọc ngoài report directory đã resolve/validate; không tính `PASS` baseline vào mẫu số healing.

- [ ] **Step 3: Viết tài liệu chạy**

Tài liệu bao gồm kiến trúc, biến môi trường, cách chạy fake demo, real demo, cách tạo mutation mới, ý nghĩa năm status, giới hạn và cách diễn giải metrics. README chỉ liên kết ngắn tới tài liệu này.

- [ ] **Step 4: Chạy unit tests self-healing**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-*.test.mjs`

Expected: PASS.

- [ ] **Step 5: Chạy toàn bộ Node/MySQL tests**

Run: `npm test`

Expected: toàn bộ tests PASS.

- [ ] **Step 6: Chạy typecheck**

Run: `npm run typecheck`

Expected: exit 0.

- [ ] **Step 7: Chạy production build**

Run: `npm run build`

Expected: exit 0.

- [ ] **Step 8: Chạy baseline và self-healing Chromium**

Run: `npx playwright test --config project-support/playwright.config.ts --project=chromium project-support/e2e/sale-events-storefront.spec.ts project-support/e2e/self-healing-event.spec.ts`

Expected: baseline và fake self-healing suite PASS; real LLM SKIP nếu chưa có env.

- [ ] **Step 9: Kiểm tra secret và generated artifacts**

Run: `git status --short` và tìm chuỗi API key test trong tracked files.

Expected: không có `.env.local`, report raw, Playwright output hoặc key trong staged/tracked files.

- [ ] **Step 10: Tạo summary mẫu và lưu bằng chứng**

Run: `npm run self-healing:summary`

Expected: JSON summary có mẫu số, healing success, false healing, latency và model distribution.

- [ ] **Step 11: Commit**

```powershell
git add scripts/summarize-self-healing.mjs project-support/docs/self-healing.md package.json README.md
git commit -m "docs: document and measure self-healing tests"
```

## Final acceptance run

- [ ] `npm test` — PASS.
- [ ] `npm run typecheck` — PASS.
- [ ] `npm run build` — PASS.
- [ ] Baseline Event Chromium — PASS.
- [ ] Fake-LLM mutation matrix — PASS.
- [ ] Real-LLM demo — PASS khi credentials được cung cấp; nếu chưa có, SKIP được ghi rõ và không được tuyên bố đã xác minh.
- [ ] Report không có secret/full DOM và summary phân biệt đúng năm trạng thái.
- [ ] Git diff không sửa baseline test để né assertion và không chứa generated artifacts.

