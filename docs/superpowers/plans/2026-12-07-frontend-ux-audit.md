# Frontend UI/UX audit implementation plan

**Goal**

Resolve reproducible frontend usability and layout defects across the route inventory. Preserve the existing Casso visual identity and desktop density.

**Approach**

Use the existing React, Tailwind, Vitest and Playwright infrastructure. Reuse semantic color tokens, shared controls, API fixtures and layout invariants. Record observable findings and resolve each through a failing regression followed by a minimal fix. Continue on the existing `feat/auth-ux-polish` branch.

## Acceptance criteria

- Public, authentication, onboarding, business, settings and operator routes are reviewed.
- Responsive coverage includes 360, 390, 767, 900 and 1024 pixel widths, short screens and enlarged layouts.
- Light and dark themes, empty and sparse collections, long content, loading and failed requests are inspected.
- Controls retain readable labels, keyboard focus and reachable actions.
- Document overflow, clipping, contrast and interaction defects have regression coverage.
- Focused tests, the frontend suite, `pnpm verify`, production build and viewport tests are reviewed after the final source change.
- Browser screenshots of changed surfaces are visually inspected.

## Execution

- [x] Inventory routes, existing viewport tests and shared controls.
- [x] Add browser regressions for account tab labels and the avatar upload target, observe failure, then fix the account dialog.
- [x] Audit shared controls and route-specific UI through source inspection and a browser diagnostic pass. Reproduce and fix confirmed findings in vertical slices.
- [x] Extend browser coverage for error, loading, long-content and enlarged-layout findings that the current tests miss.
- [x] Run final tests and build sequentially, capture previews, review the final diff and resolve review findings.
- [x] Record local verification results and environment limitations. Review check runs for the published commit before closing the goal.

## Finding ledger

| Finding | Regression | Status |
| --- | --- | --- |
| Account tabs lose visible and accessible names on mobile | Account viewport tests, light and dark | Implemented |
| Avatar upload target measures 32 pixels | Account viewport tests | Implemented |
| Shared controls, sidebar actions and copy-ID targets are too small on phones | Account and settings viewport tests | Implemented |
| Six OTP digits shrink below 44 pixels inside the narrow account dialog | Account confirmation viewport tests | Implemented |
| Closing the account dialog retains unsaved fields and an unreleased avatar preview | Profile dialog component tests | Implemented |
| A failed profile save rejects without a handler | Profile dialog regression | Implemented |
| An old save closes a newly reopened dialog | Profile dialog deferred-save regression | Implemented |
| Password-change steps cannot submit with Enter | Component regressions and real-browser request/confirmation submission | Implemented |
| Default lazy-route fallback has no loading announcement | Page suspense tests | Implemented |
| SMTP gate uses an English tier name inconsistent with the plan selector | SMTP tab regression | Implemented |
| Mobile navigation exceeds its bordered drawer by one pixel | Navigation viewport test and measured child bounds | Implemented |
| Reminder switch has a 36 by 20 pixel hit target and animates with reduced motion | Label-corner click and computed transition-property browser tests | Implemented |
| Table selection checkboxes have a bare 16 pixel hit target | Receivable and exception table selection viewport tests | Implemented |
| Customer search icon overlaps the text inset by four pixels | Browser geometry regression | Implemented |
| Larger action targets push exception cards past the 120 pixel row limit | Existing and new table geometry invariants | Focused browser checks pass |
| The bank connection warning pushes the Copilot composer below the viewport | Full-visibility and page-height browser assertions in both themes at all five widths | Implemented after four failing browser regressions, ten focused checks pass |
| Long payer names compress payment amounts and timestamps into multiple lines in the receivable detail table | Browser text-fragment assertions in both themes, including the 1185 pixel layout observed at native 120% zoom | Two failing desktop cases reproduced the issue. Keeping these two table columns on one line passes ten responsive checks |

## Test cycle

Write each behavioral regression before its fix. Use browser assertions for geometry and CSS visibility. Use component tests for state transitions and request failures. Keep every regression active.

```powershell
$env:PLAYWRIGHT_PORT='5174'
pnpm --filter @casso-ar/frontend exec playwright test e2e/app-surfaces.e2e.ts --grep 'account dialog' --workers=1
pnpm --filter @casso-ar/frontend test
pnpm verify
pnpm --filter @casso-ar/frontend build
pnpm --filter @casso-ar/frontend exec playwright test --workers=1
```

Use port 5174 for Casso. Port 5173 belongs to another application. Keep resource-intensive verification sequential.

## Audit coverage and evidence

The route inventory is `apps/frontend/src/routes/index.tsx`. The existing public, authentication, onboarding, data-table, long-content, Copilot, settings and operator browser suites cover every route family, collection sizes of zero, one and a full page, long identifiers and exact VND values. The new route-loading suite holds the customer module pending to inspect its real Suspense fallback.

A diagnostic pass across phone-sm and desktop recorded no selected accessible-name or ARIA-rule violations in captured states. Temporary Axe instrumentation timed out on sandboxed email iframes and was removed. Those tool failures are excluded from production findings. Email previews retain their sandbox and receive separate browser geometry and screenshot inspection.

