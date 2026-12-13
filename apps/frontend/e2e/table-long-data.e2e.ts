import { expect, type Locator, type Page, test } from '@playwright/test';
import { type StubApiOptions, stubApi } from './fixtures/stub-api';
import {
  assertNoHorizontalOverflowIn,
  assertNoHorizontalScroll,
  openRoute,
} from './layout-invariants';

/**
 * Tables with the long values Vietnamese businesses really have: a registered
 * company name, a departmental mailbox, an e-invoice number, billions of đồng.
 */
const COMPANY =
  'Công ty Trách nhiệm Hữu hạn Một thành viên Thương mại Dịch vụ Xuất nhập khẩu Nông sản Đồng bằng sông Cửu Long';
const PERSON = 'Nguyễn Thị Phương Thảo Hoàng Gia Bảo Ngọc Trân';
const EMAIL =
  'phong.ke.toan.cong.no.mien.nam@nongsanthucphamsachdongbang.com.vn';
const SUBJECT =
  'Nhắc thanh toán hóa đơn theo hợp đồng số 15/2026/HĐMB ngày 01/03/2026 gồm cả phí vận chuyển và bốc xếp';
const INVOICE = 'HDGTGT-1C26TAA-00000000000123456789';
const AMOUNT = 12_500_000_000;
const AMOUNT_TEXT = '12.500.000.000 ₫';
const DATE = '2026-10-06T09:00:00.000Z';

const list = <T>(make: (index: number) => T, count = 3) =>
  Array.from({ length: count }, (_, index) => make(index + 1));
const page = <T>(items: T[]) => ({
  items,
  total: items.length,
  page: 1,
  limit: 20,
});

const member = (id: number) => ({
  id: `membership-${id}`,
  // The third row is the signed-in owner: its role is text, not a picker.
  userId: id === 3 ? 'user-1' : `member-${id}`,
  name: PERSON,
  email: EMAIL,
  role: id === 3 ? 'OWNER' : 'SALES_REP',
  joinedAt: DATE,
  status: id === 1 ? 'BLOCKED' : 'ACTIVE',
  blockedAt: id === 1 ? DATE : null,
});
const invite = (id: number) => ({
  id: `invite-${id}`,
  email: EMAIL,
  role: 'SALES_REP',
  invitedAt: DATE,
  expiresAt: DATE,
});
const receivable = (id: number) => ({
  id: `receivable-${id}`,
  customerId: `customer-${id}`,
  customerName: COMPANY,
  invoiceId: null,
  invoiceNumber: INVOICE,
  originalAmount: AMOUNT,
  paidAmount: AMOUNT,
  remainingAmount: AMOUNT,
  dueDate: '2026-10-20',
  status: 'PARTIALLY_PAID',
  isDisputed: true,
  disputeId: 'dispute-1',
  isOverdue: true,
  salesRepresentativeId: null,
  createdAt: DATE,
  closedAt: null,
  allocations: [],
});

const AGING_BUCKETS = [
  'NOT_DUE',
  'OVERDUE_1_7',
  'OVERDUE_8_30',
  'OVERDUE_31_60',
  'OVERDUE_60_PLUS',
].map((bucket) => ({ bucket, count: 1234, totalRemaining: String(AMOUNT) }));

