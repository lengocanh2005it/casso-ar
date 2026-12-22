# Casso Ledger AR

This glossary names the business concepts used to track receivables and incoming payments.

## Payments and matching

**Payment allocation**:
Assignment of an amount from a received payment to a receivable. One payment can fund multiple receivables, and one receivable can receive allocations from multiple payments.

**Receivable combination suggestion**:
A proposed set of at least two of one uniquely identified customer's open or partially paid receivables, each at its full remaining balance, whose balances exactly total an incoming bank transfer. It remains a review proposal until a human confirms the allocations.
_Avoid_: Automatic multi-invoice match

**Allocation undo**:
Reversal of an active payment allocation that restores the receivable balance while preserving the original allocation as history. A separate collection activity records the undone amount, actor, and reason.

**Near-match overpayment**:
An incoming bank transfer that exceeds a candidate receivable's remaining balance but still appears to be a plausible payment for it.

**Auto-match**:
Allocating an incoming bank transfer to a receivable without human input. Allowed only when the top candidate scores at least 90 and leads the runner-up by at least 10 points.
_Avoid_: Auto-allocation

**Ambiguous match**:
An incoming bank transfer whose top receivable candidate does not lead the runner-up by at least 10 points, whether the competing receivables belong to the same customer or different ones. It always needs a human to choose, even when the top score is 90 or more.
_Avoid_: Tie, Conflict

**Exact invoice reference**:
A bank transfer's content contains an open receivable's complete invoice number, ignoring case and separators and not as part of a longer number. Such a receivable is always considered for matching, however many other open receivables exist.
_Avoid_: Invoice code match

**Matching candidate**:
An open receivable the matching engine has scored against one incoming bank transfer. Each candidate carries the five score components that produced its total, and the scores stay available for review after the transfer is decided.
_Avoid_: Suggestion, Possible match

**Candidate recall**:
The set of receivables a transfer could actually have been matched against. It is settled before scoring: a receivable never surfaced cannot be scored, ranked, or matched, however well its reference or amount would have fitted.
_Avoid_: Match rate, Matching accuracy

**AI matching recommendation**:
An advisory explanation for a transfer whose best matching candidate scores from 60 to under 90. It suggests a receivable for human review; it never allocates money.
_Avoid_: AI decision, Auto-match reason

**Exact-sum receivable group**:
Two or more open receivables of the same customer whose remaining balances add up exactly to a transfer amount. It is only a possible way to match; it never allocates money by itself.
_Avoid_: Suggestion, Possible match

**Exception Queue**:
The accountant's review worklist of received transfers that matching did not settle — both transfers whose candidates need a human choice and transfers with no plausible candidate at all. Every row is received money waiting for an accounting decision, not missing money.
_Avoid_: Unmatched transactions list

**Customer credit**:
Received money that has not been allocated to a receivable and is held for an accountant to allocate intentionally later.

## Receipt reporting

**Recorded receipts (tiền thu đã ghi nhận)**:
Gross incoming money recorded as payments, measured by the original receipt time. Includes unallocated customer credit, excludes transfers still awaiting recognition, and does not deduct refunds. It is not net cash flow. Late reconciliation can change an earlier period's reported amount.
_Avoid_: Net cash flow, allocated receipts

**Receipt movement contribution**:
A customer's recorded receipts in one period minus their recorded receipts in the comparison period. Increases and decreases explain the arithmetic change, not the business reasons for it. Receipts without an identified customer remain a separate unknown group.
_Avoid_: Cause of collection changes

## Collections

**Collection activity**:
An immutable timeline entry about collection work or a receivable change. It explains the receivable's history; the underlying payment and receivable records remain the financial source of truth.

**Reminder execution**:
One dated attempt to send a payment reminder for a receivable under a reminder rule. Its outcome is sent, skipped, or failed.

**Payment reminder draft**:
Email content prepared for one eligible receivable and shown for review before a reminder is sent.
_Avoid_: Reminder execution, sent reminder

**Guided reminder flow**:
A structured Copilot interaction where a user selects one customer and one eligible receivable, reviews the reminder choices and draft, then approves or cancels sending it.
_Avoid_: Automatic reminder, auto-send

**Copilot turn**:
The complete handling of one user question by Copilot, from accepting the question until it is answered, cancelled by the user, or failed. Losing the connection does not end a turn.
_Avoid_: Task, request, stream

**Turn checkpoint**:
The saved progress of an unfinished Copilot turn, from which the turn can continue without repeating completed work. It is discarded once the turn ends or the checkpoint expires.
_Avoid_: Task state, conversation summary

