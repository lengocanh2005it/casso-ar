# Copilot Actionable Insight Cards Implementation Plan

> **For agentic workers** — Use superpowers:executing-plans for inline execution, task by task. Steps use checkboxes for tracking.

**Goal** — Present overdue, risk and unusual-payment findings as readable cards with composer-only follow-up prompts and business-facing email confirmation.

**Architecture** — Project persisted tool outputs through a pure presentation mapper into additive message DTOs. Render those DTOs through one frontend card component and pass selected prompts to the existing page composer. Ordinary responses, SSE completion and conversation history already share toCopilotMessageDto.

**Tech stack** — Existing TypeScript, NestJS Swagger DTOs, React, shadcn components, Jest, Vitest and Playwright.

## Global constraints

- Approved design at docs/superpowers/specs/2026-12-03-copilot-actionable-cards-design.md.
- Work in D:/casso-ledger/.worktrees/feat/copilot-actionable-cards-design on feat/copilot-actionable-cards-design.
- Every behavior change follows an observed RED → GREEN → REFACTOR cycle.
- Money remains integer VND. Validate tool monetary values as finite safe integers.
- Use explicit field projection and runtime guards for persisted JSON.
- Visible labels, accessible labels and follow-up prompts exclude internal identifiers.
- Existing tool queries enforce tenant scope and role permissions.
- Apply domain-check after backend changes and verification-before-completion before commits.
- Run focused tests, relevant full suites, pnpm verify, integration tests and viewport checks before feature completion.

## Source findings and implementation decisions

- trackReadToolCalls already persists all read-tool results across model rounds in both chat paths. The mapper consumes those records directly.
- Overdue output contains remainingAmount and dueDate. Compute displayed overdue calendar days relative to message.createdAt in Asia/Ho_Chi_Minh. Historical cards therefore retain their original day counts.
- Risk reasons are objects containing code and message. Project the validated message strings and retain the score and band returned by the tool.
- Historical-late findings supply delays and dates. Their cards display those facts. Monetary fields apply to shortfall and near-duplicate findings.
- Retain up to ten valid rows per card, initially showing three. Local Xem thêm and Thu gọn controls reveal already-loaded rows. A separate Xem tiếp prompt is available only for overdue results with hasMore, a valid nextCursor and due-date ordering.
- A warning-only unusual-payment result renders a warning callout. An empty successful result with no warnings renders nothing.
- Preserve tool-call order and row order. Distinct calls retain separate cards. React keys use each card position within its message.
- Follow-ups use the business customer name and invoice number when available. Identical labels require the existing chat disambiguation flow.
- Append a selected prompt to existing composer text with one space and focus the composer. The current composer is a single-line input. Disable prompt buttons while sending, loading history, awaiting confirmation or blocked by quota.
- Display recordedAt as Dữ liệu tại thời điểm trả lời. A follow-up submission goes through the existing chat/tool flow.
- Keep legacy message rendering. For a message with a structured overdue card, render the prose with renderAssistantContent without also converting it into a second visual receivable list.

## File map

All source paths below are relative to the feature worktree.

