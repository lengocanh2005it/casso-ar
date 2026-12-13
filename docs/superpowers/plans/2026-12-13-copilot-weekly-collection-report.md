# Copilot Weekly Collection Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate one tenant-scoped weekly collection snapshot per organization, deliver it through in-app alerts and optional SMTP email, and expose OWNER/FINANCE_MANAGER settings.

**Architecture:** Add a small `weekly-collection-reports` module with immutable report/settings domain objects, TypeORM persistence, a Monday `Asia/Ho_Chi_Minh` scheduler, and a controller. The module owns one aggregate SQL read port for the report snapshot, reuses the existing alert, SMTP and BullMQ email boundaries, and runs each organization inside the system tenant context.

**Tech Stack:** NestJS 11, TypeORM 1.1, PostgreSQL, BullMQ, `date-fns-tz`, React 19, TanStack Query, Jest, Biome.

## Global Constraints

- Money remains integer VND and every persisted amount uses TypeORM `bigint`.
- Every tenant query/write carries `organizationId`; the scheduler may cross organizations only through an explicit system-job loop and re-enters `TenantContextService` for each organization.
- Report snapshots are immutable; current receivable/payment rollups are read at snapshot time and never written by the report flow.
- Email provider calls happen only in `EmailQueueProcessor`; application code only enqueues through `IEmailQueue`.
- Application/domain code throws `AppError`, never `HttpException`; response DTOs are classes ending in `.dto.ts`.
- No production `any`, `as any`, or `as unknown as`; domain-to-ORM conversion is explicit.
- New behavior follows RED → GREEN → REFACTOR at the public seams listed in the design spec.

---

### Task 1: Add the weekly period and report/settings domain contracts

**Files:**
- Create: `apps/backend/src/modules/weekly-collection-reports/domain/weekly-collection-report.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/domain/weekly-collection-report-settings.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/application/weekly-collection-report-period.ts`
- Test: `apps/backend/src/modules/weekly-collection-reports/application/weekly-collection-report-period.spec.ts`

**Interfaces:**
- `buildPreviousWeekPeriod(now: Date): WeeklyCollectionPeriod` returns `{ weekStart, weekEnd, from, toExclusive }`, where `weekStart` and `weekEnd` are `yyyy-MM-dd` local keys and the dates are UTC instants for the local midnights.
- `WeeklyCollectionReport` contains `id`, `organizationId`, `weekStart`, `weekEnd`, `periodFrom`, `periodToExclusive`, `copilotTurnCount`, `draftsCreated`, `draftsSent`, `collectedAmount`, `outstandingAmount`, `topOverdue`, `exceptionQueueCount`, and `createdAt`.
- `WeeklyCollectionReportSettings` contains `organizationId`, `enabled`, `inAppEnabled`, and `emailEnabled`.

- [ ] **Step 1: Write the failing period tests.** Cover Monday 08:00 in Saigon, Sunday UTC still belonging to the previous local week, and the exact 168-hour half-open interval.
- [ ] **Step 2: Run the focused test and observe the missing-period failure.**

```powershell
pnpm --filter @casso-ar/backend exec jest --runInBand src/modules/weekly-collection-reports/application/weekly-collection-report-period.spec.ts
```

- [ ] **Step 3: Implement the period helper with `formatInTimeZone` and `fromZonedTime`.** Use Monday as the local week boundary and never derive the range by subtracting milliseconds from a UTC date.
- [ ] **Step 4: Run the focused test again.**
- [ ] **Step 5: Add the two domain classes with readonly fields and no NestJS/TypeORM imports.**

### Task 2: Persist reports and settings with tenant-scoped, idempotent repositories

