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
  'v1/admin/organizations/summary': {
    body: {
      total: 10,
      statusCounts: { ACTIVE: 6, LOCKED: 2, PENDING_REVIEW: 1, REJECTED: 1 },
    },
  },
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
  'v1/admin/ai-usage/trend': {
    body: {
      items: list((id) => ({
        date: `2026-12-${String(id).padStart(2, '0')}`,
        requestCount: 987_654,
        totalTokens: 987_654_321,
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
  // Desktop-only tables are hidden at narrow widths but still in the DOM;
  // measuring them would assert on a box nobody can see.
  const visibleTables = tables.filter({ visible: true });
  await expect(visibleTables.first()).toBeVisible();
  await expect
    .poll(
      () =>
        visibleTables.evaluateAll((boxes) =>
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

for (const [name, path, ready] of [
  ['organizations', '/admin/organizations', `${TABLES} tbody tr`],
  [
    'organization members',
    '/admin/organizations/org-1/members',
    `${TABLES} tbody tr`,
  ],
  // The per-model summary is desktop-only, so the generic table selector can
  // resolve to its hidden rows first; anchor on the breakdown table instead.
  [
    'AI usage',
    '/admin/ai-usage',
    '[data-testid="admin-ai-usage-table"] tbody tr',
  ],
] as const) {
  test(`operator ${name} keep every column in view`, async ({
    page: target,
  }, info) => {
    await openAdmin(target, path, ready);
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
      // Columns are vertical, so the readable dimension is height: the tallest
      // bar should fill most of the plot, not a sliver of it.
      const bars = await chart.locator('.recharts-bar-rectangle').all();
      let tallest = 0;
      for (const bar of bars) {
        tallest = Math.max(tallest, (await bar.boundingBox())?.height ?? 0);
      }
      return tallest / (whole?.height ?? 1);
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

/**
 * Smallest gap between any text inside `boxes` and the left or right inner edge
 * of its box. Negative means the text spills out.
 */
async function textInset(boxes: Locator): Promise<number> {
  return boxes.evaluateAll((elements) => {
    let smallest = Number.POSITIVE_INFINITY;
    const range = document.createRange();
    for (const element of elements) {
      const style = getComputedStyle(element);
      const outer = element.getBoundingClientRect();
      if (outer.width === 0) continue;
      const left = outer.left + Number.parseFloat(style.borderLeftWidth);
      const right = outer.right - Number.parseFloat(style.borderRightWidth);
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const parent = node.parentElement;
        if (!node.textContent?.trim() || !parent) continue;
        if (parent.closest('.sr-only') || !parent.checkVisibility()) continue;
        const clipped = getComputedStyle(parent).overflowX !== 'visible';
        const limit = clipped
          ? parent.getBoundingClientRect().right
          : Number.POSITIVE_INFINITY;
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          if (rect.width < 2) continue;
          smallest = Math.min(
            smallest,
            rect.left - left,
            right - Math.min(rect.right, limit),
          );
        }
      }
    }
    return Math.round(smallest);
  });
}

async function expectInset(boxes: Locator, atLeast: number, where: string) {
  await expect(boxes.first()).toBeVisible();
  await expect
    .poll(() => textInset(boxes), { message: `text crowds ${where}` })
    .toBeGreaterThanOrEqual(atLeast);
}

const settingsExtras: typeof appRoutes = {
  'v1/plans': { body: [] },
  'v1/payos/payment-history': {
    body: page(
      list((id) => ({
        paymentKind: 'PERIOD_CHARGE',
        orderCode: `17280000000${id}123456`,
        planId: 'ENTERPRISE',
        receivedAmount: AMOUNT,
        initialOutcome: 'ACCEPTED',
        provenance: 'PAYOS_WEBHOOK',
        confirmedAt: DATE,
      })),
    ),
  },
  'v1/webhooks/inbox': {
    body: page(
      list((id) => ({
        id: `webhook-${id}`,
        bankConnectionId: `connection-${id}`,
        providerTransactionId: INVOICE,
        rawPayload: { id },
        receivedAt: DATE,
        status: 'FAILED',
        processedAt: null,
        errorMessage: SUBJECT,
        retryCount: 2,
      })),
    ),
  },
};

/** The box a table sits flush inside: its own parent. */
const TABLE_CARD = 'main div:has(> [data-slot="table-container"])';

test('table text keeps off the edge of the card around it', async ({
  page: target,
}, info) => {
  const cards: Array<[string, () => Promise<void>]> = [
    [
      'balance history',
      () => openApp(target, '/receivable-balance-history', 'tbody tr'),
    ],
    [
      'incoming transactions',
      () =>
        openApp(
          target,
          '/settings?tab=webhook-inbox',
          'tbody tr',
          settingsExtras,
        ),
    ],
    [
      'organizations',
      () => openAdmin(target, '/admin/organizations', 'tbody tr'),
    ],
    ['AI usage', () => openAdmin(target, '/admin/ai-usage', 'tbody tr')],
  ];
  for (const [name, open] of cards) {
    await open();
    await atEachWidth(
      target,
      info.project.name,
      [1024, 1280],
      async (width) => {
        // Below lg the per-model table is hidden (and the charts ship sr-only
        // tables), so only the cards actually on screen are measured.
        await expectInset(
          target.locator(TABLE_CARD).filter({ visible: true }).first(),
          12,
          `the ${name} card at ${width}px`,
        );
        await assertNoHorizontalScroll(target);
      },
    );
  }
});

test('table header and footer bands pad their text', async ({
  page: target,
}) => {
  await openApp(target, '/reports', 'main tfoot', {});
  await expectInset(target.locator('main tfoot'), 8, 'the aging total band');

  // Payment history turns into cards in a narrow box, so its rows are checked.
  await openApp(
    target,
    '/settings?tab=billing',
    'main tbody tr',
    settingsExtras,
  );
  await expectInset(
    target.locator('main tbody tr'),
    8,
    'a payment history row',
  );
});

test('buttons keep their label off their own border on a 320px phone', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'phone', 'one narrow run is enough');
  await target.setViewportSize({ width: 320, height: 720 });

  await openApp(target, '/settings?tab=templates', 'tbody button');
  await expectInset(target.locator('main tbody button'), 8, 'template actions');

  await openApp(target, '/settings?tab=users', 'tbody tr');
  await expectInset(
    target.getByRole('button', { name: 'Chuyển quyền sở hữu' }),
    8,
    'the ownership transfer button',
  );

  const conversationId = '00000000-0000-4000-8000-000000000001';
  await target.addInitScript((id) => {
    crypto.randomUUID = () => id as ReturnType<typeof crypto.randomUUID>;
  }, conversationId);
  await openApp(target, '/copilot', 'main h1', {
    [`v1/copilot/conversations/${conversationId}/messages`]: {
      body: { items: [] },
    },
    [`v1/copilot/conversations/${conversationId}/turn`]: { body: null },
    'v1/copilot/usage': {
      body: {
        turnsUsed: 2,
        turnsLimit: 50,
        periodStart: DATE,
        periodEnd: DATE,
      },
    },
    'v1/copilot/settings': {
      body: { defaultTone: null, defaultLanguage: null },
    },
    'v1/copilot/pinned-prompts': { body: { items: [] } },
    'v1/copilot/conversations': { body: { items: [], total: 0 } },
    'v1/copilot/drafts': { body: { items: [], total: 0 } },
    // The welcome screen fetches one card per source; unstubbed, the test
    // failed only when those requests happened to fire before the assertion.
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
  });
  await expectInset(
    target.getByRole('button', { name: 'Soạn nhắc thanh toán' }),
    8,
    'the Copilot reminder button',
  );
});

test('landing showcase tabs keep their label off the pill edge', async ({
  page: target,
}, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'phones only');
  // A signed-in visitor is redirected away from the landing page.
  await stubApi(target, {
    routes: {
      'v1/auth/refresh': { status: 401, body: {} },
      'v1/plans': { body: [] },
    },
  });
  for (const width of [320, 390]) {
    await target.setViewportSize({ width, height: 800 });
    await openRoute(target, '/', '[role="tab"]');
    await expectInset(
      target.getByRole('tab'),
      8,
      `a showcase tab at ${width}px`,
    );
    await assertNoHorizontalScroll(target);
  }
});

test('customer payment credit rows pad their text', async ({
  page: target,
}) => {
  await openApp(target, '/customers/customer-1', 'main li', {
    'v1/customers/customer-1': {
      body: {
        id: 'customer-1',
        name: COMPANY,
        taxCode: '0312345678-001',
        email: EMAIL,
        phone: '0901234567',
        defaultPaymentTermDays: 30,
        creditLimit: AMOUNT,
        priority: 1,
        createdAt: DATE,
      },
    },
    'v1/customers/customer-1/credits': {
      body: {
        customerId: 'customer-1',
        totalAvailableAmount: AMOUNT,
        items: [
          {
            paymentId: 'payment-1',
            totalAmount: AMOUNT,
            allocatedAmount: 0,
            unallocatedAmount: AMOUNT,
            payerName: COMPANY,
            receivedAt: DATE,
          },
        ],
      },
    },
    'v1/customers/customer-1/timeline': { body: page([]) },
    'v1/customers/customer-1/bank-accounts': { body: { items: [], total: 0 } },
  });
  await expectInset(
    target.locator('main li.rounded-md.border'),
    12,
    'a credit row',
  );
});

test('dialog text keeps off its box on a 320px phone', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'phone', 'one narrow run is enough');
  await target.setViewportSize({ width: 320, height: 720 });

  await openApp(target, '/receivables/receivable-1', 'main h1');
  await target.getByRole('button', { name: 'Đóng tranh chấp' }).click();
  await expectInset(
    target.getByRole('button', { name: 'Xác nhận đóng tranh chấp' }),
    8,
    'the close-dispute confirm button',
  );

  await openApp(target, '/settings?tab=templates', 'tbody tr');
  await target.getByRole('button', { name: 'Tạo mẫu email' }).click();
  await expectInset(
    target.locator('[role="dialog"] div:has(> div > [contenteditable])'),
    8,
    'the email editor placeholder',
  );
});

/** Widest hole left at the right end of any row of `grid`'s children. */
async function widestHole(grid: Locator): Promise<number> {
  return grid.evaluate((element) => {
    const rows = new Map<number, number>();
    for (const child of element.children) {
      const box = child.getBoundingClientRect();
      if (box.height === 0) continue;
      const top = Math.round(box.top);
      rows.set(top, Math.max(rows.get(top) ?? 0, box.right));
    }
    const { right } = element.getBoundingClientRect();
    return Math.round(
      Math.max(...[...rows.values()].map((end) => right - end)),
    );
  });
}

const plans = [
  ['FREE', 0],
  ['STARTER', 1_990_000],
  ['BUSINESS', 3_980_000],
  ['ENTERPRISE', 5_970_000],
].map(([planId, priceVnd]) => ({
  planId,
  priceVnd,
  receivableMonthlyLimit: 100_000,
  bankConnectionLimit: 100,
  copilotChatMonthlyLimit: 10_000,
}));

const connection = (id: number, status: string) => ({
  id: `connection-${id}`,
  cassoFlowAuthorizationId: 'authorization-1',
  accountNumber: '9704220012345678901',
  bankName: 'Vietcombank',
  accountHolderName: COMPANY,
  status,
  connectedAt: DATE,
  lastSyncAt: DATE,
  createdAt: DATE,
});

const auditExtras: typeof appRoutes = {
  'v1/audit-logs': {
    body: page(
      list((id) => ({
        id: `audit-${id}`,
        userId: 'member-2',
        actionType: 'RECEIVABLE_CREATED',
        entityType: 'Receivable',
        entityId: `receivable-${id}`,
        beforeState: null,
        afterState: null,
        ipAddress: null,
        createdAt: DATE,
        display: {
          entityLabel: INVOICE,
          customerNames: {},
          invoiceNumbers: {},
        },
      })),
    ),
  },
};

/** How many distinct visual lines of cells each table row lays out. */
const cellLines = (rows: Locator) =>
  rows.evaluateAll((elements) =>
    elements.map(
      (row) =>
        new Set(
          [...row.children]
            .map((cell) => cell.getBoundingClientRect())
            .filter((box) => box.height > 0)
            .map((box) => Math.round(box.top)),
        ).size,
    ),
  );

for (const path of ['/dashboard', '/reports'] as const) {
  test(`${path} headline cards leave no hole in a row`, async ({
    page: target,
  }, info) => {
    await openApp(target, path, 'main h1', {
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
          topOverdueCustomers: [],
          autoMatchRate: 0.99,
          manualHandlingRate: 0.01,
          reminderEffectiveness: 0.5,
        },
      },
    });
    const grids = target.locator(
      'main div.grid:has(> [data-slot="card"] + [data-slot="card"])',
    );
    await atEachWidth(
      target,
      info.project.name,
      [768, 900, 1024, 1280],
      async (width) => {
        await expect(grids.first()).toBeVisible();
        for (const grid of await grids.all()) {
          await expect
            .poll(() => widestHole(grid), {
              message: `a card row has a hole at ${width}px`,
            })
            .toBeLessThanOrEqual(2);
        }
      },
    );
  });
}

test('SMTP sender details stay inside their card', async ({ page: target }) => {
  await openApp(target, '/settings?tab=smtp', 'main [data-slot="card"]', {
    'v1/smtp-config': {
      body: {
        host: 'smtp-relay.noi-bo.nongsanthucphamsachdongbang.com.vn',
        port: 587,
        username: EMAIL,
        fromAddress: EMAIL,
        status: 'VERIFIED',
      },
    },
  });
  await expectInset(
    target.locator('main [data-slot="card"]'),
    12,
    'the SMTP card',
  );
  await assertNoHorizontalScroll(target);
});

test('landing prices keep off the edge of their plan card', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the four-column widths');
  await stubApi(target, {
    routes: {
      'v1/auth/refresh': { status: 401, body: {} },
      'v1/plans': { body: plans },
    },
  });
  await openRoute(target, '/', '#bang-gia [data-slot="card"]');
  await atEachWidth(target, info.project.name, [1024, 1280, 1440], (width) =>
    expectInset(
      target.locator('#bang-gia [data-slot="card"]'),
      8,
      `a plan card at ${width}px`,
    ),
  );
});