| File | Responsibility |
| --- | --- |
| apps/backend/src/modules/copilot/presentation/dto/copilot-insight-card.dto.ts | Swagger classes and card union |
| apps/backend/src/modules/copilot/presentation/copilot-insight-card.mapper.ts | Validate persisted JSON and project safe cards |
| apps/backend/src/modules/copilot/presentation/copilot-insight-card.mapper.spec.ts | Projection, validation, bounds and redaction |
| apps/backend/src/modules/copilot/presentation/dto/copilot-response.dto.ts | Attach cards to assistant messages |
| apps/backend/src/modules/copilot/presentation/dto/copilot-response.dto.spec.ts | Legacy messages and additive DTO coverage |
| apps/backend/src/modules/copilot/presentation/copilot.controller.spec.ts | Regular, history and SSE response contracts |
| apps/backend/test/copilot-chat.integration.spec.ts | Persisted tool output through HTTP and history |
| apps/frontend/src/features/copilot/types.ts | Feature-local HTTP card interfaces |
| apps/frontend/src/features/copilot/components/copilot-insight-cards.tsx | Card variants, warnings and local expansion |
| apps/frontend/src/features/copilot/components/copilot-insight-cards.spec.tsx | Rendering and prompt callbacks |
| apps/frontend/src/features/copilot/components/message-list.tsx | Place cards below their assistant message |
| apps/frontend/src/features/copilot/components/message-list.spec.tsx | Cards, prose and draft coexistence |
| apps/frontend/src/features/copilot/components/copilot-message-bubble.tsx | Select prose rendering for structured overdue messages |
| apps/frontend/src/features/copilot/components/copilot-message-bubble.spec.tsx | Legacy rendering and duplicate-list regression |
| apps/frontend/src/features/copilot/pages/copilot-page.tsx | Fill and focus the composer |
| apps/frontend/src/features/copilot/pages/copilot-page.spec.tsx | History, streaming completion and composer guards |
| apps/frontend/src/features/copilot/components/pending-action-card.tsx | Business-facing email confirmation |
| apps/frontend/src/features/copilot/components/pending-action-card.spec.tsx | Identifier-exposure regression |
| apps/frontend/e2e/copilot-insight-cards.e2e.ts | Viewport and keyboard behavior |
| apps/frontend/tsconfig.e2e.json | Include the card types used by viewport fixtures |
| docs/wayfinder/feature-map.md | Track implementation and shipping |

Keep card-kind render functions inside the card component until their size warrants separate files. Reuse existing primitives and layout invariants.

## Contract used by every task

Implement exported backend class DTOs with the following field shapes and a Dto suffix. Mirror the interfaces in frontend types.ts. This block defines the wire contract, with optional insightCards on the existing message type.

~~~ts
interface CopilotInsightPrompt {
  intent: 'PAYMENT_HISTORY' | 'DRAFT_REMINDER' | 'CONTINUE';
  label: string;
  prompt: string;
}
interface CopilotOverdueInsightItem {
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: string;
  overdueDays: number;
  prompts: CopilotInsightPrompt[];
}
interface CopilotRiskInsightItem extends CopilotOverdueInsightItem {
  riskScore: number;
  riskBand: 'HIGH' | 'MEDIUM' | 'LOW';
  reasons: string[];
}
interface CopilotUnusualInsightItem {
  kind: 'SHORTFALL' | 'NEAR_DUPLICATE' | 'HISTORICAL_LATE';
  customerName: string | null;
  invoiceNumber: string | null;
  description: string;
  prompts: CopilotInsightPrompt[];
}
interface CopilotInsightCardBase {
  title: string;
  recordedAt: string;
}
interface CopilotOverdueInsightCard extends CopilotInsightCardBase {
  kind: 'OVERDUE';
  items: CopilotOverdueInsightItem[];
  continuationPrompt: CopilotInsightPrompt | null;
}
interface CopilotRiskInsightCard extends CopilotInsightCardBase {
  kind: 'RISK';
  items: CopilotRiskInsightItem[];
}
interface CopilotUnusualInsightCard extends CopilotInsightCardBase {
  kind: 'UNUSUAL_PAYMENT';
  items: CopilotUnusualInsightItem[];
  warnings: string[];
}
type CopilotInsightCard =
  | CopilotOverdueInsightCard
  | CopilotRiskInsightCard
  | CopilotUnusualInsightCard;
~~~

Document the union with ApiExtraModels, ApiPropertyOptional and getSchemaPath from the installed Swagger package. Array items use oneOf and a kind discriminator. Nested arrays explicitly reference their DTO classes.

## Task 1 — Project overdue results through the message contract

### Files and interfaces

Create the backend DTO, mapper and mapper tests from the file map. Modify copilot-response.dto.ts and its tests.

Export toCopilotInsightCards(message: CopilotMessageRecord): CopilotInsightCardDto[]. It consumes persisted unknown tool outputs and produces explicitly projected cards. Invoke it for ASSISTANT messages. Other roles receive an empty array.

