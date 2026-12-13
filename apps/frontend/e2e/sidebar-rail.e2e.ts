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
  await page.setViewportSize({ width: 1024, height: 500 });
  await stubSession(page);
  // Only the shell is under test; the page body's own requests can fail.
  await page.route(/\/api\/v1\/(alerts|reports|activity|bank-)/, (route) =>
    route.abort(),
  );
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Thu gọn sidebar' }).click();
  const nav = page.getByRole('navigation', { name: 'Điều hướng chính' });
  await expect(
    page.getByRole('button', { name: 'Mở rộng sidebar' }),
  ).toBeVisible();

  await expect
    .poll(() =>
      nav.evaluate((element) => {
        const rail = element.closest('aside')?.getBoundingClientRect();
        const icon = element.querySelector('svg')?.getBoundingClientRect();
        if (!rail || !icon) return null;
        return {
          scrolls: element.scrollHeight > element.clientHeight,
          centered:
            Math.abs(icon.x + icon.width / 2 - (rail.x + rail.width / 2)) <= 1,
        };
      }),
    )
    .toEqual({ scrolls: true, centered: true });
});