test('bank connection cards line their details up under the bank name', async ({
  page: target,
}, info) => {
  await openApp(target, '/bank-connections', `${TABLES} tbody tr`, {
    'v1/bank-connections': {
      body: page([connection(1, 'ACTIVE'), connection(2, 'ERROR')]),
    },
  });
  const rows = target.locator(`${TABLES} tbody tr`);
  await atEachWidth(target, info.project.name, [768, 900], async (width) => {
    if (width >= 1024) return;
    await expect
      .poll(
        () =>
          rows.evaluateAll((elements) =>
            elements.map((row) => {
              const left = (cell: Element) => {
                const range = document.createRange();
                range.selectNodeContents(cell.lastChild ?? cell);
                return range.getBoundingClientRect().left;
              };
              const [name, account] = row.querySelectorAll('td');
              return name && account
                ? Math.round(left(account) - left(name))
                : -999;
            }),
          ),
        { message: `the account number drifts at ${width}px` },
      )
      .toEqual([0, 0]);
    // A row with nothing to do must not keep an empty "actions" block.
    await expect.poll(() => rows.nth(1).innerText()).not.toContain('Thao tác');
  });
});

for (const [name, path, routes] of [
  ['incoming transaction', '/settings?tab=webhook-inbox', settingsExtras],
  ['audit log', '/settings?tab=audit-log', auditExtras],
] as const) {
  test(`${name} cards use both halves of the row`, async ({
    page: target,
  }, info) => {
    await openApp(target, path, 'main tbody tr', routes);
    await atEachWidth(target, info.project.name, [768, 900], async (width) => {
      if (width >= 1024) return;
      await expect
        .poll(() => cellLines(target.locator('main tbody tr')), {
          message: `cards are one tall column at ${width}px`,
        })
        .toEqual([3, 3, 3]);
    });
  });
}

