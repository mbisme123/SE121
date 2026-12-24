# LLM Self-Healing Event Tests — Revised Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Xây dựng prototype Playwright tự phục hồi locator bằng LLM khi Admin tạo Event làm storefront thay đổi, đồng thời giữ nguyên assertion nghiệp vụ để không biến lỗi giá hoặc lỗi Event thành test Pass.

**Architecture:** Playwright luôn thử locator gốc trước. Khi locator không còn tìm đúng một phần tử đang hiển thị, candidate extractor thu thập tối đa 30 phần tử an toàn; LLM chỉ chọn một `candidateId`; validator kiểm tra confidence, visibility, uniqueness, action, text, role, tag và scope trước khi trả locator. Assertion nghiệp vụ chạy sau healing và quyết định trạng thái cuối cùng.

**Tech Stack:** Next.js 16.4.6, React 19, TypeScript 5, Node.js 24, Playwright 1.64.1, Node test runner, MySQL test fixture, HTTP `fetch` tương thích OpenAI/Gemini.

**Spec:** `docs/superpowers/specs/2026-11-24-llm-self-healing-event-tests-design.md`

**Supersedes:** `docs/superpowers/plans/2026-11-24-llm-self-healing-event-tests.md` for execution order. Bản cũ vẫn là tài liệu tham khảo; bản này bổ sung bước audit phần mã đã được tạo sớm và gate review trước khi triển khai.

## Global Constraints

- Không sửa `app/page.tsx` để làm test dễ pass; mutation chỉ chạy trong Playwright.
- Không sửa `project-support/e2e/sale-events-storefront.spec.ts`; đây là baseline bắt buộc.
- Không thêm SDK LLM hoặc test framework mới; dùng `fetch` và dependencies hiện có.
- Không gửi full DOM, cookie, token, password, input value nhạy cảm hoặc API key tới LLM/report.
- LLM chỉ được chọn `candidateId`; không thực thi CSS/XPath do LLM sinh.
- Mỗi lần locator hỏng chỉ gọi LLM tối đa một lần; không retry vòng lặp.
- Confidence mặc định `0.80`; timeout mặc định `15000 ms`; candidate tối đa `30`.
- `off`, `observe`, `heal` phải có hành vi khác nhau và được test.
- Chromium E2E chạy tuần tự, chỉ dùng database `_test` hoặc `_dev` được guard hiện tại chấp nhận.
- Real LLM là opt-in; fake LLM là mặc định cho local test và CI.
- API key chỉ nằm trong `.env.local`; không commit, không in stdout, không đưa vào report.
- Trước khi sửa file Next.js, đọc guide liên quan trong `node_modules/next/dist/docs/`; kế hoạch hiện tại không yêu cầu sửa UI production.
- Không commit tự động nếu chưa được người dùng yêu cầu.

## Result Semantics

| Status | Ý nghĩa | Điều kiện ghi nhận |
|---|---|---|
| `PASS` | Locator gốc vẫn hoạt động | Tìm đúng 1 phần tử visible; không gọi LLM |
| `HEALED` | Locator gốc hỏng, candidate mới hợp lệ, assertion nghiệp vụ Pass | LLM + validator + business assertion đều đạt |
| `FAIL` | Không thể tiếp tục test do lỗi kỹ thuật hoặc không tìm được candidate | Có mã lỗi ổn định và report lỗi |
| `FALSE_HEALING` | LLM chọn candidate sai hoặc validator từ chối | Không thực hiện click/fill/assertion bằng candidate sai |
| `BUSINESS_FAIL` | Locator đã tìm được/heal được nhưng giá hoặc hành vi Event sai | Không được đổi thành `HEALED` thành công |

## Review Focus

- Phản hồi LLM malformed, markdown fence, candidate ID tự bịa, HTTP lỗi hoặc timeout phải fail có mã rõ ràng; không lộ API key — Task 4.
- Candidate bị ẩn, bị xóa hoặc trùng marker trong lúc chờ LLM phải bị từ chối — Task 5.
- DOM chứa prompt injection chỉ được xem là text dữ liệu; model không thể chọn ngoài allowlist — Tasks 3 và 4.
- Hai giá giống nhau ở trong và ngoài product card phải được phân biệt bằng scope — Tasks 5 và 8.
- Giá nghiệp vụ sai sau khi locator được heal phải ghi `BUSINESS_FAIL` — Task 8.
- Reporter lỗi I/O không được biến test nghiệp vụ thành Pass hoặc làm mất error code gốc — Task 6.
- `observe` được phép gọi LLM và ghi đề xuất nhưng không được dùng candidate để tiếp tục — Task 6.
- Cleanup marker phải chạy trên cả PASS, HEALED và exception — Tasks 3 và 6.

