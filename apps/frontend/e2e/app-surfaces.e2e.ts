import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  LONG_EMAIL,
  LONG_ORGANIZATION_NAME_UNBREAKABLE,
  type StubApiOptions,
  type StubbedUser,
  stubApi,
} from './fixtures/stub-api';
import {
  assertChartsFit,
  assertDarkModeContrast,
  assertHitTestable,
  assertMinTapTarget,
  assertNoHorizontalOverflowIn,
  assertNoHorizontalScroll,
  assertReadableChartAxes,
  assertTextInsideContainer,
  openRoute,
} from './layout-invariants';

const USER: StubbedUser = {
  id: 'user-1',
  email: 'owner@example.test',
  name: 'Nguyễn Văn A',
  avatarUrl: null,
  role: 'OWNER',
  organizationId: 'org-1',
  organizationName: 'Công ty ABC',
  subscriptionPlan: 'BUSINESS',
  bankingLinked: true,
};

const SUMMARY = {
  totalOutstanding: '12000000',
  totalOverdue: '2000000',
  overdueRate: 1 / 6,
  cashForecast: { forecast7d: '0', forecast14d: '0', forecast30d: '0' },
  topOverdueCustomers: [],
  autoMatchRate: null,
  manualHandlingRate: null,
  reminderEffectiveness: null,
};

const TREND = {
  months: 6,
  items: [
    { month: '2026-05', outstanding: '10000000', collected: '3000000' },
    { month: '2026-06', outstanding: '12000000', collected: '5000000' },
  ],
};

const AGING_BUCKETS = [
  { bucket: 'NOT_DUE', count: 3, totalRemaining: '6000000' },
  { bucket: 'OVERDUE_1_7', count: 1, totalRemaining: '1000000' },
  { bucket: 'OVERDUE_8_30', count: 1, totalRemaining: '2000000' },
  { bucket: 'OVERDUE_31_60', count: 1, totalRemaining: '1000000' },
  { bucket: 'OVERDUE_60_PLUS', count: 1, totalRemaining: '2000000' },
];

const AGING_REPORT = { buckets: AGING_BUCKETS };

const customerAgingItem = (id: number) => ({
  customerId: `customer-${id}`,
  customerName: `Khách hàng ${id}`,
  taxCode: `01000000${String(id).padStart(2, '0')}`,
  buckets: AGING_BUCKETS.map(({ bucket, totalRemaining }) => ({
    bucket,
    totalRemaining: id === 1 ? totalRemaining : '0',
  })),
  totalRemaining: id === 1 ? '12000000' : '0',
});

const activityItem = (id: number) => ({
  id: `activity-${id}`,
  receivableId: `receivable-${id}`,
  customerId: `customer-${id}`,
  activityType: 'RECEIVABLE_CREATED',
  description: `Tạo khoản phải thu ${id}`,
  createdAt: '2026-10-06T10:00:00.000Z',
});

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    localStorage.setItem('casso-ar:theme', value);
    localStorage.setItem('casso:has-session', '1');
  }, theme);
}

async function openAppSurface(
  page: Page,
  path: string,
  waitForFixture: (page: Page) => Promise<void>,
  routes: NonNullable<StubApiOptions['routes']>,
  theme: 'light' | 'dark' = 'light',
  accessToken?: string,
  user: StubbedUser = USER,
) {
  await setTheme(page, theme);
  await stubApi(page, {
    user,
    ...(accessToken ? { accessToken } : {}),
    routes: {
      'v1/alerts': { body: { items: [], total: 0, unreadCount: 0 } },
      'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
      'v1/alerts/stream': async (route) => {
        await route.abort();
      },
      ...routes,
    },
  });
  await openRoute(page, path, 'h1');
  await waitForFixture(page);
}

async function openDashboard(
  page: Page,
  activityCount: number,
  theme: 'light' | 'dark' = 'light',
) {
  await openAppSurface(
    page,
    '/dashboard',
    async (readyPage) => {
      await expect(
        readyPage.locator('.recharts-responsive-container svg').first(),
      ).toBeVisible();
      if (activityCount === 0) {
        await expect(readyPage.getByText('Chưa có hoạt động')).toBeVisible();
      } else {
        await expect(
          readyPage.getByText(`Tạo khoản phải thu ${activityCount}`),
        ).toBeVisible();
      }
    },
    {
      'v1/reports/dashboard-summary': { body: SUMMARY },
      'v1/reports/trend': { body: TREND },
      'v1/activity': {
        body: {
          items: Array.from({ length: activityCount }, (_, index) =>
            activityItem(index + 1),
          ),
          total: activityCount,
          page: 1,
          limit: 10,
        },
      },
    },
    theme,
  );
  await expect(page.getByRole('heading', { name: 'Trang chủ' })).toBeVisible();
  await expect(
    page.locator('.recharts-responsive-container svg').first(),
  ).toBeVisible();
}

test.describe('account dialog', () => {
  async function openAccount(page: Page, theme: 'light' | 'dark') {
    await openDashboard(page, 0, theme);
    if ((page.viewportSize()?.width ?? 0) < 768) {
      await page.getByRole('button', { name: 'Mở menu điều hướng' }).click();
    }
    await page
      .getByRole('button', { name: 'Xem thông tin tài khoản' })
      .filter({ visible: true })
      .click();
    await expect(
      page.getByRole('dialog', { name: 'Thông tin tài khoản' }),
    ).toBeVisible();
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`keeps navigation actions reachable in ${theme} mode`, async ({
      page,
    }) => {
      await openDashboard(page, 0, theme);
      const mobile = (page.viewportSize()?.width ?? 0) < 768;
      if (mobile) {
        await page.getByRole('button', { name: 'Mở menu điều hướng' }).click();
      }
      if (mobile)
        await assertNoHorizontalOverflowIn(page, '[role="dialog"]:has(aside)');
      for (const selector of [
        'button[aria-label="Xem thông tin tài khoản"]:visible',
        'aside button:text-is("Đăng xuất"):visible',
      ]) {
        await assertMinTapTarget(page, selector, 44);
        await assertHitTestable(page, selector);
      }
      if (!mobile) {
        await assertMinTapTarget(
          page,
          'button[aria-label="Thu gọn sidebar"]',
          44,
        );
        await page.getByRole('button', { name: 'Thu gọn sidebar' }).click();
        for (const selector of [
          'button[aria-label="Mở rộng sidebar"]',
          'button[aria-label="Đăng xuất"]:visible',
        ]) {
          await assertMinTapTarget(page, selector, 44);
          await assertHitTestable(page, selector);
        }
      }
    });

    test(`keeps tab labels readable in ${theme} mode`, async ({ page }) => {
      await openAccount(page, theme);
      for (const label of ['Cá nhân', 'Doanh nghiệp']) {
        const tab = page.getByRole('tab', { name: label });
        await expect(tab).toBeVisible();
        await expect(tab.getByText(label)).toBeVisible();
      }
      await page.getByRole('tab', { name: 'Doanh nghiệp' }).click();
      await expect(page.getByLabel('Tên doanh nghiệp')).toBeVisible();
      await assertNoHorizontalScroll(page);
    });

    test(`keeps the avatar upload target reachable in ${theme} mode`, async ({
      page,
    }) => {
      await openAccount(page, theme);
      const target = 'button[aria-label="Đổi ảnh đại diện"]';
      await assertMinTapTarget(page, target, 44);
      await assertHitTestable(page, target);
      await assertNoHorizontalScroll(page);
    });

    test(`keeps shared account controls comfortable in ${theme} mode`, async ({
      page,
    }) => {
      await openAccount(page, theme);
      const minimum = (page.viewportSize()?.width ?? 0) < 768 ? 44 : 24;
      for (const selector of [
        '#profile-name',
        '[role="dialog"] [role="tab"]',
        '[role="dialog"] button:text-is("Lưu thay đổi")',
      ]) {
        await assertMinTapTarget(page, selector, minimum);
      }
      await assertNoHorizontalOverflowIn(page, '[data-slot="dialog-content"]');
    });

    test(`keeps shared filter options comfortable in ${theme} mode`, async ({
      page,
    }) => {
      await openDashboard(page, 0, theme);
      const minimum = (page.viewportSize()?.width ?? 0) < 768 ? 44 : 24;
      await assertMinTapTarget(page, '[data-slot="select-trigger"]', minimum);
      await page.getByRole('combobox', { name: 'Khoảng thời gian' }).click();
      await assertMinTapTarget(page, '[data-slot="select-item"]', minimum);
      await page.keyboard.press('Escape');
      await assertNoHorizontalScroll(page);
    });

    test(`keeps password confirmation digits inside the dialog in ${theme} mode`, async ({
      page,
    }) => {
      await openAccount(page, theme);
      await page.route(
        '**/api/v1/auth/change-password/request',
        async (route) => {
          await route.fulfill({ status: 200, json: {} });
        },
      );
      await page
        .getByRole('button', { name: 'Đổi mật khẩu', exact: true })
        .click();
      await page
        .getByLabel('Mật khẩu hiện tại', { exact: true })
        .fill('Current-password1!');
      await page
        .getByLabel('Mật khẩu hiện tại', { exact: true })
        .press('Enter');
      await expect(
        page.getByRole('textbox', { name: 'Chữ số 1 trong mã OTP' }),
      ).toBeVisible();
      for (let digit = 1; digit <= 6; digit++) {
        await assertMinTapTarget(
          page,
          `input[aria-label="Chữ số ${digit} trong mã OTP"]`,
          44,
        );
      }
      await assertNoHorizontalOverflowIn(page, '[data-slot="dialog-content"]');
      await assertNoHorizontalScroll(page);
      await page.route(
        '**/api/v1/auth/change-password/confirm',
        async (route) => {
          expect(route.request().postDataJSON()).toEqual({
            otp: '123456',
            newPassword: 'New-password2!',
          });
          await route.fulfill({ status: 200, json: {} });
        },
      );
      for (let digit = 1; digit <= 6; digit++) {
        await page
          .getByRole('textbox', { name: `Chữ số ${digit} trong mã OTP` })
          .fill(String(digit));
      }
      await page
        .getByLabel('Mật khẩu mới', { exact: true })
        .fill('New-password2!');
      await page
        .getByLabel('Xác nhận mật khẩu mới', { exact: true })
        .fill('New-password2!');
      await page
        .getByLabel('Xác nhận mật khẩu mới', { exact: true })
        .press('Enter');
      await expect(
        page.getByRole('dialog', { name: 'Thông tin tài khoản' }),
      ).toBeHidden();
    });
  }

  test('keeps the notifications bell reachable in the desktop sidebar', async ({
    page,
    viewport,
  }) => {
    test.skip(
      (viewport?.width ?? 0) < 768,
      'the sidebar bell is desktop-only; mobile uses the header bell',
    );
    await openDashboard(page, 0);
    const bell = page
      .getByRole('button', { name: 'Thông báo', exact: true })
      .filter({ visible: true });
    await expect(bell).toBeVisible();
    await assertMinTapTarget(page, 'button[aria-label="Thông báo"]', 44);
    await bell.click();
    await expect(page.getByText('Không có thông báo mới.')).toBeVisible();
  });

  test('a landscape phone shows most of the sidebar menu at once', async ({
    page,
    viewport,
  }) => {
    test.skip((viewport?.width ?? 0) !== 1024, 'sets its own size');
    await page.setViewportSize({ width: 844, height: 390 });
    await openDashboard(page, 0);
    const links = page.locator('aside nav a');
    const wholeLinks = () =>
      links.evaluateAll(
        (elements) =>
          elements.filter((element) => {
            // Whole means inside both the screen and the menu's own box.
            const nav = element.closest('nav') as HTMLElement;
            const edge = Math.min(
              nav.getBoundingClientRect().bottom,
              window.innerHeight,
            );
            return element.getBoundingClientRect().bottom <= edge + 1;
          }).length,
      );

    await expect.poll(wholeLinks).toBeGreaterThanOrEqual(6);
    const logout = page.getByRole('button', { name: 'Đăng xuất' });
    await logout.scrollIntoViewIfNeeded();
    await expect(logout).toBeInViewport();

    await page.getByRole('button', { name: 'Thu gọn sidebar' }).click();
    await page.locator('aside').evaluate((aside) => aside.scrollTo(0, 0));
    await expect.poll(wholeLinks).toBeGreaterThanOrEqual(5);
    await logout.scrollIntoViewIfNeeded();
    await expect(logout).toBeInViewport();
  });

  test('sidebar links show the brand focus ring', async ({
    page,
    viewport,
  }) => {
    test.skip(
      (viewport?.width ?? 0) < 768,
      'the sidebar is hidden below md; mobile uses the drawer',
    );
    await openDashboard(page, 0);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const firstLink = page.getByRole('link', { name: 'Khách hàng' });
    await expect(firstLink).toBeFocused();
    await expect
      .poll(() => firstLink.evaluate((el) => getComputedStyle(el).boxShadow))
      .not.toBe('none');
  });
});

