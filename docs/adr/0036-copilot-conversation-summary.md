# 36. Copilot keeps long conversations usable with a persisted, incremental ConversationSummary

Date: 2026-12-11

## Status

Accepted

## Context

Copilot conversations that run long lose their beginning: the history sent to the model was truncated to the 20 newest stored messages, the same read that feeds the UI. Early goals, viewed customers/receivables, called tools and conclusions fell out of context, while pending actions were never part of model context at all. Simply raising the limit would let per-turn input cost grow without bound until the provider's context window is exceeded.

Alternatives considered: add a real tokenizer and switch on the provider/model context window; recompute a summary from full history on every turn; let the LLM paraphrase everything including amounts and identifiers; run summarization as a durable queue job; store summaries in a separate table; merge the duplicated streaming/non-streaming ReAct loops while touching this. Each was rejected as more machinery than the problem needs at current scale, or as putting money-bearing facts through lossy paraphrase.

## Decision

- ModelContext is built separately from DisplayedHistory. Stored messages are immutable; summarization never edits or deletes them, and the UI read path keeps its current behavior.
- A per-conversation **ConversationSummary** is persisted as columns on `copilot_conversations` (summary jsonb, a covered-through cursor of `(createdAt, id)`, updated-at, and an internal version for CAS). It is merged incrementally: each maintenance run summarizes the oldest uncovered chunk (bounded by count and characters) together with the existing narrative, and the cursor advances only on a successful CAS persist.
- The summary is hybrid by design: goal/conclusions/open items are LLM narrative (forced structured tool output through the existing AI provider port), while facts and tool-call lines are extracted deterministically from stored tool calls and deduplicated by entity. Amounts and identifiers therefore never pass through paraphrase.
- Maintenance normally runs post-turn, fire-and-forget, gated by a soft trigger and a batch floor so the summarizer is not called every turn; it is skipped for aborted partial turns and self-heals on later turns. Only when the assembled context exceeds a hard character cap does summarization run synchronously before the turn (bounded chunks), falling back to shrinking the recent tail at message boundaries. Summarization failure never fails chat.
- Pending-action state is injected live from its own table every turn (current pending plus the latest resolved outcome); the summary is never the source of truth for it.
- Heuristic character/message thresholds gate everything — no tokenizer dependency and no model-specific context-window configuration. A kill-switch env var disables summarization entirely; summary-call usage is logged under its own prompt version.

## Consequences

- Long conversations keep their early context at bounded per-turn cost, and the recent raw tail preserves tool-call/result pairing and continuation cursors exactly as before.
- The summary is lossy by design for narrative text; deterministic facts and open items are prioritized when the rendered block reaches its size cap, and the render warns the model that summary facts may be stale and must be reconfirmed via tools.
- Post-turn fire-and-forget maintenance can be lost on deploy/crash or lag one turn; the covered-through cursor makes the next completed turn retry the same chunk, so the failure mode is delayed memory, not corrupted history. Concurrent maintenance is made safe by CAS on the summary version plus a monotonic cursor, without holding locks across provider calls.
- Existing long conversations need no backfill: they catch up chunk by chunk after rollout.
- Numbers (triggers, tail size, hard cap, render cap, chunk size) are starting constants to tune from observed usage, not architectural commitments.
