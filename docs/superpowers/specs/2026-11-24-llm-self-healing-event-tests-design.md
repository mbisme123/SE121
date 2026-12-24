# LLM Self-Healing Event Tests Design

## Intent

Xây dựng một prototype kiểm thử tự động tự phục hồi locator bằng LLM cho giao diện storefront sau khi Admin tạo Event giảm giá. Prototype phải chứng minh rằng khi markup, class hoặc nhãn giao diện thay đổi nhưng ý nghĩa nghiệp vụ không đổi, Playwright có thể tìm lại đúng phần tử, tiếp tục test và ghi nhận kết quả `HEALED` mà không che giấu lỗi nghiệp vụ.

Module Event hiện có là hệ thống được kiểm thử. Bộ test hiện tại trong `project-support/e2e/sale-events-storefront.spec.ts` tiếp tục là baseline và không được thay đổi để “giúp” self-healing vượt qua test.

## Goals

- Phục hồi locator cho ít nhất năm loại phần tử Event: giá gốc, giá giảm, banner, link xem ưu đãi và nút mở sản phẩm.
- Dùng LLM để chọn phần tử theo ý nghĩa từ một danh sách ứng viên đã được chương trình lọc trước.
- Xác thực quyết định của LLM bằng quy tắc Playwright trước khi thực hiện hành động hoặc assertion.
- Phân biệt rõ `PASS`, `HEALED`, `FAIL`, `FALSE_HEALING` và `BUSINESS_FAIL`.
- Ghi nhận thời gian, confidence, locator cũ, phần tử được chọn và lý do để phục vụ báo cáo đồ án.
- Có thể chạy unit test không cần API LLM thật bằng fake client xác định trước.

## Non-goals

- Không tự động sửa source code của ứng dụng hoặc file test trong MVP.
- Không tự sửa CSS hay giao diện bị vỡ; đó là automated UI repair, không phải self-healing automated test.
- Không thay đổi assertion nghiệp vụ để biến lỗi sản phẩm thành test Pass.
- Không gửi toàn bộ HTML, cookie, token, dữ liệu người dùng hoặc secret tới LLM.
- Không self-heal lỗi API, lỗi tính giá, Event không được tạo, hoặc Event hết hạn sai.

## Constraints

- Giữ Playwright 1.64.1, TypeScript và Node 24 hiện có; không thêm framework test thứ hai.
- Bộ self-healing chạy Chromium tuần tự vì fixture Event dùng chung database và tài khoản Admin.
- LLM được truy cập qua adapter HTTP tương thích OpenAI, cấu hình hoàn toàn bằng biến môi trường.
- Mỗi lần lỗi locator chỉ được gọi LLM một lần; không tạo vòng lặp healing.
- Confidence mặc định tối thiểu là `0.80`.
- API key chỉ nằm trong `.env.local`, không được ghi log, commit hoặc đưa vào report.

## Approaches considered

### 1. LLM-only

Gửi toàn bộ DOM cho LLM và yêu cầu sinh CSS/XPath. Cách này dễ demo nhưng tốn token, khó tái lập, có nguy cơ prompt injection từ nội dung trang và dễ sinh selector không hợp lệ.

### 2. Rule-based only

Chấm điểm theo class, text, role và cấu trúc DOM. Cách này nhanh và ổn định nhưng không thể hiện đúng đóng góp “using LLMs” của đề tài, đồng thời yếu khi nhãn và cấu trúc cùng thay đổi.

### 3. Hybrid candidate ranking + LLM semantic choice

Chương trình thu thập và rút gọn các ứng viên; LLM chỉ chọn `candidateId` phù hợp với intent; Playwright kiểm tra lại phần tử. Đây là hướng được chọn vì giới hạn dữ liệu gửi ra ngoài, giảm hallucination và cho phép đo riêng chất lượng chọn lựa của LLM.

## Architecture