test.describe('dashboard viewport layout', () => {
  test('a crashed page shows the error card without taking the shell down', async ({
    page,
    viewport,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('casso:has-session', '1');
    });
    await stubApi(page, {
      routes: {
        'v1/alerts': { body: { items: [], total: 0, unreadCount: 0 } },
        'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
        'v1/alerts/stream': async (route) => {
          await route.abort();
        },
        'v1/reports/dashboard-summary': { body: {} },
        'v1/reports/trend': { body: { months: 6, items: [] } },
        'v1/activity': {
          body: { items: [], total: 0, page: 1, limit: 10 },
        },
      },
    });
    await openRoute(page, '/dashboard', 'h1');
    await expect(
      page.getByRole('heading', { name: 'Đã xảy ra lỗi' }),
    ).toBeVisible();
    if ((viewport?.width ?? 0) >= 768) {
      await expect(
        page.getByRole('link', { name: 'Khách hàng' }),
      ).toBeVisible();
    } else {
      await expect(
        page.getByRole('button', { name: 'Mở menu điều hướng' }),
      ).toBeVisible();
    }
  });

  for (const [label, count] of [
    ['empty', 0],
    ['one item', 1],
    ['full page', 10],
  ] as const) {
    test(`${label} activity stays within the viewport`, async ({ page }) => {
      await openDashboard(page, count);

      await expect(page.getByText('Hoạt động gần đây')).toBeVisible();
      if (count > 0) {
        await expect(
          page.getByText(`Tạo khoản phải thu ${count}`),
        ).toBeVisible();
      }
      await assertNoHorizontalScroll(page);
      await assertChartsFit(page);
    });
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`keeps chart surfaces inside their cards in ${theme} mode`, async ({
      page,
    }) => {
      await openDashboard(page, 1, theme);
      await assertNoHorizontalScroll(page);
      await assertChartsFit(page);
      await assertReadableChartAxes(page);
      if (theme === 'dark') await assertDarkModeContrast(page);
    });
  }

  test('activity type link keeps a 24px target', async ({ page }) => {
    await openDashboard(page, 1);
    await assertMinTapTarget(page, 'a:text-is("Hoạt động khác")', 24);
  });

  test('keeps exact large VND totals inside dashboard cards', async ({
    page,
  }) => {
    const totalOutstanding = '123456789012345678901234567890';
    const totalOverdue = '123456789012345678901234567889';
    await openAppSurface(
      page,
      '/dashboard',
      async (readyPage) => {
        await expect(
          readyPage.locator('.recharts-responsive-container svg').first(),
        ).toBeVisible();
      },
      {
        'v1/reports/dashboard-summary': {
          body: {
            ...SUMMARY,
            totalOutstanding,
            totalOverdue,
            topOverdueCustomers: [
              {
                customerId: 'boundary-customer',
                customerName: 'Boundary Customer',
                totalOverdue,
              },
            ],
          },
        },
        'v1/reports/trend': {
          body: {
            months: 6,
            items: [
              {
                month: '2026-10',
                outstanding: totalOutstanding,
                collected: totalOverdue,
              },
            ],
          },
        },
        'v1/activity': {
          body: { items: [], total: 0, page: 1, limit: 10 },
        },
      },
    );

    const outstandingCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: 'Tổng công nợ còn lại' })
      .first();
    await assertTextInsideContainer(
      outstandingCard.getByText(
        /123\.456\.789\.012\.345\.678\.901\.234\.567\.890/u,
      ),
      '[data-slot="card"]',
    );
    const overdueCustomerAmount = page
      .locator('.divide-y > div.flex')
      .getByText(/123\.456\.789\.012\.345\.678\.901\.234\.567\.889/u);
    await assertTextInsideContainer(overdueCustomerAmount, 'div.flex');
    await assertNoHorizontalScroll(page);
  });
});