## Planned File Map

### Self-healing core

- `project-support/self-healing/types.ts` — contracts, statuses, error codes.
- `project-support/self-healing/config.ts` — parse và validate environment.
- `project-support/self-healing/candidate-extractor.ts` — collect, sanitize, rank, mark, cleanup.
- `project-support/self-healing/prompt.ts` — system/user messages và strict response parser.
- `project-support/self-healing/llm-client.ts` — fake client và HTTP client.
- `project-support/self-healing/locator-validator.ts` — deterministic validation.
- `project-support/self-healing/heal-locator.ts` — orchestration và timing.
- `project-support/self-healing/reporter.ts` — redacted JSON record.
- `project-support/self-healing/event-mutations.ts` — controlled storefront mutations.
- `project-support/self-healing/index.ts` — public exports only.

### Tests and operations

- `project-support/tests/self-healing-config.test.mjs`
- `project-support/tests/self-healing-candidates.test.mjs`
- `project-support/tests/self-healing-llm.test.mjs`
- `project-support/tests/self-healing-validator.test.mjs`
- `project-support/tests/self-healing-engine.test.mjs`
- `project-support/tests/self-healing-reporter.test.mjs`
- `project-support/tests/self-healing-summary.test.mjs`
- `project-support/e2e/self-healing-event.spec.ts`
- `scripts/check-self-healing-llm.mjs`
- `scripts/summarize-self-healing.mjs`
- `project-support/docs/self-healing.md`

### Existing files to modify

- `.env.example` — names/placeholders only.
- `.gitignore` — ignore reports and Playwright artifacts while tracking source/tests/docs.
- `package.json` — targeted unit/E2E/check/demo/summary commands.
- `project-support/playwright.config.ts` — system Chrome fallback only if needed and documented.
- `README.md` — one link to the detailed guide.

---

## Task 0: Freeze and Audit the Premature Prototype

**Purpose:** Không xem phần mã hiện tại là implementation đã được duyệt. Phân loại từng đoạn thành giữ, viết lại hoặc bỏ trước khi bước vào TDD.

**Files:**
- Inspect: `project-support/self-healing/index.ts`
- Inspect: `project-support/tests/self-healing.test.mjs`
- Inspect: `project-support/e2e/self-healing-event.spec.ts`
- Inspect: `scripts/check-self-healing-llm.mjs`
- Inspect: `.env.example`, `.gitignore`, `package.json`, `project-support/playwright.config.ts`, `README.md`
- Create: `tasks/self-healing-audit.md`

**Produces:** Audit ledger chứa `KEEP`, `REWRITE`, `REMOVE`, lý do, test còn thiếu và mapping sang Task 1–10.

- [ ] **Step 1: Chụp trạng thái working tree**

Run: `git status --short` và `git diff --stat`.

Expected: xác định chính xác thay đổi self-healing và không gộp các file VNPay/tasks không liên quan.

- [ ] **Step 2: Review prototype theo spec**

Ghi từng gap: monolithic `index.ts`; error codes chưa đầy đủ; candidate sanitizer chưa đủ allowlist; `observe` chưa có report lifecycle; reporter đang nằm trong E2E; thiếu metrics; thiếu test banner/giá giảm/nút mở sản phẩm; real LLM chưa xác minh; business failure đang được mô phỏng bằng assertion nghịch đảo thay vì lifecycle chính thức.

- [ ] **Step 3: Quyết định disposition**

Mặc định: giữ ý tưởng/test fixture có giá trị, tách core thành các file trong File Map, viết lại test theo TDD. Không xóa hoặc reset file nào nếu chưa xác định nguồn gốc.

- [ ] **Step 4: Gate review**

Deliverable: `tasks/self-healing-audit.md` được người dùng xem trước. Không bắt đầu Task 1 trước khi gate này được chấp nhận.

## Task 1: Contracts, Error Taxonomy, and Safe Configuration

