# Copilot guided reminder flow

- **Issue:** [#549](https://github.com/lengocanh2005it/casso-ar/issues/549)
- **Status:** Approved for planning after the grilling session
- **Date:** 2026-12-12

## Goal

Give a user with manual-reminder permission a deterministic Copilot flow for preparing one payment-reminder email. The user selects a customer, selects one eligible receivable, reviews its facts, chooses draft tone and language, previews the draft, and confirms or cancels the send proposal.

The flow uses the existing draft, send-proposal, and confirmation behavior. It never sends an email without the existing explicit confirmation.

## Decisions settled so far

1. One flow handles one customer and one receivable. Bulk reminder composition is outside this issue.
2. Eligible receivables have status `OPEN` or `PARTIALLY_PAID`, a positive remaining amount, and no dispute. Receivables that are not yet due are eligible.
3. The existing overdue-only read tool remains unchanged. A separate read query or tool supplies the guided flow's broader eligible set.
4. The picker uses tenant-scoped deterministic reads. Selecting customers and receivables does not call the model or consume Copilot quota.
5. The guided entry point is available only to users with `REMINDER_SEND_MANUAL`. Existing Copilot read access remains independent.
6. Customer choices are searchable and paginated. Receivable choices are scoped to the selected customer, searchable by invoice number, and paginated. An empty result has an explicit way back to customer selection.
7. Each guided step is represented in the same conversation as a compact persisted guided event. Recording an event does not call the model or consume quota.
8. The in-progress state belongs to the active conversation. Leaving for free chat preserves the selected context for the next turn. Switching conversations clears the in-progress UI state.
9. A final draft attempt revalidates tenant, permission, receivable status, remaining amount, dispute state, and customer email. A stale selection creates neither a draft nor a pending action and returns to receivable selection with a reason.
10. Cancelling before draft creation clears only UI state. Cancelling after a draft and send proposal exist cancels the proposal and retains the draft for later review or reopening.
11. The tone and language step reuses the structured choices delivered by issue #544. The current composer choices are the initial defaults.
12. Guided events use the existing message store with an additive `GUIDED` message kind and structured event data. History and the live UI read the same ordered stream, and recording an event does not call the model.
13. The final guided turn creates the draft and send proposal together. The email preview and pending-action card appear together, and the existing confirmation endpoint remains the only send path.
14. Going back after draft creation cancels the current send proposal, retains the old draft as `CANCELLED`, and returns to selection. A later attempt creates a new draft.
15. The final tone and language choice updates the current session's composer defaults. The user can change it later.
16. The picker excludes customers without a valid email. A customer whose email becomes invalid after selection fails before draft creation and explains why.
17. Conversation history returns the current pending action for a conversation. Reloading or switching conversations restores a live action, while an expired action is shown as expired and does not block the composer.
18. Confirmation revalidates the same tenant, permission, receivable eligibility, dispute state, remaining balance, and customer email before changing the action to `CONFIRMED` or enqueueing email. A failed check leaves the action pending.
19. `GUIDED` events are excluded from model history and conversation summaries by default. A single bounded guided-context block is added only to the next free-chat turn after the user exits the flow.
20. Guided event data may retain customer and receivable IDs on the backend. History DTOs expose only business labels and facts, never UUIDs or internal payloads.
21. The guided context is consumed by one next free-chat turn and then cleared. Switching conversations preserves pending actions in the old conversation while an explicit free-chat exit cancels the current pending action.
22. Customer ordering is name then ID. Receivable ordering is due date then ID, and that stable order is used across pages and searches.
23. Draft creation uses a dedicated guided endpoint and use case. It accepts authenticated internal selections, loads current facts, invokes structured AI generation, and reuses the existing draft and pending-action behavior. It does not put IDs in chat content.
24. The customer picker returns only customers with a valid email and at least one eligible receivable at query time.
25. Draft creation stores a private snapshot of customer, recipient, invoice, amount, due date, status, and dispute facts. Confirmation is blocked when any snapshot fact changes.
26. The guided preview is read-only. Manual editing stays in the existing Drafts tab after the user cancels the proposal or reopens the draft.
27. Each state transition appends one `GUIDED` event with a `flowId`, step, status, display labels, and private continuation data. The state sequence is `STARTED`, `CUSTOMER_SELECTED`, `RECEIVABLE_SELECTED`, `OPTIONS_SELECTED`, `DRAFT_CREATED`, `SEND_PROPOSED`, `CANCELLED`, `EXITED`, and `COMPLETED`.
28. The start action is available in the Copilot toolbar and the empty-state suggestion. The wizard is inline in the chat workspace and provides back, cancel, and free-chat actions.
29. Picker reads, event persistence, and facts preview do not consume Copilot quota. The final structured AI draft call consumes one quota turn. Generation errors keep the choices and allow retry.
30. SALES_REP scope follows the existing assigned-receivable rule. Other roles use their organization-scoped permissions.
31. The guided picker has dedicated Copilot read endpoints for eligible customers and receivables. Shared `/customers` and `/receivables` list semantics remain unchanged.
32. A conversation with a live pending action cannot start another guided flow until the action is confirmed or cancelled.
33. Backend transactions append terminal `CANCELLED`, `COMPLETED`, and `EXITED` events. The frontend updates optimistically only after the API succeeds, and cancelling a pending action with its guided event is atomic.
34. Snapshot mismatches return `CONFLICT`, keep the action pending, enqueue no email, and expose a stable business reason. The UI offers cancellation or a new draft attempt.
35. Guided draft creation is idempotency-key protected. A retry with the same key returns the same draft and pending action, while a new key starts a new attempt.
36. Confirm and cancel require ownership of the conversation and `REMINDER_SEND_MANUAL` in addition to the existing action checks.
37. Reloading a conversation shows compact guided-event timeline cards but does not reopen an unfinished wizard. Only a live pending action is interactive. The current step, navigation labels, empty states, retry controls, and focus behavior meet the mobile and ARIA requirements.

## Open design questions

- Exact guided-event persistence contract and how events are rendered in regular and historical conversation views.
- Whether the guided context is attached to the next free-chat request as explicit fields or rendered into a bounded user-visible summary.
- The read query shape, ordering, search semantics, and whether the same query is exposed as an AI tool for final fact retrieval.
- The exact preview boundary, including when the draft tool runs and when the send proposal is created.
- Reconciliation of an existing pending action when the user reloads, switches conversations, or exits to free chat.
- The user-visible treatment of missing customer email, a receivable becoming disputed, or a customer losing access during the flow.
- Whether the existing confirmation use case must revalidate receivable eligibility and customer email again immediately before sending.
- The exact event payloads and the boundary between data needed for model context and data kept only for UI history.
- The snapshot used to detect amount, due-date, recipient, or customer changes between preview and confirmation.
- The authenticated contract that carries the selected receivable into the final model turn without trusting a user-visible ID.
- Whether the guided picker is embedded in the Copilot workspace or opened in a modal/sheet, and where it can be started in a non-empty conversation.

## Out of scope

- Automatic sending or bypassing the existing confirmation endpoint.
- Changes to reminder execution, delivery, minimum-interval enforcement, or email queue behavior.
- A new permission separate from `REMINDER_SEND_MANUAL`.
- Resuming an unfinished guided flow across devices or after a full page reload.
- Applying tone or language choices to ordinary Copilot replies.

## Verification map

- Picker endpoint tests cover tenant isolation, SALES_REP assignment scope, email eligibility, dispute filtering, stable ordering, search, pagination, and empty results.
- Guided event tests cover ordered transitions, ownership, terminal transactions, idempotency, redaction, and model-context exclusion.
- Draft endpoint tests cover one AI call, structured facts, tone/language, quota, retry, stale selections, and no duplicate draft/action on repeated keys.
- Confirmation tests cover snapshot mismatch, pending retention, ownership, idempotency, current email, receivable status, dispute, and queue handoff.
- Frontend component and viewport tests cover every step, back, cancel, free-chat exit, event timeline, pending-action restore, no-results states, mobile layout, keyboard focus, and ARIA labels.
