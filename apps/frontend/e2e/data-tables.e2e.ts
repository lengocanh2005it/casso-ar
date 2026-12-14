import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  installDataTableApiFixture,
  LONG_CUSTOMER_NAMES,
} from './fixtures/data-table-api-fixture';
import {
  assertCellContentWithinCell,
  assertDarkModeContrast,
  assertHitTestable,
  assertMinTapTarget,
  assertNoHorizontalScroll,
  assertRowCellsDoNotOverlap,
  assertRowHeightAtMost,
  assertTextInsideContainer,
  openRoute,
} from './layout-invariants';

const TABLE = '[data-slot="table"]';
const TABLE_ROWS = `${TABLE} tbody tr`;

async function openDataTable(page: Page, path: string): Promise<void> {
  await installDataTableApiFixture(page);
  await openRoute(page, path, TABLE_ROWS);
}

async function assertTableGeometry(
  page: Page,
  viewportWidth: number,
  compactRowsFrom = 1024,
): Promise<void> {
  await assertNoHorizontalScroll(page);
  // Below a desktop a card gives the name a second line: there is no hover to
  // read the rest with. See the README.
  const cardLimit = viewportWidth < 1024 ? 168 : 120;
  await assertRowHeightAtMost(
    page,
    TABLE_ROWS,
    viewportWidth >= compactRowsFrom ? 64 : cardLimit,
  );
  await assertCellContentWithinCell(page, TABLE);
}

async function assertLongNameTooltip(page: Page): Promise<void> {
  const label = page
    .locator(`${TABLE} tbody tr span.truncate`)
    .filter({ hasText: LONG_CUSTOMER_NAMES[0] })
    .first();

  await expect(label).toBeVisible();
  // Below a desktop table the name gets a second line: touch has no hover.
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await expect
      .poll(async () => (await label.boundingBox())?.height)
      .toBeGreaterThan(30);
  }
  // Cut sideways on one line, or below the second line on a phone.
  await expect
    .poll(() =>
      label.evaluate(
        (element) =>
          element.scrollWidth > element.clientWidth ||
          element.scrollHeight > element.clientHeight + 1,
      ),
    )
    .toBe(true);
  await label.hover();
  await expect(page.getByRole('tooltip')).toContainText(LONG_CUSTOMER_NAMES[0]);
}

async function assertResponsiveGrid(
  page: Page,
  viewportWidth: number,
  breakpointWidth = 768,
): Promise<void> {
  const narrow = viewportWidth < breakpointWidth;
  const header = page.locator(`${TABLE} thead`);
  const firstRow = page.locator(TABLE_ROWS).first();

  if (narrow) {
    await expect(header).toBeHidden();
  } else {
    await expect(header).toBeVisible();
  }
  await expect
    .poll(() => firstRow.evaluate((row) => getComputedStyle(row).display))
    .toBe(narrow ? 'grid' : 'table-row');
}

