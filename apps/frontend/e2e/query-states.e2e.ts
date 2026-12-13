import { expect, test } from '@playwright/test';
import {
  authenticatedUser,
  installDataTableApiFixture,
} from './fixtures/data-table-api-fixture';
import {
  assertNoHorizontalOverflowIn,
  assertNoHorizontalScroll,
  openRoute,
} from './layout-invariants';

const pages = [
  {
    path: '/customers',
    endpoint: 'customers',
    error: 'Không thể tải danh sách khách hàng.',
  },
  {
    path: '/receivables',
    endpoint: 'receivables',
    error: 'Không thể tải danh sách công nợ.',
  },
  {
    path: '/exceptions',
    endpoint: 'bank-transactions/unmatched',
    error: 'Không thể tải danh sách giao dịch cần xử lý.',
  },
];

for (const surface of pages) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${surface.path} loading, failure and keyboard retry fit in ${theme} mode`, async ({
      page,
    }, info) => {
      await page.addInitScript((value) => {
        localStorage.setItem('casso-ar:theme', value);
      }, theme);
      await installDataTableApiFixture(page);
      let releaseLoading!: () => void;
      const loading = new Promise<void>((resolve) => {
        releaseLoading = resolve;
      });
      let failing = true;
      const endpoint = new RegExp(`/api/v1/${surface.endpoint}(?:\\?|$)`);
      await page.route(endpoint, async (route) => {
        if (!failing) return route.fallback();
        await loading;
        await route.fulfill({
          status: 500,
          json: { errorCode: 'INTERNAL_ERROR', message: 'Fixture unavailable' },
        });
      });
      const request = page.waitForRequest(endpoint);
      try {
        await openRoute(page, surface.path, 'main h1');
        await request;
        await expect(
          page.getByRole('status', { name: 'Đang tải dữ liệu' }),
        ).toBeVisible();
        await assertNoHorizontalOverflowIn(page, 'main');
        await page.screenshot({ path: info.outputPath('loading.png') });
      } finally {
        releaseLoading();
      }
      const error = page.locator('main [role="alert"]').filter({
        hasText: surface.error,
      });
      await expect(error).toBeVisible();
      await assertNoHorizontalOverflowIn(page, 'main');
      await assertNoHorizontalScroll(page);
      await page.screenshot({ path: info.outputPath('error.png') });
      failing = false;
      const retry = error.getByRole('button', { name: 'Thử lại', exact: true });
      await retry.focus();
      await retry.press('Enter');
      await expect(error).toBeHidden();
      await expect(page.locator('main tbody tr')).toHaveCount(3);
      await assertNoHorizontalOverflowIn(page, 'main');
    });
  }
}

// Page-level failures used to be a bare red line floating on the canvas.
const framedErrors = [
  {
    path: '/dashboard',
    endpoint: 'reports/dashboard-summary',
    error: 'Không thể tải dữ liệu tổng quan.',
  },
  {
    path: '/reports',
    endpoint: 'reports/dashboard-summary',
    error: 'Không thể tải dữ liệu báo cáo.',
  },
  {
    path: '/customers/viewport-customer-1',
    endpoint: 'customers/viewport-customer-1',
    error: 'Không thể tải thông tin khách hàng.',
  },
  {
    path: '/receivables/viewport-receivable-1',
    endpoint: 'receivables/viewport-receivable-1',
    error: 'Không thể tải khoản phải thu.',
  },
  {
    path: '/settings?tab=smtp',
    endpoint: 'smtp-config',
    error: 'Không thể tải cấu hình email riêng.',
  },
];

for (const surface of framedErrors) {
  test(`${surface.path} frames its load error like the rest of the page`, async ({
    page,
  }) => {
    await installDataTableApiFixture(page);
    // The SMTP tab is locked below this plan.
    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        json: { ...authenticatedUser, subscriptionPlan: 'BUSINESS' },
      }),
    );
    await page.route(
      new RegExp(`/api/v1/${surface.endpoint}(?:\\?|$)`),
      (route) =>
        route.fulfill({
          status: 500,
          json: { errorCode: 'INTERNAL_ERROR', message: 'Fixture unavailable' },
        }),
    );
    await openRoute(page, surface.path, 'main [role="alert"]');
    const error = page
      .locator('main [role="alert"]')
      .filter({ hasText: surface.error });
    await expect(error).toBeVisible();
    expect(
      await error.evaluate((box) => getComputedStyle(box).borderTopWidth),
    ).not.toBe('0px');
    await assertNoHorizontalScroll(page);
  });
}