const appRoutes: NonNullable<StubApiOptions['routes']> = {
  'v1/alerts': { body: { items: [], total: 0, unreadCount: 0 } },
  'v1/alerts/stream': async (route) => route.abort(),
  'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
  'v1/organizations/org-1/members': { body: page(list(member)) },
  'v1/organizations/org-1/invites': { body: page(list(invite)) },
  'v1/organizations/org-1/ownership-transfers/pending-for-me': { body: null },
  'v1/organizations/org-1/ownership-transfers/current': { body: null },
  'v1/email-templates': {
    body: list((id) => ({
      id: `template-${id}`,
      name: COMPANY,
      subject: SUBJECT,
      bodyHtml: '<p>x</p>',
      reminderStage: null,
      isDefault: false,
      createdAt: DATE,
      updatedAt: DATE,
      attachments: [],
    })),
  },
  'v1/receivables': { body: page(list(receivable)) },
  'v1/receivables/receivable-1': { body: receivable(1) },
  'v1/receivables/receivable-1/timeline': { body: page([]) },
  'v1/receivables/receivable-1/tasks': { body: [] },
  'v1/receivable-balance-history': {
    body: page(
      list((id) => ({
        id: `history-${id}`,
        sequence: id,
        receivableId: `receivable-${id}`,
        invoiceNumber: INVOICE,
        customerId: `customer-${id}`,
        customerName: COMPANY,
        status: 'PARTIALLY_PAID',
        remainingAmount: String(AMOUNT),
        effectiveAt: DATE,
        changeSource: 'ROLLOUT_BASELINE',
        reasonCode: null,
        actorType: 'USER',
        actorUserId: 'member-2',
        actorDisplayName: PERSON,
        transitionReferenceId: null,
        note: null,
      })),
    ),
  },
  'v1/receivable-balance-history/summary': {
    body: {
      totalTransitions: 3,
      affectedReceivables: 3,
      latestRemainingAmount: String(AMOUNT),
      dailySeries: [{ date: '2026-10-06', transitions: 3 }],
      sourceDistribution: [{ changeSource: 'ROLLOUT_BASELINE', count: 3 }],
    },
  },
  'v1/bank-connections': {
    body: page(
      list((id) => ({
        id: `connection-${id}`,
        cassoFlowAuthorizationId: 'authorization-1',
        accountNumber: '9704220012345678901',
        bankName: 'Ngân hàng Thương mại Cổ phần Đầu tư và Phát triển Việt Nam',
        accountHolderName: COMPANY,
        status: 'ACTIVE',
        connectedAt: DATE,
        lastSyncAt: DATE,
        createdAt: DATE,
      })),
    ),
  },
  'v1/reports/dashboard-summary': {
    body: {
      totalOutstanding: String(AMOUNT),
      totalOverdue: String(AMOUNT),
      overdueRate: 1,
      cashForecast: {
        forecast7d: String(AMOUNT),
        forecast14d: String(AMOUNT),
        forecast30d: String(AMOUNT),
      },
      topOverdueCustomers: list((id) => ({
        customerId: `customer-${id}`,
        customerName: COMPANY,
        totalOverdue: String(AMOUNT),
      })),
      autoMatchRate: null,
      manualHandlingRate: null,
      reminderEffectiveness: null,
    },
  },
  'v1/reports/trend': { body: { months: 6, items: [] } },
  'v1/reports/aging': { body: { buckets: AGING_BUCKETS } },
  'v1/reports/aging/customers': { body: page([]) },
  'v1/activity': { body: page([]) },
};

const adminRoutes: NonNullable<StubApiOptions['routes']> = {
  'v1/admin/organizations': {
    body: page(
      list((id) => ({
        id: `org-${id}`,
        name: COMPANY,
        status: id === 1 ? 'PENDING_REVIEW' : 'LOCKED',
        taxCode: '0312345678-001',
        taxCodeMatched: false,
        taxCodeLookupName: COMPANY,
        createdAt: DATE,
      })),
    ),
  },
  'v1/admin/organizations/org-1': {
    body: { id: 'org-1', name: COMPANY, status: 'ACTIVE', createdAt: DATE },
  },
  'v1/admin/organizations/org-1/members': {
    body: { members: page(list(member)), pendingInvites: page(list(invite)) },
  },
  'v1/admin/ai-usage': {
    body: {
      items: list((id) => ({
        organizationId: `org-${id}`,
        organizationName: COMPANY,
        model: 'anthropic/claude-sonnet-4-5-20250929',
        requestCount: 987_654,
        totalTokens: 987_654_321,
        errorCount: 1234,
      })),
    },
  },
};

