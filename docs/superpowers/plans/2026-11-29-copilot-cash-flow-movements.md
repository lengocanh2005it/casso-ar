# Copilot Cash-flow Movements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking. User requested inline execution and a final commit, not a new approval gate.

**Goal:** Explain changes in recorded receipts between exact comparable periods without inventing causes or leaking sales assignment data.

**Architecture:** A reporting service resolves calendar periods and calculates exact BigInt money summaries from a bounded SQL aggregate. Existing snapshot tool gains optional comparison; SALES_REP receives only safely scoped ordinary snapshot fields. Chat uses reporting values without arithmetic.

**Tech Stack:** NestJS 11, TypeORM, PostgreSQL 16, date-fns-tz 3.2, Jest 30, existing pnpm workspace.

## Global Constraints

- Follow approved spec `docs/superpowers/specs/2026-11-29-copilot-cash-flow-movements-design.md`.
- Money stays integer VND strings / BigInt; tenant-scoped read-only queries; no allocation SUM.
- Asia/Ho_Chi_Minh; current calendar month plus five previous months; bound ranked result to 3 per direction.
- No new endpoint, migration, dependency or frontend feature. Initial delivery was local-only; the user subsequently authorized pushing this branch and creating PR #519. Do not merge without user review.
- Worktree `feat/copilot-cash-flow-movements`; main remains unchanged.

---

### Task 1: Reporting comparison query

**Files:** Create `apps/backend/src/modules/reporting/application/cash-flow-comparison.repository.port.ts`, `cash-flow-comparison-periods.ts`, `cash-flow-comparison-query.service.ts` and colocated specs. Create `infrastructure/typeorm-cash-flow-comparison.repository.ts` and spec; wire `reporting.module.ts`. Add `test/cash-flow-comparison.e2e-spec.ts` for real PostgreSQL boundaries.

**Interfaces:** `CashFlowComparisonQueryService.compare(input: unknown)` consumes tenant identity and `ICashFlowComparisonRepository.compare(organizationId, periods)`; asynchronously returns totals, ranked contributions, residuals, unknown group and exact period/as-of metadata. No SDK in application code. Repository uses bound dates and org in a single statement.

- [x] RED: call `compare({})` with fake time `2026-11-29T05:30:00.000Z`, a repository stub and owner tenant. Assert November 1 local midnight/current instant vs October 1/local October 29 at 12:30; baseline 100/current 150 produces delta `50`, percentage `50.0`.
- [x] Run `pnpm --filter @casso-ar/backend exec jest --runInBand cash-flow-comparison` and observe missing implementation failure.
- [x] GREEN: implement exported port, period resolver, service and repository; test each subsequent behavior in its own RED/GREEN cycle.
- [x] Add public service cases for short month/leap year/year rollover, inclusive custom dates, preceding interval, today alignment, invalid shapes/dates/future/overlap/unequal/out-of-horizon, zero denominator, >MAX_SAFE_INTEGER money, separate unknown and signed residuals, missing identity/SALES_REP, tenant propagation and DB failure.
- [x] SQL adapter test supplies known aggregate rows and checks exact parameter bindings; PostgreSQL test seeds boundary payments, credit/unknown customer/cross-tenant rows and a cross-tenant customer trap. Assert through repository only. Initial integration execution was blocked by unavailable Docker. A later fresh run passed all 5 PostgreSQL cases (23.289s).
- [x] Run focused Jest and `pnpm --filter @casso-ar/backend type-check`; wire query service and repository using existing module pattern.

### Task 2: Copilot comparison and safe SALES_REP snapshot

**Files:** Modify `reporting/application/dashboard-summary-query.service.ts` + spec; `copilot/application/tools/get-cash-flow-snapshot.tool.ts` + spec; `copilot/copilot.module.ts`; `copilot/application/copilot-chat.usecase.ts` + spec.

**Interfaces:** `GetCashFlowSnapshotTool.execute(comparison?: unknown)` preserves ordinary organization snapshot when omitted; `{}` invokes `compare({})`. SALES_REP ordinary snapshot contains only assigned aging and assigned top customers. `DashboardSummaryQueryService.getTopOverdueCustomers()` enforces existing current assignment scope without loading global metrics.

- [x] RED: assert SALES_REP snapshot lacks global dashboard metrics and trend, invokes scoped queries, never invokes getSummary/getTrend; observe existing implementation fail.
- [x] GREEN: add direct scoped dashboard query, use it in sales branch. Fail closed on missing current user.
- [x] RED/GREEN: assert comparison delegates to reporting once with exact raw input, without snapshot fan-out; deny SALES_REP before reporting access. Preserve old organization result when omitted.
- [x] RED/GREEN: dispatch a model `getCashFlowSnapshot` call with `{comparison:{}}` and assert tool receives `{}`; keep no-args behavior. Register optional comparison schema. Add prompt assertions for metric, zero/no-data, role refusal, ranked groups and no causal/arithmetic invention.
- [x] Run focused files and type checking after each seam.