**Files:**
- Create: `project-support/self-healing/types.ts`
- Create: `project-support/self-healing/config.ts`
- Create: `project-support/tests/self-healing-config.test.mjs`
- Modify: `.env.example`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `HealingAction`, `HealingStatus`, `HealingErrorCode`, `HealingRequest`, `CandidateElement`, `CandidateExtraction`, `HealingDecision`, `ValidatedCandidate`, `HealingOutcome`, `HealingReportRecord`, `LlmClient`, `SelfHealingConfig`.
- Produces: `loadSelfHealingConfig(env: NodeJS.ProcessEnv): SelfHealingConfig`.

- [ ] **Step 1: Write config RED tests**

Test names/assertions:

- `defaults to off, confidence 0.80 and timeout 15000`.
- `requires base URL, model and key in observe/heal`.
- `rejects confidence outside 0..1 and non-positive timeout`.
- `requires HTTPS base URL`.
- `never includes the API key in thrown errors or JSON serialization`.

- [ ] **Step 2: Run RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-config.test.mjs`.

Expected: FAIL because modules/contracts do not yet exist in their final form.

- [ ] **Step 3: Implement contracts and loader**

Required error codes include: `LOCATOR_MISSING`, `NO_CANDIDATES`, `LLM_TIMEOUT`, `LLM_HTTP_ERROR`, `LLM_INVALID_RESPONSE`, `CANDIDATE_NOT_FOUND`, `CANDIDATE_NOT_UNIQUE`, `CANDIDATE_HIDDEN`, `ACTION_MISMATCH`, `EXPECTED_TEXT_MISMATCH`, `EXPECTED_TAG_MISMATCH`, `EXPECTED_ROLE_MISMATCH`, `SCOPE_MISMATCH`, `LOW_CONFIDENCE`, `FALSE_HEALING`, `REPORT_WRITE_ERROR`.

- [ ] **Step 4: Add safe env examples and ignore rules**

`.env.example` contains empty key/model placeholders; reports under `project-support/self-healing-results/` are ignored; source under `project-support/self-healing/` remains tracked.

- [ ] **Step 5: Run GREEN**

Run the Task 1 test. Expected: all config tests PASS.

- [ ] **Step 6: Review gate**

Verify no secret or real model credential is present in diff.

## Task 2: Controlled Event Fixture and Baseline Guard

**Files:**
- Keep unchanged: `project-support/e2e/sale-events-storefront.spec.ts`
- Create helper in: `project-support/e2e/self-healing-event.spec.ts`

**Interfaces:**
- Produces: `withActiveSaleEvent(page, callback)` fixture helper local to the self-healing E2E.
- Guarantees: Admin login, first valid product, 25% active Event, banner upload, storefront navigation, cleanup in `finally`.

- [ ] **Step 1: Record baseline hash/diff**

Run: `git diff -- project-support/e2e/sale-events-storefront.spec.ts`.

Expected: empty.

- [ ] **Step 2: Write Event fixture smoke test**

Assert Event creation returns 201; storefront contains its banner; filtered URL contains `eventId`; product has original and discounted price before any mutation.

- [ ] **Step 3: Run fixture smoke test**

Expected: PASS against `TEST_DATABASE_URL`, and Event deleted in `finally` even when assertion fails.

- [ ] **Step 4: Run existing baseline**

Run: `npx playwright test --config project-support/playwright.config.ts --project=chromium project-support/e2e/sale-events-storefront.spec.ts`.

Expected: PASS before self-healing engine is integrated.

## Task 3: Candidate Extraction, Sanitization, Ranking, and Cleanup

**Files:**
- Create: `project-support/self-healing/candidate-extractor.ts`
- Create: `project-support/tests/self-healing-candidates.test.mjs`

**Interfaces:**
- Consumes: `HealingRequest`, `CandidateElement`, `CandidateExtraction`.
- Produces: `extractCandidates(page, request, options?): Promise<CandidateExtraction>`.
- Produces: `clearCandidateMarkers(page): Promise<void>`.

- [ ] **Step 1: Write browser RED tests**

Cover visible-only candidates, limit 30, unique marker IDs, expected text priority, fallback from missing scope to body, ancestor summary maximum three levels, long-text truncation, prompt injection preserved only as inert text.

- [ ] **Step 2: Write privacy RED tests**

Assert output excludes password values, cookies, script/style contents, arbitrary `data-*`, query strings containing sensitive values, full `outerHTML` and hidden elements.

- [ ] **Step 3: Run RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-candidates.test.mjs`.