test.describe('data tables', () => {
  test('customer search icon leaves room for the entered text', async ({
    page,
  }) => {
    await openDataTable(page, '/customers');
    const search = page.getByRole('searchbox', { name: 'Tìm kiếm khách hàng' });
    await expect
      .poll(() =>
        search.evaluate((input) => {
          const icon = input.parentElement?.querySelector('svg');
          if (!icon) throw new Error('Search icon is missing');
          return (
            input.getBoundingClientRect().left +
            Number.parseFloat(getComputedStyle(input).paddingLeft) -
            icon.getBoundingClientRect().right
          );
        }),
      )
      .toBeGreaterThanOrEqual(4);
  });

  for (const path of ['/receivables', '/exceptions']) {
    test(`${path} selection has a comfortable clickable target`, async ({
      page,
      viewport,
    }) => {
      await openDataTable(page, path);
      const target = `${TABLE} tbody label:has([role="checkbox"])`;
      await assertMinTapTarget(
        page,
        target,
        (viewport?.width ?? 0) < 768 ? 44 : 24,
      );
      const checkbox = page.locator(target).first().getByRole('checkbox');
      await expect(checkbox).toHaveAttribute('aria-checked', 'false');
      await page
        .locator(target)
        .first()
        .click({ position: { x: 2, y: 2 } });
      await expect(checkbox).toHaveAttribute('aria-checked', 'true');
      await assertTableGeometry(
        page,
        viewport?.width ?? 0,
        path === '/receivables' ? 1280 : 1024,
      );
    });
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`shared navigation and page actions stay reachable in ${theme} mode`, async ({
      page,
      viewport,
    }) => {
      await page.addInitScript((value) => {
        localStorage.setItem('casso-ar:theme', value);
      }, theme);
      await page.setViewportSize({
        width: viewport?.width ?? 390,
        height: 480,
      });
      await openDataTable(page, '/receivables');
      await assertTextInsideContainer(
        page.getByRole('heading', { name: 'Công nợ', exact: true }),
        'main',
      );
      for (const label of ['Xuất CSV', 'Nhập hóa đơn', 'Tạo khoản phải thu']) {
        const selector = `main button:text-is("${label}")`;
        await assertTextInsideContainer(page.locator(selector), 'main');
        await assertHitTestable(page, selector);
      }
      if (theme === 'dark') await assertDarkModeContrast(page);
      if ((viewport?.width ?? 0) < 768) {
        await assertMinTapTarget(
          page,
          'button[aria-label="Mở menu điều hướng"]',
          44,
        );
        await page.getByRole('button', { name: 'Mở menu điều hướng' }).click();
        await expect(
          page.getByRole('dialog', { name: 'Menu điều hướng' }),
        ).toBeVisible();
      }
      const navigation = page.getByRole('navigation', {
        name: 'Điều hướng chính',
        exact: true,
      });
      await expect(
        navigation.getByRole('link', { name: 'Công nợ', exact: true }),
      ).toHaveAttribute('aria-current', 'page');
      const settings = navigation.getByRole('link', {
        name: 'Cài đặt',
        exact: true,
      });
      await settings.scrollIntoViewIfNeeded();
      await settings.focus();
      await expect(settings).toBeFocused();
      await assertHitTestable(
        page,
        'nav[aria-label="Điều hướng chính"]:visible a[href="/settings"]',
      );
      if (theme === 'dark') await assertDarkModeContrast(page);
      if ((viewport?.width ?? 0) < 768) {
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(
          page.getByRole('button', { name: 'Mở menu điều hướng' }),
        ).toBeFocused();
      }
      await assertNoHorizontalScroll(page);
    });
  }

  for (const path of ['/receivables', '/exceptions']) {
    test(`${path} rows never draw one cell over another`, async ({ page }) => {
      await openDataTable(page, path);
      await assertRowCellsDoNotOverlap(page, TABLE_ROWS);
    });
  }

  for (const path of ['/receivables', '/reminders']) {
    test(`${path} never hides columns behind a sideways scroll`, async ({
      page,
      viewport,
    }) => {
      const width = viewport?.width ?? 0;
      // 1280 is the common laptop width and no project covers it.
      // 768 is the tightest content width: the sidebar is already open.
      for (const next of width === 1024 ? [768, 1024, 1280] : [width]) {
        await page.setViewportSize({
          width: next,
          height: viewport?.height ?? 900,
        });
        await openDataTable(page, path);
        await expect
          .poll(() =>
            page
              .locator('[data-slot="table-container"]')
              .first()
              .evaluate((box) => box.scrollWidth - box.clientWidth),
          )
          .toBeLessThanOrEqual(1);
      }
    });
  }

  test('receivable detail tabs keep every label whole', async ({ page }) => {
    await installDataTableApiFixture(page);
    await page.route('**/api/v1/receivables/viewport-receivable-1', (route) =>
      route.fulfill({
        json: {
          id: 'viewport-receivable-1',
          customerId: 'viewport-customer-1',
          customerName: LONG_CUSTOMER_NAMES[0],
          invoiceId: null,
          invoiceNumber: 'HD-2026-0051',
          originalAmount: 1_000_000,
          paidAmount: 0,
          remainingAmount: 1_000_000,
          dueDate: '2026-10-20',
          status: 'OPEN',
          isDisputed: false,
          disputeId: null,
          isOverdue: false,
          salesRepresentativeId: null,
          createdAt: '2026-10-01T00:00:00.000Z',
          closedAt: null,
          allocations: [],
        },
      }),
    );
    await openRoute(page, '/receivables/viewport-receivable-1', '[role="tab"]');
    const clipped = await page
      .getByRole('tab')
      .evaluateAll((tabs) =>
        tabs
          .filter((tab) => tab.scrollWidth > tab.clientWidth + 1)
          .map((tab) => tab.textContent),
      );
    expect(clipped).toEqual([]);
  });

  test('customers table clips and reveals the full long name', async ({
    page,
    viewport,
  }) => {
    await openDataTable(page, '/customers');
    expect(LONG_CUSTOMER_NAMES).toHaveLength(3);
    expect(LONG_CUSTOMER_NAMES.every((name) => name.length >= 200)).toBe(true);
    await expect(page.locator(TABLE_ROWS)).toHaveCount(3);
    await assertTableGeometry(page, viewport?.width ?? 0);
    await assertResponsiveGrid(page, viewport?.width ?? 0, 1024);
    await assertLongNameTooltip(page);
    const { violations } = await new AxeBuilder({ page })
      .include(TABLE)
      .withRules(['color-contrast'])
      .analyze();
    expect(violations).toEqual([]);
  });

  test('keeps a receivable card to two lines on a small laptop', async ({
    page,
    viewport,
  }) => {
    const width = viewport?.width ?? 0;
    test.skip(width < 1024 || width >= 1280, 'narrow stacks, wide tables');
    await openDataTable(page, '/receivables');
    const row = await page.locator(TABLE_ROWS).first().boundingBox();
    expect(row?.height ?? Number.NaN).toBeLessThanOrEqual(96);
  });

  test('receivables table clips and reveals the full long name', async ({
    page,
    viewport,
  }) => {
    await openDataTable(page, '/receivables');
    await assertTableGeometry(page, viewport?.width ?? 0, 1280);
    await assertResponsiveGrid(page, viewport?.width ?? 0, 1280);
    await assertLongNameTooltip(page);
  });

  test('exceptions table clips and reveals the full long name', async ({
    page,
    viewport,
  }) => {
    await openDataTable(page, '/exceptions');
    await assertTableGeometry(page, viewport?.width ?? 0);
    await assertResponsiveGrid(page, viewport?.width ?? 0, 1024);
    await assertLongNameTooltip(page);
  });

  test('reminder executions keep their table header and cell tooltip', async ({
    page,
    viewport,
  }) => {
    const viewportWidth = viewport?.width ?? 0;
    await openDataTable(page, '/reminders');
    await assertTableGeometry(page, viewportWidth);
    // Below lg each execution is a card (header hidden, row is a grid):
    // at 768 the open sidebar leaves too little width for four columns.
    await assertResponsiveGrid(page, viewportWidth, 1024);
    await assertLongNameTooltip(page);
  });

  test('print media hides app chrome and releases the fixed shell', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openDataTable(page, '/receivables');
    await expect(page.locator('aside').first()).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('aside').first()).toBeHidden();
    await expect(
      page.locator('[data-testid="mobile-app-header"]'),
    ).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await assertNoHorizontalScroll(page);
  });

  test('customer and invoice name links keep a 24px target', async ({
    page,
  }) => {
    await openDataTable(page, '/customers');
    await assertMinTapTarget(page, 'a[href^="/customers/"]', 24);
    await openDataTable(page, '/receivables');
    await assertMinTapTarget(page, 'a[href^="/receivables/"]', 24);
  });

  test('create-receivable customer options truncate long names to one line', async ({
    page,
  }) => {
    await openDataTable(page, '/receivables');
    await page.getByRole('button', { name: 'Tạo khoản phải thu' }).click();
    await page.getByLabel('Tìm khách hàng').fill('a');
    await page.getByRole('combobox', { name: 'Khách hàng' }).click();
    const firstOption = page.getByRole('option').first();
    await expect(firstOption).toBeVisible();
    await expect
      .poll(async () => {
        const box = await firstOption.boundingBox();
        return box ? box.height : 999;
      })
      .toBeLessThanOrEqual(48);
    await assertNoHorizontalScroll(page);
  });

  test('customer detail bank-account actions stay inside the viewport', async ({
    page,
    viewport,
  }) => {
    await installDataTableApiFixture(page);
    await openRoute(page, '/customers/viewport-customer-1', 'h1');
    const deactivate = page.getByRole('button', { name: /Vô hiệu hóa/u });
    await expect(deactivate).toBeVisible();
    await expect
      .poll(async () => {
        const box = await deactivate.boundingBox();
        return box ? box.x + box.width : Number.MAX_SAFE_INTEGER;
      })
      .toBeLessThanOrEqual(viewport?.width ?? 0);
    await assertMinTapTarget(page, 'a:text-is("HD-2026-0051")', 24);
    await assertMinTapTarget(page, 'a:text-is("Hoạt động khác")', 24);
    await assertNoHorizontalScroll(page);
  });

  test('customer detail cards share the column width below the desktop split', async ({
    page,
    viewport,
  }) => {
    test.skip((viewport?.width ?? 0) >= 1280, 'three columns from xl');
    await installDataTableApiFixture(page);
    await openRoute(page, '/customers/viewport-customer-1', 'h1');
    await expect(
      page.getByRole('button', { name: /Vô hiệu hóa/u }),
    ).toBeVisible();
    const cardWidth = async (title: string) => {
      const box = await page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByText(title, { exact: true }) })
        .boundingBox();
      return box?.width ?? 0;
    };
    const main = await cardWidth('Khoản phải thu');
    for (const title of ['Số dư tín dụng', 'Tài khoản ngân hàng của khách']) {
      expect(await cardWidth(title), title).toBeCloseTo(main, 0);
    }
  });

  test('customer columns never run into each other', async ({
    page,
    viewport,
  }) => {
    test.skip((viewport?.width ?? 0) !== 1024, 'one project is enough');
    for (const width of [768, 900, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await openDataTable(page, '/customers');
      const spilling = await page
        .locator(`${TABLE} thead th`)
        .evaluateAll((cells) =>
          cells
            .filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
            .map((cell) => cell.textContent),
        );
      expect(spilling, `at ${width}px`).toEqual([]);
      await assertCellContentWithinCell(page, TABLE);
    }
  });

  test('a customer card gives the name the whole card width', async ({
    page,
    viewport,
  }) => {
    test.skip((viewport?.width ?? 0) !== 900, 'tablet cards are the wide ones');
    await openDataTable(page, '/customers');
    const row = await page.locator(TABLE_ROWS).first().boundingBox();
    const name = await page
      .locator(`${TABLE_ROWS} span.truncate`)
      .first()
      .boundingBox();
    expect((name?.width ?? 0) / (row?.width ?? 1)).toBeGreaterThan(0.7);
  });
});