async function openApp(
  target: Page,
  path: string,
  ready: string,
  routes: typeof appRoutes = {},
  role = 'OWNER',
) {
  await target.addInitScript(() => {
    localStorage.setItem('casso:has-session', '1');
  });
  await stubApi(target, {
    user: {
      id: 'user-1',
      email: 'owner@example.test',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      role,
      organizationId: 'org-1',
      organizationName: 'Công ty ABC',
      subscriptionPlan: 'BUSINESS',
      bankingLinked: true,
    },
    routes: { ...appRoutes, ...routes },
  });
  await openRoute(target, path, ready);
}

async function openAdmin(
  target: Page,
  path: string,
  ready: string,
  routes: typeof adminRoutes = {},
) {
  const token = `e30.${btoa(JSON.stringify({ isOperator: true, exp: 4_102_444_800 }))}.`;
  await target.addInitScript(() => {
    localStorage.setItem('casso:has-session', '1');
  });
  await stubApi(target, {
    accessToken: token,
    routes: { ...adminRoutes, ...routes },
  });
  await openRoute(target, path, ready);
}

/** The `desktop` project also walks the laptop widths no project covers. */
async function atEachWidth(
  target: Page,
  projectName: string,
  widths: number[],
  check: (width: number) => Promise<void>,
) {
  const current = target.viewportSize()?.width ?? 0;
  for (const width of projectName === 'desktop' ? widths : [current]) {
    await target.setViewportSize({ width, height: 900 });
    await check(width);
  }
}

async function expectNoSidewaysScroll(tables: Locator, width: number) {
  await expect(tables.first()).toBeVisible();
  await expect
    .poll(
      () =>
        tables.evaluateAll((boxes) =>
          Math.max(...boxes.map((box) => box.scrollWidth - box.clientWidth)),
        ),
      { message: `a table scrolls sideways at ${width}px` },
    )
    .toBeLessThanOrEqual(1);
}

/** Every visible copy of `text` must render on a single line. */
async function expectOneLine(matches: Locator, width: number) {
  await expect(matches.first()).toBeVisible();
  await expect
    .poll(
      () =>
        matches.evaluateAll((elements) =>
          Math.max(
            ...elements.map((element) => {
              const range = document.createRange();
              range.selectNodeContents(element);
              return new Set(
                [...range.getClientRects()].map((rect) => Math.round(rect.top)),
              ).size;
            }),
          ),
        ),
      { message: `text wraps at ${width}px` },
    )
    .toBe(1);
}

test.use({ locale: 'vi-VN' });

const TABLES = 'main [data-slot="table-container"]';

for (const [name, path] of [
  ['email templates', '/settings?tab=templates'],
  ['members and invites', '/settings?tab=users'],
  ['receivables', '/receivables'],
  ['balance history', '/receivable-balance-history'],
  ['bank connections', '/bank-connections'],
] as const) {
  test(`${name} keep every column in view`, async ({ page: target }, info) => {
    await openApp(target, path, `${TABLES} tbody tr`);
    await atEachWidth(
      target,
      info.project.name,
      [768, 1024, 1280, 1536],
      (width) => expectNoSidewaysScroll(target.locator(TABLES), width),
    );
  });
}

for (const [name, path, from] of [
  ['email templates', '/settings?tab=templates', 1280],
  ['members and invites', '/settings?tab=users', 1024],
] as const) {
  test(`${name} keep row actions side by side`, async ({
    page: target,
  }, info) => {
    await openApp(target, path, `${TABLES} tbody tr`);
    await atEachWidth(
      target,
      info.project.name,
      [from, 1536],
      async (width) => {
        await expect
          .poll(
            () =>
              target
                .locator(`${TABLES} tbody tr`)
                .evaluateAll((rows) =>
                  Math.max(
                    ...rows.map(
                      (row) =>
                        new Set(
                          [...row.querySelectorAll('td:last-child button')].map(
                            (button) =>
                              Math.round(button.getBoundingClientRect().top),
                          ),
                        ).size,
                    ),
                  ),
                ),
            { message: `row actions stack at ${width}px` },
          )
          .toBe(1);
      },
    );
  });
}