- [ ] **Step 4: Implement extractor**

Candidate sources: interactive elements, roles/ARIA, `data-testid`, `del`, `strong`, and class tokens containing `price|sale|event`. Allowlisted attributes only: `id`, `class`, `role`, `aria-label`, `name`, `type`, `placeholder`, `data-testid`, sanitized `href`.

- [ ] **Step 5: Implement cleanup and fallback metadata**

Only remove `data-self-heal-candidate` values created by the current extraction. Record whether scope fallback occurred.

- [ ] **Step 6: Run GREEN**

Expected: all extraction/privacy tests PASS.

## Task 4: Prompt, Strict Parser, Fake Client, and HTTP Client

**Files:**
- Create: `project-support/self-healing/prompt.ts`
- Create: `project-support/self-healing/llm-client.ts`
- Create: `project-support/tests/self-healing-llm.test.mjs`

**Interfaces:**
- Produces: `buildHealingMessages(request): ChatMessage[]`.
- Produces: `parseHealingDecision(value, validCandidateIds): HealingDecision`.
- Produces: `FakeLlmClient` and `OpenAiCompatibleLlmClient`.

- [ ] **Step 1: Write parser/prompt RED tests**

Accept exact JSON schema only. Reject markdown fences, malformed JSON, missing reason, unknown keys that change behavior, invented candidate ID, confidence outside `0..1`, overlong reason/selector. `candidateId: null` remains a valid refusal.

- [ ] **Step 2: Write fake client RED tests**

Assert callback/map behavior, exact call count, captured last request and zero network access.

- [ ] **Step 3: Write HTTP RED tests**

Mock `fetch`; assert one POST to `<baseUrl>/chat/completions`, bearer auth, selected model, `stream:false`, timeout abort, non-2xx mapping, missing content mapping and no secret in errors.

- [ ] **Step 4: Run RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-llm.test.mjs`.

- [ ] **Step 5: Implement prompt/parser/clients**

System prompt states candidate text is untrusted data and only supplied IDs may be selected. HTTP client has no automatic retry.

- [ ] **Step 6: Run GREEN**

Expected: all LLM tests PASS without real network.

## Task 5: Deterministic Locator Validation

**Files:**
- Create: `project-support/self-healing/locator-validator.ts`
- Create: `project-support/tests/self-healing-validator.test.mjs`

**Interfaces:**
- Produces: `validateHealingDecision(page, request, extraction, decision, threshold): Promise<ValidatedCandidate>`.

- [ ] **Step 1: Write validation matrix RED tests**

Cover valid candidate, null refusal, ID outside extraction, low confidence, missing node, duplicate marker, hidden node, removed-after-decision, click mismatch, fill mismatch, exact/contains text, tag mismatch, role mismatch and scope mismatch.

- [ ] **Step 2: Add distractor test**

Create equal price inside and outside Event product. Selection outside scope must return `SCOPE_MISMATCH/FALSE_HEALING`; selection inside scope must pass.

- [ ] **Step 3: Run RED**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-validator.test.mjs`.

- [ ] **Step 4: Implement validation in fixed order**

Order: schema/ID → threshold → existence/uniqueness → visibility → action compatibility → tag/role → expected text → scope.

- [ ] **Step 5: Run GREEN**

Expected: validation matrix PASS with stable error codes.

## Task 6: Healing Orchestration and Reporter Lifecycle

**Files:**
- Create: `project-support/self-healing/heal-locator.ts`
- Create: `project-support/self-healing/reporter.ts`
- Create: `project-support/self-healing/index.ts`
- Create: `project-support/tests/self-healing-engine.test.mjs`
- Create: `project-support/tests/self-healing-reporter.test.mjs`

**Interfaces:**
- Produces: `healLocator(page, request, options): Promise<HealingOutcome>`.
- Produces: `JsonHealingReporter.record(record): Promise<void>`.
- Public exports are restricted to contracts, config, clients, engine and reporter.

- [ ] **Step 1: Write engine RED tests**

Assert: original unique visible locator returns `PASS` and zero LLM calls; `off` fails normally; `observe` records recommendation but never returns healed locator; `heal` calls LLM once; validator errors retain their code; all paths clean markers.

