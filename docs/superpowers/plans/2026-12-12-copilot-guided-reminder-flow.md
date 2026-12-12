# Copilot guided reminder flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the deterministic Copilot guided reminder flow from issue #549, including tenant-scoped pickers, persisted `GUIDED` history events, structured draft creation, pending-action restore, snapshot validation, and accessible frontend navigation.

**Architecture:** Keep customer and receivable eligibility in Copilot application ports and infrastructure adapters. Add a guided application service behind dedicated Copilot controller routes. Extend the existing Copilot message store additively with a `GUIDED` role and JSON event payload, exclude it from model context, and return a redacted public event DTO. Reuse `DraftReminderEmailTool`, `CopilotPendingAction` and confirmation delivery while adding a private draft snapshot and a transactional confirmation guard.

**Tech Stack:** NestJS 11, TypeORM, PostgreSQL migrations, React 19, React Query, Vitest, Jest, Testing Library, shared DraftTone/DraftLanguage enums.

## Global Constraints

- Eligible receivables are `OPEN` or `PARTIALLY_PAID`, have positive remaining amount, and have no open dispute.
- Every guided query and write is organization-scoped. SALES_REP sees only assigned receivables.
- Picker reads and event writes do not consume Copilot quota. Structured draft generation consumes one Copilot draft-generation quota unit.
- No email is sent without the existing pending-action confirmation endpoint.
- Confirmation rechecks tenant, ownership, permission, receivable eligibility, current customer email and the saved draft snapshot before enqueueing.
- Internal IDs stay in backend event/snapshot payloads and are redacted from history DTOs and user-visible labels.
- Money remains integer VND. New ORM money fields are not introduced.
- All new write endpoints accept and enforce `Idempotency-Key`.
- Backend production code has no `any`, unsafe casts, NestJS in domain, or cross-module infrastructure imports.
- Every behavior change gets a focused red-green test before implementation and a full relevant suite at the end.

---

### Task 1: Guided eligibility ports and tenant-scoped read queries

**Files:**
- Create: `apps/backend/src/modules/copilot/application/guided-reminder-repository.port.ts`
- Create: `apps/backend/src/modules/copilot/application/list-guided-customers.usecase.ts`
- Create: `apps/backend/src/modules/copilot/application/list-guided-receivables.usecase.ts`
- Create: `apps/backend/src/modules/copilot/infrastructure/typeorm-guided-reminder.repository.ts`
- Create: `apps/backend/src/modules/copilot/application/list-guided-customers.usecase.spec.ts`
- Create: `apps/backend/src/modules/copilot/application/list-guided-receivables.usecase.spec.ts`
- Modify: `apps/backend/src/modules/copilot/copilot.module.ts`

**Interfaces:**
- `IGuidedReminderRepository.listCustomers(input): Promise<GuidedCustomerPage>`
- `IGuidedReminderRepository.listReceivables(input): Promise<GuidedReceivablePage>`
- Customer results contain only `id`, `name`, `email` and a count of eligible receivables.
- Receivable results contain `id`, `customerId`, `invoiceNumber`, `remainingAmount`, `dueDate`, `status`, `isDisputed`.

- [ ] **Step 1: Write the failing tests** for customer search, stable name/ID order, valid email filtering, eligible-receivable existence, SALES_REP scope, receivable customer scoping, invoice search, pagination and empty results.
- [ ] **Step 2: Run the focused specs** with `pnpm --filter @casso-ar/backend exec jest --runInBand --runTestsByPath ...` and observe the missing port/use-case failures.
- [ ] **Step 3: Implement the repository port and TypeORM query** with explicit selects, `organizationId`, open statuses, `originalAmount > paidAmount`, open-dispute exclusion, customer email validation and deterministic `(name,id)` / `(dueDate,id)` order.
- [ ] **Step 4: Implement the two read use cases** using `TenantContextService`, role scoping and bounded page/limit validation.
- [ ] **Step 5: Run the two focused specs** and confirm they pass.
- [ ] **Step 6: Wire the provider and use cases into `CopilotModule` and commit** `feat: add guided reminder read queries`.