test('a member card keeps the block switch beside the details', async ({
  page: target,
}, info) => {
  await openAdmin(
    target,
    '/admin/organizations/org-1/members',
    '[role="switch"]',
  );
  await atEachWidth(target, info.project.name, [768, 900], async (width) => {
    if (width >= 1024) return;
    await expect
      .poll(
        () =>
          target
            .locator('main tbody tr:has([role="switch"])')
            .evaluateAll((rows) =>
              rows.every((row) => {
                const toggle = row.querySelector('[role="switch"]');
                const role = row.children[2];
                if (!toggle || !role) return false;
                const box = toggle.getBoundingClientRect();
                return (
                  box.top < role.getBoundingClientRect().bottom &&
                  row.getBoundingClientRect().right - box.right <= 24
                );
              }),
            ),
        { message: `the switch sits on its own line at ${width}px` },
      )
      .toBe(true);
  });
});

test('the role picker shows the whole role name', async ({
  page: target,
}, info) => {
  await openApp(target, '/settings?tab=users', 'main tbody tr');
  const values = target.locator('main tbody [data-slot="select-value"]');
  await atEachWidth(
    target,
    info.project.name,
    [768, 900, 1024, 1280],
    async (width) => {
      await expect(values.first()).toBeVisible();
      await expect
        .poll(
          () =>
            values.evaluateAll((elements) =>
              Math.max(
                ...elements.map((element) =>
                  Math.max(
                    element.scrollWidth - element.clientWidth,
                    element.scrollHeight - element.clientHeight,
                  ),
                ),
              ),
            ),
          { message: `the role name is cut off at ${width}px` },
        )
        .toBeLessThanOrEqual(1);
    },
  );
});

test('invite actions share the row evenly', async ({ page: target }, info) => {
  await openApp(target, '/settings?tab=users', 'main tbody tr');
  const rows = target
    .locator('main tbody tr')
    .filter({ has: target.getByRole('button', { name: 'Thu hồi' }) });
  await atEachWidth(target, info.project.name, [768, 900], async (width) => {
    if (width >= 1024) return;
    await expect(rows.first()).toBeVisible();
    await expect
      .poll(
        () =>
          rows.evaluateAll((elements) =>
            Math.max(
              ...elements.map((row) => {
                const [first, second] = [...row.querySelectorAll('button')].map(
                  (button) => button.getBoundingClientRect().width,
                );
                return Math.round(Math.abs((first ?? 0) - (second ?? 0)));
              }),
            ),
          ),
        { message: `invite buttons are lopsided at ${width}px` },
      )
      .toBeLessThanOrEqual(2);
  });
});