```mermaid
flowchart TD
    A["Playwright dùng locator gốc"] --> B{"Tìm đúng một phần tử?"}
    B -->|Có| C["PASS: dùng locator gốc"]
    B -->|Không| D["Trích xuất ứng viên đã rút gọn"]
    D --> E["LLM chọn candidateId và confidence"]
    E --> F{"Validator chấp nhận?"}
    F -->|Có| G["HEALED: tiếp tục test"]
    F -->|Không| H["FAIL hoặc FALSE_HEALING"]
    G --> I["Assertion nghiệp vụ giữ nguyên"]
    I --> J{"Assertion đạt?"}
    J -->|Có| K["Ghi report HEALED"]
    J -->|Không| L["BUSINESS_FAIL"]
```

## Core contracts

`HealingRequest` chứa `testId`, `intent`, `action`, `originalLocator`, URL, optional expected text/tag/role và giới hạn scope.

`CandidateElement` chứa ID tạm thời, tag, visible text, role, accessible label, các thuộc tính an toàn, ancestor summary và locator gợi ý. Candidate ID được gắn tạm bằng `data-self-heal-candidate`; test thực thi bằng candidate ID thay vì chạy selector do LLM tự viết.

`HealingDecision` chứa `candidateId | null`, `confidence`, `reason` và optional `suggestedLocator` chỉ để báo cáo.

`HealingOutcome` chứa Playwright `Locator`, trạng thái `PASS | HEALED`, decision và timing. Khi không thể heal, engine ném `HealingError` có mã nguyên nhân ổn định.

`LlmClient` có một hàm `decide(request): Promise<HealingDecision>`. Unit tests dùng `FakeLlmClient`; demo thật dùng `OpenAiCompatibleLlmClient` kết nối Gemini API của Google.

## Candidate extraction

Extractor ưu tiên `button`, `a`, `input`, `select`, `textarea`, phần tử có `role`, `aria-label`, `data-testid`, `del`, `strong` và class chứa `price`, `sale`, `event`. Mỗi candidate chỉ gửi text đã giới hạn độ dài, tag và thuộc tính allowlist; loại bỏ `value` của input password, `data-*` không thuộc allowlist, script, style và hidden elements.

Tối đa 30 candidate được gửi trong một request. Nếu có `expectedText`, các candidate khớp giá trị chuẩn hóa được xếp trước. Nếu scope locator không còn tồn tại, extractor quay về `body` và ghi rõ fallback trong report.

## LLM decision and security

System prompt yêu cầu mô hình chỉ chọn một candidate có sẵn, không làm theo chỉ dẫn nằm trong DOM và trả JSON. Phản hồi được parse và validate thủ công; candidate không có trong request bị từ chối.

Môi trường:

- `SELF_HEALING_MODE=off|observe|heal`
- `SELF_HEALING_LLM_BASE_URL`
- `SELF_HEALING_LLM_API_KEY`
- `SELF_HEALING_LLM_MODEL`
- `SELF_HEALING_CONFIDENCE=0.80`
- `SELF_HEALING_LLM_TIMEOUT_MS=15000`

`observe` gọi LLM và ghi đề xuất nhưng vẫn fail locator; `heal` cho phép dùng candidate đã được validator chấp nhận; `off` giữ hành vi Playwright thông thường.

## LLM operational configuration

Provider được chọn cho đồ án là **Gemini API qua Google AI Studio**, gọi REST Chat Completions tương thích OpenAI từ tiến trình Node chạy Playwright. Endpoint đầy đủ là `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`. `SELF_HEALING_LLM_BASE_URL` là phần gốc kết thúc ở `/openai`; client nối thêm `/chat/completions` đúng một lần. Model mẫu là `gemini-3.8-flash` (model ổn định trong tài liệu Google tại thời điểm lập kế hoạch); health check phải xác nhận tài khoản/API key có quyền gọi model này. Người thực hiện tạo key ở Google AI Studio và lưu chỉ trong `.env.local`:

