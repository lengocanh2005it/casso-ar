# 37. Draft tone/language is a structured choice; regeneration is a non-persisted proposal

Date: 2026-12-12

## Status

Accepted

## Context

Copilot reminder drafts are authored by the model from a free-text chat request. Language switching worked only when the user explicitly asked in prose, tone was not expressible at all, and a draft recorded nothing about how it was written. The edit dialog offered manual edits only — there was no way to regenerate a draft under a different tone/language without starting a new chat.

An earlier design (2026-08-21) deliberately dropped tone-based template branches when drafts became model-authored HTML. Resurrecting tone therefore needed a form that does not reintroduce template branching: the choice travels as structured data, the model still authors the text, and the backend verifies the money facts afterwards.

Alternatives considered: let the model pick tone/language through the draft tool schema (the chooser would be the model, not the user); regenerate through a chat turn (drafts are not linked to a conversation, and it would mint throwaway drafts); overwrite the draft in place on regenerate (no undo exists, and the product promise is that the user picks the version to keep); verify amounts on the chat creation path too (the model already fetched them via read tools there, and double-checking would fight the tool loop).

## Decision

- `DraftTone` (`POLITE`/`FIRM`/`FRIENDLY`) and `DraftLanguage` (`VI`/`EN`) are shared BE/FE enums, nullable everywhere. Unset means today's behavior. A choice applies only to the reminder draft, never to chat reply language.
- The chat composer choice is sent with the message; the backend adds a turn-only instruction for that draft and stores the turn's choice on the created draft. The model-visible tool schema is unchanged.
- Regeneration is a proposal-only endpoint: it loads the mutable draft under the same guard as manual edits, enforces the same Copilot quota, generates subject/body from the real receivable/customer/invoice facts through a structured tool call, then verifies the remaining amount and due date actually appear in the proposal (length caps also enforced). Nothing is persisted by regeneration itself.
- Keeping a proposal is an ordinary draft update that also carries its tone/language; manual edits never relabel a draft.
- "FIRM" is bounded in the generation prompt: clear amount/deadline/request, but no legal threats, invented fees or consequences, or shaming language. Amount formatting stays Vietnamese-style for both languages.

## Consequences

- Users can try tones/languages against a real draft and keep either version, with the dialog diff making the delta explicit — including the unsaved manual edits present when regeneration started.
- A regeneration costs one model call against the chat quota and is rate-limited like chat; failures surface in the dialog and leave the current content untouched. Known limitation: quota counting is based on user messages, so regenerations are gated by the current count but do not increment it — the rate limit is the volume brake.
- The backend generation prompt duplicates some draft-writing knowledge that also lives in the chat system prompt; if the two drift, regenerated drafts and chat-created drafts will diverge in style before they diverge in facts (amounts/dates are verified either way).
- Drafts created before this feature have null tone/language and behave exactly as before.