test('phone cards give a long name the room it needs', async ({
  page: target,
}, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'phones only');
  const heightOf = async (text: Locator) =>
    (await text.boundingBox())?.height ?? 0;

  await openAdmin(target, '/admin/organizations', 'main tbody tr');
  await expect
    .poll(
      () =>
        heightOf(
          target
            .locator('main tbody span')
            .filter({ hasText: COMPANY })
            .first(),
        ),
      { message: 'the organization name is cut to one line' },
    )
    .toBeGreaterThan(30);

  await openAdmin(target, '/admin/ai-usage', 'main tbody tr');
  const model = target
    .locator('main tbody span')
    .filter({ hasText: 'claude-sonnet' })
    .filter({ visible: true })
    .first();
  await expect
    .poll(
      () =>
        model.evaluate((element) => element.scrollWidth - element.clientWidth),
      { message: 'the model name is cut while its row has room' },
    )
    .toBeLessThanOrEqual(1);
});

test('receivable detail tabs sit in even rows on a phone', async ({
  page: target,
}, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'phones only');
  await openApp(target, '/receivables/receivable-1', 'main [role="tab"]');
  await expect
    .poll(() =>
      target.getByRole('tab').evaluateAll((tabs) => {
        const rows = new Map<number, number>();
        for (const tab of tabs) {
          const top = Math.round(tab.getBoundingClientRect().top);
          rows.set(top, (rows.get(top) ?? 0) + 1);
        }
        return [...rows.values()];
      }),
    )
    .toEqual([2, 2]);
});

test('phone header actions fill their rows', async ({ page: target }, info) => {
  test.skip(!info.project.name.startsWith('phone'), 'phones only');
  for (const [path, button] of [
    ['/receivables', 'Tạo khoản phải thu'],
    ['/receivables/receivable-1', 'Xóa nợ'],
  ] as const) {
    await openApp(target, path, 'main h1');
    const actions = target
      .getByRole('button', { name: button })
      .locator('xpath=..');
    await expect(actions).toBeVisible();
    await expect
      .poll(() => widestHole(actions), {
        message: `ragged header actions on ${path}`,
      })
      .toBeLessThanOrEqual(2);
  }
});

test('plan cards sit two to a row on a tablet', async ({
  page: target,
}, info) => {
  await openApp(target, '/settings?tab=billing', 'main tbody tr', {
    ...settingsExtras,
    'v1/plans': { body: plans },
  });
  const cards = target
    .locator('main [data-slot="card"]')
    .filter({ hasText: 'Giá gói' });
  await atEachWidth(
    target,
    info.project.name,
    [768, 900, 1024],
    async (width) => {
      if (width < 768) return;
      await expect(cards).toHaveCount(4);
      await expect
        .poll(
          async () =>
            (await cards.nth(0).boundingBox())?.y ===
            (await cards.nth(1).boundingBox())?.y,
          { message: `plan cards stack one by one at ${width}px` },
        )
        .toBe(true);
    },
  );
  await atEachWidth(
    target,
    info.project.name,
    [768, 900, 1024, 1536],
    (width) => expectInset(cards, 12, `a plan card at ${width}px`),
  );
  await expectOneLine(
    target.getByText('Gia hạn gói', { exact: true }),
    target.viewportSize()?.width ?? 0,
  );
});

test('theme options keep their names on one line', async ({
  page: target,
}, info) => {
  await openApp(target, '/settings?tab=appearance', 'main fieldset');
  await atEachWidth(
    target,
    info.project.name,
    [768, 900, 1023, 1280],
    (width) =>
      expectOneLine(
        target.locator('main fieldset').getByText('Hệ thống', { exact: true }),
        width,
      ),
  );
});

test('search placeholders fit their boxes', async ({ page: target }, info) => {
  // Several pages in one test: more than the default on a busy machine.
  test.slow();
  for (const path of [
    '/receivables',
    '/exceptions',
    '/customers',
    '/reminders',
    '/receivable-balance-history',
    '/reports',
  ]) {
    await openApp(target, path, 'main input[placeholder]', {
      'v1/bank-transactions/unmatched': { body: page([]) },
      'v1/customers': { body: page([]) },
      'v1/reminder-policies': { body: [] },
      'v1/reminder-executions': { body: page([]) },
    });
    await target.evaluate(() => document.fonts.ready);
    await atEachWidth(
      target,
      info.project.name,
      [768, 900, 1024, 1280],
      async (width) => {
        await expect
          .poll(
            () =>
              target.locator('main input[placeholder]').evaluateAll((inputs) =>
                inputs.flatMap((element) => {
                  const input = element as HTMLInputElement;
                  const style = getComputedStyle(input);
                  const pen = document.createElement('canvas').getContext('2d');
                  if (!pen || input.clientWidth === 0) return [];
                  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
                  const room =
                    input.clientWidth -
                    Number.parseFloat(style.paddingLeft) -
                    Number.parseFloat(style.paddingRight);
                  const need = pen.measureText(input.placeholder).width;
                  return need > room
                    ? [
                        `${input.placeholder} needs ${Math.round(need)}px of ${Math.round(room)}px`,
                      ]
                    : [];
                }),
              ),
            { message: `a placeholder is cut off on ${path} at ${width}px` },
          )
          .toEqual([]);
      },
    );
  }
});

test('a failed history load pads its message', async ({ page: target }) => {
  await openApp(target, '/receivable-balance-history', 'main [role="alert"]', {
    'v1/receivable-balance-history': { status: 500, body: {} },
    'v1/receivable-balance-history/summary': { status: 500, body: {} },
  });
  await expectInset(
    target.locator('main [role="alert"]'),
    12,
    'the history error box',
  );
});

/** Text cut with "…" although the box holding it still has room beside it. */
const cutWithRoom = (scope: Locator) =>
  scope.locator('.truncate').evaluateAll((elements) =>
    elements.flatMap((element) => {
      const holder = element.parentElement;
      if (!holder || element.scrollWidth <= element.clientWidth + 1) return [];
      const style = getComputedStyle(holder);
      const room =
        holder.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      const used = [...holder.children].reduce(
        (sum, child) => sum + child.getBoundingClientRect().width,
        0,
      );
      const stacked = holder.tagName === 'TD' || holder.children.length === 1;
      const spare = room - (stacked ? element.clientWidth : used);
      return spare > 24
        ? [`${element.textContent?.slice(0, 24)} (${Math.round(spare)}px)`]
        : [];
    }),
  );