**Files:**
- Create: `apps/backend/src/modules/weekly-collection-reports/application/weekly-collection-report-repository.port.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/infrastructure/weekly-collection-report.orm-entity.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/infrastructure/weekly-collection-report-settings.orm-entity.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/infrastructure/typeorm-weekly-collection-report.repository.ts`
- Test: `apps/backend/src/modules/weekly-collection-reports/infrastructure/typeorm-weekly-collection-report.repository.spec.ts`
- Create: `apps/backend/src/database/migrations/20261213000000-add-weekly-collection-reports.ts`
- Test: `apps/backend/src/database/migrations/20261213000000-add-weekly-collection-reports.spec.ts`

**Interfaces:**

```ts
export interface WeeklyCollectionReportMetrics {
  copilotTurnCount: number;
  draftsCreated: number;
  draftsSent: number;
  collectedAmount: string;
  outstandingAmount: string;
  topOverdue: TopOverdueReportItem[];
  exceptionQueueCount: number;
}

export interface WeeklyReportRecipient {
  userId: string;
  email: string;
}

export interface TopOverdueReportItem {
  receivableId: string;
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: string;
  dueDate: string;
}

export interface IWeeklyCollectionReportRepository {
  collectMetrics(
    organizationId: string,
    period: WeeklyCollectionPeriod,
  ): Promise<WeeklyCollectionReportMetrics>;
  findRecipients(organizationId: string): Promise<WeeklyReportRecipient[]>;
  findSettings(organizationId: string): Promise<WeeklyCollectionReportSettings | null>;
  saveSettings(settings: WeeklyCollectionReportSettings): Promise<void>;
  insertIfAbsent(report: WeeklyCollectionReport): Promise<boolean>;
  findById(id: string, organizationId: string): Promise<WeeklyCollectionReport | null>;
}
```

- [ ] **Step 1: Write repository tests for parameter binding, bigint strings, tenant predicates, defaults, and `insertIfAbsent` returning false on conflict.** The SQL must contain explicit columns and never `SELECT *`.
- [ ] **Step 2: Run the repository and migration tests and observe the missing files/entities.**
- [ ] **Step 3: Add ORM entities.** Use `@Column('bigint')` for `collectedAmount` and `outstandingAmount`, `jsonb` for `topOverdue`, and a unique index on `organizationId + weekStart`; settings use a unique index on `organizationId`.
- [ ] **Step 4: Implement explicit `toDomain`/`toOrm` mapping and `insertIfAbsent` using a transaction plus `ON CONFLICT ("organizationId", "weekStart") DO NOTHING RETURNING "id"`.** Convert PostgreSQL bigint text to integer only at the domain boundary, matching the existing process-wide parser.
- [ ] **Step 5: Implement one aggregate metrics query and one top-overdue query.** Bind `[organizationId, period.from, period.toExclusive]`; count `copilot_messages` rows with role `USER`, `copilot_drafts`, and confirmed Copilot actions whose linked reminder execution is `SENT`; sum `payments.totalAmount`, sum active receivable balances, and count actionable bank transactions. The top-five query orders remaining balance descending, then due date/id.
- [ ] **Step 6: Add the migration with down operations for both tables and indexes.**
- [ ] **Step 7: Run the focused repository/migration tests and refactor only after they pass.**

### Task 3: Implement the report use case and Monday scheduler

**Files:**
- Create: `apps/backend/src/modules/weekly-collection-reports/application/generate-weekly-collection-report.usecase.ts`
- Test: `apps/backend/src/modules/weekly-collection-reports/application/generate-weekly-collection-report.usecase.spec.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/application/weekly-collection-report-scheduler.ts`
- Test: `apps/backend/src/modules/weekly-collection-reports/application/weekly-collection-report-scheduler.spec.ts`

**Interfaces:**

```ts
generate(now?: Date): Promise<WeeklyCollectionReport | null>;
scan(now?: Date): Promise<void>;
```

