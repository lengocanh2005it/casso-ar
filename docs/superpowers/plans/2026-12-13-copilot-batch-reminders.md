# Copilot Batch Reminders Implementation Plan

**Issue:** #548 — Copilot: gửi nhắc thanh toán hàng loạt có xác nhận chung
**Goal:** From one Copilot request, prepare up to 10 independent reminder drafts + pending actions (10-min expiry), show one common confirmation screen (select/deselect/edit per draft), and send selected items via the existing per-item confirm logic with per-item results.

## Agreed seams (TDD)

1. `BatchConfirmPendingActionsUseCase.execute(actionIds, userId)` — loops existing `ConfirmPendingActionUseCase`; catches per item. Catches: all-success, partial failure (expired), dedupe. Misses: single-confirm internals (covered by existing spec).
2. `PrepareBatchReminderDraftsTool.execute(input, organizationId, userId, conversationId)` — per item: eligibility check, template draft via existing `DraftReminderEmailTool`, pending action in same tx. Catches: tenant/eligibility skips, cap 10, snapshot payload. Misses: LLM choice of ids.
3. `FindOverdueReceivablesTool` `minDaysOverdue` — referenceDate shift. Catches: >30d threshold.
4. `UpdateCopilotDraftUseCase` with PENDING draft — allowed only via `findMutableDraft(..., {allowPending:true})` for update; delete/regenerate/reopen unchanged. Snapshot preserved, so confirm revalidation still protects facts.
5. FE `BatchPendingActionCard` + `useCopilotChat.confirmBatchPendingActions` — selection, inline edit (PATCH draft), per-item result reasons, no send button without `REMINDER_SEND_MANUAL` (page gate, existing pattern).

## Tasks

### Task 1: Batch confirm (backend)
- Create `batch-confirm-pending-actions.usecase.ts` (+spec): dedupe ids preserving order; `runBatch` over `ConfirmPendingActionUseCase.execute`; map to `{actionId,status:'CONFIRMED'|'FAILED',reminderExecutionId,errorCode,message}` + counts.
- Create `presentation/dto/batch-confirm-actions.dto.ts`: `actionIds` `@IsArray @ArrayMinSize(1) @ArrayMaxSize(10) @IsUUID('all',{each:true})`; response DTO classes with `@ApiProperty`.
- Controller: `POST actions/batch-confirm`, `@RequirePermission(REMINDER_SEND_MANUAL)`, `@ApiIdempotencyKey`, idempotency wrap like single confirm; swagger `@ApiOperation/@ApiCreatedResponse/@ApiErrorResponse`. Extend `copilot.controller.spec.ts` (wrap + retry passthrough).
- Register provider in `copilot.module.ts` (controller dep optional like guided ones to avoid breaking existing controller spec constructions — check spec first; if it constructs with all args, add arg there).

### Task 2: Edit PENDING draft (backend)
- `find-mutable-draft.ts`: add `options?: { allowPending?: boolean }`; PENDING throws only when not allowed; CONFIRMED always throws.
- `update-copilot-draft.usecase.ts`: pass `{ allowPending: true }`.
- Specs: `update-copilot-draft.usecase.spec.ts` PENDING test now expects success; `find-mutable-draft.spec.ts` add allowPending case (default still rejects).

### Task 3: Payload enrichment + restore list (backend)
- `pending-action-repository.port.ts`: payload gains `remainingAmount?`, `dueDate?`; `enrichSendReminderEmailPayload` sets both from receivable. Port gains `findCurrentPendings(conversationId)` (createdAt ASC).
- TypeORM repo implements it via `scopedFindMany({conversationId,status:'PENDING'}, {select, order ASC})`.
- `GetCopilotConversationMessagesUseCase`: returns `pendingActions` (live only; expired marked expired). Singular compat: first live, else latestResolved only if something expired.
- DTOs: `CopilotPendingActionDto.payload` extended; `CopilotChatResponseDto.pendingActions`; `CopilotConversationMessagesDto.pendingActions`; mapper extracts batch-tool draft items into `message.drafts`.
- Fix test mocks implementing the port (add `findCurrentPendings`).

### Task 4: Overdue threshold (backend)
- `find-overdue-receivables.tool.ts`: schema `minDaysOverdue` integer 0–365; validate in execute; `referenceDate = now - minDays*86400000` when set.
- Dispatch in `copilot-chat.usecase.ts` forwards it. Extend `copilot-read-tools.spec.ts`.

### Task 5: Batch draft tool + chat wiring (backend)
- Create `tools/prepare-batch-reminder-drafts.tool.ts` (+spec): NAME `prepareBatchReminderDrafts`; input `{receivableIds: string[]}`; >10 → VALIDATION_ERROR; dedupe; per item tx (draft tool + pending create with snapshot from saved draft + enriched payload); deterministic VN template from real facts (escaped); per-item failed items with errorCode/message. Tone/language forwarded to draft tool.
- Registry: add name to `SAFE_TOOL_NAMES`; module factory registers it `requiresReminderPermission:true`; providers add tool + batch confirm usecase.
- Chat usecase: optional last ctor param for tool; `executeTool`/`runNonSendToolCalls` gain `conversationId?` param (2 call sites each loop); batch case guards tool presence + conversationId; collector loads created pending actions after tool results in both loops; `CopilotChatResult.pendingActions` (+stream done event); prompt entry for explicit group requests (findOverdue minDaysOverdue → prepareBatchReminderDrafts, max 10, summarize failures).
- Controller chat/stream/guided responses include `pendingActions`.

### Task 6: Frontend batch confirmation
- Types: payload optional `customerName/invoiceNumber/remainingAmount/dueDate`; `CopilotTurnResult.pendingActions?`; history response `pendingActions?`; `BatchConfirmResult` type.
- API: `confirmCopilotActionsBatch(actionIds)` POST `/actions/batch-confirm` + idempotency header.
- Hook `use-copilot.ts`: `batchPendingActions` state + `applyPendingState` helper used by history/stream/applyTurnResult; TTL timer for batch; `blockedByPendingAction` includes batch; `confirmBatchPendingActions(ids)` → removes confirmed, keeps failed, toast summary, returns result; `cancelBatchPendingActions(ids)` loops existing cancel endpoint.
- Component `batch-pending-action-card.tsx` (+spec): rows with checkbox (all selected default), customer/invoice/amount/due/recipient, `EmailDraftPreview compact`, inline edit (subject Input + body Textarea + save via `updateCopilotDraft`), footer confirm-selected + cancel-remaining, per-item failure reason after batch confirm, 10-minute expiry copy.
- Page: render batch card when `batchPendingActions.length>0 && canSendManual`; build items from actions × flattened message drafts.

### Task 7: Docs + verify
- `docs/wayfinder/feature-map.md`: Frontier entry #548 in-progress + counts line.
- Run focused specs per slice (RED first), `tsc --noEmit` per app, full `pnpm verify`, `domain-check` skill, commit per slice, final `code-review` skill + fixes.

## Global constraints
- Money integers VND; tenant scope every query; no `any` in prod; DTO response classes; swagger decorators on new endpoint; Vietnamese user-facing copy; no new dependencies.
