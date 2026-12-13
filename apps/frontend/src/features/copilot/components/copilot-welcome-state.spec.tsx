import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CopilotAttentionCard } from '../types';
import { CopilotWelcomeState } from './copilot-welcome-state';

const base = {
  count: null,
  customerName: null,
  invoiceNumber: null,
  remainingAmount: null,
  dueDate: null,
  riskScore: null,
  riskBand: null,
  reasons: [],
};

const READY_CARDS: CopilotAttentionCard[] = [
  {
    ...base,
    kind: 'EXCEPTION_QUEUE',
    status: 'ready',
    count: 3,
    prompt:
      'Có bao nhiêu khoản chuyển tiền trong Exception Queue đang chờ xử lý?',
  },
  {
    ...base,
    kind: 'LARGEST_OVERDUE',
    status: 'ready',
    customerName: 'An Phát',
    invoiceNumber: 'HD-001',
    remainingAmount: 5000000,
    dueDate: '2026-12-01T00:00:00.000Z',
    prompt: 'Phân tích khoản quá hạn lớn nhất: An Phát, HD-001.',
  },
  {
    ...base,
    kind: 'TOP_RISK',
    status: 'ready',
    customerName: 'Bình Minh',
    invoiceNumber: 'HD-002',
    remainingAmount: 3000000,
    dueDate: '2026-12-05T00:00:00.000Z',
    riskScore: 75,
    riskBand: 'HIGH',
    reasons: ['Quá hạn 10 ngày'],
    prompt: 'Phân tích khoản rủi ro cao nhất: Bình Minh.',
  },
];

describe('CopilotWelcomeState', () => {
  it('renders ready attention cards and fills the composer on click without sending', () => {
    const onSuggestionClick = vi.fn();
    render(
      <CopilotWelcomeState
        cards={READY_CARDS}
        onSuggestionClick={onSuggestionClick}
      />,
    );

    expect(screen.getByText(/3 khoản chờ xử lý/i)).toBeInTheDocument();
    expect(screen.getByText(/An Phát/)).toBeInTheDocument();
    expect(screen.getByText(/Bình Minh/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /quá hạn lớn nhất/i }));

    expect(onSuggestionClick).toHaveBeenCalledWith(
      'Phân tích khoản quá hạn lớn nhất: An Phát, HD-001.',
    );
  });

  it('renders empty state per card instead of buttons', () => {
    const cards: CopilotAttentionCard[] = READY_CARDS.map((card) => ({
      ...card,
      status: 'empty',
    }));
    render(<CopilotWelcomeState cards={cards} onSuggestionClick={vi.fn()} />);

    expect(
      screen.queryByRole('button', { name: /quá hạn lớn nhất/i }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText(/chưa có/i).length).toBeGreaterThan(0);
  });

  it('shows an error card without breaking the ready cards', () => {
    const cards: CopilotAttentionCard[] = READY_CARDS.map((card) =>
      card.kind === 'LARGEST_OVERDUE' ? { ...card, status: 'error' } : card,
    );
    render(<CopilotWelcomeState cards={cards} onSuggestionClick={vi.fn()} />);

    expect(screen.getByText(/không tải được/i)).toBeInTheDocument();
    expect(screen.getByText(/Bình Minh/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /quá hạn lớn nhất/i }),
    ).not.toBeInTheDocument();
  });

  it('uses generic titles for empty cards instead of blank names', () => {
    const cards: CopilotAttentionCard[] = READY_CARDS.map((card) => ({
      ...card,
      status: 'empty',
    }));
    render(<CopilotWelcomeState cards={cards} onSuggestionClick={vi.fn()} />);

    expect(screen.getByText('Quá hạn lớn nhất')).toBeInTheDocument();
    expect(screen.queryByText(/Quá hạn lớn nhất:/)).not.toBeInTheDocument();
  });

  it('shows a whole-request error when the cards query itself failed', () => {
    render(
      <CopilotWelcomeState
        hasError
        cards={undefined}
        onSuggestionClick={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/không tải được việc cần xử lý/i),
    ).toBeInTheDocument();
  });

  it('disables ready cards when composing is blocked', () => {
    render(
      <CopilotWelcomeState
        cards={READY_CARDS}
        cardsDisabled
        onSuggestionClick={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: /quá hạn lớn nhất/i }),
    ).toBeDisabled();
  });

  it('shows a loading state while cards are fetching', () => {
    render(
      <CopilotWelcomeState
        isLoading
        cards={undefined}
        onSuggestionClick={vi.fn()}
      />,
    );

    expect(screen.getByText(/đang tải/i)).toBeInTheDocument();
  });

  it('does not create a nested scroll region on small screens', () => {
    const { container } = render(
      <CopilotWelcomeState cards={READY_CARDS} onSuggestionClick={vi.fn()} />,
    );

    expect(container.firstChild).toHaveClass(
      'overflow-y-auto',
      'max-sm:overflow-visible',
    );
    expect(container.firstChild).not.toHaveClass('max-h-full');
  });
});