test.describe('reports viewport layout', () => {
  test('keeps ageing axis labels below the bars', async ({ page }) => {
    await openAppSurface(
      page,
      '/reports',
      async (readyPage) => {
        await expect(
          readyPage.getByText('Trục dọc: 100% là nhóm tuổi nợ'),
        ).toBeVisible();
      },
      {
        'v1/reports/dashboard-summary': { body: SUMMARY },
        'v1/reports/aging': { body: AGING_REPORT },
        'v1/reports/aging/customers': {
          body: { items: [], total: 0, page: 1, limit: 20 },
        },
        'v1/reports/trend': { body: { ...TREND, months: 12 } },
      },
    );

    const chart = page.getByRole('img', {
      name: 'Biểu đồ tỷ lệ so với nhóm tuổi nợ cao nhất',
    });
    await expect(
      chart.locator('.recharts-bar-rectangle').first(),
    ).toBeVisible();
    const baseline = await chart
      .locator('.recharts-cartesian-grid-horizontal line')
      .evaluateAll((lines) =>
        Math.max(...lines.map((line) => line.getBoundingClientRect().y)),
      );
    const labelTop = await chart.locator('text').evaluateAll((texts) =>
      Math.min(
        ...texts
          .filter((text) => /ngày|hạn/u.test(text.textContent ?? ''))
          .map((text) => {
            const firstLine = text.firstElementChild as Element;
            return firstLine.getBoundingClientRect().top;
          }),
      ),
    );
    expect(labelTop).toBeGreaterThanOrEqual(baseline);
  });

  for (const [label, count] of [
    ['empty', 0],
    ['one item', 1],
    ['full page', 20],
  ] as const) {
    test(`${label} customer aging stays readable`, async ({ page }) => {
      await openAppSurface(
        page,
        '/reports',
        async (readyPage) => {
          await expect(
            readyPage.getByText(
              count === 0
                ? 'Chưa có khách hàng còn công nợ'
                : `Khách hàng ${count}`,
              { exact: count > 0 },
            ),
          ).toBeVisible();
          await expect(
            readyPage.locator('.recharts-responsive-container svg').first(),
          ).toBeVisible();
        },
        {
          'v1/reports/dashboard-summary': { body: SUMMARY },
          'v1/reports/aging': { body: AGING_REPORT },
          'v1/reports/aging/customers': {
            body: {
              items: Array.from({ length: count }, (_, index) =>
                customerAgingItem(index + 1),
              ),
              total: count,
              page: 1,
              limit: 20,
            },
          },
          'v1/reports/trend': { body: { ...TREND, months: 12 } },
        },
      );
      await expect(
        page.getByRole('heading', { name: 'Báo cáo' }),
      ).toBeVisible();

      const viewportWidth = page.viewportSize()?.width ?? 0;
      const expectedMetricColumns =
        viewportWidth >= 1024 ? 3 : viewportWidth >= 640 ? 2 : 1;
      const metricGrids = page.locator(
        'section[aria-labelledby^="reports-"] > div.grid',
      );
      // Two grids: the three headline numbers, then the supporting grid.
      await expect(metricGrids).toHaveCount(2);
      const headlineGrid = metricGrids.first();
      const supportingGrid = metricGrids.last();
      await expect(
        headlineGrid.locator(':scope > [data-slot="card"]'),
      ).toHaveCount(3);
      // Every recovery rate in the fixture is null, so the supporting grid
      // folds into one explanation instead of six cards.
      await expect(
        supportingGrid.getByTestId('reports-recovery-empty'),
      ).toBeVisible();
      await expect
        .poll(() =>
          headlineGrid.evaluate((element) => {
            const firstCardTop =
              element.firstElementChild?.getBoundingClientRect().top;
            return firstCardTop === undefined
              ? 0
              : Array.from(element.children).filter(
                  (child) => child.getBoundingClientRect().top === firstCardTop,
                ).length;
          }),
        )
        .toBe(expectedMetricColumns);
      // The message spans the whole grid instead of sitting in one column.
      await expect
        .poll(async () => {
          const [grid, message] = await Promise.all([
            supportingGrid.boundingBox(),
            supportingGrid.getByTestId('reports-recovery-empty').boundingBox(),
          ]);
          return grid && message
            ? Math.abs(grid.width - message.width) < 2
            : false;
        })
        .toBe(true);
      if (viewportWidth >= 640 && viewportWidth < 1024) {
        // The odd headline count leaves one card alone on the last row, which
        // must span and center.
        await expect
          .poll(async () => {
            const [grid, lastCard] = await Promise.all([
              headlineGrid.boundingBox(),
              headlineGrid
                .locator(':scope > [data-slot="card"]')
                .last()
                .boundingBox(),
            ]);
            return grid && lastCard
              ? Math.round(grid.x + grid.width / 2) ===
                  Math.round(lastCard.x + lastCard.width / 2)
              : false;
          })
          .toBe(true);
      }

      if (count === 0) {
        await expect(
          page.getByText('Chưa có khách hàng còn công nợ'),
        ).toBeVisible();
      } else {
        await expect(
          page.getByText(`Khách hàng ${count}`, { exact: true }),
        ).toBeVisible();
      }
      await assertNoHorizontalScroll(page);
      await assertChartsFit(page);
    });
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`keeps charts and ageing table inside their cards in ${theme} mode`, async ({
      page,
    }) => {
      await openAppSurface(
        page,
        '/reports',
        async (readyPage) => {
          await expect(
            readyPage.getByText('Khách hàng 1', { exact: true }),
          ).toBeVisible();
          await expect(
            readyPage.locator('.recharts-responsive-container svg').first(),
          ).toBeVisible();
        },
        {
          'v1/reports/dashboard-summary': { body: SUMMARY },
          'v1/reports/aging': { body: AGING_REPORT },
          'v1/reports/aging/customers': {
            body: {
              items: [customerAgingItem(1)],
              total: 1,
              page: 1,
              limit: 20,
            },
          },
          'v1/reports/trend': { body: { ...TREND, months: 12 } },
        },
        theme,
      );
      await expect(
        page.getByRole('heading', { name: 'Báo cáo' }),
      ).toBeVisible();
      await expect(
        page.getByText('Khách hàng 1', { exact: true }),
      ).toBeVisible();
      await assertNoHorizontalScroll(page);
      await assertChartsFit(page);
      await assertReadableChartAxes(page);
      if (theme === 'dark') await assertDarkModeContrast(page);
    });
  }

  test('keeps exact large VND values inside report cards and customer rows', async ({
    page,
  }) => {
    const totalOutstanding = '123456789012345678901234567890';
    const totalOverdue = '123456789012345678901234567889';
    await openAppSurface(
      page,
      '/reports',
      async (readyPage) => {
        await expect(
          readyPage.getByText('Boundary Customer', { exact: true }).first(),
        ).toBeVisible();
      },
      {
        'v1/reports/dashboard-summary': {
          body: {
            ...SUMMARY,
            totalOutstanding,
            totalOverdue,
            topOverdueCustomers: [
              {
                customerId: 'boundary-customer',
                customerName: 'Boundary Customer',
                totalOverdue,
              },
            ],
          },
        },
        'v1/reports/aging': {
          body: {
            buckets: AGING_BUCKETS.map((bucket, index) => ({
              ...bucket,
              totalRemaining: index === 0 ? totalOutstanding : '0',
            })),
          },
        },
        'v1/reports/aging/customers': {
          body: {
            items: [
              {
                customerId: 'boundary-customer',
                customerName: 'Boundary Customer',
                taxCode: 'BOUNDARY-001',
                buckets: AGING_BUCKETS.map((bucket, index) => ({
                  bucket: bucket.bucket,
                  totalRemaining: index === 0 ? totalOutstanding : '0',
                })),
                totalRemaining: totalOutstanding,
              },
            ],
            total: 1,
            page: 1,
            limit: 20,
          },
        },
        'v1/reports/trend': { body: { ...TREND, months: 12 } },
      },
    );

    const totalCard = page
      .locator('[data-slot="card"]')
      .filter({ hasText: 'Tổng công nợ còn lại' })
      .first();
    await assertTextInsideContainer(
      totalCard.getByText(/123\.456\.789\.012\.345\.678\.901\.234\.567\.890/u),
      '[data-slot="card"]',
    );
    await assertTextInsideContainer(
      page
        .locator('[data-slot="card"]')
        .filter({ hasText: 'Khách hàng quá hạn nhiều nhất' })
        .getByText(/123\.456\.789\.012\.345\.678\.901\.234\.567\.889/u),
      'div.flex',
    );
    await assertTextInsideContainer(
      page
        .locator('tfoot')
        .getByRole('row', { name: /Tổng/u })
        .getByText(/123\.456\.789\.012\.345\.678\.901\.234\.567\.890/u),
      'td',
    );
    const customerRow = page
      .getByRole('table')
      .filter({ hasText: 'Boundary Customer' })
      .getByRole('row', { name: /Boundary Customer/u });
    await assertTextInsideContainer(
      customerRow
        .getByText(/123\.456\.789\.012\.345\.678\.901\.234\.567\.890/u)
        .last(),
      'td',
    );
    await assertNoHorizontalScroll(page);
  });
});

test('keeps an everyday balance on one line in the history KPI card', async ({
  page,
}) => {
  await openAppSurface(
    page,
    '/receivable-balance-history',
    async (readyPage) => {
      await expect(readyPage.getByText('Số dư còn lại mới nhất')).toBeVisible();
    },
    {
      'v1/receivable-balance-history': {
        body: { items: [], total: 0, page: 1, limit: 20 },
      },
      'v1/receivable-balance-history/summary': {
        body: {
          totalTransitions: 112,
          affectedReceivables: 67,
          latestRemainingAmount: '616000000',
          dailySeries: [],
          sourceDistribution: [],
        },
      },
    },
  );

  const lines = await page
    .locator('[data-slot="card"]')
    .filter({ hasText: 'Số dư còn lại mới nhất' })
    .getByText(/616\.000\.000/u)
    .evaluate((value) =>
      Math.round(
        value.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(value).lineHeight),
      ),
    );
  expect(lines).toBe(1);
});

