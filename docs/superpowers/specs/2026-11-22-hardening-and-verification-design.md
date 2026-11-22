# FORME Hardening and Verification Design

## Intent

Bring the existing FORME application from a feature-complete project state to a security-patched, accurately documented, acceptance-tested, and operationally verifiable state.

## Goals

- Upgrade Next.js using the official `security` policy without changing product behavior.
- Make README, SRS, traceability, and verification evidence match the current implementation.
- Add browser acceptance coverage for admin inventory, order lifecycle, reports, and PDF export.
- Add safe MySQL backup/restore tooling for explicitly named development/test databases and document a production readiness checklist.

## Non-goals

- No new commerce feature, payment method, shipping integration, or UI redesign.
- No production deployment or access to a real production database.
- No destructive database action against a database whose name does not end in `_dev` or `_test`.

## Approach

1. Use Next.js' bundled `next upgrade --agent=security` workflow, review the dependency/config diff, then run typecheck, Node/MySQL tests, production build, and Chromium acceptance tests.
2. Treat executable code and fresh verification as the source of truth for documentation. Remove stale claims that lifecycle and sale events are absent.
3. Extend the existing Playwright suite with focused end-to-end tests. Reuse the isolated `forme_test` fixture and existing account helpers; do not introduce a second test framework.
4. Add PowerShell-friendly Node scripts that create a timestamped logical MySQL backup and restore it only to an explicitly safe target. Validate command construction and safety guards with tests, then perform a real round-trip on `forme_test`.
5. Record production requirements based on the bundled Next.js deployment/self-hosting guidance and the project's MySQL model: reverse proxy, HTTPS, secrets, migrations, backups, restore drill, health checks, logs, resource limits, and rollback.

## Constraints

- Node.js 24+, MySQL 8.0.16+, npm lockfile, App Router, Webpack build path.
- Preserve all existing API contracts and database data.
- Keep `.env.local`, backup payloads, and generated test/build output outside Git.
- Every behavioral change starts with a failing test and ends with the full relevant verification.

## Acceptance

- Next.js build no longer reports the known vulnerability that triggered the security upgrade.
- `npm run typecheck`, `npm test`, `npm run build`, and Chromium Playwright pass.
- Documentation describes the current feature set and current verification counts.
- Browser tests cover inventory CRUD/conflict, lifecycle/cancellation/payment, report filters/charts, and PDF download/error states.
- Backup and restore reject unsafe targets and a real `forme_test` backup/restore round-trip succeeds.
- A production checklist states what is verified locally and what still requires the deployment environment.
