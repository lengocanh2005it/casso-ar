import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CopilotHistorySidebar } from './copilot-history-sidebar';

const CONVERSATIONS = [
  { id: 'c1', title: 'Hỏi về công nợ ABC', createdAt: '', lastMessageAt: '' },
  {
    id: 'c2',
    title: 'Soạn email nhắc thanh toán',
    createdAt: '',
    lastMessageAt: '',
  },
];

describe('CopilotHistorySidebar', () => {
  it('highlights the active conversation and calls onSelect for another one', () => {
    const onSelect = vi.fn();
    render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={onSelect}
        onNewChat={vi.fn()}
      />,
    );

    expect(screen.getByText('Hỏi về công nợ ABC')).toHaveClass('bg-muted');
    fireEvent.click(screen.getByText('Soạn email nhắc thanh toán'));
    expect(onSelect).toHaveBeenCalledWith('c2');
  });

  it('calls onNewChat from the header button', () => {
    const onNewChat = vi.fn();
    render(
      <CopilotHistorySidebar
        conversations={[]}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={onNewChat}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /cuộc trò chuyện mới/i }),
    );
    expect(onNewChat).toHaveBeenCalled();
  });

  it('falls back to a named conversation when the title is empty', () => {
    render(
      <CopilotHistorySidebar
        conversations={[
          { id: 'c1', title: '', createdAt: '', lastMessageAt: '' },
        ]}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Cuộc trò chuyện không tên' }),
    ).toBeInTheDocument();
  });

  it('marks the active conversation with aria-current', () => {
    render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Hỏi về công nợ ABC' }),
    ).toHaveAttribute('aria-current', 'true');
    expect(
      screen.getByRole('button', { name: 'Soạn email nhắc thanh toán' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('gives conversation buttons a visible focus ring', () => {
    render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    const button = screen.getByRole('button', { name: 'Hỏi về công nợ ABC' });
    expect(button).toHaveClass('focus-visible:outline-none');
    expect(button).toHaveClass('focus-visible:ring-2');
    expect(button).toHaveClass('focus-visible:ring-ring');
    expect(button).toHaveClass(
      'transition-[background-color,border-color,color,box-shadow,transform]',
    );
  });

  it('announces the loading state', () => {
    render(
      <CopilotHistorySidebar
        conversations={[]}
        activeConversationId="c1"
        isLoading
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Đang tải…');
  });

  it('shows conversation-shaped skeletons while loading', () => {
    const { container } = render(
      <CopilotHistorySidebar
        conversations={[]}
        activeConversationId="c1"
        isLoading
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    expect(container.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(
      8,
    );
  });

  it('offers a load-more button only while more conversations remain', () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        hasMore
        onLoadMore={onLoadMore}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xem thêm' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        hasMore={false}
        onLoadMore={onLoadMore}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Xem thêm' })).toBeNull();
  });

  it('hides search when there is nothing to search', () => {
    render(
      <CopilotHistorySidebar
        conversations={[]}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole('textbox', {
        name: 'Tìm trong lịch sử trò chuyện',
      }),
    ).not.toBeInTheDocument();
  });

  it('reports the typed search term instead of filtering locally', () => {
    const onSearchChange = vi.fn();
    render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        search=""
        onSearchChange={onSearchChange}
      />,
    );

    fireEvent.change(
      screen.getByRole('searchbox', { name: 'Tìm trong lịch sử trò chuyện' }),
      { target: { value: 'email' } },
    );

    expect(onSearchChange).toHaveBeenCalledWith('email');
    // The list is the server's answer now: nothing is hidden locally.
    expect(screen.getByText('Hỏi về công nợ ABC')).toBeInTheDocument();
  });

  it('shows a no-results state for a search with no matches', () => {
    render(
      <CopilotHistorySidebar
        conversations={[]}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        search="không có gì"
        onSearchChange={vi.fn()}
      />,
    );

    expect(
      screen.getByText('Không tìm thấy cuộc trò chuyện phù hợp.'),
    ).toBeInTheDocument();
  });

  it('groups dated conversations by recency', () => {
    const today = new Date().toISOString();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    render(
      <CopilotHistorySidebar
        conversations={[
          {
            id: 'today',
            title: 'Hôm nay',
            createdAt: today,
            lastMessageAt: today,
          },
          {
            id: 'yesterday',
            title: 'Hôm qua',
            createdAt: yesterday.toISOString(),
            lastMessageAt: yesterday.toISOString(),
          },
        ]}
        activeConversationId="today"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    expect(screen.getByRole('region', { name: 'Hôm nay' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Hôm qua' })).toBeInTheDocument();
  });

  it('shows the load-more button as busy while the next page loads', () => {
    render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        hasMore
        isLoadingMore
        onLoadMore={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Xem thêm' })).toBeDisabled();
  });

  it('hides the header icons from assistive technology', () => {
    render(
      <CopilotHistorySidebar
        conversations={[]}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    for (const button of screen.getAllByRole('button')) {
      for (const svg of button.querySelectorAll('svg')) {
        expect(svg).toHaveAttribute('aria-hidden', 'true');
      }
    }
  });

  it('shows pinned prompts above the conversation groups and fills the composer on click', () => {
    const onPinnedSelect = vi.fn();
    render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        pinnedPrompts={[
          { id: 'p1', content: 'Công nợ quá hạn tháng này?', createdAt: '' },
        ]}
        onPinnedSelect={onPinnedSelect}
      />,
    );

    expect(
      screen.getByRole('region', { name: 'Câu hỏi đã ghim' }),
    ).toBeInTheDocument();
    const pinned = screen.getByRole('button', {
      name: 'Công nợ quá hạn tháng này?',
    });
    // Pinned section renders before the conversation groups.
    expect(
      pinned.compareDocumentPosition(
        screen.getByRole('region', { name: 'Trước đó' }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(pinned);
    expect(onPinnedSelect).toHaveBeenCalledWith('Công nợ quá hạn tháng này?');
  });

  it('unpins a prompt without selecting it', () => {
    const onPinnedSelect = vi.fn();
    const onUnpin = vi.fn();
    render(
      <CopilotHistorySidebar
        conversations={[]}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        pinnedPrompts={[
          { id: 'p1', content: 'Soạn nhắc cho khách VIP', createdAt: '' },
        ]}
        onPinnedSelect={onPinnedSelect}
        onUnpin={onUnpin}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Bỏ ghim câu hỏi này' }),
    );

    expect(onUnpin).toHaveBeenCalledWith('p1');
    expect(onPinnedSelect).not.toHaveBeenCalled();
  });

  it('omits the pinned section when nothing is pinned', () => {
    render(
      <CopilotHistorySidebar
        conversations={CONVERSATIONS}
        activeConversationId="c1"
        isLoading={false}
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole('region', { name: 'Câu hỏi đã ghim' }),
    ).not.toBeInTheDocument();
  });
});