**Copilot memory**:
Something a user explicitly asked Copilot to remember and apply in their later conversations, such as a preference, a naming habit or a way of working with one customer. It belongs to one user in one organization and never records amounts, balances or debt status.
_Avoid_: Conversation summary, turn checkpoint, organization default

**Reminder minimum interval**:
The minimum elapsed time between successful reminder emails for one receivable. Every successful reminder for that receivable, including manual or Copilot reminders, starts the interval; an automated reminder uses the value configured on its matched rule.

**Reminder delivery recovery**:
Resuming delivery for an automated reminder execution left pending because its email job was not accepted. Recovery preserves that execution's identity so a retry does not create another active delivery.

## Billing plans

**Plan catalog**:
The set of subscription plans and the prices and usage limits that define each plan.

**Plan upgrade payment**:
A one-off payment to move an organization's subscription to a strictly higher plan tier.
_Avoid_: Renewal

**Period charge**:
A payment for a billing period that keeps an organization's subscription on its current paid tier. Renewal means paying this charge, not an automatic debit.
_Avoid_: Auto-renewal

**Plan payment history**:
An organization's record of plan payment receipts and older completed plan payments, including evidence requiring review before plan access can be granted. Unpaid attempts are outside this history; older completed payments can have an unknown amount.
_Avoid_: Customer payment history, checkout attempt history

**Plan payment receipt**:
Evidence of one distinct incoming transfer for a plan upgrade payment or period charge. One payment order can receive several transfers; another delivery of the same receipt is not another transfer.
_Avoid_: Payment order, checkout attempt

**Plan payment under review**:
Evidence of a plan payment receipt whose transfer identity, received amount or current eligibility cannot be accepted automatically. Receipt of the money does not itself grant or renew plan access.
_Avoid_: Failed payment, unpaid attempt

**Received amount**:
The integer VND reported for a plan payment transfer in authenticated PayOS transaction data. It is distinct from the checkout quote and from the total amount received across an order.
_Avoid_: Plan price, checkout quote

**Initial payment confirmation outcome**:
The result of checking a plan payment receipt when it is first confirmed. It records whether the receipt was accepted automatically or required review at that moment, rather than the current progress of a review task.
_Avoid_: Current reconciliation status

**Checkout quote**:
The amount an organization is asked to pay for a plan payment, fixed when its payment link is created.
_Avoid_: Current catalog price, amount received

**Payment confirmation time**:
The moment the platform confirms receipt of money for a plan payment. It is distinct from the payer's transfer time and from granting plan access.
_Avoid_: Transfer time

## Bank notifications

**Webhook inbox**:
The record of one bank transaction notification received from Casso Flow, tracked from `RECEIVED` to `PROCESSED` or `FAILED`. `FAILED` can be retried; `PROCESSED` is terminal and never reverts, even if the job is redelivered.
_Avoid_: Webhook log, webhook event

**Webhook inbox recovery**:
Getting a persisted `RECEIVED` webhook inbox back onto the queue after its enqueue failed, so it is never left scheduled for nothing. Three paths, all rescheduling under the same deterministic `tx-<providerTransactionId>` job id so a still-pending job is deduplicated: the receive path logs and rethrows so the provider retries, a duplicate provider delivery re-enqueues an inbox still in `RECEIVED`, and a periodic sweep re-enqueues inboxes left `RECEIVED` past the stale window when the provider never retries.
_Avoid_: Webhook replay, retry

## AR ledger and reconciliation

**AR reconciliation finding**:
A finding that identifies one failed comparison of a receivable or payment balance against its supporting records.
_Avoid_: Reconciliation status

## Unusual payment patterns

**Payment shortfall finding**:
A finding for a payment linked to exactly one receivable, where it is the only payment for that receivable and its amount is at least 1,000,000 VND and 10% below the receivable's original amount. Ordinary partial payments outside both thresholds are not shortfall findings.

**Near-duplicate bank transactions**:
Two distinct positive bank transactions received within 24 hours that share the same non-empty counterparty account, amount, and non-empty transfer content. Transactions with the same provider transaction ID are webhook delivery duplicates, not near-duplicate findings. Ignored transactions and refunds are outside this concept.

**Historical-late payment finding**:
A finding where a customer's latest payment with exactly one active allocation is at least 3 days and 30% later than the median non-negative delay of at least three earlier payments, measured from each receivable's due date to the payment's received time. Customers without three earlier payments do not produce this finding.

**Unusual payment finding**:
A read-only finding that explains one payment shortfall, near-duplicate bank transaction pair, or historical-late payment using the affected customer or receivable and concrete figures.