- [x] Prepare the worktree for execution. Copy the main checkout's ignored backend .env with Copy-Item -LiteralPath, keeping its contents out of logs. Copy additional local env files needed by the existing tests, keep them ignored and run pnpm install in this worktree. Add an in-progress feature-map entry linking the approved spec and plan.
- [x] Add the first mapper test below, then run the focused command and observe a missing mapper failure.

~~~ts
it('projects overdue rows without routing identifiers', () => {
  const message: CopilotMessageRecord = {
    id: 'message-1', organizationId: 'org-1', conversationId: 'chat-1',
    role: 'ASSISTANT', content: 'Công nợ quá hạn',
    createdAt: new Date('2026-12-03T10:00:00Z'),
    toolCalls: [{
      id: 'call-1', name: 'findOverdueReceivables', input: {},
      output: {
        items: [{
          receivableId: 'rec-secret', customerId: 'customer-secret',
          customerName: 'An Phát', invoiceNumber: 'HD-001',
          remainingAmount: 13000000, dueDate: '2026-12-01T00:00:00Z',
        }], hasMore: false, nextCursor: null,
      },
    }],
  };
  const [card] = toCopilotInsightCards(message);
  expect(card).toMatchObject({
    kind: 'OVERDUE', recordedAt: '2026-12-03T10:00:00.000Z',
    items: [{ customerName: 'An Phát', remainingAmount: 13000000, overdueDays: 2 }],
    continuationPrompt: null,
  });
  expect(JSON.stringify(card)).not.toContain('rec-secret');
  expect(JSON.stringify(card)).not.toContain('customer-secret');
});
~~~

~~~powershell
pnpm --filter @casso-ar/backend exec jest --runInBand --runTestsByPath src/modules/copilot/presentation/copilot-insight-card.mapper.spec.ts
~~~

- [x] Implement the DTO classes and overdue projection. Connect the additive response field as follows.

~~~ts
insightCards: message.role === 'ASSISTANT'
  ? toCopilotInsightCards(message)
  : [],
~~~

Validate the root object, arrays, finite safe-integer monetary values, nullable invoice labels and ISO dates. Derive calendar-day numbers from the two Ho Chi Minh calendar dates using the installed timezone library. Bound items to ten. Build prompts with JSON.stringify around business labels so quotes and newlines stay data. Each usable overdue row receives Xem lịch sử thanh toán and Soạn email nhắc prompts.

Project fields explicitly. Remove exact routing values from recognized identifier fields in that call and UUID-shaped substrings from visible strings, then trim. Drop rows whose required business label becomes empty. Skip malformed rows and retain valid siblings. Ignore malformed roots and provider-error objects. Set overdueDays to at least zero for future-due risk rows. Set each prompt intent explicitly to PAYMENT_HISTORY, DRAFT_REMINDER or CONTINUE.

- [x] Add one failing regression at a time for null calls, legacy outputs, USER/TOOL roles, unsupported tools, unsafe amounts, invalid dates, malformed siblings, contaminated labels, ten-row bounds and local midnight. Change the system clock while holding message.createdAt fixed to prove historical overdue days stay stable.
- [x] Test continuation only with hasMore, a valid cursor and due-date ordering. Amount-ranked results have no continuation. The prompt includes the human search context, while the cursor stays in persisted tool history.
- [x] Add DTO regressions proving existing drafts, content and partial flags survive and legacy messages gain insightCards: []. Run mapper/DTO tests and backend type-check. Inspect the diff, then commit feat: project overdue Copilot insight cards.

## Task 2 — Add risk and unusual-payment projections

### Files and interfaces

Extend the DTO, mapper and mapper tests from Task 1. Retain the same exported mapper signature and implement RISK and UNUSUAL_PAYMENT branches using the shared contract.

