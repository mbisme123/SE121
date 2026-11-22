# FORME Hardening and Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Patch Next.js, synchronize project documentation, close the highest-value UI acceptance gaps, and prove a safe database backup/restore workflow.

**Architecture:** Keep the existing application architecture unchanged. Work in four independently verifiable slices: dependency security, documentation, Playwright acceptance, and operational scripts/evidence.

**Tech Stack:** Next.js App Router, React, TypeScript, Node test runner, Playwright, MySQL 8, npm.

**Spec:** `docs/superpowers/specs/2026-11-22-hardening-and-verification-design.md`

## Global Constraints

- Node.js 24+ and MySQL 8.0.16+.
- Preserve App Router routes, HTTP contracts, and existing data.
- Use the official Next.js security upgrade policy and bundled version-matched docs.
- Destructive database commands may target only explicit `_dev` or `_test` databases and never the development database when restoring tests.
- Do not commit `.env.local`, generated backups, `.next`, Playwright output, or database secrets.

## Review Focus

- Dependency upgrade must not silently switch the project's chosen Webpack build behavior.
- Admin browser tests must use stable accessible controls and prove persisted state, not only visible text.
- Order lifecycle tests must not leave fixture data that makes later tests order-dependent.
- PDF acceptance must validate download headers/content without relying on OS dialogs.
- Restore tooling must reject missing, production-like, or mismatched database targets before invoking MySQL.

---

### Task 1: Security upgrade

**Files:** `package.json`, `package-lock.json`, `next.config.ts`, plus codemod-touched files only when required.

- [ ] Run the official security upgrade task and inspect its prepared instructions.
- [ ] Apply the smallest safe Next.js/React/type dependency change.
- [ ] Run `npm run typecheck`, `npm test`, `npm run build`, and Chromium Playwright.
- [ ] Commit as `chore: apply Next.js security upgrade`.

### Task 2: Current documentation

**Files:** `README.md`, `project-support/docs/SRS.md`, `project-support/docs/REQUIREMENTS-TRACEABILITY.md`, new verification summary.

- [ ] Replace stale statements about missing lifecycle and sale events.
- [ ] Record current versions, test counts, and remaining verification limits.
- [ ] Check every referenced document path exists.
- [ ] Commit as `docs: align project status with current implementation`.

### Task 3: Admin and report acceptance tests

**Files:** new/focused specs under `project-support/e2e/`, existing test helpers/config only when needed.

- [ ] Add failing inventory UI acceptance tests, run RED, then make only required testability fixes and run GREEN.
- [ ] Add failing order lifecycle/cancellation/payment UI tests, run RED, then make only required fixes and run GREEN.
- [ ] Add failing reports/filter/chart/PDF UI tests, run RED, then make only required fixes and run GREEN.
- [ ] Run the complete Chromium suite and commit as `test: cover admin and reporting workflows`.

### Task 4: Backup, restore, and production readiness

**Files:** `scripts/backup-database.mjs`, `scripts/restore-database.mjs`, `project-support/tests/database-operations.test.mjs`, `package.json`, `.gitignore`, `project-support/docs/production-readiness.md`, verification evidence.

- [ ] Write safety/command tests and verify RED.
- [ ] Implement minimal backup/restore scripts and npm commands; verify GREEN.
- [ ] Run a real backup/restore round-trip against `forme_test` and record non-secret evidence.
- [ ] Write production readiness and recovery instructions grounded in bundled Next.js docs.
- [ ] Run full typecheck, Node/MySQL tests, build, and Chromium Playwright.
- [ ] Commit as `ops: verify database recovery and production readiness`.
