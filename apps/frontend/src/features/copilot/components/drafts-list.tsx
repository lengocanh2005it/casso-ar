import {
  CircleAlert,
  FilePenLine,
  MoreHorizontal,
  Search,
  SearchX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusSurface } from '@/components/ui/status-surface';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import {
  COPILOT_DRAFTS_PAGE_SIZE,
  useConfirmCopilotDraft,
  useCopilotDrafts,
  useDeleteCopilotDraft,
  useReopenCopilotDraft,
} from '../api/use-copilot-drafts';
import type { CopilotDraft, CopilotDraftStatus } from '../types';
import { DRAFT_LANGUAGE_OPTIONS, DRAFT_TONE_OPTIONS } from '../types';
import { DraftEditDialog } from './draft-edit-dialog';
import { EmailDraftPreview } from './email-draft-preview';

const STATUS_LABEL: Record<CopilotDraftStatus, string> = {
  DRAFTED: 'Bản nháp',
  PENDING: 'Chờ bạn xác nhận',
  CONFIRMED: 'Đã gửi',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Đã hết hạn',
};

// Reopen, edit, and delete share the same eligibility rule (#171):
// a draft is mutable only when it has no live/sent pending action.
const MUTABLE_STATUSES: CopilotDraftStatus[] = [
  'DRAFTED',
  'CANCELLED',
  'EXPIRED',
];

