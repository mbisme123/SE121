# VNPay Sandbox operations — 2026-11-24

Automated verification ran against the isolated MySQL test database and a simulated VNPay gateway using real signature checks. This evidence does not establish connectivity to VNPay's real Sandbox.

| Check | Result |
| --- | --- |
| Dependency audit (`npm audit --omit=dev`) | PASS, 0 vulnerabilities |
| Typecheck (`npm run typecheck`) | PASS |
| Node/MySQL (`npm test`) | PASS, 185 tests |
| Production build (`npm run build`) | PASS |
| Database reset (`npm run db:test:reset`) | PASS before browser suite |
| Chromium Playwright | PASS, 45 tests |
| Signed simulated gateway and callbacks | PASS in automated tests |
| Real Sandbox PAY, IPN and Return | NOT_RUN: credentials and public HTTPS tunnel unavailable |
| Two scheduled automatic reconciliation runs | NOT_RUN: scheduler not registered; operator approval and configuration needed |
| Real Sandbox review and resolution | NOT_RUN: requires a real Sandbox case |

Only IPN writes PAID. Return is read-only; QueryDR success without IPN remains REVIEW_REQUIRED with stock held. Ambiguous results retain stock, while confirmed failure may expire the order and release stock. Resolution records an operator's external finding; recording a Sandbox refund does not issue one.

The Windows task is prepared but has not been registered. Configure credentials privately and a publicly reachable HTTPS tunnel, register the callback with VNPay, and obtain operator approval before registering the scheduled task. See `project-support/docs/vnpay-sandbox.md`. Do not include secrets, personal data, signed URLs, card details, or full transaction references in evidence.
