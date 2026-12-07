import { expect, test } from '@playwright/test';
import { installDataTableApiFixture } from './fixtures/data-table-api-fixture';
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
