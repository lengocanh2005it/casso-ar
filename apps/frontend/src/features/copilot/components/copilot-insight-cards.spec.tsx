import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CopilotOverdueInsightCard } from '../types';
import { CopilotInsightCards } from './copilot-insight-cards';

const card: CopilotOverdueInsightCard = {
  kind: 'OVERDUE',
  title: 'Công nợ quá hạn',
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
        {
          intent: 'EXPLAIN',
          label: 'Giải thích',
          prompt:
            'Giải thích khoản phải thu của khách hàng "An Phát", hóa đơn "HD-001" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại.',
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
    expect(screen.getByText(/Quá hạn 2 ngày/)).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Xem lịch sử thanh toán' }),
    );
    expect(select).toHaveBeenCalledWith(card.items[0].prompts[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Giải thích' }));
    expect(select).toHaveBeenCalledWith(card.items[0].prompts[1]);
  });
});

it('bounds returned rows and keeps continuation separate', () => {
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
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Xem tiếp' }));
  expect(select).toHaveBeenCalledWith({
    intent: 'CONTINUE',
    label: 'Xem tiếp',
    prompt: 'Xem tiếp công nợ quá hạn.',
  });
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
          items: [
            {
              customerName: card.items[0].customerName,
              invoiceNumber: card.items[0].invoiceNumber,
              remainingAmount: card.items[0].remainingAmount,
              dueDate: card.items[0].dueDate,
              prompts: card.items[0].prompts,
              riskScore: 75,
              riskBand: 'HIGH',
              reasons: ['Có tranh chấp đang mở'],
            },
          ],
        },
        {
          kind: 'UNUSUAL_PAYMENT',
          title: 'Thanh toán bất thường',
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
it('disables contextual actions', () => {
  const select = vi.fn();
  render(
    <CopilotInsightCards
      cards={[{ ...card }]}
      promptsDisabled
      onPromptSelect={select}
    />,
  );
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Xem lịch sử thanh toán' })[0],
  );
  expect(select).not.toHaveBeenCalled();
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
it('passes the explain prompt object for risk and unusual cards', () => {
  const select = vi.fn();
  const riskExplain = {
    intent: 'EXPLAIN' as const,
    label: 'Giải thích',
    prompt:
      'Giải thích khoản phải thu của khách hàng "An Phát", hóa đơn "HD-001" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại.',
  };
  const unusualExplain = {
    intent: 'EXPLAIN' as const,
    label: 'Giải thích',
    prompt:
      'Giải thích khoản thanh toán bất thường của hóa đơn "HD-999" trong thẻ thông tin trên.',
  };
  render(
    <CopilotInsightCards
      cards={[
        {
          kind: 'RISK',
          title: 'Rủi ro công nợ',
          items: [
            {
              customerName: 'An Phát',
              invoiceNumber: 'HD-001',
              remainingAmount: 13000000,
              dueDate: '2026-12-01T00:00:00Z',
              prompts: [riskExplain],
              riskScore: 75,
              riskBand: 'HIGH',
              reasons: ['Có tranh chấp đang mở'],
            },
          ],
        },
        {
          kind: 'UNUSUAL_PAYMENT',
          title: 'Thanh toán bất thường',
          warnings: [],
          items: [
            {
              kind: 'SHORTFALL',
              customerName: 'Bình An',
              invoiceNumber: 'HD-999',
              description:
                'Đã thanh toán 9.000.000 VNĐ, còn thiếu 1.000.000 VNĐ.',
              prompts: [unusualExplain],
            },
          ],
        },
      ]}
      onPromptSelect={select}
    />,
  );
  const explainButtons = screen.getAllByRole('button', {
    name: 'Giải thích',
  });
  fireEvent.click(explainButtons[0]);
  expect(select).toHaveBeenCalledWith(riskExplain);
  fireEvent.click(explainButtons[1]);
  expect(select).toHaveBeenCalledWith(unusualExplain);
});
it('offers an explanation for a warnings-only unusual card', () => {
  const select = vi.fn();
  render(
    <CopilotInsightCards
      cards={[
        {
          kind: 'UNUSUAL_PAYMENT',
          title: 'Thanh toán bất thường',
          warnings: ['Chưa đọc được dữ liệu thanh toán.'],
          items: [],
        },
      ]}
      onPromptSelect={select}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Giải thích' }));
  expect(select).toHaveBeenCalledWith({
    intent: 'EXPLAIN',
    label: 'Giải thích',
    prompt:
      'Giải thích vì sao chưa xác định được thanh toán bất thường từ dữ liệu hiện có: nêu rõ loại dữ liệu còn thiếu.',
  });
});