### Task 2: GUIDED message records, migration and redacted history

**Files:**
- Modify: `apps/backend/src/modules/copilot/application/conversation-repository.port.ts`
- Modify: `apps/backend/src/modules/copilot/infrastructure/copilot-message.orm-entity.ts`
- Modify: `apps/backend/src/modules/copilot/infrastructure/typeorm-copilot-conversation.repository.ts`
- Create: `apps/backend/src/database/migrations/20261212000000-add-copilot-guided-events.ts`
- Modify: `apps/backend/src/modules/copilot/presentation/dto/copilot-response.dto.ts`
- Modify: `apps/backend/src/modules/copilot/application/copilot-chat.usecase.ts`
- Modify: `apps/backend/src/modules/copilot/application/conversation-summary.ts`
- Test: existing repository, DTO and summary specs plus new `guided-event.spec.ts`

**Interfaces:**
- Add `CopilotMessageRole = 'USER' | 'ASSISTANT' | 'TOOL' | 'GUIDED'`.
- Add `CopilotGuidedEventRecord` with private IDs and display facts.
- Add nullable `guidedEvent` JSONB to the message record and ORM entity.
- Add a public `guidedEvent` DTO with no UUIDs.
- Add `appendGuidedEvent(event, manager?)` through the existing conversation repository.

- [ ] **Step 1: Write a failing mapper/history test** proving a `GUIDED` message returns a compact redacted event and never exposes `flowId`, customerId, receivableId or draftId.
- [ ] **Step 2: Run the focused DTO and summary specs** and observe the missing role/field failures.
- [ ] **Step 3: Add the nullable migration and explicit ORM/domain mapping** with a reversible `up`/`down` pair.
- [ ] **Step 4: Exclude GUIDED records from `toAiHistory`, summary chunks, and fact extraction** while preserving chronological history response rendering.
- [ ] **Step 5: Add repository persistence and tests** for organization/user ownership and event ordering.
- [ ] **Step 6: Run focused backend specs and commit** `feat: persist guided Copilot events`.

### Task 3: Pending-action restore and ownership guards

**Files:**
- Modify: `apps/backend/src/modules/copilot/application/get-copilot-conversation-messages.usecase.ts`
- Modify: `apps/backend/src/modules/copilot/presentation/dto/copilot-response.dto.ts`
- Modify: `apps/backend/src/modules/copilot/presentation/copilot.controller.ts`
- Modify: `apps/backend/src/modules/copilot/application/confirm-pending-action.usecase.ts`
- Modify: `apps/backend/src/modules/copilot/application/cancel-pending-action.usecase.ts`
- Modify: `apps/backend/src/modules/copilot/application/pending-action-repository.port.ts`
- Modify: `apps/backend/src/modules/copilot/infrastructure/typeorm-copilot-pending-action.repository.ts`
- Test: focused history, confirm and cancel specs

- [ ] **Step 1: Add failing tests** for history returning a live pending action, expiry being marked without blocking, and a non-owner being rejected by confirm/cancel.
- [ ] **Step 2: Implement the additive history response** `{ items, pendingAction }`, preserving old callers that only read `items`.
- [ ] **Step 3: Add transaction-aware pending-action locking and ownership checks** through the conversation owner and `REMINDER_SEND_MANUAL` permission.
- [ ] **Step 4: Run focused specs and commit** `fix: restore and guard Copilot pending actions`.

### Task 4: Draft snapshot and structured guided draft use case

