import { expect, test } from '@playwright/test';
import { stubApi } from './fixtures/stub-api';
import {
  assertHitTestable,
  assertMinTapTarget,
  assertNoHorizontalScroll,
  openRoute,
} from './layout-invariants';

for (const theme of ['light', 'dark'] as const) {
  test(`reminder toggle has a comfortable label target and respects reduced motion in ${theme} mode`, async ({
    page,
  }) => {
    let active = true;
    await page.addInitScript((value) => {
      localStorage.setItem('casso-ar:theme', value);
      localStorage.setItem('casso:has-session', '1');
    }, theme);
    await stubApi(page, {
      routes: {
        'v1/alerts': { body: { items: [], total: 0, unreadCount: 0 } },
        'v1/alerts/stream': async (route) => {
          await route.abort();
        },
        'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
        'v1/reminder-policies': async (route) => {
          await route.fulfill({
            json: [
              {
                id: 'policy-1',
                customerGroup: 'REGULAR',
                isActive: active,
                escalationThresholdDays: 30,
                rules: [],
                createdAt: '2026-12-01T00:00:00.000Z',
              },
            ],
          });
        },
        'v1/reminder-policies/policy-1': async (route) => {
          active = !active;
          await route.fulfill({ json: {} });
        },
        'v1/reminder-executions': { body: { items: [], total: 0 } },
      },
    });
    await openRoute(page, '/reminders', '[role="switch"]');
    const toggle = page.getByRole('switch', {
      name: 'Bật chính sách Thông thường',
    });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    const target = 'label:has([data-slot="switch"])';
    await assertMinTapTarget(page, target, 44);
    await assertHitTestable(page, target);
    await page.locator(target).click({ position: { x: 2, y: 2 } });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toHaveCSS('transition-property', 'none');
    await expect(toggle.locator('[data-slot="switch-thumb"]')).toHaveCSS(
      'transition-property',
      'none',
    );
    await assertNoHorizontalScroll(page);
  });
}

test('policy dialog keeps footer actions and checkbox label reachable', async ({
  page,
  viewport,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('casso:has-session', '1');
  });
  await stubApi(page, {
    routes: {
      'v1/alerts': { body: { items: [], total: 0, unreadCount: 0 } },
      'v1/alerts/stream': async (route) => {
        await route.abort();
      },
      'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
      'v1/reminder-policies': { body: [] },
      'v1/reminder-executions': { body: { items: [], total: 0 } },
      'v1/email-templates': { body: [] },
    },
  });
  await openRoute(page, '/reminders', 'h1');
  await page.getByRole('button', { name: 'Tạo chính sách' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await assertHitTestable(
    page,
    '[data-slot="dialog-footer"] button:text-is("Hủy")',
  );
  await assertHitTestable(
    page,
    '[data-slot="dialog-footer"] button:text-is("Lưu chính sách")',
  );
  await assertMinTapTarget(
    page,
    'label:text-is("Kích hoạt chính sách")',
    (viewport?.width ?? 0) < 768 ? 44 : 24,
  );
  await assertNoHorizontalScroll(page);
});
