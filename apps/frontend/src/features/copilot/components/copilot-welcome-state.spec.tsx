import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  CopilotAttentionCard,
  CopilotAttentionCardSource,
} from '../types';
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

function readyCard(
  overrides: Partial<CopilotAttentionCard>,
): CopilotAttentionCard {
  return {
    ...base,
    kind: 'EXCEPTION_QUEUE',
    status: 'ready',
    prompt: '',
    ...overrides,
  };
}

const READY_SOURCES: CopilotAttentionCardSource[] = [
  {
    kind: 'EXCEPTION_QUEUE',
    status: 'ready',
    card: readyCard({
      count: 3,
      prompt:
        'Có bao nhiêu khoản chuyển tiền trong Exception Queue đang chờ xử lý?',
    }),
  },
  {
    kind: 'LARGEST_OVERDUE',
    status: 'ready',
    card: readyCard({
      kind: 'LARGEST_OVERDUE',
      customerName: 'An Phát',
      invoiceNumber: 'HD-001',
      remainingAmount: 5000000,
      dueDate: '2026-12-01T00:00:00.000Z',
      prompt: 'Phân tích khoản quá hạn lớn nhất: An Phát, HD-001.',
    }),
  },
  {
    kind: 'TOP_RISK',
    status: 'ready',
    card: readyCard({
      kind: 'TOP_RISK',
      customerName: 'Bình Minh',
      invoiceNumber: 'HD-002',
      remainingAmount: 3000000,
      dueDate: '2026-12-05T00:00:00.000Z',
      riskScore: 75,
      riskBand: 'HIGH',
      reasons: ['Quá hạn 10 ngày'],
      prompt: 'Phân tích khoản rủi ro cao nhất: Bình Minh.',
    }),
  },
];

describe('CopilotWelcomeState', () => {
  it('renders ready attention cards and fills the composer on click without sending', () => {
    const onSuggestionClick = vi.fn();
    render(
      <CopilotWelcomeState
        sources={READY_SOURCES}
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

  it('renders empty state per card instead of buttons, with generic titles', () => {
    const sources: CopilotAttentionCardSource[] = READY_SOURCES.map(
      (source) => ({
        kind: source.kind,
        status: 'empty',
        card: source.card ? { ...source.card, status: 'empty' } : undefined,
      }),
    );
    render(
      <CopilotWelcomeState sources={sources} onSuggestionClick={vi.fn()} />,
    );

    expect(
      screen.queryByRole('button', { name: /quá hạn lớn nhất/i }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText(/chưa có/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Quá hạn lớn nhất')).toBeInTheDocument();
    expect(screen.queryByText(/Quá hạn lớn nhất:/)).not.toBeInTheDocument();
  });

  it('shows an error card without breaking the ready cards', () => {
    const sources: CopilotAttentionCardSource[] = READY_SOURCES.map((source) =>
      source.kind === 'LARGEST_OVERDUE'
        ? { kind: source.kind, status: 'error' as const }
        : source,
    );
    render(
      <CopilotWelcomeState sources={sources} onSuggestionClick={vi.fn()} />,
    );

    expect(screen.getByText(/không tải được/i)).toBeInTheDocument();
    expect(screen.getByText(/Bình Minh/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /quá hạn lớn nhất/i }),
    ).not.toBeInTheDocument();
  });

  it('keeps ready cards usable while another source is still loading', () => {
    const sources: CopilotAttentionCardSource[] = READY_SOURCES.map((source) =>
      source.kind === 'TOP_RISK'
        ? { kind: source.kind, status: 'loading' as const }
        : source,
    );
    render(
      <CopilotWelcomeState sources={sources} onSuggestionClick={vi.fn()} />,
    );

    expect(screen.getByText(/Bình Minh|đang tải/i)).toBeInTheDocument();
    expect(screen.getByText(/An Phát/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /quá hạn lớn nhất/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /rủi ro cao nhất/i }),
    ).not.toBeInTheDocument();
  });

  it('disables ready cards when composing is blocked', () => {
    render(
      <CopilotWelcomeState
        sources={READY_SOURCES}
        cardsDisabled
        onSuggestionClick={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: /quá hạn lớn nhất/i }),
    ).toBeDisabled();
  });

  it('does not create a nested scroll region on small screens', () => {
    const { container } = render(
      <CopilotWelcomeState
        sources={READY_SOURCES}
        onSuggestionClick={vi.fn()}
      />,
    );

    expect(container.firstChild).toHaveClass(
      'overflow-y-auto',
      'max-sm:overflow-visible',
    );
    expect(container.firstChild).not.toHaveClass('max-h-full');
  });

  // The workspace already draws one card; a second border inside it reads as
  // an empty box floating between two blank margins on a wide screen.
  it('sits on the workspace without a box of its own', () => {
    const { container } = render(
      <CopilotWelcomeState
        sources={READY_SOURCES}
        onSuggestionClick={vi.fn()}
      />,
    );

    expect(container.firstChild).not.toHaveClass('border');
  });
});