- [ ] **Step 1: Write the use-case tests.** Verify disabled settings still create one snapshot but no deliveries, duplicate insertion skips all deliveries, no-data week stores zero metrics, email requires both `enabled + emailEnabled + CONNECTED SMTP`, and one recipient/email failure does not prevent the other channel.
- [ ] **Step 2: Run the focused use-case test and observe the missing use case.**
- [ ] **Step 3: Implement `generate` with tenant ID from `TenantContextService`, report period from the pure helper, repository metrics, and `insertIfAbsent`.** Use `randomUUID()` and preserve metric strings until the domain mapper.
- [ ] **Step 4: Add recipient alert delivery.** Use `CreateAlertUseCase` with `AlertType.WEEKLY_COLLECTION_REPORT`, entity type `weekly_collection_report`, and the report ID; catch/log each alert failure so email handling continues.
- [ ] **Step 5: Add optional SMTP-gated email enqueue with `send-weekly-collection-report`, deterministic job IDs, three attempts and exponential backoff.** Render the subject/body using the report snapshot and organization name.
- [ ] **Step 6: Add scheduler tests for the cron expression/timezone and failure isolation across two organizations.**
- [ ] **Step 7: Implement `@Cron('0 8 * * 1', { timeZone: 'Asia/Ho_Chi_Minh' })` and wrap each organization in `TenantContextService.run({ userId: 'system', role: Role.OWNER, organizationId })`.**
- [ ] **Step 8: Run both focused test files and refactor only after they pass.**

### Task 4: Extend the email queue and alert contract

**Files:**
- Modify: `apps/backend/src/modules/notifications/application/email-queue.port.ts`
- Modify: `apps/backend/src/modules/notifications/infrastructure/email-queue.adapter.ts`
- Modify: `apps/backend/src/modules/notifications/infrastructure/email-queue.processor.ts`
- Test: `apps/backend/src/modules/notifications/infrastructure/email-queue.processor.spec.ts`
- Modify: `apps/backend/src/modules/alerts/domain/alert.ts`
- Modify: `apps/backend/src/modules/alerts/infrastructure/alert.orm-entity.ts`
- Modify: `apps/backend/src/modules/alerts/application/create-alert.usecase.spec.ts`
- Create: `apps/backend/src/database/migrations/20261213010001-add-weekly-report-alert-type.ts`
- Modify: `apps/frontend/src/features/alerts/types.ts`
- Modify: `apps/frontend/src/features/alerts/lib/alert-message.ts`
- Modify: `apps/frontend/src/features/alerts/lib/alert-route.ts`
- Modify: `apps/frontend/src/features/alerts/components/alert-bell.tsx`

- [ ] **Step 1: Add a failing processor test for `send-weekly-collection-report`:** it resolves the normal provider with the organization ID, sends the snapshot HTML/text, and uses the existing retry contract.
- [ ] **Step 2: Run that focused test and observe the missing job branch.**
- [ ] **Step 3: Add `WeeklyCollectionReportEmailJob`, the `IEmailQueue.add` overload, adapter overload, processor branch, and permanent-failure logging.**
- [ ] **Step 4: Add `WEEKLY_COLLECTION_REPORT` to the alert enum/entity and create a new idempotent migration with `ALTER TYPE ... ADD VALUE IF NOT EXISTS`; do not edit the already-applied alerts-table migration.**
- [ ] **Step 5: Update frontend alert types/messages/routes and make the bell visibility depend on `Permission.ALERT_READ` instead of an OWNER-only check.**
- [ ] **Step 6: Run notification and alert tests.**

### Task 5: Add settings/read API and permission boundary

**Files:**
- Modify: `packages/shared-types/src/permission.ts`
- Modify: `packages/shared-types/src/role-permissions.ts`
- Modify: `packages/shared-types/src/role-permissions.spec.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/application/get-weekly-collection-report-settings.usecase.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/application/update-weekly-collection-report-settings.usecase.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/application/get-weekly-collection-report.usecase.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/presentation/dto/weekly-collection-report-settings.dto.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/presentation/dto/weekly-collection-report-response.dto.ts`
- Create: `apps/backend/src/modules/weekly-collection-reports/presentation/weekly-collection-reports.controller.ts`
- Test: `apps/backend/src/modules/weekly-collection-reports/presentation/weekly-collection-reports.controller.spec.ts`