**Files:**
- Modify: `apps/backend/src/modules/copilot/application/draft-repository.port.ts`
- Modify: `apps/backend/src/modules/copilot/infrastructure/copilot-draft.orm-entity.ts`
- Modify: `apps/backend/src/modules/copilot/infrastructure/typeorm-copilot-draft.repository.ts`
- Modify: `apps/backend/src/modules/copilot/application/tools/draft-reminder-email.tool.ts`
- Modify: `apps/backend/src/modules/copilot/copilot.module.ts`
- Create: `apps/backend/src/modules/copilot/application/create-guided-reminder-draft.usecase.ts`
- Create: `apps/backend/src/modules/copilot/application/create-guided-reminder-draft.usecase.spec.ts`
- Create: `apps/backend/src/database/migrations/20261212010000-add-copilot-draft-snapshot.ts`

- [ ] **Step 1: Write failing tests** for snapshot persistence, stale selection rejection, tone/language prompt facts, structured tool output validation, no draft on provider failure, and no duplicate write under a repeated key.
- [ ] **Step 2: Run the focused spec** and observe the missing snapshot/use-case failures.
- [ ] **Step 3: Add nullable snapshot JSONB and migration**. Keep old drafts readable with a null snapshot.
- [ ] **Step 4: Extend `DraftReminderEmailTool`** to derive customer, invoice, dispute, status, amount and due-date facts and save the snapshot, accepting an optional transaction manager.
- [ ] **Step 5: Implement the guided use case**. Enforce owner/permission and one live pending action, call the AI provider outside the write transaction with a required structured `recordGuidedDraft` tool, enforce draft quota, then persist draft, pending action and `DRAFT_CREATED`/`SEND_PROPOSED` events atomically.
- [ ] **Step 6: Run focused specs and commit** `feat: create guided reminder drafts with snapshots`.

### Task 5: Confirmation snapshot revalidation and event terminal states

**Files:**
- Modify: `apps/backend/src/modules/copilot/application/confirm-pending-action.usecase.ts`
- Modify: `apps/backend/src/modules/copilot/application/cancel-pending-action.usecase.ts`
- Modify: `apps/backend/src/modules/copilot/application/pending-action-repository.port.ts`
- Modify: relevant copilot module wiring
- Test: `confirm-pending-action.usecase.spec.ts`, `cancel-pending-action.usecase.spec.ts`

- [ ] **Step 1: Write failing tests** for amount/status/dispute/email/snapshot mismatches returning `CONFLICT`, keeping action `PENDING`, and avoiding template/queue writes.
- [ ] **Step 2: Implement locked transactional validation before the status transition**. Preserve current template/execution transaction and queue handoff only after validation succeeds.
- [ ] **Step 3: Add atomic guided `CANCELLED`, `EXITED` and `COMPLETED` event writes** for the relevant transition endpoints.
- [ ] **Step 4: Run focused specs and commit** `fix: revalidate guided reminder sends`.

### Task 6: Guided controller DTOs and API contracts

**Files:**
- Create: `apps/backend/src/modules/copilot/presentation/dto/guided-reminder-query.dto.ts`
- Create: `apps/backend/src/modules/copilot/presentation/dto/guided-reminder.dto.ts`
- Modify: `apps/backend/src/modules/copilot/presentation/copilot.controller.ts`
- Modify: `apps/backend/src/modules/copilot/presentation/copilot.controller.spec.ts`
- Modify: `apps/backend/src/modules/copilot/copilot.module.ts`

- [ ] **Step 1: Write failing controller/DTO tests** for picker routes, event route, structured draft route, validation, tenant/permission errors, error details and Swagger decorators.
- [ ] **Step 2: Implement typed DTO classes** with `class-validator`, explicit Swagger properties and bounded pagination.
- [ ] **Step 3: Add routes** under `/copilot/guided/customers`, `/copilot/guided/customers/:customerId/receivables`, `/copilot/conversations/:id/guided-events`, and `/copilot/conversations/:id/guided-draft`, using idempotency for writes.
- [ ] **Step 4: Run controller specs, backend type-check and arch-check. Commit** `feat: expose guided reminder endpoints`.

### Task 7: Frontend API, state machine and timeline components

