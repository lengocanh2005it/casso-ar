import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CopilotOverdueInsightCard } from '../types';
import { CopilotInsightCards } from './copilot-insight-cards';

const card: CopilotOverdueInsightCard = {
  kind: 'OVERDUE',
  title: 'Công nợ quá hạn',
  recordedAt: '2026-12-03T10:00:00Z',
  continuationPrompt: null,
  items: [
    {
      customerName: 'An Phát',
      invoiceNumber: 'HD-001',
      remainingAmount: 13000000,
      dueDate: '2026-12-01T00:00:00Z',
      overdueDays: 2,
      prompts: [
        {
          intent: 'PAYMENT_HISTORY',
          label: 'Xem lịch sử thanh toán',
          prompt:
            'Xem lịch sử thanh toán của khách hàng "An Phát", hóa đơn "HD-001".',
        },
      ],
    },
  ],
};
describe('CopilotInsightCards', () => {
  it('renders business data and selects a contextual prompt', () => {
    const select = vi.fn();
    render(<CopilotInsightCards cards={[card]} onPromptSelect={select} />);
    expect(screen.getByText('An Phát')).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Xem lịch sử thanh toán' }),
    );
    expect(select).toHaveBeenCalledWith(card.items[0].prompts[0].prompt);
  });
});

it('expands returned rows locally and keeps continuation separate', () => {
  const select = vi.fn();
  const rows = Array.from({ length: 4 }, (_, index) => ({
    ...card.items[0],
    customerName: `Khách ${index + 1}`,
  }));
  render(
    <CopilotInsightCards
      cards={[
        {
          ...card,
          items: rows,
          continuationPrompt: {
            intent: 'CONTINUE',
            label: 'Xem tiếp',
            prompt: 'Xem tiếp công nợ quá hạn.',
          },
        },
      ]}
      onPromptSelect={select}
    />,
  );
  expect(screen.queryByText('Khách 4')).not.toBeInTheDocument();
  const toggle = screen.getByRole('button', { name: 'Xem thêm' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(screen.getByText('Khách 4')).toBeVisible();
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Thu gọn' }));
  expect(screen.queryByText('Khách 4')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Xem tiếp' }));
  expect(select).toHaveBeenCalledWith('Xem tiếp công nợ quá hạn.');
});
it('ignores unknown kinds and malformed entries while keeping valid siblings', () => {
  const cards = JSON.parse(
    JSON.stringify([
      null,
      { kind: 'UNKNOWN', items: [] },
      {
        ...card,
        items: [
          null,
          { ...card.items[0], remainingAmount: 'bad' },
          card.items[0],
        ],
      },
    ]),
  );
  render(<CopilotInsightCards cards={cards} onPromptSelect={vi.fn()} />);
  expect(screen.getAllByText('An Phát')).toHaveLength(1);
});
it('tolerates missing metadata and malformed prompt arrays', () => {
  render(
    <CopilotInsightCards
      cards={JSON.parse(
        JSON.stringify([
          {
            ...card,
            title: null,
            recordedAt: 'bad',
            items: [{ ...card.items[0], prompts: null }],
          },
        ]),
      )}
    />,
  );
  expect(screen.getByText('An Phát')).toBeVisible();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
it('renders risk reasons, unusual descriptions and warning-only results', () => {
  render(
    <CopilotInsightCards
      cards={[
        {
          kind: 'RISK',
          title: 'Rủi ro công nợ',
          recordedAt: card.recordedAt,
          items: [
            {
              ...card.items[0],
              riskScore: 75,
              riskBand: 'HIGH',
              reasons: ['Có tranh chấp đang mở'],
            },
          ],
        },
        {
          kind: 'UNUSUAL_PAYMENT',
          title: 'Thanh toán bất thường',
          recordedAt: card.recordedAt,
          items: [
            {
              kind: 'SHORTFALL',
              customerName: 'Bình Minh',
              invoiceNumber: null,
              description: 'Còn thiếu 1.000.000 VNĐ.',
              prompts: [],
            },
          ],
          warnings: [],
        },
        {
          kind: 'UNUSUAL_PAYMENT',
          title: 'Cảnh báo',
          recordedAt: card.recordedAt,
          items: [],
          warnings: ['Chưa đọc được dữ liệu giao dịch ngân hàng.'],
        },
      ]}
    />,
  );
  expect(screen.getByText('Rủi ro cao · 75/100')).toBeVisible();
  expect(screen.getByText('Có tranh chấp đang mở')).toBeVisible();
  expect(screen.getByText('Còn thiếu 1.000.000 VNĐ.')).toBeVisible();
  expect(
    screen.getByRole('complementary', { name: 'Cảnh báo dữ liệu' }),
  ).toHaveTextContent('Chưa đọc được dữ liệu giao dịch ngân hàng.');
});
it.each([false, true])(
  'gates reminder prompts with canSendManual=%s',
  (canSendManual) => {
    const reminder = {
      intent: 'DRAFT_REMINDER' as const,
      label: 'Soạn email nhắc',
      prompt: 'Soạn email nhắc cho An Phát.',
    };
    render(
      <CopilotInsightCards
        cards={[
          {
            ...card,
            items: [
              {
                ...card.items[0],
                prompts: [...card.items[0].prompts, reminder],
              },
            ],
          },
        ]}
        onPromptSelect={vi.fn()}
        canSendManual={canSendManual}
      />,
    );
    expect(!!screen.queryByRole('button', { name: 'Soạn email nhắc' })).toBe(
      canSendManual,
    );
  },
);
it('disables contextual actions while preserving local expansion', () => {
  const select = vi.fn();
  render(
    <CopilotInsightCards
      cards={[
        { ...card, items: Array.from({ length: 4 }, () => card.items[0]) },
      ]}
      promptsDisabled
      onPromptSelect={select}
    />,
  );
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Xem lịch sử thanh toán' })[0],
  );
  expect(select).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Xem thêm' })).toBeEnabled();
});
it('shows the snapshot time in Ho Chi Minh time', () => {
  render(<CopilotInsightCards cards={[card]} />);
  expect(screen.getByText(/Dữ liệu tại thời điểm trả lời/)).toHaveTextContent(
    '17:00',
  );
});
it.each([
  ['SHORTFALL', 'Thanh toán thiếu'],
  ['NEAR_DUPLICATE', 'Giao dịch gần trùng'],
  ['HISTORICAL_LATE', 'Thanh toán chậm hơn lịch sử'],
] as const)('labels the %s finding in business language', (kind, label) => {
  render(
    <CopilotInsightCards
      cards={[
        {
          kind: 'UNUSUAL_PAYMENT',
          title: 'Thanh toán bất thường',
          recordedAt: card.recordedAt,
          warnings: [],
          items: [
            {
              kind,
              customerName: 'An Phát',
              invoiceNumber: null,
              description: 'Kết quả được ghi nhận.',
              prompts: [],
            },
          ],
        },
      ]}
    />,
  );
  expect(screen.getByText(label)).toBeVisible();
});
