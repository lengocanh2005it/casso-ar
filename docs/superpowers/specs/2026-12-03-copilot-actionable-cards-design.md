# Copilot Actionable Insight Cards

- Date: 2026-12-03
- Status: Design approved for review
- Scope: One vertical slice across the Copilot response contract and frontend workspace

## Context

Copilot already returns grounded answers from structured tools for overdue receivables, receivable risk and unusual payment patterns. The frontend presents the answer as a text bubble, so users must read the response and formulate the next request themselves. The pending email action also exposes a technical receivable identifier in the visible card even though Copilot responses must not expose internal UUIDs.

## Goals

- Make structured collection findings scannable inside the conversation.
- Give users safe, contextual follow-up prompts without creating a second write path.
- Keep the existing chat, streaming, draft and confirmation flows intact.
- Remove the visible internal identifier from pending email actions.
- Render the same cards for new responses and historical conversations.

## Non-goals

- No new Copilot tool, model or database table.
- No automatic email sending.
- No payment allocation, matching, write-off or dispute workflow.
- No machine-learning risk model.
- No raw tool output in the HTTP response.

## User experience

### Insight cards

The assistant message keeps its natural-language explanation. A structured card appears below it when the response used one of the supported read tools.

The first slice supports three card kinds.

- Overdue receivables show customer, invoice number, remaining amount, due date, overdue days and whether more results exist.
- Risk ranking shows customer, invoice number, amount, risk band, score and the reasons returned by the risk tool.
- Unusual payments show the affected customer or receivable, the relevant amount, the finding kind and the grounded description. Data warnings appear in a separate callout.

Cards are bounded by the existing tool result limits. They show up to three highlighted rows and provide a `Xem tiếp` prompt action only when the result says more data is available. Unknown or empty results do not create an empty card.

### Follow-up prompts

Each supported card may expose one or two prompt buttons such as `Xem lịch sử thanh toán` or `Soạn email nhắc`. A click fills the existing composer and leaves sending to the user. The prompt contains human-readable context only. It never contains a UUID, tool name or schema field name.

### Pending email action

The pending action card shows the customer and invoice label when available, the expiry message and the existing confirm and cancel controls. The visible `Mã kỹ thuật` row and its identifier copy control are removed.

### Responsive behavior

Cards use the existing Copilot card and button primitives. Rows stack on narrow screens. Amounts and status badges remain readable without horizontal scrolling. Focus rings and reduced-motion behavior follow the existing frontend conventions.

## Data contract

`CopilotMessageDto` gains an optional `insightCards` collection. The collection is produced by a presentation mapper from persisted tool calls. The mapper returns only allowlisted DTO fields and ignores malformed output or unsupported tool names.

Each card contains a stable kind, a human-readable title, bounded items, optional warnings, and optional follow-up prompts. The item shapes are discriminated by card kind so frontend rendering cannot depend on arbitrary JSON keys.

The response contract is additive. Clients that do not render `insightCards` continue to receive the existing message and draft fields.

The mapper must redact internal identifiers from titles, labels, descriptions, warnings and follow-up prompts. Internal identifiers may not be copied into user-visible text.

## Data flow

1. The chat use case executes the existing allowlisted tools and persists the tool calls as it does today.
2. The presentation mapper receives the assistant message and its persisted tool calls.
3. The mapper recognizes supported tool names and validates the output shape for that tool.
4. Valid output becomes a bounded `insightCards` DTO. Invalid output is ignored while the normal text message remains available.
5. Both regular responses and conversation-history responses use the same mapper.
6. The streaming `done` event carries the additive DTO after the text delta stream finishes.
7. The frontend renders the cards and places a selected follow-up prompt into the existing composer.

## Backend changes

- Add a pure insight-card mapper beside the Copilot response DTO mapper.
- Add class DTOs for the card union and its item types so the Swagger response remains explicit.
- Extend the response conversion for regular and historical messages.
- Add unit coverage for each supported tool output, malformed output, empty output, warnings and identifier redaction.
- Keep pending-action persistence and confirmation behavior unchanged.

## Frontend changes

- Add shared types for the discriminated card union and prompt actions.
- Add `CopilotInsightCards` and small card-kind renderers.
- Render `insightCards` under the assistant message and keep draft previews unchanged.
- Make prompt actions fill the composer without dispatching a request.
- Remove the technical identifier row from `PendingActionCard`.
- Add component and page tests for all card kinds, malformed or empty cards, prompt filling, warnings, mobile wrapping and the redaction regression.
- Add a viewport assertion for the narrow layout because jsdom cannot verify the actual reflow.

## Error handling

A card conversion failure is isolated to that card. The assistant text remains visible. Tool errors continue to be summarized by the existing Copilot response policy. Data warnings are shown as warnings and never converted into invented values or zero totals.

A follow-up prompt that cannot be sent remains in the composer. It does not create a pending action. Existing quota, permission, rate-limit and idempotency handling remains authoritative when the user submits it.

## Security and authorization

The existing tenant-scoped tool queries remain the source of truth. The mapper does not broaden the data scope. `SALES_REP` restrictions remain enforced by the tools. The card layer does not add payment allocation permissions and does not expose internal identifiers in visible content.

## Verification

The focused backend tests cover the mapper and DTO conversion. The focused frontend tests cover card rendering, prompt filling, warnings and pending-action redaction. The Copilot frontend suite and backend verification run afterward. A viewport test checks the mobile card layout and keyboard-visible controls.

## Acceptance criteria

- Supported overdue, risk and unusual-payment tool calls produce the correct cards.
- A malformed or unsupported tool result never breaks the assistant message.
- No visible pending-action or card content contains an internal UUID.
- Follow-up buttons populate the composer without auto-sending.
- Warning data is visible and clearly distinct from a successful empty result.
- New and historical conversations render the same cards.
- The card layout works without horizontal overflow on mobile.
- Existing email draft, confirm, cancel and quota behavior remains unchanged.
