# Source manifest — RUN-20261102-SALE-EVENTS

- Baseline trước module Event: `497be88`.
- Commit Tasks 1–6 được review và kiểm chứng: `e4cd98e2a722b19b0b2d4b75f2ee21f0465fc4e8`.
- Design: `docs/superpowers/specs/2026-11-02-sale-events-design.md`.
- Plan: `docs/superpowers/plans/2026-11-02-sale-events.md`.

## Implementation được kiểm chứng

- Schema/domain/persistence: `database/migrations/003_sale_events.*.sql`, `lib/sale-events.ts`, `lib/sale-event-repository.ts`, `lib/sale-event-service.ts`, `lib/image-encoder.ts`.
- API/catalog/pricing: `lib/sale-event-api.ts`, `lib/sale-event-backend.ts`, `lib/catalog-service.ts`, `lib/store-catalog.ts`, `lib/catalog.ts`, `app/api/admin/events/**`, `app/api/events/**`.
- Checkout/snapshot: `lib/orders.ts`, `lib/order-repository.ts`, `lib/order-api.ts`, `lib/cart-recovery.ts`, `lib/sales-report-pdf.ts`.
- UI: `app/admin/events/page.tsx`, `components/SaleEventManager.tsx`, `components/SaleEventEditor.tsx`, `app/page.tsx`, `app/cart/page.tsx`, `components/use-cart.ts`, `components/CheckoutForm.tsx`, navigation components và `app/globals.css`.
- Verification: `project-support/tests/sale-events.test.mjs`, `sale-event-pricing.test.mjs`, `orders.test.mjs`, `cart-recovery.test.mjs`, `store.test.mjs`, migration/database tests, `project-support/e2e/sale-events-admin.spec.ts`, `sale-events-storefront.spec.ts`.

## Task 7 fixes/evidence trên working tree của manifest

- `app/page.tsx`
- `lib/auth-api.ts`
- `lib/sales-report-pdf.ts`
- `project-support/playwright.config.ts`
- `project-support/tests/auth-api.test.mjs`
- `project-support/tests/orders.test.mjs`
- `project-support/e2e/sale-events-storefront.spec.ts`
- `project-support/docs/REQUIREMENTS-TRACEABILITY.md`
- `project-support/docs/verification/2026-11-02/RUN-20261102-SALE-EVENTS/*`

`package.json` và `package-lock.json` không đổi trong module Event. Các sửa đổi `project-support/docs/SRS.md` có sẵn từ trước Task 7 và không thuộc commit verification này.