test('keeps a balance-history card compact between phone and desktop', async ({
  page,
  viewport,
}) => {
  const width = viewport?.width ?? 0;
  test.skip(width < 768 || width >= 1280, 'phones stack, wide screens table');
  await openAppSurface(
    page,
    '/receivable-balance-history',
    async (readyPage) => {
      await expect(readyPage.getByText('Boundary Customer')).toBeVisible();
    },
    {
      'v1/receivable-balance-history': {
        body: {
          items: [
            {
              id: 'history-1',
              sequence: 1,
              receivableId: 'receivable-1',
              invoiceNumber: 'HD-2026-0046',
              customerId: 'customer-1',
              customerName: 'Boundary Customer',
              status: 'OPEN',
              remainingAmount: '16500000',
              effectiveAt: '2026-10-09T10:00:00.000Z',
              changeSource: 'CREATE',
              reasonCode: 'RECEIVABLE_CREATED',
              actorType: 'SYSTEM',
              actorUserId: null,
              actorDisplayName: null,
              transitionReferenceId: null,
              note: null,
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
        },
      },
      'v1/receivable-balance-history/summary': {
        body: {
          totalTransitions: 1,
          affectedReceivables: 1,
          latestRemainingAmount: '16500000',
          dailySeries: [],
          sourceDistribution: [],
        },
      },
    },
  );

  const row = await page.getByRole('row').nth(0).boundingBox();
  expect(row?.height ?? Number.NaN).toBeLessThanOrEqual(200);
});

test('fits the balance-history table on a 1536px screen', async ({
  page,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) !== 1024, 'one project is enough');
  await page.setViewportSize({ width: 1536, height: 800 });
  const name = 'Công ty TNHH Thương mại Dịch vụ Xuất nhập khẩu Hoàng Gia';
  await openAppSurface(
    page,
    '/receivable-balance-history',
    async (readyPage) => {
      await expect(readyPage.getByText(name)).toBeVisible();
    },
    {
      'v1/receivable-balance-history': {
        body: {
          items: [
            {
              id: 'history-1',
              sequence: 1,
              receivableId: 'receivable-1',
              invoiceNumber: 'HD-2026-0046',
              customerId: 'customer-1',
              customerName: name,
              status: 'PARTIALLY_PAID',
              remainingAmount: '616000000',
              effectiveAt: '2026-10-09T10:00:00.000Z',
              changeSource: 'ROLLOUT_BASELINE',
              reasonCode: 'RECEIVABLE_CREATED',
              actorType: 'USER',
              actorUserId: 'user-1',
              actorDisplayName: 'Nguyễn Hoàng Minh Anh Thư',
              transitionReferenceId: null,
              note: null,
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
        },
      },
      'v1/receivable-balance-history/summary': {
        body: {
          totalTransitions: 1,
          affectedReceivables: 1,
          latestRemainingAmount: '616000000',
          dailySeries: [],
          sourceDistribution: [],
        },
      },
    },
  );

  await expect
    .poll(() =>
      page
        .locator('[data-slot="table-container"]')
        .first()
        .evaluate((box) => box.scrollWidth - box.clientWidth),
    )
    .toBeLessThanOrEqual(1);
});

test('keeps exact large VND values inside balance-history cards and rows', async ({
  page,
}) => {
  const amount = '123456789012345678901234567890';
  const amountText = /123\.456\.789\.012\.345\.678\.901\.234\.567\.890/u;
  await openAppSurface(
    page,
    '/receivable-balance-history',
    async (readyPage) => {
      await expect(readyPage.getByText('Boundary Customer')).toBeVisible();
    },
    {
      'v1/receivable-balance-history': {
        body: {
          items: [
            {
              id: 'history-1',
              sequence: 1,
              receivableId: 'receivable-1',
              invoiceNumber: null,
              customerId: 'customer-1',
              customerName: 'Boundary Customer',
              status: 'OPEN',
              remainingAmount: amount,
              effectiveAt: '2026-10-09T10:00:00.000Z',
              changeSource: 'CREATE',
              reasonCode: 'RECEIVABLE_CREATED',
              actorType: 'SYSTEM',
              actorUserId: null,
              actorDisplayName: null,
              transitionReferenceId: null,
              note: null,
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
        },
      },
      'v1/receivable-balance-history/summary': {
        body: {
          totalTransitions: 1,
          affectedReceivables: 1,
          latestRemainingAmount: amount,
          dailySeries: [{ date: '2026-10-09', transitions: 1 }],
          sourceDistribution: [{ changeSource: 'CREATE', count: 1 }],
        },
      },
    },
  );

  const amountCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: 'Số dư còn lại mới nhất' })
    .first();
  await assertTextInsideContainer(
    amountCard.getByText(amountText),
    '[data-slot="card"]',
  );
  const historyAmount = page.locator('.overflow-x-auto').getByText(amountText);
  await assertTextInsideContainer(historyAmount, 'td');
  await assertNoHorizontalScroll(page);
});

const bankConnection = (id: number) => ({
  id: `connection-${id}`,
  cassoFlowAuthorizationId: `authorization-${id}`,
  accountNumber: `012345678${String(id).padStart(2, '0')}`,
  bankName: `Ngân hàng ${id}`,
  accountHolderName: 'Công ty ABC',
  status: 'ACTIVE',
  connectedAt: '2026-10-01T10:00:00.000Z',
  lastSyncAt: '2026-10-06T10:00:00.000Z',
  createdAt: '2026-10-01T10:00:00.000Z',
});

test.describe('bank connections viewport layout', () => {
  for (const [label, count] of [
    ['empty', 0],
    ['one item', 1],
    ['full page', 20],
  ] as const) {
    test(`${label} connections stay readable`, async ({ page }) => {
      await openAppSurface(
        page,
        '/bank-connections',
        async (readyPage) => {
          await expect(
            readyPage.getByText(
              count === 0 ? 'Chưa có kết nối ngân hàng' : `Ngân hàng ${count}`,
              { exact: count > 0 },
            ),
          ).toBeVisible();
        },
        {
          'v1/bank-connections': {
            body: {
              items: Array.from({ length: count }, (_, index) =>
                bankConnection(index + 1),
              ),
              total: count,
              page: 1,
              limit: 100,
            },
          },
        },
      );
      await expect(
        page.getByRole('heading', { name: 'Kết nối ngân hàng' }),
      ).toBeVisible();
      if (count === 0) {
        await expect(page.getByText('Chưa có kết nối ngân hàng')).toBeVisible();
      } else {
        await expect(
          page.getByText(`Ngân hàng ${count}`, { exact: true }),
        ).toBeVisible();
      }
      await assertNoHorizontalScroll(page);
    });
  }

  test('dark mode preserves contrast on the connection list', async ({
    page,
  }) => {
    await openAppSurface(
      page,
      '/bank-connections',
      async (readyPage) => {
        await expect(
          readyPage.getByText('Ngân hàng 1', { exact: true }),
        ).toBeVisible();
      },
      {
        'v1/bank-connections': {
          body: { items: [bankConnection(1)], total: 1, page: 1, limit: 100 },
        },
      },
      'dark',
    );
    await expect(page.getByText('Ngân hàng 1', { exact: true })).toBeVisible();
    await assertNoHorizontalScroll(page);
    await assertDarkModeContrast(page);
  });
});

const ACTIVE_CONVERSATION_ID =
  '00000000-0000-4000-8000-000000000001' satisfies ReturnType<
    typeof crypto.randomUUID
  >;

const copilotConversation = (id: number) => ({
  id: `conversation-${id}`,
  title: `Cuộc trò chuyện ${id}`,
  createdAt: '2026-10-01T10:00:00.000Z',
  lastMessageAt: '2026-10-06T10:00:00.000Z',
});

const copilotDraft = (id: number) => ({
  id: `draft-${id}`,
  receivableId: `receivable-${id}`,
  recipientEmail: `customer${id}@example.test`,
  subject: `Bản nháp ${id}`,
  bodyHtml: '<p>Nhắc thanh toán</p>',
  status: 'DRAFTED',
  pendingActionId: null,
  createdAt: '2026-10-06T10:00:00.000Z',
});

async function openCopilot(
  page: Page,
  count: number,
  theme: 'light' | 'dark',
  bankingLinked = true,
  turnsUsed = 2,
) {
  await page.addInitScript((conversationId) => {
    crypto.randomUUID = () =>
      conversationId as ReturnType<typeof crypto.randomUUID>;
  }, ACTIVE_CONVERSATION_ID);
  await openAppSurface(
    page,
    '/copilot',
    async (readyPage) => {
      await expect(
        readyPage.getByText(
          `Đã dùng ${turnsUsed}/50 lượt Copilot trong tháng này`,
        ),
        // Attached, not visible: at short heights the pill is hidden by
        // design so the composer stays in the viewport.
      ).toBeAttached();
    },
    {
      'v1/copilot/usage': {
        body: {
          turnsUsed,
          turnsLimit: 50,
          periodStart: '2026-10-01',
          periodEnd: '2026-10-31',
        },
      },
      'v1/copilot/settings': {
        body: { defaultTone: null, defaultLanguage: null },
      },
      'v1/copilot/pinned-prompts': { body: { items: [] } },
      'v1/copilot/conversations': {
        body: {
          items: Array.from({ length: count }, (_, index) =>
            copilotConversation(index + 1),
          ),
          total: count,
        },
      },
      [`v1/copilot/conversations/${ACTIVE_CONVERSATION_ID}/messages`]: {
        body: { items: [] },
      },
      [`v1/copilot/conversations/${ACTIVE_CONVERSATION_ID}/turn`]: {
        body: null,
      },
      'v1/copilot/drafts': {
        body: {
          items: Array.from({ length: count }, (_, index) =>
            copilotDraft(index + 1),
          ),
          total: count,
        },
      },
      'v1/copilot/attention-cards/exception-queue': {
        body: {
          kind: 'EXCEPTION_QUEUE',
          status: 'ready',
          prompt: 'Exception Queue?',
          count: 2,
          customerName: null,
          invoiceNumber: null,
          remainingAmount: null,
          dueDate: null,
          riskScore: null,
          riskBand: null,
          reasons: [],
        },
      },
      'v1/copilot/attention-cards/largest-overdue': {
        body: {
          kind: 'LARGEST_OVERDUE',
          status: 'ready',
          prompt: 'Quá hạn lớn nhất?',
          count: null,
          customerName: 'An Phát',
          invoiceNumber: 'HD-001',
          remainingAmount: 5000000,
          dueDate: '2026-12-01T00:00:00.000Z',
          riskScore: null,
          riskBand: null,
          reasons: [],
        },
      },
      'v1/copilot/attention-cards/top-risk': {
        body: {
          kind: 'TOP_RISK',
          status: 'ready',
          prompt: 'Rủi ro cao nhất?',
          count: null,
          customerName: 'Bình Minh',
          invoiceNumber: 'HD-002',
          remainingAmount: 3000000,
          dueDate: '2026-12-05T00:00:00.000Z',
          riskScore: 75,
          riskBand: 'HIGH',
          reasons: ['Quá hạn 10 ngày'],
        },
      },
    },
    theme,
    undefined,
    { ...USER, bankingLinked },
  );
  await expect(page.getByRole('heading', { name: 'Copilot' })).toBeVisible();
}

test.describe('Copilot viewport layout', () => {
  test('keeps the usage count on one line', async ({ page, viewport }) => {
    test.skip((viewport?.width ?? 0) < 640, 'the pill is hidden on phones');
    await openCopilot(page, 0, 'light', true, 10);

    const lines = await page
      .getByText('Đã dùng 10/50 lượt Copilot trong tháng này')
      .evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set(
          [...range.getClientRects()].map((rect) => Math.round(rect.top)),
        ).size;
      });
    expect(lines).toBe(1);
  });

  test('keeps the welcome heading and suggestions together on a tall screen', async ({
    page,
    viewport,
  }) => {
    await page.setViewportSize({
      width: viewport?.width ?? 1024,
      height: 1200,
    });
    await openCopilot(page, 0, 'light');

    const heading = await page
      .getByRole('heading', { name: 'Bạn muốn xử lý công nợ nào?' })
      .boundingBox();
    const suggestions = await page.getByText('Việc cần xử lý').boundingBox();
    // The description sits between them; anything more is dead space.
    expect(
      (suggestions?.y ?? 0) - ((heading?.y ?? 0) + (heading?.height ?? 0)),
    ).toBeLessThanOrEqual(96);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`keeps the composer fully visible below the bank connection warning in ${theme} mode`, async ({
      page,
    }) => {
      await openCopilot(page, 0, theme, false);
      await expect(
        page.getByText('Tổ chức chưa có kết nối ngân hàng đang hoạt động.'),
      ).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId('copilot-composer')).toBeInViewport({
        ratio: 1,
      });
      await expect
        .poll(() =>
          page
            .locator('main')
            .evaluate((main) => main.scrollHeight - main.clientHeight),
        )
        .toBe(0);
      await assertNoHorizontalScroll(page);
    });

    test(`composer only paints its active action in ${theme} mode`, async ({
      page,
    }) => {
      await openCopilot(page, 0, theme);
      let releaseResponse: () => void = () => {};
      const responseReady = new Promise<void>((resolve) => {
        releaseResponse = resolve;
      });
      await page.route(
        '**/api/v1/copilot/conversations/*/messages/stream',
        async (route) => {
          await responseReady;
          await route.fulfill({
            contentType: 'text/event-stream',
            body: '',
          });
        },
      );
      await page.route(
        '**/api/v1/copilot/conversations/*/messages/stream/stop',
        (route) => route.fulfill({ json: { stopped: true } }),
      );

      const composer = page.getByTestId('copilot-composer');
      try {
        await expect(
          composer
            .locator('button[aria-hidden="true"]')
            .filter({ hasText: 'Dừng' }),
        ).toHaveCSS('opacity', '0');
        await page
          .getByRole('textbox', { name: 'Nhập câu hỏi' })
          .fill('Tóm tắt công nợ');
        await page.getByRole('button', { name: 'Gửi', exact: true }).click();

        const stop = page.getByRole('button', { name: 'Dừng', exact: true });
        await expect(stop).toBeEnabled();
        await expect(stop).toHaveCSS('opacity', '1');
        await expect(
          composer
            .locator('button[aria-hidden="true"]')
            .filter({ hasText: 'Gửi' }),
        ).toHaveCSS('opacity', '0');

        await stop.click();
        releaseResponse();
        await expect(
          page.getByRole('button', { name: 'Gửi', exact: true }),
        ).toHaveCSS('opacity', '1');
        await expect(
          composer
            .locator('button[aria-hidden="true"]')
            .filter({ hasText: 'Dừng' }),
        ).toHaveCSS('opacity', '0');
      } finally {
        releaseResponse();
      }
    });
  }

  for (const [label, count] of [
    ['empty', 0],
    ['one item', 1],
    ['full page', 20],
  ] as const) {
    test(`${label} conversations and drafts stay inside the viewport`, async ({
      page,
    }) => {
      await openCopilot(page, count, 'light');
      await assertNoHorizontalScroll(page);

      const composer = page.getByTestId('copilot-composer');
      await expect(composer).toBeVisible();
      const viewportWidth = page.viewportSize()?.width ?? 0;
      await expect
        .poll(async () => {
          const box = await composer.boundingBox();
          return box ? box.x + box.width : 0;
        })
        .toBeLessThanOrEqual(viewportWidth);

      await page.getByRole('button', { name: 'Mở lịch sử trò chuyện' }).click();
      if (count === 0) {
        await expect(page.getByText('Chưa có cuộc trò chuyện')).toBeVisible();
      } else {
        await expect(
          page.getByRole('button', { name: `Cuộc trò chuyện ${count}` }),
        ).toBeVisible();
      }
      await assertNoHorizontalScroll(page);
      await page
        .getByRole('button', { name: 'Đóng lịch sử trò chuyện' })
        .click();

      await page.getByRole('button', { name: 'Mở bản nháp email' }).click();
      if (count === 0) {
        await expect(
          page.getByText('Chưa có bản nháp email nào.'),
        ).toBeVisible();
      } else {
        await expect(
          page.getByText(`Bản nháp ${count}`, { exact: true }),
        ).toBeVisible();
        await expect
          .poll(async () => {
            const box = await page
              .getByTitle('Xem trước email')
              .first()
              .boundingBox();
            return box?.height ?? 0;
          })
          .toBeLessThan(240);
      }
      await assertNoHorizontalScroll(page);
    });
  }

  test('email draft editor stays usable within the viewport', async ({
    page,
  }) => {
    await openCopilot(page, 1, 'light');
    await page.getByRole('button', { name: 'Mở bản nháp email' }).click();
    await page.getByRole('button', { name: 'Thao tác với Bản nháp 1' }).click();
    await page.getByRole('button', { name: 'Sửa bản nháp' }).click();

    const editor = page.getByRole('textbox', { name: 'Nội dung email' });
    await expect(editor).toBeVisible();
    await assertMinTapTarget(
      page,
      '[data-slot="dialog-content"] > [data-slot="dialog-close"]',
      44,
    );
    await assertHitTestable(
      page,
      '[data-slot="dialog-content"] > [data-slot="dialog-close"]',
    );
    await expect
      .poll(() =>
        page
          .getByRole('dialog', { name: 'Sửa bản nháp email' })
          .evaluate((element) => {
            const header = element.querySelector('[data-slot="dialog-header"]');
            const close = element.querySelector('[data-slot="dialog-close"]');
            if (!header || !close) return false;
            return (
              header.getBoundingClientRect().right -
                Number.parseFloat(getComputedStyle(header).paddingRight) <=
              close.getBoundingClientRect().left + 1
            );
          }),
      )
      .toBe(true);
    await expect(editor).toHaveText('Nhắc thanh toán');
    await editor.fill('Nội dung cần nhấn mạnh');
    await editor.press('Control+A');
    await page.getByRole('button', { name: 'In đậm' }).click();
    await expect(editor.locator('strong, b')).toHaveText(
      'Nội dung cần nhấn mạnh',
    );
    const updates: { subject: string; bodyHtml: string }[] = [];
    await page.route('**/api/v1/copilot/drafts/draft-1', async (route) => {
      const input = route.request().postDataJSON();
      updates.push(input);
      await route.fulfill({ json: { ...copilotDraft(1), ...input } });
    });
    await editor.press('Control+A');
    await page.getByRole('button', { name: 'Thêm liên kết' }).click();
    await page
      .getByLabel('Địa chỉ liên kết')
      .fill('https://example.test/payment');
    await page
      .locator('[data-slot="popover-content"]')
      .getByRole('button', { name: 'Thêm liên kết' })
      .click();
    await expect(editor.locator('a')).toHaveAttribute(
      'href',
      'https://example.test/payment',
    );
    await expect(
      page.getByRole('dialog', { name: 'Sửa bản nháp email' }),
    ).toBeVisible();
    expect(updates).toEqual([]);
    await assertNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Sửa bản nháp email' }),
    ).toBeHidden();
    expect(updates).toHaveLength(1);
    expect(updates[0].bodyHtml).toContain('https://example.test/payment');
  });

  test('dark mode preserves contrast', async ({ page }) => {
    await openCopilot(page, 1, 'dark');
    await assertNoHorizontalScroll(page);
    await assertDarkModeContrast(page);
  });

  test('welcome suggestions stay balanced at smaller widths', async ({
    page,
  }) => {
    await openCopilot(page, 0, 'light');
    const viewportWidth = page.viewportSize()?.width ?? 0;
    const firstSuggestion = page.getByRole('button', {
      name: /khoản chờ xử lý/,
    });
    const suggestionGrid = firstSuggestion.locator('xpath=..');

    if (viewportWidth >= 640 && viewportWidth < 1024) {
      await expect
        .poll(async () => {
          const [grid, lastSuggestion] = await Promise.all([
            suggestionGrid.boundingBox(),
            suggestionGrid.locator(':scope > button').last().boundingBox(),
          ]);
          return grid && lastSuggestion
            ? Math.round(grid.x + grid.width / 2) ===
                Math.round(lastSuggestion.x + lastSuggestion.width / 2)
            : false;
        })
        .toBe(true);
    }

    if (viewportWidth < 640) {
      const scrollContainer = page.getByTestId('copilot-scroll');
      const welcomeHeading = scrollContainer.getByRole('heading', {
        name: 'Bạn muốn xử lý công nợ nào?',
      });
      await expect
        .poll(async () => {
          const [container, heading] = await Promise.all([
            scrollContainer.boundingBox(),
            welcomeHeading.boundingBox(),
          ]);
          return container && heading
            ? heading.y >= container.y &&
                heading.y + heading.height <= container.y + container.height
            : false;
        })
        .toBe(true);
    }
  });

  test('composer stays in viewport at a short landscape height', async ({
    page,
  }) => {
    await openCopilot(page, 0, 'light');
    // Resized after opening: this short, the page title is for screen readers
    // only, and the helper waits for a visible one.
    await page.setViewportSize({ width: 390, height: 360 });
    await expect(page.getByTestId('copilot-composer')).toBeInViewport({
      ratio: 1,
    });
    await assertNoHorizontalScroll(page);
  });

  test('a landscape phone shows a whole suggestion above the composer', async ({
    page,
  }) => {
    await openCopilot(page, 0, 'light');
    await page.setViewportSize({ width: 844, height: 390 });
    // The cards carry live data now, so only the first one is predictable.
    const suggestion = page.locator('button.min-h-20').first();
    await expect
      .poll(async () => {
        const card = await suggestion.boundingBox();
        const composer = await page
          .getByTestId('copilot-composer')
          .boundingBox();
        return (composer?.y ?? 0) - ((card?.y ?? 0) + (card?.height ?? 0));
      })
      .toBeGreaterThanOrEqual(0);
  });

  test('full quota disables the composer before sending', async ({ page }) => {
    await openCopilot(page, 0, 'light', true, 50);
    await expect(
      page.getByText('Đã đạt giới hạn lượt Copilot trong tháng này.'),
    ).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Nhập câu hỏi' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Gửi', exact: true }),
    ).toBeDisabled();
  });

  test('composer form shows a focus ring while its input is focused', async ({
    page,
  }) => {
    await openCopilot(page, 0, 'light');
    await page.getByRole('textbox', { name: 'Nhập câu hỏi' }).focus();
    await expect
      .poll(() =>
        page
          .getByTestId('copilot-composer')
          .evaluate((el) => getComputedStyle(el).boxShadow),
      )
      .not.toBe('none');
  });
});

