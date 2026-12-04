# Frontend system polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Polish the shared frontend shell and the four highest-density data pages while preserving existing behavior.

**Architecture:** Prefer shared layout and primitive changes first, then apply the existing responsive card/table patterns to Customers, Receivables, Exceptions, and Reports. Keep the data hooks and mutations untouched. Tests verify visible behavior and viewport invariants.

**Tech Stack:** React, TypeScript, Tailwind utilities, shadcn primitives, Vitest, Playwright.

## Global Constraints

- Preserve routes, permissions, API contracts, and table actions.
- Reuse current UI primitives and add no dependency.
- Respect `prefers-reduced-motion`.
- Keep user-facing copy in Vietnamese and business language.

---

### Task 1: Polish the shared app shell and navigation

**Files:**
- Modify: `apps/frontend/src/components/layout/app-layout.tsx`
- Modify: `apps/frontend/src/components/layout/sidebar-shell.tsx`
- Modify: `apps/frontend/src/components/layout/mobile-sidebar.tsx`
- Modify: `apps/frontend/src/components/layout/page-heading.tsx`
- Test: corresponding layout specs

**Interfaces:**
- Consumes: existing auth, route, permission, and sidebar item props.
- Produces: the same navigation and outlet behavior with consistent spacing and focus/press feedback.

- [x] **Step 1: Add failing assertions** for the mobile header landmark, active navigation treatment, and page heading action alignment.
- [x] **Step 2: Run the focused layout specs** and observe the new assertions fail.
- [x] **Step 3: Apply the smallest shared class changes** for shell spacing, active rail contrast, mobile header safe-area padding, and heading/action wrapping.
- [x] **Step 4: Run the layout specs and Biome** on the changed files.

### Task 2: Tighten responsive data-page surfaces

**Files:**
- Modify: `apps/frontend/src/features/customers/components/customer-table.tsx`
- Modify: `apps/frontend/src/features/receivables/components/receivable-table.tsx`
- Modify: `apps/frontend/src/features/exceptions/pages/exceptions-page.tsx`
- Modify: `apps/frontend/src/features/reports/components/aging-table.tsx`
- Modify: `apps/frontend/src/features/reports/components/customer-aging-table.tsx`
- Test: corresponding page/table specs and `apps/frontend/e2e/data-tables.e2e.ts`

**Interfaces:**
- Consumes: current query data, table actions, filters, and pagination callbacks.
- Produces: the same rows and controls with safer wrapping and responsive action groups.

- [x] **Step 1: Add focused assertions** for long-value containment and action-group reachability on the affected page/table tests.
- [x] **Step 2: Run the focused page/table tests** and observe the new assertions fail.
- [x] **Step 3: Adjust only layout utilities** for min-width, wrapping, mobile card spacing, filter/action stacking, and pagination containment.
- [x] **Step 4: Run the affected page/table tests and the data-table viewport scenarios.**

### Task 3: Standardize loading, empty, and error states

**Files:**
- Modify: `apps/frontend/src/components/layout/empty-state.tsx`
- Modify: loading/error branches in `customers-page.tsx`, `receivables-page.tsx`, `exceptions-page.tsx`, and `reports-page.tsx`.
- Test: corresponding page specs and `apps/frontend/src/components/layout/empty-state.spec.tsx`.

**Interfaces:**
- Consumes: current `isPending`, `isError`, empty data, and retry callbacks.
- Produces: the same retry and navigation actions with consistent semantic status and visual rhythm.

- [x] **Step 1: Add failing assertions** for semantic roles, retry actions, skeleton shape, and empty-state CTA presence.
- [x] **Step 2: Run the focused state tests** and observe the new assertions fail.
- [x] **Step 3: Reuse `Skeleton`, `EmptyState`, and inline error primitives** to normalize the affected branches without changing query logic.
- [x] **Step 4: Run the focused state tests and verify reduced-motion classes.**

### Task 4: Audit accessibility and theme behavior

**Files:**
- Modify: shared UI/layout primitives that fail the audit.
- Test: corresponding component specs plus `apps/frontend/e2e/app-surfaces.e2e.ts` dark-mode coverage.

**Interfaces:**
- Consumes: current focus, aria, theme, and motion behavior.
- Produces: stronger keyboard/assistive-tech behavior and semantic-token contrast across shared surfaces.

- [x] **Step 1: Add failing assertions** for focus order/labels, reduced motion, and dark-mode contrast on the shared surfaces.
- [x] **Step 2: Run the focused accessibility/theme tests** and observe the failures.
- [x] **Step 3: Fix the shared primitive classes and attributes** at their source, preserving labels and actions.
- [x] **Step 4: Run the focused accessibility tests and dark-mode viewport scenarios.**

### Task 5: Verify and ship the FE sweep

**Files:**
- Modify: all files from Tasks 1–4 only.

- [x] **Step 1: Run Biome and `git diff --check`.**
- [x] **Step 2: Run the focused FE suites and the full viewport suite.**
- [x] **Step 3: Run `pnpm verify`.**
- [x] **Step 4: Commit with `feat: polish frontend system surfaces`.**