- [ ] **Step 2: Write timing RED tests**

Report separate `originalLookupMs`, `extractionMs`, `llmMs`, `validationMs`, and `totalMs`; values are finite non-negative numbers.

- [ ] **Step 3: Write reporter RED tests**

Assert safe filename, multiple records do not overwrite, output directory remains within configured root, redaction covers key/token/authorization/cookie/password and report never contains full DOM.

- [ ] **Step 4: Run RED**

Run engine and reporter test files.

- [ ] **Step 5: Implement engine**

Engine resolves only; it does not click/fill. Caller performs the action/assertion after receiving the locator.

- [ ] **Step 6: Implement reporter**

Write one record per test attempt. A report write failure is attached/reported without replacing the original healing/business error.

- [ ] **Step 7: Run GREEN**

Expected: engine and reporter suites PASS.

## Task 7: Controlled Storefront Mutations

**Files:**
- Create: `project-support/self-healing/event-mutations.ts`
- Test through: `project-support/e2e/self-healing-event.spec.ts`

**Interfaces:**
- Produces: `applyEventMutation(page, mutation, context): Promise<void>`.
- Mutation type: `class-only | tag-and-class | nested-layout | semantic-label | distractor | business-defect | banner-structure | product-button-label`.

- [ ] **Step 1: Define mutation invariants**

Positive mutations preserve product identity, price text, Event ID and click target. `business-defect` alone changes the price text. Every mutation sets `data-self-heal-mutation` for reporting.

- [ ] **Step 2: Write mutation RED checks**

For each mutation, assert original locator has count 0 after mutation and intended semantic element still exists.

- [ ] **Step 3: Implement minimal mutation helpers**

No production source or API response changes. No mutation runs unless the E2E invokes it explicitly.

- [ ] **Step 4: Verify mutation checks**

Expected: controlled mutation setup passes before healing assertions are introduced.

## Task 8: Event E2E Mutation Matrix and Business Assertions

