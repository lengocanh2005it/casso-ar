import { ReceivableStatus } from '@casso-ar/shared-types';
import { expect, type Page, test } from '@playwright/test';
import {
  DEFAULT_USER,
  LONG_EMAIL,
  LONG_ORGANIZATION_NAME_UNBREAKABLE,
  stubApi,
} from './fixtures/stub-api';
import {
  assertCellContentWithinCell,
  assertNoHorizontalOverflowIn,
  assertNoHorizontalScroll,
  assertTextInsideContainer,
  openRoute,
} from './layout-invariants';

const CUSTOMER_NAME = LONG_ORGANIZATION_NAME_UNBREAKABLE;
const INVOICE_NUMBER = `HD-2026-${'0123456789'.repeat(5)}`;
const CREATED_AT = '2026-10-06T09:00:00.000Z';
const RECEIVABLE_ID = 'receivable-1';
const CUSTOMER_ID = 'customer-1';
const AMOUNTS = [12_500_000_000, 5_000_000_000, 7_500_000_000] as const;
const EMPTY_PAGE = { items: [], total: 0, page: 1, limit: 20 };
const RECEIVABLE = {
  id: RECEIVABLE_ID,
  customerId: CUSTOMER_ID,
  customerName: CUSTOMER_NAME,
  invoiceNumber: INVOICE_NUMBER,
  originalAmount: AMOUNTS[0],
  paidAmount: AMOUNTS[1],
  remainingAmount: AMOUNTS[2],
  status: ReceivableStatus.PARTIALLY_PAID,
  dueDate: '2026-10-20',
  createdAt: CREATED_AT,
  allocations: [
    {
      id: 'allocation-1',
      paymentId: 'payment-1',
      payerName: CUSTOMER_NAME,
      allocatedAmount: AMOUNTS[1],
      allocatedAt: CREATED_AT,
      allocatedByUserId: null,
    },
  ],
};

async function installDetailFixture(page: Page) {
  await stubApi(page, {
    user: { ...DEFAULT_USER, bankingLinked: true },
    routes: {
      'v1/alerts': { body: { ...EMPTY_PAGE, unreadCount: 0 } },
      'v1/alerts/stream': async (route) => route.abort(),
      'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
      'v1/organizations/org-1/members': { body: EMPTY_PAGE },
      [`v1/receivables/${RECEIVABLE_ID}`]: { body: RECEIVABLE },
      'v1/receivables': {
        body: { ...EMPTY_PAGE, items: [RECEIVABLE], total: 1 },
      },
      [`v1/customers/${CUSTOMER_ID}`]: {
        body: {
          id: CUSTOMER_ID,
          name: CUSTOMER_NAME,
          email: LONG_EMAIL,
          phone: '0901234567',
          taxCode: '0100123456',
          defaultPaymentTermDays: 30,
          creditLimit: 9_000_000_000_000_000,
          priority: 1,
          createdAt: CREATED_AT,
        },
      },
      [`v1/customers/${CUSTOMER_ID}/timeline`]: { body: EMPTY_PAGE },
      [`v1/customers/${CUSTOMER_ID}/bank-accounts`]: { body: EMPTY_PAGE },
      [`v1/customers/${CUSTOMER_ID}/credits`]: {
        body: {
          customerId: CUSTOMER_ID,
          totalAvailableAmount: AMOUNTS[1],
          items: [
            {
              paymentId: 'payment-credit-1',
              payerName: CUSTOMER_NAME,
              unallocatedAmount: AMOUNTS[1],
              totalAmount: AMOUNTS[1],
              allocatedAmount: 0,
              receivedAt: CREATED_AT,
            },
          ],
        },
      },
    },
  });
}

test.use({ locale: 'vi-VN' });

test.beforeEach(async ({ page, viewport }, info) => {
  // Desktop page zoom uses fewer CSS pixels at the same window size. Run
  // desktop at that effective size to exercise the actual CSS breakpoints.
  if (info.project.name === 'desktop' && viewport) {
    await page.setViewportSize({
      width: Math.floor(viewport.width / 1.2),
      height: Math.floor(viewport.height / 1.2),
    });
  }
  await page.addInitScript(() => {
    if (window.top !== window) return;
    localStorage.setItem('casso:has-session', '1');
  });
});

test('keeps the full invoice, customer and exact amounts readable on the receivable detail', async ({
  page,
}) => {
  await installDetailFixture(page);
  await openRoute(page, `/receivables/${RECEIVABLE_ID}`, 'main h1');

  await assertTextInsideContainer(
    page.getByRole('heading', { name: INVOICE_NUMBER }),
    'main',
  );
  await assertTextInsideContainer(
    page.getByRole('link', { name: CUSTOMER_NAME }),
    'main',
  );
  for (const amount of [
    '12.500.000.000 ₫',
    '5.000.000.000 ₫',
    '7.500.000.000 ₫',
  ]) {
    await assertTextInsideContainer(
      page.locator('main dd').and(page.getByText(amount, { exact: true })),
      'dl > div',
    );
  }
  await assertTextInsideContainer(
    page.getByRole('cell').getByText(CUSTOMER_NAME, { exact: true }),
    '[data-slot="table-container"]',
  );
  await assertNoHorizontalOverflowIn(page, '[data-slot="table-container"]');
  await assertNoHorizontalScroll(page);
});

