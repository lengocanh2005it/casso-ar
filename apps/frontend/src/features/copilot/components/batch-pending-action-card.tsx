import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useUpdateCopilotDraft } from '../api/use-copilot-drafts';
import type { CopilotMessageDraft, CopilotPendingAction } from '../types';
import { EmailDraftPreview } from './email-draft-preview';

export interface BatchPendingActionItem {
  action: CopilotPendingAction;
  draft?: CopilotMessageDraft;
}

function formatAmount(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amount)} VND`;
}

function formatDueDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

function BatchDraftRow({
  item,
  selected,
  busy,
  error,
  onToggle,
}: {
  item: BatchPendingActionItem;
  selected: boolean;
  busy: boolean;
  error?: string;
  onToggle: (checked: boolean) => void;
}) {
  const { action, draft } = item;
  const customerName =
    action.payload.customerName ?? action.receivableLabel ?? 'Khoản phải thu';
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(draft?.subject ?? '');
  const [bodyHtml, setBodyHtml] = useState(draft?.bodyHtml ?? '');
  const updateDraft = useUpdateCopilotDraft();

  function saveDraft() {
    if (!draft) return;
    if (!subject.trim() || !bodyHtml.trim()) {
      toast.error('Vui lòng nhập tiêu đề và nội dung email.');
      return;
    }
    updateDraft.mutate(
      { id: draft.draftId, input: { subject: subject.trim(), bodyHtml } },
      {
        onSuccess: () => {
          toast.success('Đã lưu bản nháp.');
          setEditing(false);
        },
        onError: () => toast.error('Không lưu được bản nháp.'),
      },
    );
  }

  function cancelEditing() {
    setSubject(draft?.subject ?? '');
    setBodyHtml(draft?.bodyHtml ?? '');
    setEditing(false);
  }

  return (
    <li className="space-y-2 rounded-lg border border-border/70 bg-background p-3">
      <div className="flex items-start gap-2">
        <Checkbox
          className="mt-0.5"
          checked={selected}
          disabled={busy}
          aria-label={`Chọn ${customerName}`}
          onCheckedChange={(checked) => onToggle(checked === true)}
        />
        <div className="min-w-0 flex-1">
          <p className="font-medium">{customerName}</p>
          <p className="text-xs text-muted-foreground">
            <span>Số hóa đơn: </span>
            <span>{action.payload.invoiceNumber ?? '—'}</span>
            <span> · </span>
            <span>Số tiền còn lại: </span>
            <span>
              {action.payload.remainingAmount !== undefined
                ? formatAmount(action.payload.remainingAmount)
                : '—'}
            </span>
            <span> · </span>
            <span>Hạn thanh toán: </span>
            <span>
              {action.payload.dueDate
                ? formatDueDate(action.payload.dueDate)
                : '—'}
            </span>
          </p>
        </div>
        {draft && !editing && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setEditing(true)}
          >
            Sửa bản nháp
          </Button>
        )}
      </div>

      {draft ? (
        <EmailDraftPreview
          compact
          subject={subject}
          recipientEmail={draft.recipientEmail}
          bodyHtml={bodyHtml}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          Không xem được bản nháp email.
        </p>
      )}

      {editing && draft && (
        <div className="space-y-2">
          <div className="space-y-1">
            <Label htmlFor={`batch-subject-${draft.draftId}`}>Tiêu đề</Label>
            <Input
              id={`batch-subject-${draft.draftId}`}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`batch-body-${draft.draftId}`}>
              Nội dung email (HTML)
            </Label>
            <Textarea
              id={`batch-body-${draft.draftId}`}
              rows={5}
              value={bodyHtml}
              onChange={(event) => setBodyHtml(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={updateDraft.isPending}
              onClick={saveDraft}
            >
              {updateDraft.isPending && (
                <LoaderCircle
                  aria-hidden="true"
                  className="animate-spin motion-reduce:animate-none"
                />
              )}
              Lưu bản nháp
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={updateDraft.isPending}
              onClick={cancelEditing}
            >
              Hủy sửa
            </Button>
          </div>
        </div>
      )}

      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
    </li>
  );
}

export function BatchPendingActionCard({
  items,
  busy,
  errors,
  onConfirm,
  onCancelRemaining,
}: {
  items: BatchPendingActionItem[];
  busy: boolean;
  errors?: Record<string, string>;
  onConfirm: (actionIds: string[]) => void;
  onCancelRemaining: () => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(items.map((item) => item.action.id)),
  );
  const selectedItems = items.filter((item) => selectedIds.has(item.action.id));
  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const someSelected = selectedItems.length > 0 && !allSelected;

  function toggleItem(actionId: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(actionId);
      else next.delete(actionId);
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    setSelectedIds(
      checked ? new Set(items.map((item) => item.action.id)) : new Set(),
    );
  }

  return (
    <Card className="border-primary/20 bg-primary/[0.03] shadow-none dark:border-primary/30">
      <CardHeader className="flex-row items-center gap-2 space-y-0">
        <CircleAlert
          aria-hidden="true"
          className="size-4 shrink-0 text-primary"
        />
        <CardTitle className="text-sm">
          Xác nhận gửi email nhắc thanh toán hàng loạt ({items.length} bản nháp)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex items-center gap-2 text-xs font-medium">
          <Checkbox
            checked={
              allSelected ? true : someSelected ? 'indeterminate' : false
            }
            disabled={busy || items.length === 0}
            aria-label="Chọn tất cả"
            onCheckedChange={(checked) => toggleAll(checked === true)}
          />
          <span>Chọn tất cả</span>
        </div>
        <ul className="space-y-2">
          {items.map((item) => (
            <BatchDraftRow
              key={item.action.id}
              item={item}
              selected={selectedIds.has(item.action.id)}
              busy={busy}
              error={errors?.[item.action.id]}
              onToggle={(checked) => toggleItem(item.action.id, checked)}
            />
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={busy || selectedItems.length === 0}
            onClick={() =>
              onConfirm(selectedItems.map((item) => item.action.id))
            }
          >
            {busy && (
              <LoaderCircle
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {busy
              ? 'Đang gửi…'
              : `Xác nhận gửi đã chọn (${selectedItems.length})`}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || items.length === 0}
            onClick={onCancelRemaining}
          >
            Hủy các mục còn lại
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Bạn cần xác nhận trong 10 phút. Sau thời gian này, email sẽ hết hiệu
          lực.
        </p>
      </CardContent>
    </Card>
  );
}
