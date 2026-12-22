# A Copilot turn outlives its connection and resumes from a leased checkpoint

Date: 2026-12-22

## Status

Accepted

## Context

Issue #582 needs an interrupted Copilot turn to continue without repeating completed work or duplicating drafts and pending actions. A turn runs up to five model rounds, and its tools write drafts before the turn ends. Losing the client connection is common and harmless to the server; losing the process (every deploy, a crash) is what actually destroys progress.

The two-tier idempotency on the streaming endpoint cannot carry this. It stores only a final result, deletes the key on error, and after a crash blocks the same key for the 5 minutes chosen in ADR-0015, too long for someone waiting at the screen.

## Decision

- **A lost connection does not end a turn.** The server runs it to completion and the client fetches the outcome when it returns. Only an explicit Stop cancels a turn, and a cancelled turn cannot be resumed.
- **Progress is a turn checkpoint in PostgreSQL.** The model's requested tool calls are saved before any tool runs. A writing tool saves its result in the same transaction as the draft or pending action it creates; a batch does so per receivable. An unfinished model round is called again.
- **Liveness is a lease, not an age.** The running process holds a 30-second lease renewed every 10 seconds. After it lapses another process may claim the turn. Each claim increments an attempt number that every later write must match, so a slow former owner cannot write.
- **The turn record replaces the second idempotency tier of the streaming endpoint only.** ADR-0015 still governs every other idempotent endpoint and the acceptance of the user's question.
- **The client triggers resume.** There is no background worker. Checkpoints expire 10 minutes after their last update, matching pending-action expiry.

## Considered Options

- **Abort on disconnect, resume on reconnect.** Saves tokens when the user never returns, but turns every network blip into a recovery. Waste is already bounded by the round limit.
- **Redis checkpoints.** Expiry comes free, but a checkpoint could not commit atomically with a draft, leaving a window that creates duplicates.
- **Shortening the ADR-0015 threshold.** Affects every idempotent endpoint and would re-run slow but live requests.
- **Replaying streamed text on reconnect.** Needs buffered deltas and cross-request fan-out; polling the turn state costs only the typing effect.

## Consequences

- Tokens are spent on answers nobody may read, up to the round limit.
- Resumed turns may use tool results up to 10 minutes old. Sending an email still revalidates at confirmation.
- The no-duplicate guarantee covers resume only. Running a question again after expiry can create a second draft.
- Writing tools must accept the caller's transaction and record their checkpoint in it; a new writing tool that does not will reintroduce duplicates.