test.describe('notification panel interactions', () => {
  async function openNotifications(page: Page, theme: 'light' | 'dark') {
    await page.setViewportSize({
      width: Math.min(page.viewportSize()?.width ?? 390, 767),
      height: 360,
    });
    await openAppSurface(
      page,
      '/dashboard',
      async (readyPage) => {
        await expect(
          readyPage.getByRole('button', { name: 'Thông báo, 20 chưa đọc' }),
        ).toBeVisible();
      },
      {
        'v1/reports/dashboard-summary': { body: SUMMARY },
        'v1/reports/trend': { body: TREND },
        'v1/activity': { body: { items: [], total: 0, page: 1, limit: 10 } },
        'v1/alerts': {
          body: {
            items: Array.from({ length: 20 }, (_, index) => ({
              id: `alert-${index}`,
              type: 'SMTP_FAILED',
              entityType: 'smtp_config',
              entityId: 'smtp-1',
              isRead: false,
              createdAt: new Date().toISOString(),
            })),
            total: 20,
            unreadCount: 20,
          },
        },
      },
      theme,
    );
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`notification load errors offer an accessible retry in ${theme} mode`, async ({
      page,
    }) => {
      await openNotifications(page, theme);
      let fails = true;
      await page.route('**/api/v1/alerts?*', async (route) => {
        await route.fulfill({
          status: fails ? 500 : 200,
          json: fails
            ? { message: 'Không thể tải thông báo.' }
            : { items: [], total: 0, unreadCount: 0 },
        });
      });
      await openRoute(page, '/dashboard', 'h1');
      await page
        .getByRole('button', { name: 'Thông báo', exact: true })
        .click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Không thể tải thông báo.' }),
      ).toBeVisible();
      await assertMinTapTarget(
        page,
        '[data-slot="popover-content"] button:text-is("Thử lại")',
        44,
      );
      const { violations } = await new AxeBuilder({ page })
        .include('[data-slot="popover-content"]')
        .withRules(['color-contrast'])
        .analyze();
      expect(violations).toEqual([]);

      fails = false;
      await page.getByRole('button', { name: 'Thử lại' }).click();
      await expect(page.getByText('Không có thông báo mới.')).toBeVisible();
    });

    test(`mobile header and notification actions have comfortable targets in ${theme} mode`, async ({
      page,
    }) => {
      await openNotifications(page, theme);
      await assertMinTapTarget(
        page,
        'button[aria-label="Thông báo, 20 chưa đọc"]:visible',
        44,
      );
      await assertMinTapTarget(
        page,
        '[data-testid="mobile-app-header"] button[aria-label^="Giao diện"]',
        44,
      );
      await page
        .getByRole('button', { name: 'Thông báo, 20 chưa đọc' })
        .click();
      await assertMinTapTarget(
        page,
        '[data-slot="popover-content"] button:has-text("Đánh dấu đã đọc tất cả")',
        44,
      );
      await assertMinTapTarget(
        page,
        '[data-slot="popover-content"] button[aria-label^="Xoá thông báo"]',
        44,
      );
      await assertMinTapTarget(
        page,
        '[data-slot="popover-content"] button:text-is("Xoá tất cả")',
        44,
      );
    });

    test(`notification list and footer fit a short viewport in ${theme} mode`, async ({
      page,
    }) => {
      await openNotifications(page, theme);
      await page
        .getByRole('button', { name: 'Thông báo, 20 chưa đọc' })
        .click();
      const panel = page.locator('[data-slot="popover-content"]');
      await expect(panel).toBeVisible();
      await expect
        .poll(async () => {
          const box = await panel.boundingBox();
          const height = page.viewportSize()?.height ?? 0;
          return !!box && box.y >= 0 && box.y + box.height <= height;
        })
        .toBe(true);
      const lastDelete = panel
        .getByRole('button', { name: /^Xoá thông báo:/ })
        .last();
      await lastDelete.scrollIntoViewIfNeeded();
      await assertHitTestable(
        page,
        '[data-slot="popover-content"] button[aria-label^="Xoá thông báo"] >> nth=19',
      );
      await assertHitTestable(
        page,
        '[data-slot="popover-content"] button:text-is("Xoá tất cả")',
      );
      await assertNoHorizontalScroll(page);
      if (theme === 'dark') await assertDarkModeContrast(page);
    });
  }

  test('unread tint covers the whole notification row, delete button included', async ({
    page,
  }) => {
    await openNotifications(page, 'light');
    await page.getByRole('button', { name: 'Thông báo, 20 chưa đọc' }).click();
    const remove = page
      .locator('[data-slot="popover-content"]')
      .getByRole('button', { name: /^Xoá thông báo:/ })
      .first();
    await expect(remove).toBeVisible();
    expect(
      await remove.evaluate(
        (button) =>
          getComputedStyle(button.parentElement as HTMLElement).backgroundColor,
      ),
    ).not.toBe('rgba(0, 0, 0, 0)');
  });
});