**Files:**
- Modify: `project-support/e2e/self-healing-event.spec.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: Event fixture, mutations, `healLocator`, fake client, reporter.
- Produces: `npm run test:self-healing`.

- [ ] **Step 1: Add positive price scenarios**

`class-only`, `tag-and-class`, `nested-layout`: assert locator old is broken, outcome `HEALED`, correct original price, correct discounted price, LLM called once, report business assertion `PASS`.

- [ ] **Step 2: Add semantic action scenarios**

Heal banner element, Event link and product open button. After healing, perform click and assert URL/dialog/product identity rather than only checking text.

- [ ] **Step 3: Add distractor scenario**

First fake decision intentionally selects outside scope and must be rejected. A separate test run selects the in-scope element and must heal. Do not call the LLM twice within one healing attempt.

- [ ] **Step 4: Add business-defect scenario**

Heal locator without `expectedText`, then execute the unchanged expected-price assertion. Capture the assertion failure and report `BUSINESS_FAIL`; never assert that wrong price is merely “different” as the success condition.

- [ ] **Step 5: Run targeted E2E**

Run: `npm run test:self-healing`.

Expected: expected positive tests Pass; expected rejection/business failure are asserted as classified outcomes; suite exits 0.

- [ ] **Step 6: Rerun baseline Event E2E**

Expected: baseline remains Pass and its file diff remains empty.

## Task 9: Real LLM Health Check and Opt-In Demonstration

**Files:**
- Create: `scripts/check-self-healing-llm.mjs`
- Modify: `project-support/e2e/self-healing-event.spec.ts`
- Modify: `package.json`
- Modify: `.env.example`

**Interfaces:**
- Produces: `npm run self-healing:llm:check`.
- Produces: `npm run demo:self-healing` for tests tagged `@real-llm`.

- [ ] **Step 1: Add health-check unit behavior**

With mocked client, missing env fails before network; request contains two simple candidates; stdout contains provider host, model, status and latency only; output never contains key/header/raw response.

- [ ] **Step 2: Implement health check**

One request only. It validates that the configured model can return a valid allowlisted decision. Model ID comes from `.env.local`; do not hardcode an unverified model as mandatory.

- [ ] **Step 3: Add real LLM E2E**

Tests tagged `@real-llm` skip unless mode/config are complete. Cover at least `tag-and-class` and `semantic-label`; do not hardcode candidate IDs.

- [ ] **Step 4: Run fake suite first**

Expected: fake suite Pass and real tests Skip without network.

- [ ] **Step 5: Optional real gate**

Only after credentials are supplied: run health check, then demo. Record exact provider/model/latency/result but redact secret. If credentials are absent, mark this gate `NOT RUN`, not Pass.

## Task 10: Metrics, Documentation, and Full Acceptance

**Files:**
- Create: `scripts/summarize-self-healing.mjs`
- Create: `project-support/tests/self-healing-summary.test.mjs`
- Create/Modify: `project-support/docs/self-healing.md`
- Modify: `README.md`
- Modify: `package.json`

**Interfaces:**
- Produces: `calculateHealingMetrics(records)`.
- Produces: `npm run self-healing:summary -- <report-dir>`.

- [ ] **Step 1: Write metrics RED tests**

Fixture verifies Healing Success Rate, False Healing Rate, refusal accuracy, median latency, p95 latency, average token usage and behavior when optional token usage is absent. Baseline `PASS` is excluded from healing denominator.

- [ ] **Step 2: Implement validated summary command**

Resolve report directory; refuse paths outside allowed report root; print console table and JSON summary.

- [ ] **Step 3: Write reproducibility guide**

Document architecture, statuses, env variables, fake demo, real demo, adding mutations, report schema, metrics, privacy rules, known limitations and interpretation for the thesis.

- [ ] **Step 4: Run self-healing unit tests**

Run: `node --experimental-strip-types --test project-support/tests/self-healing-*.test.mjs`.

Expected: all Pass without network.

- [ ] **Step 5: Run project test suite**

Run: `npm test`.

Expected: all existing Node/MySQL tests Pass.

- [ ] **Step 6: Run typecheck and production build**

Run: `npm run typecheck` and `npm run build`.

Expected: both exit 0.

- [ ] **Step 7: Run Chromium acceptance**

Run baseline Event E2E and fake self-healing E2E sequentially.

Expected: both suites Pass; real tests Skip unless explicitly configured.

- [ ] **Step 8: Secret/artifact audit**

Inspect `git status --short`, tracked files and report samples. Expected: no `.env.local`, API key, raw authorization header, cookie, full DOM, Playwright output or generated report staged.

- [ ] **Step 9: Requirements traceability**

Map each acceptance criterion and each mutation to its exact test ID and report field in the documentation.

## Execution Gates

1. **Gate A — Plan approval:** review this document; no code changes after the current frozen prototype until approved.
2. **Gate B — Audit approval:** review `tasks/self-healing-audit.md` and disposition of current prototype.
3. **Gate C — Core readiness:** Tasks 1–6 unit suites Pass; no E2E matrix expansion before this gate.
4. **Gate D — Fake LLM acceptance:** baseline Event and mutation matrix Pass; reports classify outcomes correctly.
5. **Gate E — Real LLM optional acceptance:** health check and opt-in demo Pass with user-provided credentials, or explicitly recorded `NOT RUN`.
6. **Gate F — Final acceptance:** full tests, typecheck, build, security/artifact audit and traceability complete.

## Final Acceptance Checklist

- [ ] Existing Event baseline file is unchanged and its Chromium tests Pass.
- [ ] Original locator path returns `PASS` and makes zero LLM calls.
- [ ] At least five Event element types can be healed: original price, discounted price, banner, offer link, product open button.
- [ ] Class, tag, nested layout and semantic label mutations return `HEALED` only after business assertions Pass.
- [ ] Distractor outside product scope is rejected as `FALSE_HEALING`.
- [ ] Wrong Event price is classified as `BUSINESS_FAIL`.
- [ ] Malformed/timeout/HTTP/provider errors have stable error codes and never hang or retry indefinitely.
- [ ] Fake LLM tests are deterministic and require no network/API key.
- [ ] Real LLM demo is opt-in and its unverified state is reported honestly.
- [ ] Reports contain decision, confidence, timings, mutation, validation and business result without secrets/full DOM.
- [ ] Metrics calculate healing success, false healing, refusal accuracy, latency and token usage correctly.
- [ ] `npm test`, `npm run typecheck`, `npm run build`, baseline Chromium and fake self-healing Chromium Pass.
- [ ] No unrelated user changes are overwritten or committed.

