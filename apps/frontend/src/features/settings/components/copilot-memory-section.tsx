import { Brain, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { SectionHeading } from '@/components/layout/section-heading';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { QueryError } from '@/components/ui/query-error';
import { Skeleton } from '@/components/ui/skeleton';
import type { CopilotMemory } from '@/features/copilot/api/copilot-memory-api';
import {
  useCopilotMemories,
  useDeleteAllCopilotMemories,
  useDeleteCopilotMemory,
} from '@/features/copilot/api/use-copilot-memories';
import { formatDate } from '@/lib/format';

function scopeLabel(memory: CopilotMemory): string {
  if (!memory.appliesToCustomer) return 'Áp dụng chung';
  return memory.customerName ?? 'Khách hàng bạn không còn được xem';
}

export function CopilotMemorySection() {
  const sectionRef = useRef<HTMLElement>(null);
  const query = useCopilotMemories();
  const remove = useDeleteCopilotMemory();
  const removeAll = useDeleteAllCopilotMemories();
  const isDeleting = remove.isPending || removeAll.isPending;
  const items = query.data?.items ?? [];
  // The button that was pressed leaves with its row, which would drop keyboard
  // focus back to the top of the page.
  const keepFocus = { onSuccess: () => sectionRef.current?.focus() };

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label="Ghi nhớ của Copilot"
      className="space-y-4 outline-none"
    >
      <SectionHeading
        icon={Brain}
        title="Copilot ghi nhớ"
        description="Những điều bạn đã nhờ Copilot nhớ, chỉ mình bạn thấy. Dùng trong mọi cuộc trò chuyện của bạn và khi soạn nháp nhắc thanh toán theo từng bước; không áp dụng khi viết lại nháp hoặc tạo nháp hàng loạt."
        action={
          items.length > 0 && (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm" disabled={isDeleting}>
                  Xoá tất cả
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Xoá tất cả ghi nhớ?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Copilot sẽ quên toàn bộ {items.length} ghi nhớ của bạn trong
                    tổ chức này. Bạn không thể khôi phục lại.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Hủy</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => removeAll.mutate(undefined, keepFocus)}
                  >
                    Xoá tất cả
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )
        }
      />
      {query.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : query.data ? (
        <Card>
          <CardContent className="space-y-3">
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Copilot chưa ghi nhớ điều gì. Trong khung chat, hãy nói “nhớ
                giúp tôi…” kèm điều bạn muốn Copilot nhớ.
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Đã dùng {`${items.length}/${query.data.limit}`} ghi nhớ. Mỗi
                  ghi nhớ hết hạn sau 180 ngày nếu bạn không nhắc lại.
                </p>
                <ul aria-label="Copilot ghi nhớ" className="divide-y">
                  {items.map((memory) => (
                    <li
                      key={memory.id}
                      className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm wrap-anywhere">
                          {memory.content}
                        </p>
                        <p className="text-xs text-muted-foreground wrap-anywhere">
                          {scopeLabel(memory)} · Hết hạn{' '}
                          {formatDate(memory.expiresAt)}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="shrink-0"
                        aria-label={`Xoá ghi nhớ: ${memory.content}`}
                        disabled={isDeleting}
                        onClick={() => remove.mutate(memory.id, keepFocus)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <QueryError
          message="Không thể tải ghi nhớ của Copilot."
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      )}
    </section>
  );
}