test('a role shown as text stays on one line', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the table layout only');
  // A new organization: nobody else's role picker props the column open.
  await openApp(target, '/settings?tab=users', `${TABLES} tbody tr`, {
    'v1/organizations/org-1/members': { body: page([member(3)]) },
  });
  await atEachWidth(target, info.project.name, [1024, 1280, 1536], (width) =>
    expectOneLine(
      target.locator(TABLES).locator('td', { hasText: 'Chủ sở hữu' }),
      width,
    ),
  );
});

test('balance history cards give long names a readable width', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one project is enough');
  await openApp(target, '/receivable-balance-history', `${TABLES} tbody tr`);
  await target.setViewportSize({ width: 768, height: 900 });

  await expect
    .poll(
      async () =>
        (await target.getByText(COMPANY).first().boundingBox())?.width ?? 0,
    )
    .toBeGreaterThan(300);
});

test('the aging distribution table fits its card', async ({
  page: target,
}, info) => {
  await openApp(target, '/reports', `${TABLES} tbody tr`);
  await atEachWidth(target, info.project.name, [768, 1024, 1280], (width) =>
    expectNoSidewaysScroll(target.locator(TABLES).first(), width),
  );
});

for (const [name, path] of [
  ['organizations', '/admin/organizations'],
  ['organization members', '/admin/organizations/org-1/members'],
  ['AI usage', '/admin/ai-usage'],
] as const) {
  test(`operator ${name} keep every column in view`, async ({
    page: target,
  }, info) => {
    await openAdmin(target, path, `${TABLES} tbody tr`);
    await atEachWidth(
      target,
      info.project.name,
      [768, 1024, 1280, 1536],
      (width) => expectNoSidewaysScroll(target.locator(TABLES), width),
    );
  });
}

test('the block switch keeps its knob inside the track', async ({
  page: target,
}) => {
  await openAdmin(
    target,
    '/admin/organizations/org-1/members',
    '[role="switch"]',
  );

  // The knob sits right of centre when on, left of centre when off.
  await expect
    .poll(() =>
      target.getByRole('switch').evaluateAll((switches) =>
        switches.flatMap((element) => {
          const track = element.getBoundingClientRect();
          const knob = element.firstElementChild?.getBoundingClientRect();
          if (!knob) return ['missing knob'];
          const centre = knob.left + knob.width / 2;
          const half = track.left + track.width / 2;
          const on = element.getAttribute('aria-checked') === 'true';
          const inside =
            knob.left >= track.left && knob.right <= track.right + 0.5;
          return inside && (on ? centre > half : centre < half)
            ? []
            : [
                `${on ? 'on' : 'off'} knob at ${Math.round(knob.left - track.left)}px`,
              ];
        }),
      ),
    )
    .toEqual([]);
});

for (const path of ['/dashboard', '/reports'] as const) {
  test(`${path} overdue customers keep the amount readable`, async ({
    page: target,
  }, info) => {
    await openApp(target, path, 'main h1');
    const card = target
      .locator('[data-slot="card"]')
      .filter({ hasText: 'Khách hàng quá hạn nhiều nhất' })
      .last();

    await atEachWidth(
      target,
      info.project.name,
      [768, 1024, 1280, 1536],
      async (width) => {
        const amounts = card.getByText(AMOUNT_TEXT, { exact: true });
        await expectOneLine(amounts, width);
        await expect
          .poll(
            () =>
              card.evaluate((element) => {
                const limit = element.getBoundingClientRect().right;
                return [...element.querySelectorAll('span')].filter(
                  (span) => span.getBoundingClientRect().right > limit + 1,
                ).length;
              }),
            { message: `content leaves the card at ${width}px` },
          )
          .toBe(0);
      },
    );
  });
}

test('headline amounts are not split mid-number', async ({
  page: target,
}, info) => {
  await openApp(target, '/reports', 'main h1');
  await atEachWidth(target, info.project.name, [1024, 1280], (width) =>
    expectOneLine(
      target
        .locator('main [data-slot="card-content"] > p')
        .getByText(AMOUNT_TEXT, { exact: true })
        .or(
          target
            .locator('main [data-slot="card-content"] > p')
            .filter({ hasText: AMOUNT_TEXT }),
        ),
      width,
    ),
  );
});