- [x] Add a failing risk test using rankReceivablesByRisk output with score 75, band HIGH and reasons [{ code: 'OPEN_DISPUTE', message: 'Có tranh chấp đang mở' }]. Assert the score stays 75 and reasons become ['Có tranh chấp đang mở']. Run the Task 1 focused command and observe the missing RISK card failure.
- [x] Implement risk projection. Validate an integer score from 0 through 100, the three band values and reason message strings. Preserve source order. Generate the two contextual row prompts.
- [x] Add a failing shortfall test and then project paymentAmount, expectedAmount and shortfallAmount into the exact Vietnamese description below using Intl.NumberFormat('vi-VN').

~~~ts
expect(card.items[0].description).toBe(
  'Đã thanh toán 9.000.000 VNĐ, số tiền dự kiến 10.000.000 VNĐ, còn thiếu 1.000.000 VNĐ.',
);
~~~

- [x] Add failing tests and implementations sequentially for NEAR_DUPLICATE and HISTORICAL_LATE. Near-duplicate descriptions include both returned amounts and dates. Historical-late descriptions include latestDelayDays, historicalMedianDelayDays and excessDelayDays. Accept finite nonnegative fractional days when the tool supplies them. Monetary validation remains safe-integer based.
- [x] Expose a history prompt for unusual findings with a usable customer name. If customer and invoice are both known, add a reminder prompt asking chat to check the current receivable first. Leave prompts empty when business context is insufficient.
- [x] Test every warning code, then map it to a fixed Vietnamese sentence for unavailable payment, allocation, bank-transaction, history, receivable, customer and invoice data. Deduplicate warnings. Unknown codes produce Một phần dữ liệu chưa khả dụng. without echoing the code.

~~~ts
expect(card).toMatchObject({
  kind: 'UNUSUAL_PAYMENT', items: [],
  warnings: ['Chưa đọc được dữ liệu giao dịch ngân hàng.'],
});
~~~

- [x] Test warning-only results, empty-success results, malformed nested transaction summaries, UUIDs in free-text labels, same-name rows and mixed calls. Keep the mapper pure with zero repository access.
- [x] Run mapper/DTO tests and backend type-check. Inspect the diff, then commit feat: project risk and unusual payment insight cards.

## Task 3 — Render cards with local expansion and callbacks

### Files and interfaces

Modify frontend types.ts. Create copilot-insight-cards.tsx and its tests. Add insightCards?: CopilotInsightCard[] to CopilotMessage.

~~~ts
interface CopilotInsightCardsProps {
  cards: CopilotInsightCard[];
  onPromptSelect?: (prompt: string) => void;
  promptsDisabled?: boolean;
  canSendManual?: boolean;
}
~~~

- [x] Define a valid overdue card fixture matching Task 1 with one history prompt, then add this first component test.

~~~tsx
const select = vi.fn();
render(<CopilotInsightCards cards={[card]} onPromptSelect={select} />);
expect(screen.getByText('An Phát')).toBeVisible();
fireEvent.click(screen.getByRole('button', { name: 'Xem lịch sử thanh toán' }));
expect(select).toHaveBeenCalledWith(card.items[0].prompts[0].prompt);
~~~

- [x] Run the command below and observe the missing component failure.

~~~powershell
pnpm --filter @casso-ar/frontend exec vitest run src/features/copilot/components/copilot-insight-cards.spec.tsx
~~~

- [x] Implement the three discriminated card branches with existing Card, Badge and Button primitives. Format validated numeric VND directly. Render business strings as React text and dates in Asia/Ho_Chi_Minh. Translate risk bands to Rủi ro cao, Rủi ro trung bình and Rủi ro thấp.
- [x] Add a failing four-row test, then implement local expansion. Initially use items.slice(0, 3). Xem thêm expands returned rows. Thu gọn restores three. Set aria-expanded and aria-controls on the stable toggle. Only the separate Xem tiếp button invokes the continuation callback.
- [x] Test warning-only output, missing metadata, disabled prompts, unknown runtime kinds and malformed runtime entries. Add small shape guards beside the rendering for consumed arrays and fields. Keep valid fixtures typed. Default canSendManual to false and hide DRAFT_REMINDER prompts unless it is true. Test both roles through the existing canSendManual calculation.
- [x] Use min-w-0, wrapping text and tabular amounts. Counts describe returned results. Label available pagination Còn kết quả khác. Render snapshot time. Keep semantic warning markup and existing focus styles.
- [x] Run focused tests and frontend type-check. Inspect the diff, then commit feat: render actionable Copilot insight cards.