for (const [name, open] of [
  [
    'operator organizations',
    (target: Page) => openAdmin(target, '/admin/organizations', 'tbody tr'),
  ],
  [
    'operator members',
    (target: Page) =>
      openAdmin(target, '/admin/organizations/org-1/members', 'tbody tr'),
  ],
  [
    'operator AI usage',
    (target: Page) => openAdmin(target, '/admin/ai-usage', 'tbody tr'),
  ],
  [
    'audit log',
    (target: Page) =>
      openApp(target, '/settings?tab=audit-log', 'tbody tr', auditExtras),
  ],
  [
    'audit log with a long label',
    (target: Page) =>
      openApp(target, '/settings?tab=audit-log', 'tbody tr', {
        'v1/audit-logs': {
          body: page(
            list((id) => ({
              id: `audit-${id}`,
              userId: 'member-2',
              actionType: 'RECEIVABLE_CREATED',
              entityType: 'Receivable',
              entityId: `receivable-${id}`,
              beforeState: null,
              afterState: null,
              ipAddress: null,
              createdAt: DATE,
              display: {
                entityLabel: `${INVOICE} ${COMPANY}`,
                customerNames: {},
                invoiceNumbers: {},
              },
            })),
          ),
        },
      }),
  ],
  [
    'balance history',
    (target: Page) =>
      openApp(target, '/receivable-balance-history', `${TABLES} tbody tr`),
  ],
] as const) {
  test(`${name} use the width they have before cutting text`, async ({
    page: target,
  }, info) => {
    test.skip(info.project.name !== 'desktop', 'the wide layouts');
    await open(target);
    await atEachWidth(
      target,
      info.project.name,
      [1280, 1536, 1800, 1920],
      async (width) => {
        await expect
          .poll(() => cutWithRoom(target.locator('main tbody')), {
            message: `text is cut with room to spare at ${width}px`,
          })
          .toEqual([]);
        await expectNoSidewaysScroll(target.locator(TABLES), width);
      },
    );
  });
}

test('a status filter shows its whole label beside the search box', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'sets its own widths');
  for (const path of ['/exceptions', '/receivables']) {
    await openApp(target, path, 'main [data-slot="select-value"]', {
      'v1/bank-transactions/unmatched': { body: page([]) },
    });
    await atEachWidth(
      target,
      info.project.name,
      [640, 768, 1024],
      async (width) => {
        await expect
          .poll(
            () =>
              target
                .locator('main [data-slot="select-value"]')
                .evaluateAll((values) =>
                  Math.max(
                    ...values.map(
                      (value) => value.scrollWidth - value.clientWidth,
                    ),
                  ),
                ),
            { message: `${path} filter is cut at ${width}px` },
          )
          .toBeLessThanOrEqual(1);
      },
    );
  }
});

test('the debt split keeps its amounts off the box edge', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'sets its own widths');
  await openApp(target, '/dashboard', 'main h1');
  const boxes = target.locator('main div.rounded-xl.border.p-3');
  await atEachWidth(
    target,
    info.project.name,
    [1024, 1280, 1536],
    async (width) => {
      await expectInset(boxes, 12, `a debt split box at ${width}px`);
    },
  );
});

const agingExtras = {
  'v1/reports/aging/customers': {
    body: page(
      list((id) => ({
        customerId: `customer-${id}`,
        customerName: COMPANY,
        taxCode: '0312345678-001',
        buckets: [
          'NOT_DUE',
          'OVERDUE_1_7',
          'OVERDUE_8_30',
          'OVERDUE_31_60',
          'OVERDUE_60_PLUS',
        ].map((bucket) => ({ bucket, totalRemaining: String(AMOUNT) })),
        totalRemaining: String(AMOUNT),
      })),
    ),
  },
};

for (const [name, path, ready, routes] of [
  ['customer aging', '/reports', 'Tổng còn lại', agingExtras],
  [
    'plan payment history',
    '/settings?tab=billing',
    'Mã đơn PayOS',
    settingsExtras,
  ],
  ['audit log', '/settings?tab=audit-log', 'Người thực hiện', auditExtras],
] as const) {
  test(`${name} shows every column without a sideways scroll`, async ({
    page: target,
  }, info) => {
    await openApp(target, path, 'main h1', routes);
    const table = target.locator(TABLES).filter({ hasText: ready });
    await atEachWidth(
      target,
      info.project.name,
      [768, 900, 1024, 1279, 1280],
      (width) => expectNoSidewaysScroll(table, width),
    );
    if (name === 'customer aging' && info.project.name.startsWith('phone')) {
      const box = await table.locator('tbody tr').first().boundingBox();
      const named = await table.getByText(COMPANY).first().boundingBox();
      expect(named?.width ?? 0).toBeGreaterThan((box?.width ?? 0) * 0.6);
    }
  });
}

test('customer aging stays a comparable table on a laptop', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the laptop widths');
  await openApp(target, '/reports', 'main h1', agingExtras);
  const table = target.locator(TABLES).filter({ hasText: 'Tổng còn lại' });
  await atEachWidth(
    target,
    info.project.name,
    [1236, 1280, 1366, 1440, 1536],
    async (width) => {
      await expect(
        table.getByRole('columnheader', { name: 'Tổng còn lại' }),
        `the aging report is not a table at ${width}px`,
      ).toBeVisible();
      await expectNoSidewaysScroll(table, width);
      await expectOneLine(
        table.locator('tbody').getByText(AMOUNT_TEXT, { exact: true }),
        width,
      );
    },
  );
});

// Three rows of an ordinary company name: nothing here is long enough to need
// an ellipsis, so one showing up means a column is hoarding the width.
const ORDINARY = 'Công ty TNHH Thương mại An Phát';
const isWhole = (name: Locator) =>
  name.evaluate(
    (el) =>
      el.scrollWidth <= el.clientWidth &&
      el.scrollHeight <= el.clientHeight + 1,
  );

test('a shortened organization ID stays on one line', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the ID column starts at xl');
  await openAdmin(target, '/admin/organizations', `${TABLES} tbody tr`);
  const ids = target.getByRole('button', { name: /^Sao chép mã/ });
  await atEachWidth(target, info.project.name, [1280, 1440], async (width) => {
    const box = await ids.first().boundingBox();
    expect(box?.height, `at ${width}px`).toBeLessThanOrEqual(30);
  });
});

test('a receivable shows an ordinary customer name whole', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'table columns only');
  await openApp(target, '/receivables', `${TABLES} tbody tr`, {
    'v1/receivables': {
      body: page(list((id) => ({ ...receivable(id), customerName: ORDINARY }))),
    },
  });
  await atEachWidth(target, info.project.name, [1280, 1440], async (width) => {
    await expectNoSidewaysScroll(target.locator(TABLES), width);
    await expect
      .poll(() => isWhole(target.getByText(ORDINARY).first()), {
        message: `at ${width}px`,
      })
      .toBe(true);
  });
});