test('receivable detail gives a long title and its balance room', async ({
  page: target,
}, info) => {
  await openApp(target, '/receivables/receivable-1', 'main h1');
  await atEachWidth(target, info.project.name, [1024, 1280], async (width) => {
    if (width >= 1024) {
      await expectOneLine(
        target.getByRole('heading', { name: INVOICE }),
        width,
      );
    }
    await expectOneLine(
      target.locator('main dd').filter({ hasText: AMOUNT_TEXT }),
      width,
    );
  });
});

test('the busiest-organizations bars keep room on a narrow card', async ({
  page: target,
}, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'a narrow card only');
  await openAdmin(target, '/admin/dashboard', '.recharts-bar-rectangle', {
    'v1/admin/organizations/summary': {
      body: {
        total: 3,
        statusCounts: { ACTIVE: 1, LOCKED: 1, PENDING_REVIEW: 1 },
      },
    },
    'v1/admin/ai-usage/trend': { body: { items: [] } },
  });
  const chart = target.getByRole('img', { name: /Biểu đồ tổ chức/ });

  await expect
    .poll(async () => {
      const whole = await chart.boundingBox();
      const bar = await chart
        .locator('.recharts-bar-rectangle')
        .first()
        .boundingBox();
      return (bar?.width ?? 0) / (whole?.width ?? 1);
    })
    .toBeGreaterThan(0.4);
});

test('two bank authorizations keep their labelled buttons on screen', async ({
  page: target,
}, info) => {
  const connection = (id: number, bankName: string) => ({
    id: `connection-${id}`,
    cassoFlowAuthorizationId: `authorization-${id}`,
    accountNumber: '9704220012345678901',
    bankName,
    accountHolderName: COMPANY,
    status: 'ACTIVE',
    connectedAt: DATE,
    lastSyncAt: DATE,
    createdAt: DATE,
  });
  await openApp(target, '/bank-connections', `${TABLES} tbody tr`, {
    'v1/bank-connections': {
      body: page([
        connection(
          1,
          'Ngân hàng Thương mại Cổ phần Đầu tư và Phát triển Việt Nam',
        ),
        connection(2, 'Vietcombank'),
      ]),
    },
  });

  await atEachWidth(target, info.project.name, [768, 1024, 1280], async () => {
    await expect(target.getByRole('group')).toHaveCount(2);
    // Six buttons in the card header squeezed the title into two lines.
    await expectOneLine(
      target.getByText('Trạng thái kết nối', { exact: true }),
      target.viewportSize()?.width ?? 0,
    );
    await assertNoHorizontalScroll(target);
    await assertNoHorizontalOverflowIn(target, 'main');
  });
});

test('the summary cards fill their rows without the reconciliation card', async ({
  page: target,
}, info) => {
  await openApp(target, '/dashboard', 'main h1', {}, 'VIEWER');
  const card = target.getByText('Tổng công nợ còn lại', { exact: true });
  await expect(card).toBeVisible();
  const grid = card.locator('xpath=ancestor::*[@data-slot="card"][1]/..');

  await atEachWidth(
    target,
    info.project.name,
    [768, 1024, 1280],
    async (width) => {
      // Widest hole left at the right end of any row of cards.
      await expect
        .poll(
          () =>
            grid.evaluate((element) => {
              const rows = new Map<number, number>();
              for (const child of element.children) {
                const box = child.getBoundingClientRect();
                const top = Math.round(box.top);
                rows.set(top, Math.max(rows.get(top) ?? 0, box.right));
              }
              const { right } = element.getBoundingClientRect();
              // Phones stack one card per row, which leaves no hole either.
              return Math.max(...[...rows.values()].map((end) => right - end));
            }),
          { message: `a card row has a hole at ${width}px` },
        )
        .toBeLessThanOrEqual(2);
      await assertNoHorizontalScroll(target);
    },
  );
});