## Task 4 — Connect history, streaming and the composer

### Files and interfaces

Modify MessageList, CopilotMessageBubble, CopilotPage and their existing tests from the file map. Pass onPromptSelect?: (prompt: string) => void, promptsDisabled?: boolean and canSendManual?: boolean through MessageList. Forward the page's existing canSendManual permission result. Add hasStructuredOverdueCard?: boolean to CopilotMessageBubble, defaulting to false.

- [x] Add a failing MessageList test with an assistant message containing an overdue card and a draft preview. Assert both artifacts appear under the message. Run the component command below and observe the absent card failure.

~~~powershell
pnpm --filter @casso-ar/frontend exec vitest run src/features/copilot/components/message-list.spec.tsx src/features/copilot/components/copilot-message-bubble.spec.tsx
~~~

- [x] Render cards for completed assistant messages. Pass the structured-overdue flag when an overdue card exists. Use renderAssistantContent for prose in that case and retain renderSegments for legacy messages. Preserve draft previews and partial-response feedback.
- [x] Add a page regression using its existing sseResponse helper. Supply cards in done, click a prompt and assert the composer value and focus. Reset the existing fetch spy after completion and verify the click sends zero requests.

~~~tsx
const composer = screen.getByRole('textbox', { name: 'Nhập câu hỏi' });
fireEvent.change(composer, { target: { value: 'Ghi chú đang viết' } });
fireEvent.click(screen.getByRole('button', { name: 'Xem lịch sử thanh toán' }));
expect(composer).toHaveValue('Ghi chú đang viết ' + selectedPrompt);
expect(composer).toHaveFocus();
expect(fetchMock).not.toHaveBeenCalled();
~~~

Use the page test's existing fetch spy as fetchMock and the card fixture's prompt as selectedPrompt.

- [x] Run the page command below and observe the composer assertion failure.

~~~powershell
pnpm --filter @casso-ar/frontend exec vitest run src/features/copilot/pages/copilot-page.spec.tsx
~~~

- [x] Add and connect this page callback, using the same disabled state for card prompt buttons.

~~~tsx
function selectInsightPrompt(prompt: string) {
  if (isSending || isLoadingHistory || blockedByPendingAction || quotaExceededMessage) return;
  setDraft((current) => current.trim() ? current + ' ' + prompt : prompt);
  composerRef.current?.focus();
}
~~~

- [x] Add regressions for an empty composer, loading history, pending actions, exceeded quota, switching conversations, partial streams and legacy messages. Load cards through the history API mocks and assert they reappear after selecting a prior conversation.
- [x] Assert SSE deltas show prose and done introduces cards once. Submit a selected prompt explicitly and verify the existing send flow performs the request. Card clicks on an older message retain the active conversation.
- [x] Run focused tests and the complete frontend suite. Inspect the diff, then commit feat: connect Copilot cards to follow-up prompts.

## Task 5 — Remove identifier exposure from confirmation

### Files and interfaces

Modify PendingActionCard and its tests. Retain its current prop signature so existing inline action fixtures and parent callers continue to type-check. Parent callbacks already close over the action needed for confirm and cancel.

- [x] Replace the test expecting a technical copy button with this regression. Keep the fixture payload so it exercises the original exposure.

~~~tsx
expect(screen.getByText('INV-2026-001 — Công ty An Phát')).toBeVisible();
expect(screen.queryByText('Mã kỹ thuật:')).not.toBeInTheDocument();
expect(screen.queryByRole('button', { name: /Sao chép mã/ })).not.toBeInTheDocument();
expect(container.innerHTML).not.toContain(receivableId);
~~~

