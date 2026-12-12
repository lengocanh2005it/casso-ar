# Deterministic Copilot guided reminder flow

Issue #549 needs a step-by-step reminder composer while preserving tenant scope, explicit send confirmation, and reliable history. We chose dedicated Copilot read and draft endpoints, structured `GUIDED` events in the existing message store, and a backend snapshot checked again at confirmation. This keeps selection and validation deterministic, leaves the model responsible for email wording only, and prevents stale or duplicated sends.

## Considered Options

- A chat-only wizard would spend quota on selection and let the model reinterpret a chosen receivable.
- Reusing the generic customer and receivable list contracts would leak reminder-specific eligibility rules into shared APIs.
- A separate event table would make the history boundary explicit but would add a second ordered stream to merge and secure.

## Consequences

The change needs additive message metadata, guided read and draft contracts, migrations, idempotency handling, and confirmation revalidation. Guided events remain visible to users but are excluded from model context. The existing draft, pending-action, confirmation, and email queue paths remain the send boundary.
