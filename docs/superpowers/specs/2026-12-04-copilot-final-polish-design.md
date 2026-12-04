# Copilot final UI polish design

## Goal

Polish the Copilot workspace so email drafts feel like real mail, drawers feel
calm during loading and empty states, the composer remains comfortable on small
screens, and the surrounding controls share one visual rhythm.

## Scope

- Keep the stored email HTML and iframe preview pipeline unchanged.
- Improve the email preview shell and compact draft card hierarchy.
- Add layout-shaped loading feedback and subtle reduced-motion-safe transitions
  to history and draft panels.
- Make the composer input shrink correctly and reserve mobile safe-area space.
- Align focus, hover, border, radius, and transition utilities across the Copilot
  controls.
- Preserve existing API calls, draft actions, sheet behavior, and accessibility
  labels.

## Design direction

The preview uses a quiet mail surface. A lightweight metadata row establishes
recipient context, the subject gets the strongest text weight, and the iframe
becomes the single white paper surface. Compact cards use the same hierarchy at
reduced height so the list remains scannable.

History and draft drawers keep their current widths. Loading uses existing
`Skeleton` primitives that follow the final row shapes. Empty and error states
enter with the existing fade-up token, gated by `motion-safe`, while reduced
motion removes the animation.

The composer keeps the crossfade button treatment from the previous polish. The
input receives the flexible width, the action cluster keeps a stable width, and
the form adds bottom safe-area padding on mobile.

## Accessibility and responsive behavior

- Preserve `role="status"`, `role="alert"`, labels, and the current keyboard
  focus behavior.
- Keep inactive crossfade buttons out of the accessibility tree and tab order.
- Respect `prefers-reduced-motion` for every new transition or entrance.
- Verify the workspace at 360px, 390px, 767px, 900px, and 1024px.

## Verification

- Add focused component assertions for preview structure, history loading, and
  composer layout hooks where behavior is observable.
- Run focused Copilot tests, viewport tests, `pnpm verify`, and `git diff --check`.
