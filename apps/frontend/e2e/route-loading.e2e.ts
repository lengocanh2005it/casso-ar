import { test } from '@playwright/test';
import { stubApi } from './fixtures/stub-api';
import {
  assertNoHorizontalOverflowIn,
  assertNoHorizontalScroll,
  openRoute,
} from './layout-invariants';

for (const theme of ['light', 'dark'] as const) {
  test(`table route placeholder fits while its module loads in ${theme} mode`, async ({
    page,
  }) => {
    await page.addInitScript((value) => {
      localStorage.setItem('casso-ar:theme', value);
      localStorage.setItem('casso:has-session', '1');
    }, theme);
    await stubApi(page, {
      routes: {
        'v1/alerts': { body: { items: [], total: 0, unreadCount: 0 } },
        'v1/alerts/stream': async (route) => route.abort(),
        'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
      },
    });
    // Keep the lazy module pending so geometry is measured on the fallback.
    await page.route(
      '**/features/customers/pages/customers-page.tsx*',
      () => {},
    );
    await openRoute(page, '/customers', 'main [data-slot="skeleton"]');
    await assertNoHorizontalOverflowIn(page, 'main');
    await assertNoHorizontalScroll(page);
  });
}
