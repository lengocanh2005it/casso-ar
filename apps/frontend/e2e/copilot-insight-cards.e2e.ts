import { expect, test } from '@playwright/test';
import type {
  CopilotInsightCard,
  CopilotOverdueInsightItem,
} from '../src/features/copilot/types';
import { DEFAULT_USER, stubApi } from './fixtures/stub-api';
import {
  assertMinTapTarget,
  assertNoHorizontalOverflowIn,
  assertNoHorizontalScroll,
  openRoute,
} from './layout-invariants';

const CONVERSATION_ID = '00000000-0000-4000-8000-000000000001';
const recordedAt = '2026-12-03T10:00:00Z';
const selectedPrompt =
  'Xem lịch sử thanh toán của khách hàng "An Phát", hóa đơn "HD-001".';
const row: CopilotOverdueInsightItem = {
  customerName: 'TênKháchHàng'.repeat(20),
  invoiceNumber: 'HD-001',
  remainingAmount: Number.MAX_SAFE_INTEGER,
  dueDate: '2026-12-01T00:00:00Z',
  overdueDays: 2,
  prompts: [
    {
      intent: 'PAYMENT_HISTORY',
      label: 'Xem lịch sử thanh toán',
      prompt: selectedPrompt,
    },
    {
      intent: 'DRAFT_REMINDER',
      label: 'Soạn email nhắc',
      prompt: 'Kiểm tra khoản phải thu hiện tại trước, sau đó soạn email nhắc.',
    },
  ],
};
const cards: CopilotInsightCard[] = [
  {
    kind: 'OVERDUE',
    title: 'Công nợ quá hạn',
    recordedAt,
    items: Array.from({ length: 10 }, (_, index) => ({
      ...row,
      invoiceNumber: `HD-${index + 1}`,
    })),
    continuationPrompt: {
      intent: 'CONTINUE',
      label: 'Xem tiếp',
      prompt: 'Xem tiếp công nợ quá hạn.',
    },
  },
  {
    kind: 'RISK',
    title: 'Rủi ro công nợ',
    recordedAt,
    items: [
      {
        ...row,
        riskScore: 75,
        riskBand: 'HIGH',
        reasons: ['Có tranh chấp đang mở'],
      },
    ],
  },
  {
    kind: 'UNUSUAL_PAYMENT',
    title: 'Thanh toán bất thường',
    recordedAt,
    items: [
      {
        kind: 'SHORTFALL',
        customerName: row.customerName,
        invoiceNumber: 'HD-001',
        description:
          'Đã thanh toán 9.000.000 VNĐ, số tiền dự kiến 10.000.000 VNĐ, còn thiếu 1.000.000 VNĐ.',
        prompts: row.prompts,
      },
    ],
    warnings: [],
  },
  {
    kind: 'UNUSUAL_PAYMENT',
    title: 'Dữ liệu chưa khả dụng',
    recordedAt,
    items: [],
    warnings: ['Chưa đọc được dữ liệu giao dịch ngân hàng.'],
  },
];
for (const theme of ['light', 'dark'] as const) {
  test(`wraps insight cards and supports keyboard follow-ups in ${theme} mode`, async ({
    page,
  }) => {
    await page.addInitScript(
      ({ id, mode }) => {
        localStorage.setItem('casso:has-session', '1');
        localStorage.setItem('casso-ar:theme', mode);
        crypto.randomUUID = () => id as ReturnType<typeof crypto.randomUUID>;
      },
      { id: CONVERSATION_ID, mode: theme },
    );
    await stubApi(page, {
      user: { ...DEFAULT_USER, bankingLinked: true },
      routes: {
        'v1/alerts': { body: { items: [], total: 0, unreadCount: 0 } },
        'v1/alerts/stream': async (route) => {
          await route.abort();
        },
        'v1/bank-transactions/pending-review-count': { body: { count: 0 } },
        'v1/copilot/usage': {
          body: {
            turnsUsed: 2,
            turnsLimit: 50,
            periodStart: '2026-12-01',
            periodEnd: '2026-12-31',
          },
        },
        'v1/copilot/conversations': {
          body: {
            items: [
              {
                id: CONVERSATION_ID,
                title: 'Công nợ',
                createdAt: recordedAt,
                lastMessageAt: recordedAt,
              },
            ],
            total: 1,
          },
        },
        [`v1/copilot/conversations/${CONVERSATION_ID}/messages`]: {
          body: {
            items: [
              {
                id: 'insights',
                role: 'ASSISTANT',
                content: 'Các kết quả được ghi nhận.',
                createdAt: recordedAt,
                insightCards: cards,
              },
            ],
          },
        },
        'v1/copilot/drafts': { body: { items: [], total: 0 } },
      },
    });
    await openRoute(page, '/copilot', '[aria-label="Thông tin công nợ"]');
    await assertNoHorizontalScroll(page);
    await assertNoHorizontalOverflowIn(
      page,
      '[aria-label="Thông tin công nợ"]',
    );
    expect(
      await page.evaluate(
        () => matchMedia('(prefers-reduced-motion: reduce)').matches,
      ),
    ).toBe(true);
    if (theme === 'dark')
      await expect(page.locator('html')).toHaveClass(/dark/);
    else await expect(page.locator('html')).not.toHaveClass(/dark/);
    let posts = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST') posts++;
    });
    const toggle = page.getByRole('button', { name: 'Xem thêm', exact: true });
    await toggle.scrollIntoViewIfNeeded();
    await assertMinTapTarget(
      page,
      '[aria-label="Thông tin công nợ"] button[aria-expanded="false"][aria-controls]',
      36,
    );
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('button', { name: 'Thu gọn', exact: true }),
    ).toBeFocused();
    await expect(page.getByText('HD-10', { exact: true })).toBeVisible();
    await assertNoHorizontalOverflowIn(
      page,
      '[aria-label="Thông tin công nợ"]',
    );
    const prompt = page
      .getByRole('button', { name: 'Xem lịch sử thanh toán', exact: true })
      .first();
    await prompt.scrollIntoViewIfNeeded();
    await prompt.focus();
    await expect(prompt).toBeFocused();
    expect(
      await prompt.evaluate((element) => getComputedStyle(element).boxShadow),
    ).not.toBe('none');
    await page.keyboard.press('Enter');
    const composer = page.getByRole('textbox', { name: 'Nhập câu hỏi' });
    await expect(composer).toBeFocused();
    await expect(composer).toHaveValue(selectedPrompt);
    expect(posts).toBe(0);
  });
}