test('an unmatched payment shows an ordinary payer name whole', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'table columns only');
  await openApp(target, '/exceptions', `${TABLES} tbody tr`, {
    'v1/bank-transactions/unmatched': {
      body: page(
        list((id) => ({
          transaction: {
            id: `txn-${id}`,
            amount: AMOUNT,
            transactionDateTime: DATE,
            counterpartyName: ORDINARY,
            content: `${SUBJECT} ${INVOICE}`,
          },
          payer: { accountNumberMasked: '********1234', linkedCustomers: [] },
          suggestions: [],
        })),
      ),
    },
  });
  await atEachWidth(
    target,
    info.project.name,
    [1024, 1280, 1440],
    async (width) => {
      await expectNoSidewaysScroll(target.locator(TABLES), width);
      await expect
        .poll(() => isWhole(target.getByText(ORDINARY).first()), {
          message: `at ${width}px`,
        })
        .toBe(true);
    },
  );
});

test('a single day of history does not fill the chart with one slab', async ({
  page: target,
}) => {
  await openApp(
    target,
    '/receivable-balance-history',
    '.recharts-bar-rectangle',
  );
  await expect
    .poll(
      async () =>
        (await target.locator('.recharts-bar-rectangle').first().boundingBox())
          ?.width,
    )
    .toBeLessThanOrEqual(64);
});

const onPhone = (projectName: string) => projectName.startsWith('phone');
const shown = (target: Page, text: string) =>
  target.locator('main').getByText(text).filter({ visible: true }).first();
/** Visible text inside the main breakdown table of an operator page. */
const shownInBreakdown = (target: Page, text: string) =>
  target
    .getByTestId('admin-ai-usage-table')
    .getByText(text)
    .filter({ visible: true })
    .first();

for (const [name, path, text, operator, scope] of [
  ['member', '/settings?tab=users', PERSON, false, shown],
  ['template', '/settings?tab=templates', COMPANY, false, shown],
  [
    'operator member',
    '/admin/organizations/org-1/members',
    PERSON,
    true,
    shown,
  ],
  // The charts' screen-reader tables and the desktop-only per-model table
  // also carry this name, so the breakdown table is the one to measure.
  ['AI usage organization', '/admin/ai-usage', COMPANY, true, shownInBreakdown],
] as const) {
  test(`a long ${name} name takes a second line on a phone`, async ({
    page: target,
  }, info) => {
    test.skip(!onPhone(info.project.name), 'phone only');
    await (operator ? openAdmin : openApp)(target, path, 'main h1');
    // One line of this text is 20-24px.
    await expect
      .poll(async () => (await scope(target, text).boundingBox())?.height)
      .toBeGreaterThan(30);
  });
}

for (const path of ['/dashboard', '/reports', '/receivables'] as const) {
  test(`${path} keeps a readable name beside a large amount on a phone`, async ({
    page: target,
  }, info) => {
    test.skip(!onPhone(info.project.name), 'phone only');
    await openApp(target, path, 'main h1');
    await expect
      .poll(async () => (await shown(target, COMPANY).boundingBox())?.width)
      .toBeGreaterThanOrEqual(130);
  });
}

test('a receivable card never draws its amount over a status badge', async ({
  page: target,
}, info) => {
  test.skip(!onPhone(info.project.name), 'phone only');
  await openApp(target, '/receivables', 'main h1');
  const card = target.locator('main tbody tr').first();
  await expect(card).toBeVisible();
  const amount = await card
    .getByText(AMOUNT_TEXT)
    .filter({ visible: true })
    .boundingBox();
  const badge = await card.getByText('Tranh chấp').boundingBox();
  if (!amount || !badge) throw new Error('amount or badge is missing');
  const apart =
    amount.x >= badge.x + badge.width ||
    badge.x >= amount.x + amount.width ||
    amount.y >= badge.y + badge.height ||
    badge.y >= amount.y + amount.height;
  expect(apart, JSON.stringify({ amount, badge })).toBe(true);
});

// Everyday values, not stress-test ones: a phone has no hover, so anything
// ending in "…" there cannot be read at all.
const ORDINARY_INVOICE = 'HD-2026-0012';
const ORDINARY_EMAIL = 'ketoan.congno@thuongmaianphat.com.vn';

for (const [name, path, ready, text, routes] of [
  [
    'payer name',
    '/exceptions',
    `${TABLES} tbody tr`,
    ORDINARY,
    {
      'v1/bank-transactions/unmatched': {
        body: page(
          list((id) => ({
            transaction: {
              id: `txn-${id}`,
              amount: AMOUNT,
              transactionDateTime: DATE,
              counterpartyName: ORDINARY,
              content: `${SUBJECT} ${INVOICE}`,
            },
            payer: { accountNumberMasked: '********1234', linkedCustomers: [] },
            suggestions: [],
          })),
        ),
      },
    },
  ],
  [
    'reminder execution',
    '/reminders',
    `${TABLES} tbody tr`,
    `${ORDINARY_INVOICE} — ${ORDINARY}`,
    {
      'v1/reminder-policies': { body: [] },
      'v1/reminder-executions': {
        body: page(
          list((id) => ({
            id: `execution-${id}`,
            receivableId: 'receivable-1',
            invoiceNumber: ORDINARY_INVOICE,
            customerName: ORDINARY,
            status: 'SENT',
            sentAt: DATE,
            createdAt: DATE,
          })),
        ),
      },
    },
  ],
  [
    'customer email',
    '/customers/customer-1',
    'main li',
    ORDINARY_EMAIL,
    {
      'v1/customers/customer-1': {
        body: {
          id: 'customer-1',
          name: ORDINARY,
          taxCode: '0312345678-001',
          email: ORDINARY_EMAIL,
          phone: '0901234567',
          defaultPaymentTermDays: 30,
          creditLimit: AMOUNT,
          priority: 1,
          createdAt: DATE,
        },
      },
      'v1/customers/customer-1/credits': {
        body: {
          customerId: 'customer-1',
          totalAvailableAmount: AMOUNT,
          items: [
            {
              paymentId: 'payment-1',
              totalAmount: AMOUNT,
              allocatedAmount: 0,
              unallocatedAmount: AMOUNT,
              payerName: ORDINARY,
              receivedAt: DATE,
            },
          ],
        },
      },
      'v1/customers/customer-1/timeline': { body: page([]) },
      'v1/customers/customer-1/bank-accounts': {
        body: { items: [], total: 0 },
      },
    },
  ],
] as const) {
  test(`an everyday ${name} is never cut off on a phone`, async ({
    page: target,
  }, info) => {
    test.skip(!onPhone(info.project.name), 'phone only');
    await openApp(target, path, ready, routes);
    await expect.poll(() => isWhole(shown(target, text))).toBe(true);
  });
}