- [x] Run the focused command and observe the technical-label failure.

~~~powershell
pnpm --filter @casso-ar/frontend exec vitest run src/features/copilot/components/pending-action-card.spec.tsx
~~~

- [x] Delete the technical row and unused TruncatedCopyId import. Retain Khoản phải thu as the label fallback, expiry text and confirm/cancel callbacks.
- [x] Run existing confirm/cancel progress tests, page tests and frontend type-check. Inspect the diff, then commit fix: remove technical identifiers from Copilot confirmation.

## Task 6 — Verify HTTP persistence, responsive behavior and completion

### Files and interfaces

Extend copilot.controller.spec.ts and apps/backend/test/copilot-chat.integration.spec.ts. Create apps/frontend/e2e/copilot-insight-cards.e2e.ts. Reuse stubApi, openRoute, assertNoHorizontalScroll, assertNoHorizontalOverflowIn and assertMinTapTarget from the viewport harness.

- [x] Add contract regressions through regular response, SSE done and history conversion. Supply a persisted assistant record with a supported call and assert equal insightCards in each response. Preserve the existing 403 history-ownership check and usable pending-action/draft metadata.
- [x] Extend the existing integration provider mock to return a real overdue read call followed by prose. Submit through the HTTP chat route, load saved messages and compare cards. Assert cards exclude IDs while persisted tool history retains routing context. Keep RED/GREEN evidence from the message-conversion tests in Task 1 and add integration coverage through the public entry point.
- [x] Create viewport fixtures covering all three kinds, warnings alone, ten returned rows, 200-character customer names and large safe-integer amounts. Follow copilot-scroll.e2e.ts for session initialization, usage/history stubs and alert routes.
- [x] Run the new viewport test before fixing any layout failures it exposes. Use the harness for dimension assertions and include the following keyboard checks.

~~~ts
await openRoute(page, '/copilot', '[aria-label="Thông tin công nợ"]');
await assertNoHorizontalScroll(page);
await assertNoHorizontalOverflowIn(page, '[aria-label="Thông tin công nợ"]');
await assertMinTapTarget(page.getByRole('button', { name: 'Xem thêm' }).first());
await page.getByRole('button', { name: 'Xem thêm' }).first().focus();
await page.keyboard.press('Enter');
await expect(page.getByRole('button', { name: 'Thu gọn' }).first()).toBeFocused();
~~~

Use Thông tin công nợ as the semantic cards-region label. Test keyboard access to a prompt, visible focus, composer focus and local expansion without a network call. Exercise the configured reduced-motion setting and both light and dark themes.

- [x] Run these verification commands from the worktree and capture exit codes and test counts.

~~~powershell
pnpm --filter @casso-ar/backend exec jest --runInBand --testPathPatterns=copilot
pnpm --filter @casso-ar/backend test -- --runInBand
pnpm --filter @casso-ar/frontend test
pnpm verify
pnpm --filter @casso-ar/backend exec jest --config ./test/jest-e2e.json --runInBand --runTestsByPath test/copilot-chat.integration.spec.ts test/copilot-drafts.e2e-spec.ts
pnpm --filter @casso-ar/backend test:e2e -- --runInBand
pnpm --filter @casso-ar/frontend exec playwright test e2e/copilot-insight-cards.e2e.ts e2e/copilot-scroll.e2e.ts
pnpm --filter @casso-ar/frontend test:viewport
~~~

Install Chromium through test:viewport:install if absent. If another worktree owns port 5173, set PLAYWRIGHT_PORT for this run. If Docker is unavailable, record the concrete integration blocker while completing independent checks.

- [x] Apply .claude/skills/domain-check.md. Review touched backend code for integer money, tenant scope, architecture, transactions, rollups, casts and derived fields. Inspect generated Swagger with the existing backend build/docs workflow and verify the card oneOf classes and nested array references resolve.
- [x] Match every acceptance criterion to test evidence. Review the diff with the repository code-review workflow. Fix findings with regression coverage and repeat affected checks.
- [x] Update the feature-map entry with verified implementation state. Add the actual PR reference and shipped date when those events occur. Commit test: verify actionable Copilot card integration.

