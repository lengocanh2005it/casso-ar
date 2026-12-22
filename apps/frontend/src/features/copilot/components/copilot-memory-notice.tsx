import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import {
  useCopilotMemories,
  useUndoCopilotMemory,
} from '../api/use-copilot-memories';
import type { CopilotMemoryChange } from '../types';

const LABELS: Record<CopilotMemoryChange['outcome'], string> = {
  CREATED: 'Đã ghi nhớ',
  RENEWED: 'Đã gia hạn ghi nhớ',
  REPLACED: 'Đã thay',
};

/** Says what a turn saved to memory, right under the answer that saved it. */
export function CopilotMemoryNotice({
  change,
}: {
  change: CopilotMemoryChange;
}) {
  const noticeRef = useRef<HTMLDivElement>(null);
  const canUndo = change.outcome !== 'RENEWED';
  const memories = useCopilotMemories(canUndo);
  const undo = useUndoCopilotMemory();
  // While refetching, the cached list may predate this very entry.
  const isGone =
    canUndo &&
    !!memories.data &&
    !memories.isFetching &&
    !memories.data.items.some((item) => item.id === change.memoryId);
  const label = change.customerName
    ? `${LABELS[change.outcome]} (${change.customerName})`
    : LABELS[change.outcome];
  const content =
    change.outcome === 'REPLACED' && change.previousContent
      ? `${change.previousContent} → ${change.content}`
      : change.content;

  return (
    <div
      ref={noticeRef}
      tabIndex={-1}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground outline-none"
    >
      <p className="min-w-0 wrap-anywhere">{`${label}: ${content}`}</p>
      {isGone && <span>(không còn hiệu lực)</span>}
      {canUndo && !isGone && (
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto p-0 text-xs"
          aria-label={`Hoàn tác ghi nhớ: ${change.content}`}
          disabled={undo.isPending}
          onClick={() =>
            // The button disappears once undone; keep keyboard focus here.
            undo.mutate(change.memoryId, {
              onSuccess: () => noticeRef.current?.focus(),
            })
          }
        >
          {undo.isPending ? 'Đang hoàn tác…' : 'Hoàn tác'}
        </Button>
      )}
    </div>
  );
}
