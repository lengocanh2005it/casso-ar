# Frontend system polish design

## Goal

Make the authenticated FE feel consistent across navigation, data-heavy pages,
loading and empty states, accessibility flows, and dark-mode responsive layouts.

## Scope

- Tune the shared app shell, desktop sidebar, mobile menu, and page heading.
- Improve Customers, Receivables, Exceptions, and Reports at the existing mobile
  and tablet breakpoints without changing APIs or table behavior.
- Standardize loading, empty, and error presentation through existing primitives.
- Audit shared focus, keyboard, aria, contrast, and reduced-motion behavior.
- Add targeted dark-mode and viewport assertions for the shared surfaces.

## Design direction

Use one quiet system across pages. Navigation keeps its current blue identity,
with a clearer active rail and consistent press/focus feedback. Page headings
and action groups use the same spacing rhythm. Data pages keep card-based mobile
rows and gain safer wrapping for long values and action groups.

Loading surfaces preserve the final content rhythm. Empty and error states show
one clear next step. Shared primitives carry the accessibility fixes so route
components inherit them without duplicated behavior.

Dark mode continues to use semantic tokens. Viewport work covers 360px, 390px,
767px, 900px, and 1024px. Safari-specific code is limited to safe-area and CSS
behavior already supported by the project.

## Constraints

- Preserve routes, permissions, API contracts, and table actions.
- Reuse current UI primitives and add no dependency.
- Respect `prefers-reduced-motion`.
- Keep all user-facing copy in Vietnamese and business language.

## Verification

- Add focused shared-component assertions where behavior changes.
- Run page tests for the affected data routes.
- Run the full viewport suite, `pnpm verify`, and `git diff --check`.