## Plan self-review

| Approved requirement | Task |
| --- | --- |
| Three grounded card groups | 1–3 |
| Historical JSON validation, redaction and bounds | 1–2 |
| Three initial rows and access to remaining results | 3 |
| Composer-only contextual actions | 3–4 |
| Regular, streaming and history parity | 1, 4, 6 |
| Warning-only and empty-success behavior | 2–3 |
| Business-facing email confirmation | 5 |
| Legacy prose, drafts and quota behavior | 1, 4–6 |
| Responsive layout, focus and reduced motion | 3, 6 |
| Verification, integration and feature tracking | 1, 6 |

All six implementation tasks are complete. The execution evidence below records verification and review decisions.

## Execution record — 2026-12-03

Implemented in the original feature worktree and branch, without new dependencies or helper agents. The ignored backend environment was copied without logging its contents, dependencies were installed, and shared types were built. Review and verification are complete; the commits remain local for review. No PR or shipped date has been invented.

| Task | Implementation commit |
| --- | --- |
| Overdue projection and additive message DTO | `a807e162 feat: project overdue Copilot insight cards` |
| Risk and unusual-payment projection | `3b5179cf feat: project risk and unusual payment insight cards` |
| Card rendering and local expansion | `cead30eb feat: render actionable Copilot insight cards` |
| Composer, history and streaming behavior | `33ada8c6 feat: connect Copilot cards to follow-up prompts` |
| Pending-action identifier removal | `ee05adfc fix: remove technical identifiers from Copilot confirmation` |
| Integration, viewport coverage and review fixes | Final commit: `test: verify actionable Copilot card integration` |

### Verification evidence

All completed commands below exited 0. Worker limits kept the checks within local memory; the browser used `PLAYWRIGHT_PORT=5193`.

| Command | Result |
| --- | --- |
| `pnpm --filter @casso-ar/backend exec jest --runInBand --runTestsByPath src/modules/copilot/presentation/copilot-insight-card.mapper.spec.ts src/modules/copilot/presentation/dto/copilot-response.dto.spec.ts src/modules/copilot/presentation/copilot.controller.spec.ts` | 3 suites / 58 passed |
| `pnpm --filter @casso-ar/backend exec jest --runInBand --testPathPatterns=copilot` | Initial broad run: 413 suites / 1,933 passed; the worktree path makes this pattern match every backend unit test |
| `pnpm --filter @casso-ar/backend test -- --runInBand` | Final run: 413 suites / 1,934 passed, including the additional malformed-risk-band regression |
| `pnpm --filter @casso-ar/frontend exec vitest run src/features/copilot/components/copilot-insight-cards.spec.tsx src/features/copilot/components/message-list.spec.tsx src/features/copilot/components/copilot-message-bubble.spec.tsx src/features/copilot/pages/copilot-page.spec.tsx --maxWorkers=2` | 4 files / 108 passed |
| `pnpm --filter @casso-ar/frontend exec vitest run src/features/copilot/components/copilot-insight-cards.spec.tsx --maxWorkers=1` | After the final renderer type correction: 12 passed |
| `pnpm --filter @casso-ar/frontend test --maxWorkers=1` | 200 files / 1,154 passed; includes the 5 pending-action regressions |
| `pnpm verify --env-mode=loose` | 8/8 lint, type and architecture tasks; 4/4 test/build tasks. Backend 1,934, frontend 1,154 and shared-types 14 tests passed |
| `pnpm --filter @casso-ar/backend exec jest --config ./test/jest-e2e.json --runInBand --runTestsByPath test/copilot-chat.integration.spec.ts test/copilot-drafts.e2e-spec.ts` | 2 suites / 15 passed |
| `pnpm --filter @casso-ar/backend test:e2e -- --runInBand` | Final run: 46 suites / 310 passed / 1 existing skip |
| `pnpm --filter @casso-ar/frontend exec playwright test e2e/copilot-insight-cards.e2e.ts e2e/copilot-scroll.e2e.ts --workers=1` | After the final TypeScript corrections: 30 passed |
| `pnpm --filter @casso-ar/frontend test:viewport --workers=2` | Full suite: 414 passed / 1 existing skip |
| `pnpm --filter @casso-ar/frontend test:viewport:install` | Chromium installed successfully |
| `pnpm --filter @casso-ar/backend build` | Passed |
| `pnpm --filter @casso-ar/frontend type-check` | Passed, including the e2e project |
| `node .superpowers/sdd/2026-12-03-copilot-actionable-cards/check-swagger.cjs` | Fresh build: 11 schemas, three `oneOf` variants and all nested references resolve |
| `git diff --check` | Passed |