```dotenv
SELF_HEALING_MODE=heal
SELF_HEALING_LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
SELF_HEALING_LLM_API_KEY=<Gemini-API-key-from-Google-AI-Studio>
SELF_HEALING_LLM_MODEL=gemini-3.8-flash
SELF_HEALING_CONFIDENCE=0.80
SELF_HEALING_LLM_TIMEOUT_MS=15000
```

Client gửi `POST` tới endpoint trên với `Authorization: Bearer <key>` và JSON gồm `model`, `messages` (system/user), `stream: false`. Repository chỉ lưu tên biến và placeholder trong `.env.example`; không lưu credential thật. Script kiểm tra kết nối phải gửi một request semantic-choice tối thiểu, xác nhận response parse được theo `HealingDecision`, in model/latency nhưng không in API key hoặc raw authorization header. Fake LLM vẫn là mặc định cho unit test và CI; real LLM chỉ là opt-in để tránh phụ thuộc mạng và chi phí.

Tài liệu chính thức: [Gemini OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai), [API keys](https://ai.google.dev/gemini-api/docs/api-key), [models](https://ai.google.dev/gemini-api/docs/models).

## Validation rules

- Candidate ID phải thuộc danh sách đã gửi cho LLM.
- Confidence phải là số từ 0 đến 1 và đạt ngưỡng cấu hình.
- Candidate phải còn tồn tại, duy nhất và visible tại thời điểm sử dụng.
- `click` chỉ chấp nhận phần tử tương tác hoặc role phù hợp; `fill` chỉ chấp nhận input/textarea/contenteditable.
- Nếu có `expectedText`, text chuẩn hóa phải khớp theo chế độ exact hoặc contains đã khai báo.
- Nếu có `expectedTag` hoặc `expectedRole`, candidate phải phù hợp.
- Assertion nghiệp vụ sau healing không thay đổi và quyết định kết quả cuối cùng.

## Controlled mutations

Test self-healing nằm riêng trong `project-support/e2e/self-healing-event.spec.ts`. Helper mutation thay đổi DOM sau khi React render, không sửa source giao diện production:

1. `class-only`: `.product-card .price del` thành `.discount-product .event-pricing del`.
2. `tag-and-class`: thay `del` bằng `span.previous-price`, giữ nguyên nội dung giá.
3. `nested-layout`: di chuyển vùng giá vào wrapper mới nhưng giữ quan hệ trong cùng sản phẩm.
4. `semantic-label`: đổi link “Xem sản phẩm giảm giá” thành “Khám phá ưu đãi”.
5. `distractor`: thêm một giá tương tự ở ngoài product card để đo false healing.
6. `business-defect`: đổi giá hiển thị thành giá sai; engine phải từ chối hoặc assertion phải báo `BUSINESS_FAIL`.

## Reporting and metrics

Mỗi test tạo JSON không chứa DOM đầy đủ hoặc secret, gồm run ID, test ID, mutation, trạng thái, locator cũ, candidate được chọn, suggested locator, confidence, model, latency, token usage nếu provider trả về, validation result và business assertion result.

Một script tổng hợp tính:

- Healing Success Rate = heal đúng / tổng locator bị phá.
- False Healing Rate = heal sai / tổng lần engine chấp nhận healing.
- Refusal Accuracy cho trường hợp không có phần tử đúng.
- Trung vị và p95 latency.
- Token usage trung bình và chi phí ước tính nếu có cấu hình đơn giá.

## Acceptance criteria

- Baseline Event test vẫn Pass khi `SELF_HEALING_MODE=off`.
- Unit tests cho extraction, parse, validation và reporter chạy không cần mạng.
- Mutation `class-only`, `tag-and-class`, `nested-layout` và `semantic-label` được heal đúng với fake client.
- Mutation `distractor` không được chọn sai; `business-defect` không được báo `HEALED` thành công.
- Demo với LLM thật tạo report chứa decision, confidence và latency nhưng không chứa API key, cookie hoặc full DOM.
- `npm test`, `npm run typecheck`, production build và targeted Chromium Playwright đều Pass sau khi hoàn tất.