for (const theme of ['light', 'dark'] as const) {
  test(`payment amounts and dates stay readable beside long payer names in ${theme} mode`, async ({
    page,
  }, info) => {
    if (info.project.name === 'desktop') {
      // A 1440px browser at native 120% zoom still uses the table layout.
      await page.setViewportSize({ width: 1185, height: 820 });
    }
    await page.addInitScript((value) => {
      localStorage.setItem('casso-ar:theme', value);
    }, theme);
    await installDetailFixture(page);
    await openRoute(page, `/receivables/${RECEIVABLE_ID}`, 'main h1');

    const row = page.locator('main tbody tr').first();
    const isTableRow = await row.evaluate(
      (element) => getComputedStyle(element).display === 'table-row',
    );
    if (isTableRow) {
      await expect
        .poll(() =>
          row.evaluate((element) => {
            return [1, 2].map((index) => {
              const cell = element.children[index];
              const text = Array.from(cell.childNodes).find(
                (node) =>
                  node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
              );
              if (!text) return 0;
              const range = document.createRange();
              range.selectNodeContents(text);
              return range.getClientRects().length;
            });
          }),
        )
        .toEqual([1, 1]);
    }
    await assertCellContentWithinCell(page, 'main table');
    await assertNoHorizontalOverflowIn(page, '[data-slot="table-container"]');
    await assertNoHorizontalScroll(page);
  });
}

test('customer profile keeps a long invoice and exact credit limit inside their cards', async ({
  page,
}) => {
  await installDetailFixture(page);
  await openRoute(page, `/customers/${CUSTOMER_ID}`, 'main h1');
  await assertTextInsideContainer(
    page.getByRole('heading', { name: CUSTOMER_NAME }),
    'main',
  );
  await assertTextInsideContainer(
    page.getByRole('link', { name: INVOICE_NUMBER }),
    'li',
  );
  await assertTextInsideContainer(
    page.getByText('9.000.000.000.000.000 ₫', { exact: true }),
    'p',
  );
  // The contact/credit meta cards lay fields out in two columns whenever
  // the card itself is wide enough — a one-column stack wastes half the
  // card (this regressed silently when the container query stopped matching).
  const metaGrid = await page
    .locator('[data-slot="card-content"]')
    .filter({ hasText: 'Email' })
    .first()
    .evaluate((el) => ({
      cols: getComputedStyle(el).gridTemplateColumns.split(' ').length,
      w: el.getBoundingClientRect().width,
    }));
  if (metaGrid.w > 460) {
    expect(metaGrid.cols).toBe(2);
  }
  const creditCard = page
    .locator('[data-slot="card"]')
    .filter({ hasText: 'Số dư tín dụng' })
    .first();
  await expect(
    creditCard.getByText(CUSTOMER_NAME, { exact: true }),
  ).toBeVisible();
  await assertNoHorizontalOverflowIn(page, 'main');
});

test('allocation picker contains long invoice labels and keeps its actions reachable', async ({
  page,
}) => {
  await installDetailFixture(page);
  await openRoute(page, `/customers/${CUSTOMER_ID}`, 'main h1');
  await page.getByRole('button', { name: 'Phân bổ payment-credit-1' }).click();
  const dialog = page.getByRole('dialog', { name: 'Phân bổ khoản thanh toán' });
  await expect(dialog).toBeVisible();
  await assertNoHorizontalOverflowIn(page, '[data-slot="dialog-content"]');
  const picker = dialog.getByRole('combobox', { name: 'Khoản phải thu' });
  await picker.click();
  const option = page.getByRole('option').filter({ hasText: INVOICE_NUMBER });
  await expect(option).toBeVisible();
  await assertTextInsideContainer(option, '[data-slot="select-content"]');
  await option.click();
  await assertNoHorizontalOverflowIn(page, '[data-slot="dialog-content"]');
  await expect(
    dialog.getByRole('button', { name: 'Phân bổ', exact: true }),
  ).toBeVisible();
});

test('the full long email stays readable in its tooltip', async ({ page }) => {
  await installDetailFixture(page);
  await openRoute(page, `/customers/${CUSTOMER_ID}`, 'main h1');
  await page.getByText(LONG_EMAIL, { exact: true }).hover();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await assertNoHorizontalOverflowIn(page, '[data-slot="tooltip-content"]');
  // Radix's role=tooltip node is a clipped screen-reader mirror of the content.
  await expect(page.locator('[data-slot="tooltip-content"]')).toContainText(
    LONG_EMAIL,
  );
  await assertNoHorizontalScroll(page);
});

test('a long invoice and amount stay inside receivable list cells', async ({
  page,
}) => {
  await installDetailFixture(page);
  await openRoute(page, '/receivables', '[data-slot="table"] tbody tr');
  await assertCellContentWithinCell(page, '[data-slot="table"]');
  await assertNoHorizontalOverflowIn(page, 'main');
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await assertNoHorizontalOverflowIn(page, '[data-slot="table-container"]');
  }
});