The first resumed measurement traced the apparent account-dialog overflow to the mobile navigation drawer. The account dialog measured 326/326 client/scroll pixels, while the drawer measured 255/256. Navigation now constrains its child to the available content width, and account assertions select the dialog content explicitly.

The reminder reduced-motion assertion checks `transition-property: none`. A nonzero default duration with no transitioning property does not indicate an active transition.

Temporary browser fixtures and screenshots live under `D:/tmp/` and use deterministic sample data. The final local verification and visual review are recorded below. Pull request check runs provide the publication gate for the goal.
### Route coverage map

| Surface | Browser coverage |
| --- | --- |
| Landing and unknown route | `public-pages.e2e.ts` |
| Login, signup steps, verification, password recovery, invitation and operator login | `auth.e2e.ts` |
| Bank onboarding and account preview | `onboarding.e2e.ts` |
| Dashboard, reports and balance history | `app-surfaces.e2e.ts` |
| Customers, receivables, exceptions and reminder execution tables | `data-tables.e2e.ts` |
| Customer and receivable details, allocation and long exact values | `long-content.e2e.ts` |
| Copilot conversation, history, drafts, composer and visual editor | `app-surfaces.e2e.ts`, `copilot-scroll.e2e.ts`, `copilot-insight-cards.e2e.ts` |
| Settings tabs and payment history | `app-surfaces.e2e.ts`, `plan-payment-history.e2e.ts` |
| Operator dashboard, organizations, members and usage | `app-surfaces.e2e.ts` |
| Account, navigation, OTP targets and keyboard submission | `app-surfaces.e2e.ts` |
| Reminder switch activation and reduced motion | `reminder-controls.e2e.ts` |
| Lazy table placeholder | `route-loading.e2e.ts` |
| Query loading, 500 response and keyboard retry, both themes | `query-states.e2e.ts` |

### Regression and review evidence

- Focused browser checks after final production edits passed 40/40 at 360 and 1024 pixels.
- Frontend suite passed 1,215 tests in 207 files.
- Query-state browser checks passed 6/6 at 360 pixels, including loading, errors and keyboard recovery in both themes.
- Two independent source reviews found no actionable spec or standards issues. The final payment-column changes received an additional spec and standards review with the same outcome.

The first complete browser run passed 699 checks, with one desktop-only skip for the hidden mobile navigation trigger. Screenshot review then exposed a cold-start combination absent from that run. A user without a linked bank account sees a warning before the height-filling Copilot page, so both siblings exceeded the available page height. A browser regression reproduced the clipped composer in both themes at 360 and 1024 pixels, including a desktop visibility ratio of about 22%. Making the Copilot shell a flex column lets its existing shrinking content share height with the warning. The ten new five-width checks pass. Final verification and affected previews were rerun after this additional fix.

Native 120% zoom review subsequently exposed wrapped payment amounts and timestamps beside long payer names. Two desktop regressions failed before the scoped `whitespace-nowrap` changes. All ten responsive regressions passed afterward. Refreshed full-size light and dark screenshots show each amount and timestamp on one line.

### Final local verification on December 7, 2026

| Check | Result |
| --- | --- |
| Focused component regressions | 31 passed across six files |
| Full frontend suite | 1,215 passed across 207 files |
| `pnpm verify` | Exit 0. The frontend suite reran, while three eligible package test tasks used Turbo cache |
| Frontend production build | Exit 0. The existing 557.23 kB chunk warning remains |
| Native 120% browser capture | 58 states, zero capture failures and zero measured horizontal overflow |
| Full local Playwright invocation | 718 passed, one intentional desktop skip and one setup timeout across 720 cases |
| Isolated rerun of the timed-out signup case | Passed once with `--last-failed`, then passed five explicit repetitions on `phone-sm` |

The complete local browser invocation is recorded as failed. Its signup setup timeout occurred before layout assertions. The preserved trace shows an empty React root after Chromium reported `net::ERR_INSUFFICIENT_RESOURCES` for `tooltip.tsx` and `auth-context.tsx`. The same source passed the explicit five-repeat command. Production code, timeout settings and retry policy were kept intact. CI must run the complete matrix on the published commit.

Logs are preserved under `D:/tmp/casso-goal-*-post-final-fix.log`. The aggregate exit-code record is `D:/tmp/casso-goal-final-verification.json`, and the explicit repeat log is `D:/tmp/casso-goal-signup-repeat.log`. The failed trace is preserved as `D:/tmp/casso-goal-signup-timeout-trace.zip`.

### Screenshot review and limits

Reviewed contact sheets and full-size affected screenshots cover 198 captures across these directories.

- `D:/tmp/casso-goal-preview-20261207` contains 52 broad route previews.
- `D:/tmp/casso-goal-native-zoom-120` contains 58 native-zoom previews.
- `D:/tmp/casso-goal-account-preview-20261207` contains 28 account and navigation previews.
- `D:/tmp/casso-goal-query-state-preview` contains 60 loading and error previews copied from the final complete matrix.

The final visual review includes refreshed Copilot composer states and light/dark payment-detail images after their fixes. Browser coverage uses Chromium on Windows and deterministic API fixtures. Physical devices, Safari and live production data were outside this verification. No backend production code or dependency changes were required.
