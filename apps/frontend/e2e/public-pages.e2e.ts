import { expect, test } from '@playwright/test';
import {
  assertMinTapTarget,
  assertNoHorizontalScroll,
  openRoute,
} from './layout-invariants';

const LANDING_READY = '[aria-label="Casso AR — Trang chủ"]';
const LOGIN_READY = '#email';
const MOBILE_NAV_TRIGGER = '[aria-label="Mở menu"]';
const TAP_TARGET_PX = 44;

test.describe('landing page', () => {
  test.beforeEach(async ({ page }) => {
    await openRoute(page, '/', LANDING_READY);
  });

  test('never scrolls horizontally', async ({ page }) => {
    await assertNoHorizontalScroll(page);
  });

  test('joins the three step numbers with the connector line', async ({
    page,
    viewport,
  }) => {
    test.skip((viewport?.width ?? 0) < 768, 'the steps stack on phones');
    const section = page.locator('#cach-hoat-dong');
    await section.scrollIntoViewIfNeeded();
    const line = await section.locator('.h-px').boundingBox();
    const first = await section.locator('.size-14').first().boundingBox();
    const last = await section.locator('.size-14').last().boundingBox();

    expect(line?.x ?? Number.NaN).toBeLessThanOrEqual(
      (first?.x ?? 0) + (first?.width ?? 0) + 1,
    );
    expect((line?.x ?? 0) + (line?.width ?? 0)).toBeGreaterThanOrEqual(
      (last?.x ?? Number.NaN) - 1,
    );
  });

  test('keeps the mobile nav trigger a 44px tap target', async ({
    page,
    viewport,
  }) => {
    test.skip(
      (viewport?.width ?? 0) >= 1024,
      'the mobile trigger is lg:hidden, so it does not exist at desktop widths',
    );
    await assertMinTapTarget(page, MOBILE_NAV_TRIGGER, TAP_TARGET_PX);
  });

  test('keeps the logo link a 44px tap target', async ({ page }) => {
    await assertMinTapTarget(page, LANDING_READY, TAP_TARGET_PX);
  });

  test('declares viewport-fit so safe-area insets apply on notched devices', async ({
    page,
  }) => {
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      /viewport-fit=cover/u,
    );
  });

  test('scales the hero up to fill a large screen', async ({
    page,
    viewport,
  }) => {
    test.skip((viewport?.width ?? 0) < 1024, 'the columns sit side by side');
    await page.setViewportSize({ width: 1920, height: 1080 });
    const heading = page.getByRole('heading', { level: 1 });
    await expect
      .poll(() =>
        heading.evaluate((el) =>
          Number.parseFloat(getComputedStyle(el).fontSize),
        ),
      )
      .toBeGreaterThanOrEqual(64);
    const figure = page.getByRole('figure', { name: 'Màn hình Casso AR' });
    await expect
      .poll(async () => (await figure.boundingBox())?.width)
      .toBeGreaterThanOrEqual(640);
    await assertNoHorizontalScroll(page);
  });

  test('never scrolls horizontally at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openRoute(page, '/', LANDING_READY);
    await assertNoHorizontalScroll(page);
  });
});

test.describe('login page', () => {
  test.beforeEach(async ({ page }) => {
    await openRoute(page, '/login', LOGIN_READY);
  });

  test('never scrolls horizontally', async ({ page }) => {
    await assertNoHorizontalScroll(page);
  });

  test('renders the email and password fields', async ({ page }) => {
    await expect(page.locator(LOGIN_READY)).toBeVisible();
    await expect(page.locator('#password')).toBeVisible();
  });
});