- [ ] **Step 1: Add shared permission tests proving `COLLECTION_REPORT_MANAGE` belongs only to OWNER and FINANCE_MANAGER.**
- [ ] **Step 2: Add failing DTO/use-case/controller tests for default settings, boolean validation, tenant-scoped report reads, and route metadata.**
- [ ] **Step 3: Add the permission enum/mapping and use cases.** The update use case rejects any role other than OWNER/FINANCE_MANAGER with `AppError(FORBIDDEN, ...)`, even when called outside HTTP.
- [ ] **Step 4: Add `GET /weekly-collection-reports/settings`, `PATCH /weekly-collection-reports/settings`, and `GET /weekly-collection-reports/:id` with `JwtAuthGuard`, `PermissionGuard`, `@ApiTags`, `@ApiOperation`, response decorators, and `@ApiErrorResponse`.
- [ ] **Step 5: Wire all providers, entities, imports, and exports in `weekly-collection-reports.module.ts`, then import that module from `app.module.ts`.**
- [ ] **Step 6: Run focused controller/shared-types tests and the backend arch/controller-doc checks.**

### Task 6: Add the settings frontend

**Files:**
- Modify: `apps/frontend/src/features/settings/types.ts`
- Modify: `apps/frontend/src/features/settings/api/settings-api.ts`
- Modify: `apps/frontend/src/features/settings/api/use-settings.ts`
- Create: `apps/frontend/src/features/settings/components/weekly-collection-report-tab.tsx`
- Test: `apps/frontend/src/features/settings/components/weekly-collection-report-tab.spec.tsx`
- Modify: `apps/frontend/src/features/settings/pages/settings-page.tsx`

- [ ] **Step 1: Write the component test for loading defaults, toggling enabled/in-app/email, disabling email when SMTP is absent, and showing the save state.**
- [ ] **Step 2: Run the focused frontend test and observe the missing API/component.**
- [ ] **Step 3: Add `WeeklyCollectionReportSettings` API functions and React Query hooks with the organization-scoped query key.**
- [ ] **Step 4: Implement the compact settings card using the existing `SectionHeading`, `Card`, `Switch`, `Label`, `Button`, `Skeleton`, and `QueryError` patterns.**
- [ ] **Step 5: Add a settings tab locked by `Permission.COLLECTION_REPORT_MANAGE` and keep the mobile tab layout behavior unchanged.**
- [ ] **Step 6: Run the focused frontend test and format the changed files.**

### Task 7: Register modules, run checks, and update the tracker

**Files:**
- Modify: `apps/backend/src/app.module.ts`
- Modify: `apps/backend/src/modules/alerts/alerts.module.ts`
- Modify: `apps/backend/src/modules/notifications/notifications.module.ts`
- Modify: `docs/wayfinder/feature-map.md`

- [ ] **Step 1: Export `CreateAlertUseCase` from `AlertsModule` and ensure the weekly module can inject `EMAIL_QUEUE_PORT`, `SMTP_CONFIG_REPOSITORY`, `ORGANIZATION_REPOSITORY`, and `ALERT_REPOSITORY` without a circular module import.**
- [ ] **Step 2: Run the focused backend suites, frontend settings suite, and package type checks.**
- [ ] **Step 3: Run backend `domain-check` and fix every reported violation.**
- [ ] **Step 4: Run `pnpm verify` from the worktree; read the exit code and full summary.**
- [ ] **Step 5: Mark #550 done in the worktree Frontier only after verification, adding the shipped date and commit/PR reference when available.**
- [ ] **Step 6: Commit the implementation with `feat: add weekly collection reports`.**
- [ ] **Step 7: Run the `code-review` skill against `main` and commit any review fixes on top.**
