import { expect, test } from '@playwright/test';
import { stubSession } from './fixtures/stub-api';

// Headless Chromium hides scrollbars, which would hide the very thing under
// test: a classic scrollbar stealing width from the 64px rail.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('centers icons in a collapsed rail that has to scroll', async ({
  page,
}) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 768,
    'the rail is desktop-only',
  );
  await stubSession(page);
  // Only the shell is under test; the page body's own requests can fail.
  await page.route(/\/api\/v1\/(alerts|reports|activity|bank-)/, (route) =>
    route.abort(),
  );
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Thu gọn sidebar' }).click();
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(
    page.getByRole('button', { name: 'Mở rộng sidebar' }),
  ).toBeVisible();

  // At 600px the menu scrolls on its own; on a screen 500px or shorter the
  // whole rail does. Neither scrollbar may push the icons off center.
  for (const height of [600, 500]) {
    await page.setViewportSize({ width: 1024, height });
    await expect
      .poll(() =>
        nav.evaluate((element) => {
          const aside = element.closest('aside');
          const icon = element.querySelector('svg')?.getBoundingClientRect();
          if (!aside || !icon) return null;
          const rail = aside.getBoundingClientRect();
          return {
            scrolls: [element, aside].some(
              (box) => box.scrollHeight > box.clientHeight,
            ),
            centered:
              Math.abs(icon.x + icon.width / 2 - (rail.x + rail.width / 2)) <=
              1,
          };
        }),
      )
      .toEqual({ scrolls: true, centered: true });
  }
});