// A line is whole when it is painted inside the box: an outer ring is sliced
// off by the table's scroll box, and a plain border is stripped from the last
// row by the table body.
const outlined = (rows: Locator) =>
  rows.evaluateAll((all) =>
    all.map((row) => {
      const style = getComputedStyle(row);
      return (
        /0px 0px 0px 1px inset/.test(style.boxShadow) ||
        ['Top', 'Right', 'Bottom', 'Left'].every(
          (side) =>
            Number.parseFloat(
              style.getPropertyValue(`border-${side.toLowerCase()}-width`),
            ) > 0,
        )
      );
    }),
  );

for (const [path, routes] of [
  [
    '/customers',
    {
      'v1/customers': {
        body: page(
          list((id) => ({
            id: `customer-${id}`,
            name: ORDINARY,
            taxCode: '0312345678-001',
            email: ORDINARY_EMAIL,
            phone: '0901234567',
            defaultPaymentTermDays: 30,
            creditLimit: AMOUNT,
            priority: 1,
            createdAt: DATE,
          })),
        ),
      },
    },
  ],
  [
    '/exceptions',
    {
      'v1/bank-transactions/unmatched': {
        body: page(
          list((id) => ({
            transaction: {
              id: `txn-${id}`,
              amount: AMOUNT,
              transactionDateTime: DATE,
              counterpartyName: ORDINARY,
              content: `${SUBJECT} ${INVOICE}`,
            },
            payer: { accountNumberMasked: '********1234', linkedCustomers: [] },
            suggestions: [],
          })),
        ),
      },
    },
  ],
  ['/receivables', {}],
  ['/settings?tab=users', {}],
] as const) {
  test(`${path} draws every card outline whole on a phone`, async ({
    page: target,
  }, info) => {
    test.skip(!onPhone(info.project.name), 'phone only');
    await openApp(target, path, `${TABLES} tbody tr`, routes);
    await expect
      .poll(async () => [
        ...new Set(await outlined(target.locator('main tbody tr'))),
      ])
      .toEqual([true]);
  });
}

test('the last reminder execution keeps its divider on a phone', async ({
  page: target,
}, info) => {
  test.skip(!onPhone(info.project.name), 'phone only');
  await openApp(target, '/reminders', `${TABLES} tbody tr`, {
    'v1/reminder-policies': { body: [] },
    'v1/reminder-executions': {
      body: page(
        list((id) => ({
          id: `execution-${id}`,
          receivableId: 'receivable-1',
          invoiceNumber: INVOICE,
          customerName: ORDINARY,
          status: 'SENT',
          sentAt: DATE,
          createdAt: DATE,
        })),
      ),
    },
  });
  await expect(target.locator('main tbody tr').last()).toHaveCSS(
    'border-top-width',
    '1px',
  );
});

test('a focused table and the current page link ring inside their boxes', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'sidebar and table columns');
  await openApp(target, '/dashboard', 'main h1');
  await expect(target.locator('nav a[aria-current="page"]').first()).toHaveCSS(
    'box-shadow',
    /0px 0px 0px 1px inset/,
  );

  await openApp(target, '/receivables', `${TABLES} tbody tr`);
  const scrollBox = target
    .locator('main [data-slot="table-container"]')
    .first();
  await target.keyboard.press('Tab');
  await scrollBox.focus();
  await expect(scrollBox).toHaveCSS('box-shadow', /0px 0px 0px 2px inset/);
});

test('an unmatched payment card keeps its text off the top edge on a phone', async ({
  page: target,
}, info) => {
  test.skip(!onPhone(info.project.name), 'phone only');
  await openApp(target, '/exceptions', `${TABLES} tbody tr`, {
    'v1/bank-transactions/unmatched': {
      body: page(
        list((id) => ({
          transaction: {
            id: `txn-${id}`,
            amount: AMOUNT,
            transactionDateTime: DATE,
            counterpartyName: ORDINARY,
            content: SUBJECT,
          },
          payer: { accountNumberMasked: '********1234', linkedCustomers: [] },
          suggestions: [],
        })),
      ),
    },
  });
  const card = target.locator('main tbody tr').first();
  await expect
    .poll(async () => {
      const name = await card.getByText(ORDINARY).boundingBox();
      const box = await card.boundingBox();
      return (name?.y ?? 0) - (box?.y ?? 0);
    })
    .toBeGreaterThanOrEqual(8);
});

/** Where the text itself is drawn, which can spill past its element's box. */
const textBox = (holder: Locator) =>
  holder.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  });