export function DraftsList({ canSendManual }: { canSendManual: boolean }) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 250);
  const { data, isError, isLoading, isPlaceholderData, refetch } =
    useCopilotDrafts(page, undefined, debouncedSearch.trim() || undefined);
  const reopen = useReopenCopilotDraft();
  const confirm = useConfirmCopilotDraft();
  const deleteDraft = useDeleteCopilotDraft();
  const [editingDraft, setEditingDraft] = useState<CopilotDraft | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [deleteDialogDraftId, setDeleteDialogDraftId] = useState<string | null>(
    null,
  );
  const [deletingDraftId, setDeletingDraftId] = useState<string | null>(null);
  const [actionMenuDraftId, setActionMenuDraftId] = useState<string | null>(
    null,
  );
  const totalPages = Math.max(
    1,
    Math.ceil((data?.total ?? 0) / COPILOT_DRAFTS_PAGE_SIZE),
  );
  const isEmptyPage = (data?.items ?? []).length === 0;
  const isSearching = Boolean(debouncedSearch.trim());

  // A new keyword is a new result set: start at its first page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetting on keyword change is the whole point
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Deleting the last row of a trailing page (or any page drifting out of
  // range) leaves an empty page: step back instead of stranding the panel. A
  // failed page keeps its retry, a placeholder still belongs to the previous
  // page, and an empty list is empty everywhere — none of them may clamp.
  const total = data?.total ?? 0;
  useEffect(() => {
    if (isEmptyPage && page > 1 && !isError && !isPlaceholderData && total > 0)
      setPage(Math.min(page - 1, totalPages));
  }, [isEmptyPage, isError, isPlaceholderData, page, total, totalPages]);

  const loadingState = (
    <div
      aria-label="Đang tải bản nháp email"
      className="space-y-3"
      role="status"
    >
      {['draft-skeleton-1', 'draft-skeleton-2'].map((skeletonId) => (
        <div
          key={skeletonId}
          className="space-y-3 rounded-xl border border-muted/80 p-3 sm:p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <div className="flex items-start gap-3 rounded-xl border px-3 py-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
          <Skeleton className="h-40 w-full rounded-lg" />
          <div className="flex justify-end gap-2 border-t pt-3">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-9" />
          </div>
        </div>
      ))}
    </div>
  );

  if (isLoading) return loadingState;

  if (isError) {
    return (
      <StatusSurface
        tone="danger"
        aria-label="Không thể tải bản nháp email"
        className="motion-safe:animate-fade-up motion-reduce:animate-none flex flex-wrap items-center justify-between gap-3"
        role="alert"
      >
        <span className="flex items-center gap-2">
          <CircleAlert aria-hidden="true" className="size-4" />
          Không thể tải bản nháp email.
        </span>
        <div className="flex shrink-0 gap-2">
          {page > 1 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPage(page - 1)}
            >
              Trang trước
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            Thử lại
          </Button>
        </div>
      </StatusSurface>
    );
  }

  // The empty page is about to clamp back: show the loader rather than flash
  // "no drafts" at someone who still has rows on an earlier page. Rows kept
  // from the previous page still render, so this only catches the empty case.
  // With no drafts at all there is nothing to clamp to: show the empty state.
  if (isEmptyPage && (page > 1 || isPlaceholderData) && total > 0) {
    return loadingState;
  }

  const items = data?.items ?? [];

  if (items.length === 0 && isSearching) {
    return (
      <div className="space-y-3">
        <SearchInput value={search} onChange={setSearch} />
        <div
          className="motion-safe:animate-fade-up motion-reduce:animate-none flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 p-5 text-center text-sm text-muted-foreground"
          aria-label="Không tìm thấy bản nháp phù hợp"
          role="status"
        >
          <SearchX aria-hidden="true" className="size-5 text-primary" />
          <p className="font-medium text-foreground">
            Không tìm thấy bản nháp phù hợp.
          </p>
          <p className="max-w-xs text-xs leading-5">
            Thử tiêu đề email, tên khách hàng hoặc số hóa đơn khác.
          </p>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="space-y-3">
        <SearchInput value={search} onChange={setSearch} />
        <div
          className="motion-safe:animate-fade-up motion-reduce:animate-none flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed bg-muted/20 p-5 text-center text-sm text-muted-foreground"
          aria-label="Chưa có bản nháp email nào"
          role="status"
        >
          <FilePenLine aria-hidden="true" className="size-5 text-primary" />
          <p className="font-medium text-foreground">
            Chưa có bản nháp email nào.
          </p>
          <p className="max-w-xs text-xs leading-5">
            Email Copilot soạn sẽ xuất hiện tại đây để bạn xem lại trước khi
            gửi.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="motion-safe:animate-fade-up motion-reduce:animate-none space-y-3">
      <SearchInput value={search} onChange={setSearch} />
      {items.map((draft) => {
        const isDeleting = deletingDraftId === draft.id;
        const choiceLabel = `${
          DRAFT_TONE_OPTIONS.find((option) => option.value === draft.tone)
            ?.label ?? 'Mặc định'
        } · ${
          DRAFT_LANGUAGE_OPTIONS.find(
            (option) => option.value === draft.language,
          )?.label ?? 'Mặc định'
        }`;

        return (
          <Card
            key={draft.id}
            className="gap-3 rounded-xl border-muted/80 p-3 shadow-none sm:p-4"
          >
            <CardHeader className="flex items-center justify-between gap-3 px-0 pb-0">
              <span className="text-xs font-medium text-muted-foreground">
                Email nhắc thanh toán
                <span className="block font-normal">{choiceLabel}</span>
              </span>
              <Badge variant="secondary">{STATUS_LABEL[draft.status]}</Badge>
            </CardHeader>
            <CardContent className="space-y-3 px-0 pt-0 text-sm">
              <EmailDraftPreview
                subject={draft.subject}
                recipientEmail={draft.recipientEmail}
                bodyHtml={draft.bodyHtml}
                compact
              />
              {canSendManual && (
                <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                  <div className="flex flex-wrap gap-2">
                    {draft.status === 'PENDING' && draft.pendingActionId && (
                      <Button
                        size="sm"
                        disabled={confirm.isPending}
                        onClick={() => {
                          if (!draft.pendingActionId) return;
                          confirm.mutate(draft.pendingActionId, {
                            onSuccess: () =>
                              toast.success('Đã gửi email nhắc thanh toán.'),
                            onError: () =>
                              toast.error(
                                'Không thể gửi email nhắc thanh toán. Vui lòng thử lại.',
                              ),
                          });
                        }}
                      >
                        Xác nhận gửi
                      </Button>
                    )}
                    {MUTABLE_STATUSES.includes(draft.status) && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={reopen.isPending}
                        onClick={() => {
                          reopen.mutate(draft.id, {
                            onError: () =>
                              toast.error(
                                'Không thể chuẩn bị email. Vui lòng thử lại.',
                              ),
                          });
                        }}
                      >
                        Gửi để xác nhận
                      </Button>
                    )}
                  </div>
                  {MUTABLE_STATUSES.includes(draft.status) && (
                    <Popover
                      open={actionMenuDraftId === draft.id}
                      onOpenChange={(open) =>
                        setActionMenuDraftId(open ? draft.id : null)
                      }
                    >
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Thao tác với ${draft.subject}`}
                          disabled={deletingDraftId !== null}
                        >
                          <MoreHorizontal
                            aria-hidden="true"
                            className="size-4"
                          />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-36 p-1" align="end">
                        <Button
                          type="button"
                          variant="ghost"
                          className="w-full justify-start"
                          onClick={() => {
                            setEditingDraft(draft);
                            setEditDialogOpen(true);
                            setActionMenuDraftId(null);
                          }}
                        >
                          Sửa bản nháp
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="w-full justify-start text-destructive hover:text-destructive"
                          onClick={() => {
                            setDeleteDialogDraftId(draft.id);
                            setActionMenuDraftId(null);
                          }}
                        >
                          Xóa bản nháp
                        </Button>
                      </PopoverContent>
                    </Popover>
                  )}
                  {MUTABLE_STATUSES.includes(draft.status) && (
                    <AlertDialog
                      open={deleteDialogDraftId === draft.id}
                      onOpenChange={(open) => {
                        if (deletingDraftId !== null) return;
                        setDeleteDialogDraftId(open ? draft.id : null);
                      }}
                    >
                      <AlertDialogContent className="overscroll-contain">
                        <AlertDialogHeader>
                          <AlertDialogTitle>Xóa bản nháp?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Thao tác này không thể hoàn tác.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Hủy</AlertDialogCancel>
                          <AlertDialogAction
                            disabled={isDeleting}
                            onClick={(event) => {
                              event.preventDefault();
                              setDeletingDraftId(draft.id);
                              deleteDraft.mutate(draft.id, {
                                onSuccess: () => {
                                  setDeletingDraftId(null);
                                  setDeleteDialogDraftId(null);
                                  toast.success('Đã xóa bản nháp.');
                                  // The last row of a trailing page leaves the
                                  // page empty; step back to a page with rows.
                                  if (items.length === 1 && page > 1) {
                                    setPage(page - 1);
                                  }
                                },
                                onError: () => {
                                  setDeletingDraftId(null);
                                  toast.error(
                                    'Không thể xóa bản nháp. Vui lòng thử lại.',
                                  );
                                },
                              });
                            }}
                          >
                            {isDeleting ? 'Đang xóa…' : 'Xác nhận'}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
      {total > COPILOT_DRAFTS_PAGE_SIZE && (
        <nav
          aria-label="Phân trang bản nháp"
          className="flex items-center justify-between gap-2"
        >
          <p className="tabular-nums text-xs text-muted-foreground">
            Trang {page}/{totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage(Math.max(1, page - 1))}
            >
              Trước
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </Button>
          </div>
        </nav>
      )}
      <DraftEditDialog
        draft={editingDraft}
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
      />
    </div>
  );
}

function SearchInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        name="copilot-drafts-search"
        type="search"
        autoComplete="off"
        aria-label="Tìm trong bản nháp email"
        className="h-8 bg-background pl-8 text-sm"
        placeholder="Tìm theo tiêu đề, khách hàng, số hóa đơn…"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