const organizationMember = (id: number) => ({
  id: `membership-${id}`,
  userId: `member-${id}`,
  email: `member${id}@example.test`,
  name: `Thành viên ${id}`,
  role: 'ACCOUNTANT',
  joinedAt: '2026-10-01T10:00:00.000Z',
  status: 'ACTIVE',
  blockedAt: null,
});

const organizationInvite = (id: number) => ({
  id: `invite-${id}`,
  email: `invite${id}@example.test`,
  role: 'ACCOUNTANT',
  invitedAt: '2026-10-01T10:00:00.000Z',
  expiresAt: '2026-10-08T10:00:00.000Z',
});

const emailTemplate = (id: number) => ({
  id: `template-${id}`,
  name: `Mẫu email ${id}`,
  subject: `Nhắc thanh toán ${id}`,
  bodyHtml: '<p>Xin vui lòng thanh toán.</p>',
  reminderStage: null,
  isDefault: false,
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '2026-10-01T10:00:00.000Z',
  attachments: [],
});

const auditLog = (id: number) => ({
  id: `audit-${id}`,
  userId: USER.id,
  actionType: 'RECEIVABLE_CREATED',
  entityType: 'Receivable',
  entityId: `receivable-${id}`,
  beforeState: null,
  afterState: { amount: 1_000_000 },
  ipAddress: null,
  createdAt: '2026-10-06T10:00:00.000Z',
  display: {
    entityLabel: `Khoản phải thu ${id}`,
    customerNames: {},
    invoiceNumbers: {},
  },
});

const webhook = (id: number) => ({
  id: `webhook-${id}`,
  bankConnectionId: `connection-${id}`,
  providerTransactionId: `transaction-${id}`,
  rawPayload: { id },
  receivedAt: '2026-10-06T10:00:00.000Z',
  status: 'RECEIVED',
  processedAt: null,
  errorMessage: null,
  retryCount: 0,
});

const SETTINGS_TABS = [
  ['Giao diện', 'appearance'],
  ['Thanh toán', 'billing'],
  ['Người dùng', 'users'],
  ['Mẫu email', 'templates'],
  ['Email riêng', 'smtp'],
  ['Nhật ký hoạt động', 'audit-log'],
  ['Giao dịch nhận vào', 'webhook-inbox'],
] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number][1];

function settingsRoutes(count: number): NonNullable<StubApiOptions['routes']> {
  return {
    'v1/plans': { body: [] },
    'v1/payos/payment-history': {
      body: { items: [], total: 0, page: 1, limit: 20 },
    },
    'v1/organizations/org-1/members': {
      body: {
        items: Array.from({ length: count }, (_, index) =>
          organizationMember(index + 1),
        ),
        total: count,
        page: 1,
        limit: 20,
      },
    },
    'v1/organizations/org-1/invites': {
      body: {
        items: Array.from({ length: count }, (_, index) =>
          organizationInvite(index + 1),
        ),
        total: count,
        page: 1,
        limit: 20,
      },
    },
    'v1/organizations/org-1/ownership-transfers/pending-for-me': {
      body: null,
    },
    'v1/organizations/org-1/ownership-transfers/current': { body: null },
    'v1/email-templates': {
      body: Array.from({ length: count }, (_, index) =>
        emailTemplate(index + 1),
      ),
    },
    'v1/smtp-config': { body: null },
    'v1/audit-logs': {
      body: {
        items: Array.from({ length: count }, (_, index) => auditLog(index + 1)),
        total: count,
      },
    },
    'v1/webhooks/inbox': {
      body: {
        items: Array.from({ length: count }, (_, index) => webhook(index + 1)),
        total: count,
      },
    },
  };
}