`pnpm verify` received `VITEST_MAX_THREADS=2`, `VITEST_MIN_THREADS=1`, `VITEST_MAX_FORKS=2` and `VITEST_MIN_FORKS=1`; loose environment mode passes these worker limits to its nested test command. The backend integration skip is the existing tax-verification IP-lockout case in `auth-flow.e2e-spec.ts`. The viewport skip is the existing mobile-nav tap-target assertion at desktop width, where the control is deliberately hidden. No environment blocker remains.

### Review and regression decisions

Behavior changes were exercised through the mapper, rendered components, page flows and HTTP routes. Observed RED/GREEN cycles covered initial card projection/rendering, composer filling, identifier removal and the review regressions. Review removed a `String(riskBand)` coercion that could throw for malformed persisted JSON, guarded non-array historical card metadata, added the recorded Ho Chi Minh clock time and translated all three unusual-payment kind labels. Structured overdue prose remains readable without generating a second legacy receivable list.

The first viewport failures came from fixture assumptions: light mode does not add a `light` class, the installed tap-target helper takes page/selector/minimum arguments, and the exact collapse label must exclude the sidebar toggle. Corrected the fixtures and selectors; no product layout change was needed. The final repository gate then exposed a renderer union-narrowing error and the missing Copilot type-file entry in the existing composite e2e project. An explicit item-union annotation and one include entry fixed those compiler failures; both the compiler and affected runtime/browser tests passed afterward. The include entry is a configuration-only TDD exception.

Applied `.claude/skills/domain-check.md` to all three changed backend production files. They remain in presentation, validate safe-integer VND, derive overdue days from the recorded message date, and introduce no repository access, writes, stored derived values, entity changes, rollup changes, unsafe casts or production `any`. Existing tenant, transaction, concurrency and permission boundaries remain authoritative. The domain import scan and architecture checks found no violations.

Reviewed standards and specification requirements without subagents, as explicitly requested. No remaining findings.

| Acceptance criterion | Evidence |
| --- | --- |
| Three grounded card groups, stable order and ten-row bound | Mapper and card component suites |
| Malformed/unsupported data preserves the assistant message | Mapper, card and MessageList regressions |
| Card context and pending confirmation exclude routing identifiers | Mapper redaction, HTTP persistence and pending-action regressions |
| Follow-up selection appends/focuses without sending; explicit submit retains the active conversation | Page and keyboard viewport tests |
| Warnings differ from successful empty results | Fixed-code mapping and warning-only component cases |
| Regular response, SSE completion and history agree | Controller parity, real Postgres chat/history integration and conversation-switch tests |
| Mobile wrapping, expansion, focus, light/dark and reduced motion | New card fixture plus full viewport suite across five sizes |
| Drafts, partial streams, confirmation, cancellation, quota and permissions survive | Existing Copilot suites, added page guards and draft integration |

Detailed local logs and the generated Swagger artifact are retained under `.superpowers/sdd/2026-12-03-copilot-actionable-cards/`. Live AI-provider behavior and actual email delivery were not exercised; tests mock those external services. No push, PR or merge was performed.