**Files:**
- Modify: `apps/frontend/src/features/copilot/types.ts`
- Modify: `apps/frontend/src/features/copilot/api/copilot-api.ts`
- Create: `apps/frontend/src/features/copilot/api/copilot-guided-api.ts`
- Create: `apps/frontend/src/features/copilot/components/guided-reminder-flow.tsx`
- Create: `apps/frontend/src/features/copilot/components/guided-reminder-flow.spec.tsx`
- Create: `apps/frontend/src/features/copilot/components/guided-event-timeline.tsx`
- Create: `apps/frontend/src/features/copilot/components/guided-event-timeline.spec.tsx`
- Modify: `apps/frontend/src/features/copilot/components/message-list.tsx`
- Modify: `apps/frontend/src/features/copilot/api/use-copilot.ts`

- [ ] **Step 1: Write failing component tests** for every step, valid options only, search/pagination, back/cancel, empty results, tone/language defaults, preview, retry and pending-action restoration.
- [ ] **Step 2: Implement API types/functions and the local flow state machine**. Keep server data in React Query and flow state in the Copilot page tree.
- [ ] **Step 3: Render redacted event timeline cards and restore pending action from history** without reopening an unfinished wizard.
- [ ] **Step 4: Run focused Vitest specs and frontend type-check. Commit** `feat: add guided reminder flow components`.

### Task 8: Copilot page integration and accessibility

**Files:**
- Modify: `apps/frontend/src/features/copilot/pages/copilot-page.tsx`
- Modify: `apps/frontend/src/features/copilot/components/copilot-welcome-state.tsx`
- Modify: `apps/frontend/src/features/copilot/pages/copilot-page.spec.tsx`
- Modify: `apps/frontend/e2e/copilot-scroll.e2e.ts` or create `apps/frontend/e2e/copilot-guided-reminder.e2e.ts`

- [ ] **Step 1: Write failing page tests** for toolbar/welcome entry, one-live-action guard, free-chat exit, context preservation, switching conversations and composer tone/language defaults.
- [ ] **Step 2: Integrate the flow inline** with Back/Cancel/Free chat controls, mobile wrapping, focus return, keyboard activation and explicit ARIA labels.
- [ ] **Step 3: Add browser coverage** for mobile picker layout, no horizontal overflow, keyboard focus, empty states and the confirmation card.
- [ ] **Step 4: Run focused frontend specs and browser tests, then commit** `feat: integrate guided reminder flow in Copilot`.

### Task 9: Documentation, verification and review

**Files:**
- Modify: `docs/wayfinder/feature-map.md`
- Modify: `docs/superpowers/specs/2026-12-12-copilot-guided-reminder-flow-design.md`
- Modify: `GLOSSARY.md`
- Existing ADR: `docs/adr/0038-copilot-guided-reminder-flow.md`

- [ ] **Step 1: Update feature-map status** to `in-progress` when implementation starts and `done` only after verification with the actual commit reference.
- [ ] **Step 2: Run domain-check** across changed backend production files and fix any tenant, transaction, money, derived-field or unsafe-cast violation.
- [ ] **Step 3: Run focused backend/frontend tests, backend and frontend type-checks, `pnpm verify`, integration/e2e coverage and `git diff --check`.
- [ ] **Step 4: Review the full diff against the approved spec and commit** `test: verify guided reminder flow`.
- [ ] **Step 5: Run the code-review skill against `main`, fix every accepted finding in follow-up commits, and rerun affected verification.

## Plan self-review

- Picker eligibility, tenant scope, SALES_REP scope, stable ordering and empty states are covered by Task 1.
- GUIDED persistence, redaction, model exclusion and history display are covered by Task 2.
- Pending restore, expiry, ownership and one-live-action behavior are covered by Task 3 and Task 8.
- Snapshot creation, structured AI, quota, idempotency and stale data checks are covered by Tasks 4–6.
- Confirmation revalidation and terminal event atomicity are covered by Task 5.
- Mobile, keyboard, ARIA, retry, back, cancel and free-chat exits are covered by Tasks 7–8.
- Documentation and required verification are covered by Task 9.