// Chrome's own font size setting, which rem breakpoints follow too. "Large" on
// a 360px phone is the tightest case a real device produces.
test.describe('large browser text on a narrow phone', () => {
  test.beforeEach(async ({ page: target }, info) => {
    test.skip(info.project.name !== 'phone-sm', 'one narrow run is enough');
    const session = await target.context().newCDPSession(target);
    await session.send('Page.enable');
    await session.send('Page.setFontSizes', {
      fontSizes: { standard: 20, fixed: 16 },
    });
  });

  test('a payment amount stays clear of its score', async ({
    page: target,
  }) => {
    await openApp(target, '/exceptions', `${TABLES} tbody tr`, {
      'v1/bank-transactions/unmatched': {
        body: page(
          list((id) => ({
            transaction: {
              id: `txn-${id}`,
              providerTransactionId: `FT-${id}`,
              amount: AMOUNT,
              transactionDateTime: DATE,
              counterpartyName: ORDINARY,
              transferContent: SUBJECT,
              status: 'UNMATCHED',
            },
            topCandidate: { totalScore: 87 },
            payer: { accountNumberMasked: '********1234', linkedCustomers: [] },
          })),
        ),
      },
    });
    const card = target.locator('main tbody tr').first();
    const amount = await textBox(
      card.locator('td').filter({ hasText: AMOUNT_TEXT }),
    );
    const score = await card.getByText('87/100').boundingBox();
    if (!score) throw new Error('the score is missing');
    const apart =
      amount.x >= score.x + score.width ||
      score.x >= amount.x + amount.width ||
      amount.y >= score.y + score.height ||
      score.y >= amount.y + amount.height;
    expect(apart, JSON.stringify({ amount, score })).toBe(true);
  });

  test('a receivable card keeps its invoice number and badges', async ({
    page: target,
  }) => {
    await openApp(target, '/receivables', `${TABLES} tbody tr`);
    const card = target.locator('main tbody tr').first();
    const box = await card.boundingBox();
    if (!box) throw new Error('the card is missing');
    await expect
      .poll(async () => (await card.getByRole('link').boundingBox())?.width)
      .toBeGreaterThan(120);
    for (const label of ['Tranh chấp', 'Quá hạn']) {
      const badge = await card.getByText(label).boundingBox();
      if (!badge) throw new Error(`${label} is missing`);
      expect(badge.x + badge.width, label).toBeLessThanOrEqual(
        box.x + box.width - 4,
      );
    }
  });

  test('a customer card never breaks a tax code', async ({ page: target }) => {
    await openApp(target, '/customers', `${TABLES} tbody tr`, {
      'v1/customers': {
        body: page(
          list((id) => ({
            id: `customer-${id}`,
            name: COMPANY,
            taxCode: '0312345678-001',
            defaultPaymentTermDays: 30,
            createdAt: DATE,
          })),
        ),
      },
    });
    const cell = target
      .locator('main tbody td')
      .filter({ hasText: '0312345678-001' })
      .first();
    const lines = await cell.evaluate((element) => {
      const text = [...element.childNodes].find((node) =>
        node.textContent?.includes('0312345678-001'),
      ) as Node;
      const range = document.createRange();
      range.selectNodeContents(text);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
        .size;
    });
    expect(lines).toBe(1);
    const card = await target.locator('main tbody tr').first().boundingBox();
    const term = await target
      .locator('main tbody tr')
      .first()
      .getByText('30 ngày')
      .boundingBox();
    if (!card || !term) throw new Error('the card is missing its term');
    expect(term.x + term.width).toBeLessThanOrEqual(card.x + card.width - 4);
  });

  test('the two login links keep apart', async ({ page: target }) => {
    await stubApi(target, {
      routes: {
        'v1/auth/refresh': { status: 401, body: {} },
      },
    });
    await openRoute(target, '/login', 'form');
    const signup = await target
      .getByRole('link', { name: 'Tạo tài khoản' })
      .boundingBox();
    const forgot = await target
      .getByRole('link', { name: 'Quên mật khẩu?' })
      .boundingBox();
    if (!signup || !forgot) throw new Error('a link is missing');
    // Each link is a 44px box, so stacked ones may touch; side by side they
    // need a real gap or they read as one word.
    const stacked = forgot.y >= signup.y + signup.height - 1;
    const apart = forgot.x - (signup.x + signup.width) >= 8;
    expect(stacked || apart).toBe(true);
  });

  test('the operator member search stays inside its card', async ({
    page: target,
  }) => {
    await openAdmin(target, '/admin/organizations/org-1/members', 'tbody tr');
    const input = target.getByLabel('Tìm tên hoặc email');
    const card = input.locator(
      'xpath=ancestor::div[contains(@class,"rounded-xl")][1]',
    );
    const [field, box] = [await input.boundingBox(), await card.boundingBox()];
    if (!field || !box) throw new Error('the search box is missing');
    expect(field.x + field.width).toBeLessThanOrEqual(box.x + box.width - 8);
  });

  test('receivable actions keep their labels off the button edge', async ({
    page: target,
  }) => {
    await openApp(target, '/receivables/receivable-1', 'main h1');
    for (const name of ['Đóng tranh chấp', 'Hủy khoản phải thu']) {
      const button = target.getByRole('button', { name });
      const box = await button.boundingBox();
      if (!box) throw new Error(`${name} is missing`);
      const text = await textBox(button);
      expect(text.x - box.x, name).toBeGreaterThanOrEqual(6);
      expect(
        box.x + box.width - text.x - text.width,
        name,
      ).toBeGreaterThanOrEqual(6);
    }
  });

  test('the member role picker shows the whole role', async ({
    page: target,
  }) => {
    await openApp(target, '/settings?tab=users', `${TABLES} tbody tr`);
    const value = target
      .locator('[data-slot="select-value"]')
      .filter({ hasText: 'Nhân viên kinh doanh' })
      .first();
    await expect.poll(() => isWhole(value)).toBe(true);
  });
});

test('a button reached by keyboard at the bottom keeps room for its ring', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'phone', 'one narrow run is enough');
  await openApp(target, '/settings?tab=templates', `${TABLES} tbody tr`);
  const room = await target.evaluate(() => {
    const main = document.querySelector('main') as HTMLElement;
    const edge = main.getBoundingClientRect().bottom;
    const button = [...main.querySelectorAll<HTMLElement>('tbody button')].at(
      -1,
    ) as HTMLElement;
    // Sit it flush with the fold: fully visible, so nothing scrolls it.
    main.scrollTop += button.getBoundingClientRect().bottom - edge;
    button.focus();
    return edge - button.getBoundingClientRect().bottom;
  });
  expect(room).toBeGreaterThanOrEqual(3);
});

test('the first menu link keeps room for its focus ring', async ({
  page: target,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'the sidebar');
  await openApp(target, '/receivables', `${TABLES} tbody tr`);
  const nav = await target.locator('aside nav').boundingBox();
  const link = await target.locator('aside nav a').first().boundingBox();
  if (!nav || !link) throw new Error('the menu is missing');
  expect(link.y - nav.y).toBeGreaterThanOrEqual(3);
});

test('a block switch takes a thumb-sized tap', async ({
  page: target,
}, info) => {
  test.skip(!onPhone(info.project.name), 'phone only');
  await openAdmin(target, '/admin/organizations/org-1/members', 'tbody tr');
  const toggle = target.getByRole('switch').first();
  await toggle.scrollIntoViewIfNeeded();
  // 5px above and below the 32px track still belong to the switch.
  const owns = await toggle.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const x = box.left + box.width / 2;
    return [box.top - 5, box.bottom + 5].every((y) =>
      element.contains(document.elementFromPoint(x, y)),
    );
  });
  expect(owns).toBe(true);
});