async function waitForSettingsFixture(
  page: Page,
  tab: SettingsTab,
  count: number,
): Promise<void> {
  if (tab === 'appearance') {
    await expect(
      page.getByText('Chọn chế độ hiển thị cho ứng dụng.'),
    ).toBeVisible();
  } else if (tab === 'billing') {
    await expect(
      page.getByText('Chưa có thông tin giá và giới hạn cho các gói.'),
    ).toBeVisible();
    await expect(page.getByText('Chưa có lịch sử thanh toán.')).toBeVisible();
  } else if (tab === 'users') {
    if (count === 0) {
      await expect(page.getByText('Chưa có thành viên nào.')).toBeVisible();
      await expect(
        page.getByText('Không có lời mời nào đang chờ.'),
      ).toBeVisible();
    } else {
      await expect(
        page.getByText(`Thành viên ${count}`, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(`invite${count}@example.test`, { exact: true }),
      ).toBeVisible();
    }
  } else if (tab === 'templates') {
    await expect(
      page.getByText(count === 0 ? 'Chưa có mẫu email' : `Mẫu email ${count}`, {
        exact: count > 0,
      }),
    ).toBeVisible();
  } else if (tab === 'smtp') {
    await expect(
      page.getByText('Chưa cấu hình — email nhắc nợ đang gửi từ casso.vn.'),
    ).toBeVisible();
  } else if (tab === 'audit-log') {
    await expect(
      page.getByText(
        count === 0
          ? 'Chưa có nhật ký nào trong khoảng thời gian này.'
          : `Khoản phải thu ${count}`,
        { exact: count > 0 },
      ),
    ).toBeVisible();
  } else {
    if (count === 0) {
      await expect(page.getByText('Chưa có giao dịch nhận vào.')).toBeVisible();
    } else {
      await expect(
        page.getByRole('button', { name: `Sao chép mã transaction-${count}` }),
      ).toBeVisible();
    }
  }
}

test.describe('settings viewport layout', () => {
  test('appearance preview heading follows the page heading order', async ({
    page,
  }) => {
    await openAppSurface(
      page,
      '/settings?tab=appearance',
      async (readyPage) => waitForSettingsFixture(readyPage, 'appearance', 0),
      settingsRoutes(0),
    );
    await expect(page.getByRole('heading', { level: 4 })).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: 'Bản xem trước' }),
    ).toBeVisible();
  });

  test('copy identifiers retain a comfortable target inside table rows', async ({
    page,
  }) => {
    await openAppSurface(
      page,
      '/settings?tab=webhook-inbox',
      async (readyPage) =>
        waitForSettingsFixture(readyPage, 'webhook-inbox', 1),
      settingsRoutes(1),
    );
    const minimum = (page.viewportSize()?.width ?? 0) < 768 ? 44 : 24;
    await assertMinTapTarget(
      page,
      'button[aria-label="Sao chép mã transaction-1"]',
      minimum,
    );
    await assertNoHorizontalScroll(page);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`email template dialog preserves its custom header inset in ${theme} mode`, async ({
      page,
    }) => {
      await openAppSurface(
        page,
        '/settings?tab=templates',
        async (readyPage) => waitForSettingsFixture(readyPage, 'templates', 0),
        settingsRoutes(0),
        theme,
      );
      await page
        .getByRole('button', { name: 'Tạo mẫu email', exact: true })
        .click();
      const dialog = page.getByRole('dialog', { name: 'Tạo mẫu email' });
      await expect(dialog).toBeVisible();
      await expect
        .poll(() =>
          dialog.evaluate((element) => {
            const header = element.querySelector('[data-slot="dialog-header"]');
            const form = element.querySelector('section');
            if (!header || !form) return -1;
            const headerStyle = getComputedStyle(header);
            const formStyle = getComputedStyle(form);
            return Math.abs(
              Number.parseFloat(headerStyle.paddingLeft) -
                Number.parseFloat(formStyle.paddingLeft),
            );
          }),
        )
        .toBe(0);
      await assertMinTapTarget(
        page,
        '[data-slot="dialog-content"] > [data-slot="dialog-close"]',
        44,
      );
      await assertNoHorizontalScroll(page);
    });

    test(`blocked member status meets text contrast in ${theme} mode`, async ({
      page,
    }) => {
      const routes = settingsRoutes(1);
      routes['v1/organizations/org-1/members'] = {
        body: {
          items: [
            {
              ...organizationMember(1),
              status: 'BLOCKED',
              blockedAt: '2026-12-01T00:00:00Z',
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
        },
      };
      await openAppSurface(
        page,
        '/settings?tab=users',
        async (readyPage) => {
          await expect(
            readyPage.getByText('Đã chặn', { exact: true }),
          ).toBeVisible();
        },
        routes,
        theme,
      );
      await page.getByText('Đã chặn', { exact: true }).scrollIntoViewIfNeeded();
      const { violations } = await new AxeBuilder({ page })
        .include('[data-slot="badge"]')
        .withRules(['color-contrast'])
        .analyze();
      expect(violations).toEqual([]);
    });
  }

  for (const [label, count] of [
    ['empty', 0],
    ['one item', 1],
    ['full page', 20],
  ] as const) {
    test(`${label} settings collections stay inside the viewport`, async ({
      page,
    }) => {
      await openAppSurface(
        page,
        '/settings?tab=appearance',
        async (readyPage) =>
          waitForSettingsFixture(readyPage, 'appearance', count),
        settingsRoutes(count),
      );
      await expect(
        page.getByRole('heading', { name: 'Cài đặt' }),
      ).toBeVisible();

      for (const [label, tab] of SETTINGS_TABS) {
        const trigger = page.getByRole('tab', { name: label });
        if (!(await trigger.isVisible())) {
          await page.getByRole('button', { name: /Xem thêm/u }).click();
        }
        await trigger.click();
        await expect(trigger).toHaveAttribute('aria-selected', 'true');
        await waitForSettingsFixture(page, tab, count);
        await assertNoHorizontalScroll(page);
      }
    });
  }

  test('all settings tabs meet dark-mode contrast', async ({ page }) => {
    await openAppSurface(
      page,
      '/settings?tab=appearance',
      async (readyPage) => waitForSettingsFixture(readyPage, 'appearance', 1),
      settingsRoutes(1),
      'dark',
    );
    for (const [label, tab] of SETTINGS_TABS) {
      const trigger = page.getByRole('tab', { name: label });
      if (!(await trigger.isVisible())) {
        await page.getByRole('button', { name: /Xem thêm/u }).click();
      }
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-selected', 'true');
      await waitForSettingsFixture(page, tab, 1);
      await assertNoHorizontalScroll(page);
      await assertDarkModeContrast(page);
    }
  });
});

test('dark-mode contrast check rejects translucent low-contrast control edges', async ({
  page,
}) => {
  await page.setContent(`
    <html>
      <body style="background: rgb(24, 24, 27)">
        <input aria-label="contrast probe" style="border: 1px solid rgba(255, 255, 255, 0.01); background: transparent; color: white" />
      </body>
    </html>
  `);

  await expect(assertDarkModeContrast(page)).rejects.toThrow(/control input/u);
});

const operatorToken = `e30.${btoa(JSON.stringify({ isOperator: true, exp: 4_102_444_800 }))}.`;

const adminOrganization = (id: number) => ({
  id: `org-${id}`,
  name: `Tổ chức ${id}`,
  status: 'ACTIVE',
  taxCode: `01000000${String(id).padStart(2, '0')}`,
  taxCodeMatched: true,
  taxCodeLookupName: `Doanh nghiệp ${id}`,
  createdAt: '2026-10-01T10:00:00.000Z',
});

const adminMember = (id: number) => ({
  id: `membership-${id}`,
  userId: `member-${id}`,
  name: `Thành viên ${id}`,
  email: `member${id}@example.test`,
  role: 'ACCOUNTANT',
  joinedAt: '2026-10-01T10:00:00.000Z',
  status: 'ACTIVE',
  blockedAt: null,
});

const adminInvite = (id: number) => ({
  id: `invite-${id}`,
  email: `invite${id}@example.test`,
  role: 'ACCOUNTANT',
  invitedAt: '2026-10-01T10:00:00.000Z',
  expiresAt: '2026-10-08T10:00:00.000Z',
});

const adminUsage = (id: number) => ({
  organizationId: `org-${id}`,
  organizationName: `Tổ chức ${id}`,
  model: 'gpt-4o-mini',
  requestCount: id,
  totalTokens: id * 100,
  errorCount: 0,
});

const adminUsageTrend = (id: number) => ({
  date: new Date(Date.UTC(2026, 9, id)).toISOString().slice(0, 10),
  requestCount: id,
  totalTokens: id * 100,
});

function adminRoutes(count: number): NonNullable<StubApiOptions['routes']> {
  return {
    'v1/admin/organizations/summary': {
      body: {
        total: count,
        statusCounts: {
          ACTIVE: count,
          LOCKED: 0,
          PENDING_REVIEW: 0,
          REJECTED: 0,
        },
      },
    },
    'v1/admin/organizations': {
      body: {
        items: Array.from({ length: count }, (_, index) =>
          adminOrganization(index + 1),
        ),
        total: count,
        page: 1,
        limit: 50,
      },
    },
    'v1/admin/organizations/org-1': { body: adminOrganization(1) },
    'v1/admin/organizations/org-1/members': {
      body: {
        members: {
          items: Array.from({ length: count }, (_, index) =>
            adminMember(index + 1),
          ),
          total: count,
          page: 1,
          limit: 50,
        },
        pendingInvites: {
          items: Array.from({ length: count }, (_, index) =>
            adminInvite(index + 1),
          ),
          total: count,
          page: 1,
          limit: 50,
        },
      },
    },
    'v1/admin/ai-usage': {
      body: {
        items: Array.from({ length: count }, (_, index) =>
          adminUsage(index + 1),
        ),
      },
    },
    'v1/admin/ai-usage/trend': {
      body: {
        items: Array.from({ length: count }, (_, index) =>
          adminUsageTrend(index + 1),
        ),
      },
    },
  };
}

