# Copilot recognized-receipt movements (#514)

Status: approved in the shared-understanding interview on 2026-11-29; implementation requested. This document records that approval, not a new scope proposal.

## Metric and evidence

The Vietnamese metric name is **tiền thu đã ghi nhận**: gross recorded Payment.totalAmount by receivedAt, including unallocated customer credit. It excludes bank transfers without a Payment and does not subtract refunds. Allocation/undo does not change this metric. Late matching can change an earlier receipt period; every comparison carries this caveat and an as-of timestamp.

Explain arithmetic contributions, not business causes. Group by the Payment's customer, not by allocation or receivable. Current aging is context only, never a historical cause. Return exact integer VND as strings; percentage change has one decimal place and is absent when the baseline is zero. A successful empty query is zero, not missing history. A failed or incomplete query must not fabricate zeros or an explanation.

## Periods

Use Asia/Ho_Chi_Minh throughout, independent of host timezone. Both periods must fit inside the current calendar month plus the preceding five months. Reject future dates or out-of-horizon periods without silently clipping.

Default comparison is current month to query time against the previous month to the same local day/time. Clamp the comparison day to the shorter month's last day and disclose the actual endpoints. This calendar-month default is the explicit exception to equal-length custom periods.

Custom inputs are inclusive ISO calendar dates (YYYY-MM-DD). Both endpoints must be present. If no comparison period is supplied, select the immediately preceding interval of the same calendar-day count. Explicit periods must have equal calendar-day counts and must not overlap. End dates before today include the entire local day. An end date of today ends at query time and truncates the corresponding final comparison day to the same local clock time. Reject an explicit future comparison or a partially supplied period. Queries use half-open instant boundaries and metadata identifies an ongoing period.

## Reporting boundary

Add a reporting query service and parameterized SQL repository. Read both periods in one SQL statement, scoped by organizationId on payments and customer joins. Aggregate by customer before returning bounded ranked results. Reporting computes all totals, deltas, percentage and residuals with integer arithmetic; Copilot relays them without arithmetic.

Return period totals, delta, optional percentage; up to three largest positive customer deltas and three largest negative customer deltas; independent positive and negative remainder groups; and a separate unknown-customer group (always present, including zero). Each group contains previous/current totals and delta. Deterministic ties use customer ID. Positive groups, negative groups, unknown and residual deltas reconcile to the total. Missing customer records remain in the unknown group, not omitted. Customer IDs distinguish equal names internally and must not be displayed by the assistant.

## Tool and security

Extend getCashFlowSnapshot with an optional comparison object: {} requests the default, {from,to,compareFrom?,compareTo?} requests custom dates. Omission keeps the old snapshot for organization-wide readers. Comparison mode returns comparison data only, not unrelated snapshot queries that can fail or disclose another scope. Validate untrusted shapes and values server-side, including extra fields.

Comparison is unavailable for SALES_REP. Assignment lives on receivables, so visibility of one receivable does not authorize every Payment of that customer. Do not synthesize a customer-level permission boundary. Block before running comparison queries. The ordinary SALES_REP snapshot must also omit organization-wide dashboard metrics and trend. It may return only assigned-receivable aging and assigned top-overdue customers, queried directly without loading the other organization aggregates. Missing identity fails closed. Existing permissions for other roles remain unchanged.

The model receives instructions to state precise periods, timezone, as-of, metric, previous/current totals, delta, conditional percentage, positive and negative contributions, unknown group, other groups and late-recognition caveat. Never claim recorded receipt movements explain business behavior, never expose UUIDs, and never interpret current aging or missing fields as historical facts. Unsupported role is distinct from unavailable data. Database errors retain normal recoverable tool-error handling, with the standard Vietnamese cannot-determine response and no invented figures.

## Scope and verification

No migration, new HTTP endpoint, frontend work, new package, forecast model, refund flow or assignment-history model. Do not repair unrelated reporting/date/history issues.

Test seams: public reporting comparison service (periods, exact arithmetic, tenant/role guard, empty/error cases), SQL repository (one statement, scoped joins and precise edges), snapshot tool (relay and SALES_REP non-disclosure), chat dispatch/schema/prompt (optional comparison and failure guidance). Use RED before implementation per slice. Run focused tests and type checks during work, full relevant unit suite and pnpm verify at the end, domain-check and independent code review before commit. Add a real PostgreSQL integration test; run it if Docker is available, otherwise state the environment limitation. The initial focused baseline passed 18 tests after building shared-types. Docker availability changed during implementation: the new PostgreSQL suite passed all five cases once, but the pre-publication relevant integration rerun could not start containers because the Docker daemon was unavailable. The implementation plan records verification evidence, limitations and the later Docker-enabled follow-up.

The original issue's SALES_REP support and thin reuse-only expectation are superseded by the user-approved fail-closed policy and exact-range reporting query above.
