import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { MessageList } from './message-list';

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { role: 'OWNER' } }),
}));

describe('MessageList', () => {
  it('shows a decorative animated typing indicator while waiting for a reply', () => {
    const { container } = render(
      <MessageList messages={[]} isWaitingForResponse />,
    );

    expect(container.querySelectorAll('.animate-bounce')).toHaveLength(3);
    expect(screen.queryByText(/đang xử lý/i)).not.toBeInTheDocument();
    expect(
      container.querySelector('.motion-safe\\:animate-fade-up'),
    ).not.toBeNull();
  });

  it('animates the streaming reply in like a completed message', () => {
    const { container } = render(
      <MessageList messages={[]} streamingContent="Xin chào" />,
    );

    expect(
      container.querySelector('.motion-safe\\:animate-fade-up'),
    ).not.toBeNull();
  });

  it('animates each completed message into the conversation', () => {
    render(
      <MessageList
        messages={[
          {
            id: 'message-1',
            role: 'USER',
            content: 'Tìm công nợ quá hạn',
            createdAt: '2026-08-21T10:00:00Z',
          },
        ]}
      />,
    );

    expect(
      screen.getByText('Tìm công nợ quá hạn').parentElement?.parentElement,
    ).toHaveClass('motion-safe:animate-fade-up');
  });

  it('stays presentational: the wait is announced by the page, not the list', () => {
    render(<MessageList messages={[]} isWaitingForResponse isSending />);

    // The list only mounts once a question exists, so a status here would
    // arrive with its text already inside and could be missed entirely.
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    const log = screen.getByRole('log', { name: 'Cuộc trò chuyện Copilot' });
    expect(log.querySelectorAll('[role="status"]')).toHaveLength(0);
    expect(log).not.toHaveTextContent('Copilot đang trả lời…');
  });

  it('renders an EmailDraftPreview card for a message carrying a draft', () => {
    render(
      <MessageList
        messages={[
          {
            id: 'message-1',
            role: 'ASSISTANT',
            content: 'Đã tạo bản nháp cho bạn.',
            createdAt: '2026-08-21T10:00:00Z',
            drafts: [
              {
                draftId: 'draft-1',
                receivableId: 'rec-1',
                recipientEmail: 'ap@abc.vn',
                subject: 'Nhắc thanh toán',
                bodyHtml: '<p>Nội dung</p>',
                tone: null,
                language: null,
              },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByText('Đã tạo bản nháp cho bạn.')).toBeInTheDocument();
    expect(screen.getByText('Nhắc thanh toán')).toBeInTheDocument();
    expect(screen.getByText('Gửi tới ap@abc.vn')).toBeInTheDocument();
  });

  it('renders no draft card for a message without drafts', () => {
    render(
      <MessageList
        messages={[
          {
            id: 'message-1',
            role: 'ASSISTANT',
            content: 'Chào bạn.',
            createdAt: '2026-08-21T10:00:00Z',
          },
        ]}
      />,
    );

    expect(screen.queryByTitle('Xem trước email')).not.toBeInTheDocument();
  });

  it('exposes the conversation as one polite live log', () => {
    const { rerender } = render(
      <MessageList messages={[]} isSending={false} />,
    );

    const log = screen.getByRole('log', { name: 'Cuộc trò chuyện Copilot' });
    expect(log).toHaveAttribute('aria-live', 'polite');
    expect(log).toHaveAttribute('aria-busy', 'false');

    rerender(<MessageList messages={[]} isSending />);
    expect(log).toHaveAttribute('aria-busy', 'true');
  });

  it('does not nest a second live region inside the log', () => {
    render(<MessageList messages={[]} isWaitingForResponse isSending />);

    const log = screen.getByRole('log', { name: 'Cuộc trò chuyện Copilot' });
    expect(log.querySelectorAll('[aria-live]')).toHaveLength(0);
    expect(log.querySelectorAll('[role="status"]')).toHaveLength(0);
    expect(log.querySelectorAll('[role="img"]')).toHaveLength(0);
    expect(log).not.toHaveTextContent('Copilot đang trả lời…');
  });
});
it('renders insight cards together with prose, draft and partial feedback', () => {
  render(
    <MessageList
      messages={[
        {
          id: 'm1',
          role: 'ASSISTANT',
          content: 'Kết quả công nợ.',
          createdAt: '2026-12-03T10:00:00Z',
          isPartial: true,
          insightCards: [
            {
              kind: 'OVERDUE',
              title: 'Công nợ quá hạn',
              continuationPrompt: null,
              items: [
                {
                  customerName: 'An Phát',
                  invoiceNumber: 'HD-001',
                  remainingAmount: 1000000,
                  dueDate: '2026-12-01T00:00:00Z',
                  overdueDays: 2,
                  prompts: [],
                },
              ],
            },
          ],
          drafts: [
            {
              draftId: 'd1',
              receivableId: 'r1',
              recipientEmail: 'ap@example.test',
              subject: 'Nhắc thanh toán',
              bodyHtml: '<p>Nội dung</p>',
              tone: null,
              language: null,
            },
          ],
        },
      ]}
    />,
  );
  expect(
    screen.getByRole('region', { name: 'Thông tin công nợ' }),
  ).toBeVisible();
  expect(screen.getByText('Kết quả công nợ.')).toBeVisible();
  expect(screen.getByText('Nhắc thanh toán')).toBeVisible();
  expect(screen.getByText('Đã dừng')).toBeVisible();
});
it('keeps legacy prose usable when historical card metadata is not an array', () => {
  render(
    <MessageList
      messages={JSON.parse(
        JSON.stringify([
          {
            id: 'm1',
            role: 'ASSISTANT',
            content: 'Kết quả cũ.',
            createdAt: '2026-12-03T10:00:00Z',
            insightCards: { kind: 'OVERDUE' },
          },
        ]),
      )}
    />,
  );
  expect(screen.getByText('Kết quả cũ.')).toBeVisible();
  expect(
    screen.queryByRole('region', { name: 'Thông tin công nợ' }),
  ).not.toBeInTheDocument();
});

describe('MessageList turn extras', () => {
  const messages = [
    {
      id: 'old',
      role: 'ASSISTANT' as const,
      content: 'Trả lời cũ',
      createdAt: '2026-12-01T00:00:00Z',
      suggestions: ['Gợi ý cũ.'],
    },
    {
      id: 'new',
      role: 'ASSISTANT' as const,
      content: 'Trả lời mới',
      createdAt: '2026-12-02T00:00:00Z',
      suggestions: ['Gợi ý mới.'],
      references: [
        { type: 'CUSTOMER' as const, id: 'cus-1', label: 'An Phát' },
      ],
    },
  ];

  function renderList(isSending = false) {
    const onSuggestionSelect = vi.fn();
    render(
      <MemoryRouter>
        <MessageList
          messages={messages}
          isSending={isSending}
          onSuggestionSelect={onSuggestionSelect}
        />
      </MemoryRouter>,
    );
    return onSuggestionSelect;
  }

  it('shows suggestions only under the newest answer and fills the composer on click', () => {
    const onSuggestionSelect = renderList();

    expect(screen.getByText('Gợi ý mới.')).toBeInTheDocument();
    expect(screen.queryByText('Gợi ý cũ.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Gợi ý mới/ }));
    expect(onSuggestionSelect).toHaveBeenCalledWith('Gợi ý mới.');
  });

  it('drops the suggestions once a new turn starts', () => {
    renderList(true);

    expect(screen.queryByText('Gợi ý mới.')).not.toBeInTheDocument();
  });

  it('keeps the entity link on its answer with a readable label', () => {
    renderList();

    expect(screen.getByRole('link', { name: /An Phát/ })).toHaveAttribute(
      'href',
      '/customers/cus-1',
    );
  });
});