test.describe('operator viewport layout', () => {
  for (const [label, count] of [
    ['empty', 0],
    ['one item', 1],
    ['full page', 50],
  ] as const) {
    test(`${label} operator data stays within the viewport`, async ({
      page,
    }) => {
      const routes = adminRoutes(count);

      await openAppSurface(
        page,
        '/admin/dashboard',
        async (readyPage) => {
          await expect(
            readyPage.getByTestId('admin-summary-grid'),
          ).not.toContainText('–');
          await expect(
            readyPage
              .getByText(
                count === 0 ? 'Chưa có dữ liệu sử dụng.' : `Tổ chức ${count}`,
                { exact: count > 0 },
              )
              .first(),
          ).toBeVisible();
        },
        routes,
        'light',
        operatorToken,
      );
      await expect(
        page.getByRole('heading', { name: 'Tổng quan', exact: true }),
      ).toBeVisible();
      await assertNoHorizontalScroll(page);
      await assertChartsFit(page);

      await openRoute(page, '/admin/organizations', 'h1');
      await expect(
        page.getByRole('heading', { name: 'Tổ chức' }),
      ).toBeVisible();
      await expect(
        page.getByRole('combobox', { name: 'Trạng thái tổ chức' }),
      ).toBeVisible();
      if (count === 0) {
        await expect(page.getByText('Chưa có tổ chức nào.')).toBeVisible();
      } else {
        await expect(
          page.getByRole('link', { name: 'Thành viên' }).last(),
        ).toHaveAttribute('href', `/admin/organizations/org-${count}/members`);
        await assertMinTapTarget(
          page,
          'a[href="/admin/organizations/org-1/members"]',
          24,
        );
      }
      await assertNoHorizontalScroll(page);

      await openRoute(page, '/admin/organizations/org-1/members', 'h1');
      await expect(
        page.getByRole('heading', { name: 'Tổ chức 1' }),
      ).toBeVisible();
      await assertMinTapTarget(page, 'a:text-is("← Tổ chức")', 24);
      if (count === 0) {
        await expect(page.getByText('Chưa có thành viên.')).toBeVisible();
      } else {
        await expect(
          page
            .getByText(`member${count}@example.test`, { exact: true })
            .filter({ visible: true })
            .first(),
        ).toBeVisible();
      }
      await assertNoHorizontalScroll(page);

      await openRoute(page, '/admin/ai-usage', 'h1');
      await expect(
        page.getByRole('heading', { name: 'Sử dụng AI' }),
      ).toBeVisible();
      if (count === 0) {
        await expect(
          page.getByText(
            'Chưa có dữ liệu sử dụng trong khoảng thời gian đã chọn.',
          ),
        ).toBeVisible();
      } else {
        // Scoped to the breakdown table: the same organization name also
        // appears on the chart axis and in the per-model table.
        await expect(
          page
            .getByTestId('admin-ai-usage-table')
            .getByText(`Tổ chức ${count}`, { exact: true }),
        ).toBeVisible();
      }
      await assertNoHorizontalScroll(page);
    });
  }

  test('keeps screen-reader chart tables from widening the page', async ({
    page,
  }) => {
    const organizationName =
      'Công ty TNHH Giải pháp Công nghệ Thương mại Dịch vụ Xuất nhập khẩu Toàn Cầu';
    await openAppSurface(
      page,
      '/admin/dashboard',
      async (readyPage) => {
        await expect(readyPage.locator('table caption').first()).toBeAttached();
      },
      {
        ...adminRoutes(1),
        'v1/admin/ai-usage': {
          body: { items: [{ ...adminUsage(1), organizationName }] },
        },
      },
      'light',
      operatorToken,
    );
    await assertNoHorizontalScroll(page);
  });

  test('all operator routes meet dark-mode contrast', async ({ page }) => {
    const routes = adminRoutes(1);
    await openAppSurface(
      page,
      '/admin/dashboard',
      async (readyPage) => {
        await expect(
          readyPage.getByTestId('admin-summary-grid'),
        ).not.toContainText('–');
        // The chart's tick text is Recharts' to drop when labels collide, so
        // assert the chart itself renders and fits rather than a tick label.
        await expect(
          readyPage.getByRole('img', { name: /Biểu đồ tổ chức dùng AI/ }),
        ).toBeVisible();
      },
      routes,
      'dark',
      operatorToken,
    );
    await assertNoHorizontalScroll(page);
    await assertChartsFit(page);
    await assertDarkModeContrast(page);

    await openRoute(page, '/admin/organizations', 'h1');
    await expect(
      page.getByRole('link', { name: 'Thành viên' }).last(),
    ).toHaveAttribute('href', '/admin/organizations/org-1/members');
    await assertNoHorizontalScroll(page);
    await assertDarkModeContrast(page);

    await openRoute(page, '/admin/organizations/org-1/members', 'h1');
    await expect(
      page
        .getByText('member1@example.test', { exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
    await assertNoHorizontalScroll(page);
    await assertDarkModeContrast(page);

    await openRoute(page, '/admin/ai-usage', 'h1');
    await expect(
      page
        .getByTestId('admin-ai-usage-table')
        .getByText('Tổ chức 1', { exact: true }),
    ).toBeVisible();
    await assertNoHorizontalScroll(page);
    await assertDarkModeContrast(page);
  });
});

test.describe('long-content settings and 120% desktop reflow', () => {
  test.beforeEach(async ({ page }, info) => {
    if (info.project.name === 'desktop') {
      await page.setViewportSize({ width: 1200, height: 750 });
    }
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`long invitation email fits a short confirmation viewport in ${theme}`, async ({
      page,
    }) => {
      const routes = {
        ...settingsRoutes(1),
        'v1/organizations/org-1/invites': {
          body: {
            items: [{ ...organizationInvite(1), email: LONG_EMAIL }],
            total: 1,
            page: 1,
            limit: 20,
          },
        },
      };
      await openAppSurface(
        page,
        '/settings?tab=users',
        async (readyPage) =>
          expect(
            readyPage.getByRole('button', { name: 'Thu hồi', exact: true }),
          ).toBeVisible(),
        routes,
        theme,
      );
      const viewport = page.viewportSize();
      if (!viewport)
        throw new Error('Viewport is required for layout coverage');
      await page.setViewportSize({ width: viewport.width, height: 320 });
      await page.getByRole('button', { name: 'Thu hồi', exact: true }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect
        .poll(() =>
          dialog.evaluate((element) => {
            const box = element.getBoundingClientRect();
            return (
              box.left >= 8 &&
              box.right <= innerWidth - 8 &&
              box.top >= 8 &&
              box.bottom <= innerHeight - 8
            );
          }),
        )
        .toBe(true);
      await assertNoHorizontalOverflowIn(
        page,
        '[data-slot="alert-dialog-content"]',
      );
      await dialog
        .getByRole('button', { name: 'Hủy', exact: true })
        .scrollIntoViewIfNeeded();
      await assertHitTestable(
        page,
        '[role="alertdialog"] button:text-is("Hủy")',
      );
      await dialog.getByRole('button', { name: 'Hủy', exact: true }).click();
    });

    test(`long template text wraps in the visual editor in ${theme}`, async ({
      page,
    }) => {
      const routes = {
        ...settingsRoutes(1),
        'v1/email-templates': {
          body: [
            {
              ...emailTemplate(1),
              name: LONG_ORGANIZATION_NAME_UNBREAKABLE,
              subject: LONG_ORGANIZATION_NAME_UNBREAKABLE,
            },
          ],
        },
      };
      await openAppSurface(
        page,
        '/settings?tab=templates',
        async (readyPage) =>
          expect(
            readyPage.getByRole('button', { name: 'Sửa', exact: true }),
          ).toBeVisible(),
        routes,
        theme,
      );
      await page.getByRole('button', { name: 'Sửa', exact: true }).click();
      const editor = page.getByRole('textbox', {
        name: 'Nội dung email',
        exact: true,
      });
      await editor.fill(
        `https://example.test/${'LongPaymentReference'.repeat(30)}`,
      );
      await assertNoHorizontalOverflowIn(page, '[contenteditable="true"]');
      await assertNoHorizontalOverflowIn(page, '[data-slot="dialog-content"]');
      await assertNoHorizontalScroll(page);
    });
  }
});

test('ownership transfer fields share one width', async ({ page }) => {
  await openAppSurface(
    page,
    '/settings?tab=users',
    async (readyPage) => {
      await expect(
        readyPage.getByText('member1@example.test').first(),
      ).toBeVisible();
    },
    settingsRoutes(2),
  );
  await page.getByRole('button', { name: 'Chuyển quyền sở hữu' }).click();
  const dialog = page.getByRole('dialog');
  // Layout widths: the bounding box changes while the dialog zooms in.
  const layoutWidth = (element: Element) =>
    (element as HTMLElement).offsetWidth;
  const recipient = await dialog
    .getByRole('combobox', { name: 'Người nhận' })
    .evaluate(layoutWidth);
  const password = await dialog
    .locator('input[type="password"]')
    .evaluate(layoutWidth);
  expect(recipient).toBe(password);
});

test('keeps the change-source label on one line in a phone history card', async ({
  page,
  viewport,
}) => {
  test.skip((viewport?.width ?? 0) >= 768, 'wider cards have three columns');
  await openAppSurface(
    page,
    '/receivable-balance-history',
    async (readyPage) => {
      await expect(readyPage.getByText('Boundary Customer')).toBeVisible();
    },
    {
      'v1/receivable-balance-history': {
        body: {
          items: [
            {
              id: 'history-1',
              sequence: 1,
              receivableId: 'receivable-1',
              invoiceNumber: 'HD-2026-0046',
              customerId: 'customer-1',
              customerName: 'Boundary Customer',
              status: 'OPEN',
              remainingAmount: '16500000',
              effectiveAt: '2026-10-09T10:00:00.000Z',
              changeSource: 'CREATE',
              reasonCode: 'RECEIVABLE_CREATED',
              actorType: 'USER',
              actorUserId: 'user-1',
              actorDisplayName: 'Nguyễn Hoàng Minh Anh',
              transitionReferenceId: null,
              note: null,
            },
          ],
          total: 1,
          page: 1,
          limit: 20,
        },
      },
      'v1/receivable-balance-history/summary': {
        body: {
          totalTransitions: 1,
          affectedReceivables: 1,
          latestRemainingAmount: '16500000',
          dailySeries: [],
          sourceDistribution: [],
        },
      },
    },
  );

  const lines = await page
    .getByRole('row')
    .filter({ hasText: 'Boundary Customer' })
    .getByText('Nguồn thay đổi', { exact: true })
    .evaluate((label) =>
      Math.round(
        label.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(label).lineHeight),
      ),
    );
  expect(lines).toBe(1);
});
