# Copilot final UI polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Make the Copilot email preview, drawers, composer, and surrounding controls feel cohesive and comfortable across desktop and mobile viewports.

**Architecture:** Reuse the existing Copilot components, shadcn primitives, Tailwind tokens, and iframe preview document. Keep API/data behavior unchanged and express polish through small markup, utility-class, and state-rendering changes with focused component assertions and existing viewport invariants.

**Tech Stack:** React, TypeScript, Tailwind CSS utilities, shadcn UI primitives, Vitest, Playwright.

## Global Constraints

- Preserve the stored email HTML and `createEmailPreviewDocument` pipeline.
- Preserve current Copilot API calls, draft actions, sheet behavior, and accessible labels.
- Respect `prefers-reduced-motion` with existing `motion-safe` and `motion-reduce` utilities.
- Keep the frontend free of new dependencies.
- Run focused Copilot tests, viewport tests, `pnpm verify`, and `git diff --check` before completion.

---

### Task 1: Shape the email preview like a real mailbox

**Files:**
- Modify: `apps/frontend/src/features/copilot/components/email-draft-preview.tsx`
- Test: `apps/frontend/src/features/copilot/components/email-draft-preview.spec.tsx`
- Test: `apps/frontend/src/features/copilot/components/drafts-list.spec.tsx`

**Interfaces:**
- Consumes: existing `subject`, `recipientEmail`, `bodyHtml`, and `compact` props.
- Produces: the same preview/code tabs and iframe title, with a clearer mail header and compact card layout.

- [x] **Step 1: Add a failing assertion** for the mail header metadata and compact preview height/class contract using the existing `EmailDraftPreview` test helpers.
- [x] **Step 2: Run the focused preview tests** and confirm the new assertion fails against the current nested-card markup.
- [x] **Step 3: Replace the nested generic card chrome** with a single mail surface. Keep subject as the primary heading, show recipient context in a lightweight metadata row, keep the iframe as the only white paper surface, and retain the code tab and copy action.
- [x] **Step 4: Keep compact cards short** by using the compact iframe height and reducing redundant borders/padding around the preview.
- [x] **Step 5: Run `pnpm --filter @casso-ar/frontend test -- src/features/copilot/components/email-draft-preview.spec.tsx src/features/copilot/components/drafts-list.spec.tsx --run` and confirm all focused tests pass.

### Task 2: Polish drawer loading, empty, error, and motion states

**Files:**
- Modify: `apps/frontend/src/features/copilot/components/copilot-history-sidebar.tsx`
- Modify: `apps/frontend/src/features/copilot/components/drafts-list.tsx`
- Test: `apps/frontend/src/features/copilot/components/copilot-history-sidebar.spec.tsx`
- Test: `apps/frontend/src/features/copilot/components/drafts-list.spec.tsx`

**Interfaces:**
- Consumes: existing query state props and draft pagination state.
- Produces: the same list callbacks, roles, labels, and actions with shaped loading feedback and consistent state transitions.

- [x] **Step 1: Add failing assertions** for history skeleton structure and reduced-motion-safe entrance classes on list/empty/error surfaces.
- [x] **Step 2: Run the focused sidebar and draft tests** and confirm the new assertions fail.
- [x] **Step 3: Add history skeleton rows** using the existing `Skeleton` primitive while the first page is loading, preserving the current status role and empty state when loading completes with no rows.
- [x] **Step 4: Add the shared fade-up treatment** to loaded list/empty/error surfaces with a `motion-reduce` fallback, while leaving pagination and mutation behavior unchanged.
- [x] **Step 5: Run the focused sidebar and draft tests** and confirm all assertions pass.

### Task 3: Make the composer resilient on small screens

**Files:**
- Modify: `apps/frontend/src/features/copilot/pages/copilot-page.tsx`
- Test: `apps/frontend/src/features/copilot/pages/copilot-page.spec.tsx`
- Test: `apps/frontend/e2e/app-surfaces.e2e.ts`

**Interfaces:**
- Consumes: the existing composer state, send/stop crossfade, and form submit behavior.
- Produces: the same question submission and stop actions with stable action width, flexible input sizing, and safe-area-aware bottom spacing.

- [x] **Step 1: Add a failing component assertion** for the flexible input/action wrapper classes and preserved accessible `Gửi`/`Dừng` names.
- [x] **Step 2: Run the focused page test** and confirm it fails before the layout classes are added.
- [x] **Step 3: Add `min-w-0 flex-1` to the input, keep the action cluster shrink-safe, and add mobile bottom safe-area padding to the form without changing handlers or disabled rules.
- [x] **Step 4: Extend the Copilot viewport assertion** to check the composer remains within the viewport at the narrow projects.
- [x] **Step 5: Run the focused page test and the Copilot viewport grep** and confirm both pass.

### Task 4: Align Copilot control styling and verify the whole surface

**Files:**
- Modify: `apps/frontend/src/features/copilot/components/copilot-history-sidebar.tsx`
- Modify: `apps/frontend/src/features/copilot/pages/copilot-page.tsx`
- Modify: `apps/frontend/src/features/copilot/components/drafts-list.tsx`
- Test: affected Copilot component and page specs

**Interfaces:**
- Consumes: the completed preview, drawer, and composer markup.
- Produces: consistent transition, focus, border, radius, and spacing utilities across the Copilot workspace.

- [x] **Step 1: Normalize the existing utility classes** on drawer headers, history items, draft action footers, preview tabs, and composer controls using the current design tokens.
- [x] **Step 2: Run Biome on all changed frontend files and fix only its reported formatting/import issues.**
- [x] **Step 3: Run the focused Copilot suite** covering history, drafts, preview, message list, draft editor, and page behavior.
- [x] **Step 4: Run the Copilot viewport scenarios** at 360px, 390px, 767px, 900px, and 1024px.
- [x] **Step 5: Run `pnpm verify` and `git diff --check`.
- [x] **Step 6: Commit the implementation with `feat: polish Copilot workspace surfaces`.
