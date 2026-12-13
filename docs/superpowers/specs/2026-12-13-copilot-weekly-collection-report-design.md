# Copilot weekly collection activity report

**Issue:** [#550](https://github.com/lengocanh2005it/casso-ar/issues/550)

## Goal

Every organization can receive one immutable weekly collection report. The report is generated at 08:00 every Monday in `Asia/Ho_Chi_Minh`, covering the previous local Monday 00:00 through the current local Monday 00:00. It is delivered as an in-app alert when enabled and as an email when the organization has a connected SMTP configuration and has enabled email delivery.

## Decisions

- The weekly period is a half-open interval `[previousMonday00:00, currentMonday00:00)` in `Asia/Ho_Chi_Minh`. This avoids overlap at midnight and makes the exact seven-day boundary testable.
- A report is one persisted snapshot per `(organizationId, weekStart)`. A unique database index plus an atomic insert means a repeated cron run cannot create a second report or send a second set of deliveries.
- The scheduler processes every organization under a system tenant context. Queries still carry the organization ID explicitly; this is the documented system-job exception to request tenant context.
- Active `OWNER` and `FINANCE_MANAGER` memberships are recipients. Both roles can read the in-app alert; only those roles can change report settings.
- Settings default to disabled, with in-app delivery selected and email delivery disabled. An enabled report with no selected channel produces no delivery but remains a valid snapshot.
- Email is queued through the existing BullMQ email queue with three attempts and exponential backoff. Email enqueue or provider failure never rolls back the persisted report or its in-app alerts.
- No AI model call is made. The Copilot count comes from persisted `copilot_messages` rows with role `USER`; draft counts come from persisted Copilot drafts and confirmed actions whose reminder execution reached `SENT`.

## Report contents

Each snapshot stores:

- `copilotTurnCount`: Copilot requests recorded for the report period.
- `draftsCreated`: Copilot drafts created in the report period.
- `draftsSent`: Copilot reminder actions confirmed in the report period.
- `collectedAmount`: gross `payments.totalAmount` received in the report period, as integer VND.
- `outstandingAmount`: current open and partially paid receivable balance when the snapshot is created, as integer VND.
- `topOverdue`: up to five open or partially paid receivables with a due date before the report run, ordered by remaining balance descending and then due date/id.
- `exceptionQueueCount`: current count of actionable `PENDING_REVIEW` and `UNMATCHED` bank transactions.

The report entity stores the period bounds and JSON details needed by the email and the report read endpoint. Monetary columns are PostgreSQL `bigint`; derived balances are queried at snapshot time and are not stored on the live receivable/payment records.

## Runtime flow

1. `WeeklyCollectionReportScheduler` runs at `0 8 * * 1` with the explicit timezone.
2. It loads organization IDs and, one organization at a time, runs the report use case inside `TenantContextService.run({ userId: 'system', role: OWNER, organizationId })`.
3. The use case reads the report settings. It computes the period and all metrics using one report query port plus the existing exception-queue and receivable query services.
4. It atomically inserts the report. If the unique key already exists, the run stops for that organization without sending anything again.
5. For each active recipient, it creates an alert using entity type `weekly_collection_report` and the report ID. The alert repository's unread upsert makes the delivery safe if an operator reruns a repair command later.
6. If email is enabled and SMTP is connected, it enqueues one deterministic email job per recipient. The worker resolves the normal organization provider, so the established SMTP/Resend fallback and retry behavior remains in one place.

## API and UI

- `GET /weekly-collection-reports/settings` returns settings, including defaults when no row exists.
- `PATCH /weekly-collection-reports/settings` updates `enabled`, `inAppEnabled`, and `emailEnabled`; it requires the new `COLLECTION_REPORT_MANAGE` permission, assigned only to OWNER and FINANCE_MANAGER.
- `GET /weekly-collection-reports/:id` reads a report for the current tenant with `REPORT_READ`.
- The settings page gains a small weekly-report tab for the two managing roles.
- Alerts gain `WEEKLY_COLLECTION_REPORT`; the alert panel labels it in Vietnamese and routes it to the reports page. The existing alert bell checks `ALERT_READ`, which is extended to FINANCE_MANAGER so selected recipients can see their alerts.

## Failure and isolation behavior

- One organization's failure is logged and does not prevent the scheduler from processing later organizations.
- A failed email does not delete or suppress an in-app alert. BullMQ handles three attempts with exponential backoff.
- Every repository query includes `organizationId`. The cross-organization scheduler only reads the explicit organization list and re-enters a tenant context before tenant-scoped queries.
- The unique report key is the idempotency boundary. Alert uniqueness is per recipient and report; email job IDs are per recipient and report.

## Test seams

- Pure period builder: previous-Monday boundaries, timezone crossing, and exactly seven days.
- Report use case: no-data week, duplicate run, tenant context, metric mapping, recipient selection and email gating.
- Repository: SQL parameter binding, bigint preservation, unique insert result and settings defaults/upsert.
- Scheduler: one organization failure does not stop the next; cron metadata has the expected timezone/expression.
- Email queue: report jobs use three attempts/backoff and route through the normal provider resolver.
- DTO/controller/permission: defaults, validation and OWNER/FINANCE_MANAGER-only writes.
