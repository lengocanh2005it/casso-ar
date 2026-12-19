import { MessageSquare, Pin, Plus, Search, X } from 'lucide-react';
import { useMemo } from 'react';
import { TooltipLabel } from '@/components/shared/tooltip-label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { PinnedPrompt } from '../api/copilot-api';
import type { CopilotConversationSummary } from '../types';

const UNTITLED_CONVERSATION_LABEL = 'Cuộc trò chuyện không tên';

function isSameCalendarDay(first: Date, second: Date) {
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

function conversationGroup(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Trước đó';

  const today = new Date();
  if (isSameCalendarDay(date, today)) return 'Hôm nay';

  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (isSameCalendarDay(date, yesterday)) return 'Hôm qua';

  return 'Trước đó';
}

export function CopilotHistorySidebar({
  conversations,
  activeConversationId,
  isLoading,
  onSelect,
  onNewChat,
  onClose,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  search = '',
  onSearchChange,
  pinnedPrompts = [],
  onPinnedSelect,
  onUnpin,
}: {
  conversations: CopilotConversationSummary[];
  activeConversationId: string;
  isLoading: boolean;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onClose?: () => void;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
  search?: string;
  onSearchChange?: (value: string) => void;
  pinnedPrompts?: PinnedPrompt[];
  onPinnedSelect?: (content: string) => void;
  onUnpin?: (id: string) => void;
}) {
  const groupedConversations = useMemo(() => {
    const groups = new Map<string, CopilotConversationSummary[]>();

    for (const conversation of conversations) {
      const group = conversationGroup(
        conversation.lastMessageAt || conversation.createdAt,
      );
      const items = groups.get(group) ?? [];
      items.push(conversation);
      groups.set(group, items);
    }

    return ['Hôm nay', 'Hôm qua', 'Trước đó']
      .map((label) => ({ label, items: groups.get(label) ?? [] }))
      .filter((group) => group.items.length > 0);
  }, [conversations]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border bg-muted/20 px-3 py-3">
        <span className="text-xs font-semibold uppercase tracking-[0.06em] text-primary">
          Lịch sử trò chuyện
        </span>
        <div className="flex items-center gap-1">
          <TooltipLabel label="Cuộc trò chuyện mới">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onNewChat}
              aria-label="Cuộc trò chuyện mới"
              className="transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out motion-reduce:transition-none"
            >
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          </TooltipLabel>
          {onClose && (
            <TooltipLabel label="Đóng lịch sử trò chuyện">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Đóng lịch sử trò chuyện"
                className="transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out motion-reduce:transition-none"
              >
                <X aria-hidden="true" className="size-4" />
              </Button>
            </TooltipLabel>
          )}
        </div>
      </div>
      {(isLoading || conversations.length > 0 || search) && (
        <div className="border-b border-border px-3 py-2">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              name="copilot-history-search"
              type="search"
              autoComplete="off"
              aria-label="Tìm trong lịch sử trò chuyện"
              className="h-8 bg-background pl-8 text-sm"
              placeholder="Tìm cuộc trò chuyện…"
              value={search}
              onChange={(event) => onSearchChange?.(event.target.value)}
            />
          </div>
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {pinnedPrompts.length > 0 && (
          <section aria-label="Câu hỏi đã ghim" className="space-y-1 pb-1">
            <h3 className="flex items-center gap-1 px-2.5 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              <Pin aria-hidden="true" className="size-3" />
              Câu hỏi đã ghim
            </h3>
            {pinnedPrompts.map((prompt) => (
              <div key={prompt.id} className="group flex items-center gap-1">
                <TooltipLabel label={prompt.content}>
                  <button
                    type="button"
                    onClick={() => onPinnedSelect?.(prompt.content)}
                    className="block min-w-0 flex-1 truncate rounded-md border border-transparent px-2.5 py-2 text-left text-sm text-foreground/90 transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
                  >
                    {prompt.content}
                  </button>
                </TooltipLabel>
                {onUnpin && (
                  <TooltipLabel label="Bỏ ghim câu hỏi này">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Bỏ ghim câu hỏi này"
                      onClick={() => onUnpin(prompt.id)}
                      className="size-8 shrink-0 text-muted-foreground opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </Button>
                  </TooltipLabel>
                )}
              </div>
            ))}
          </section>
        )}
        {isLoading && conversations.length === 0 && (
          <div
            role="status"
            aria-label="Đang tải lịch sử trò chuyện"
            className="space-y-2 p-2"
          >
            <span className="sr-only">Đang tải…</span>
            {[
              'history-skeleton-1',
              'history-skeleton-2',
              'history-skeleton-3',
              'history-skeleton-4',
            ].map((skeletonId, index) => (
              <div
                key={skeletonId}
                className="flex items-center gap-2 rounded-md border border-transparent px-2.5 py-2.5"
              >
                <Skeleton className="size-2 rounded-full" />
                <Skeleton
                  className={cn('h-4', index % 2 === 0 ? 'w-4/5' : 'w-3/5')}
                />
              </div>
            ))}
          </div>
        )}
        {!isLoading && conversations.length === 0 && !search && (
          <div className="motion-safe:animate-fade-up motion-reduce:animate-none flex h-full items-center justify-center px-4 text-center">
            <div>
              <div className="mx-auto mb-3 flex size-9 items-center justify-center rounded-xl bg-muted text-primary">
                <MessageSquare aria-hidden="true" className="size-4" />
              </div>
              <p className="text-sm font-medium text-foreground">
                Chưa có cuộc trò chuyện
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Đặt câu hỏi đầu tiên để bắt đầu.
              </p>
            </div>
          </div>
        )}
        {!isLoading && search && groupedConversations.length === 0 && (
          <p className="motion-safe:animate-fade-up motion-reduce:animate-none px-2 py-8 text-center text-xs text-muted-foreground">
            Không tìm thấy cuộc trò chuyện phù hợp.
          </p>
        )}
        {groupedConversations.map((group) => (
          <section
            key={group.label}
            aria-label={group.label}
            className="space-y-1"
          >
            <h3 className="px-2.5 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              {group.label}
            </h3>
            {group.items.map((conversation) => {
              const title = conversation.title || UNTITLED_CONVERSATION_LABEL;
              const isActive = conversation.id === activeConversationId;
              return (
                <TooltipLabel key={conversation.id} label={title}>
                  <button
                    type="button"
                    onClick={() => onSelect(conversation.id)}
                    aria-current={isActive ? 'true' : undefined}
                    className={cn(
                      'block w-full truncate rounded-md border border-transparent px-2.5 py-2.5 text-left text-sm text-foreground/90 transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                      isActive &&
                        'border-border bg-muted font-medium text-foreground',
                    )}
                  >
                    {title}
                  </button>
                </TooltipLabel>
              );
            })}
          </section>
        ))}
        {hasMore && onLoadMore && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full"
            disabled={isLoadingMore}
            onClick={onLoadMore}
          >
            Xem thêm
          </Button>
        )}
      </div>
    </div>
  );
}