### Task 3: Documentation, review, verification, commit

**Files:** Update `GLOSSARY.md`, `CONTEXT.md` where relevant, `docs/wayfinder/feature-map.md`, spec and this checklist.

- [x] Mark #514 in-progress at start; add domain-only glossary definition and approved scope note, without stale PR/shipped claims.
- [x] Invoke `domain-check`; resolve task-related violations. Final scoped recheck found no violations: comparison reads are tenant-scoped, money uses BigInt/string, and no new domain imports, persistence writes, rollups or entities were introduced.
- [x] Invoke `code-review` on fixed baseline `cd33517a` and resolve verified findings with regression tests. Standards: move the reporting service after token bindings. Spec: reject invalid root snapshot arguments before tool access; observed four failing routing cases before the fix and seven passing routing cases afterward.
- [x] Invoke `verification-before-completion`; run focused tests, full backend tests, integration test if Docker is available, type check, scoped Biome and `pnpm verify`. Workspace verification exited 0. Integration verification was Docker-blocked at the implementation commit; see the Docker-enabled follow-up below.
- [x] Review `git diff --staged` for secrets and scope. Only the 22 intended feature, test, configuration and documentation files are staged; no environment files or unrelated streaming-test changes. `git diff --staged --check` passes.

**Commit and delivery:** Implementation committed as `135d2987` (`feat: explain Copilot recorded receipt movements`) with required attribution and hooks enabled. After the user authorized publication, the branch was pushed and draft PR #519 was opened against `main`, closing #514 on merge. Feature map remains in-progress pending verification/review and shipping. No merge has been performed.

## Pre-publication verification evidence — 2026-11-29

- `pnpm --filter @casso-ar/backend test --runInBand`: exit 0; 410 suites and 1,879 tests passed.
- `pnpm --filter @casso-ar/frontend test`: exit 0; 199 files and 1,133 tests passed.
- `pnpm --filter @casso-ar/backend type-check`: exit 0. Scoped `pnpm exec biome check --write` checked all 17 touched code/configuration files with no fixes; only the existing Biome configuration deprecation notice remains.
- Final `pnpm verify`: exit 0 in 8m2.172s. Lint/type-check/architecture phase: 8/8 successful tasks, replayed from Turbo cache. Test phase: 4/4 successful tasks; backend 410 suites/1,879 tests, frontend 199 files/1,133 tests, shared-types 3 suites/14 tests. This successful rerun follows an earlier frontend-command failure that did not reproduce in the standalone frontend run or final workspace run; its original cause was not established.
- Earlier real PostgreSQL execution of `cash-flow-comparison.e2e-spec.ts`: all 5 cases passed in 23.289s. The final relevant integration command covering that file, `copilot-chat.integration.spec.ts` and `aging-dashboard-reporting.integration.spec.ts` exited 1 during setup: 3 suites/42 tests could not run successfully because no working container runtime was available. `docker version` independently confirmed the missing Docker Desktop Linux engine pipe. Do not treat this as a fresh integration pass.
- An earlier full E2E attempt also reported a Copilot quota-test timeout and two subsequent HTTP 500 failures. Their cause was not established; Docker unavailability at that stage prevented another reproduction. No unrelated timeout or production changes were made to mask those failures.
- Final scoped domain audit found no task-related violations. Both independent review findings were fixed: provider ordering and strict root snapshot-argument validation, with observed RED/GREEN for the latter.

## Docker-enabled follow-up — 2026-11-29

- The user started local Docker; `docker version` confirmed Server 29.8.2 (`linux/amd64`). Production code remained unchanged at `135d2987`.
- `pnpm --filter @casso-ar/backend test:e2e --runInBand copilot-chat.integration.spec.ts cash-flow-comparison.e2e-spec.ts aging-dashboard-reporting.integration.spec.ts`: exit 0; all 3 suites / 42 tests passed in 82.016s.
- Full `pnpm --filter @casso-ar/backend test:e2e --runInBand`: exit 0; all 46 suites passed, with 310 tests passed and 1 skipped (311 total), in 439.088s. The pre-existing skipped case is the auth IP-lockout test in `test/auth-flow.e2e-spec.ts`; this follow-up did not change it.
- The earlier Copilot quota timeout and two subsequent HTTP 500 failures did not reproduce in either the focused or full rerun. Their historical cause is still not established; no production code, tests or timeouts were changed to obtain these results.
- All 7 GitHub CI checks on implementation commit `135d2987` also passed. PR #519 remains a draft pending manual/live Copilot verification and user review; no merge was performed.
- Follow-up `pnpm --filter @casso-ar/backend exec tsc --noEmit` passed. `pnpm exec biome check --write .` checked 1,796 files with no fixes (only the existing configuration deprecation notice). This follow-up changes verification documentation only, not production code, tests or timeouts.
