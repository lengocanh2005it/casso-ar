import { Bold, Italic, Link, List } from 'lucide-react';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUpdateCopilotDraft } from '../api/use-copilot-drafts';
import type { CopilotDraft } from '../types';

export function DraftEditDialog({
  draft,
  open,
  onOpenChange,
}: {
  draft: CopilotDraft | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [subject, setSubject] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<
    'subject' | 'bodyHtml' | null
  >(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const [isBodyEmpty, setIsBodyEmpty] = useState(true);
  const update = useUpdateCopilotDraft();

  const setEditorNode = useCallback(
    (node: HTMLDivElement | null) => {
      editorRef.current = node;
      if (node && open) {
        node.innerHTML = draft?.bodyHtml ?? '';
      }
    },
    [draft?.bodyHtml, open],
  );

  useEffect(() => {
    if (!open) return;
    setSubject(draft?.subject ?? '');
    setBodyHtml(draft?.bodyHtml ?? '');
    const parsedBody = new DOMParser().parseFromString(
      draft?.bodyHtml ?? '',
      'text/html',
    );
    setIsBodyEmpty(!(parsedBody.body.textContent ?? '').trim());
    setValidationError(null);
    setInvalidField(null);
  }, [open, draft]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;

    if (!subject.trim()) {
      setValidationError('Vui lòng nhập tiêu đề trước khi lưu.');
      setInvalidField('subject');
      subjectRef.current?.focus();
      return;
    }
    if (!(editorRef.current?.textContent ?? '').trim()) {
      setValidationError('Vui lòng nhập nội dung email trước khi lưu.');
      setInvalidField('bodyHtml');
      editorRef.current?.focus();
      return;
    }

    setValidationError(null);
    setInvalidField(null);
    update.mutate(
      { id: draft.id, input: { subject, bodyHtml } },
      {
        onSuccess: () => {
          toast.success('Đã cập nhật bản nháp.');
          onOpenChange(false);
        },
        onError: () =>
          toast.error('Không thể cập nhật bản nháp. Vui lòng thử lại.'),
      },
    );
  }

  function applyFormat(command: 'bold' | 'italic' | 'insertUnorderedList') {
    editorRef.current?.focus();
    document.execCommand?.(command, false, undefined);
    const nextBodyHtml = editorRef.current?.innerHTML ?? '';
    setBodyHtml(nextBodyHtml);
    setIsBodyEmpty(!(editorRef.current?.textContent ?? '').trim());
  }

  function insertLink() {
    const href = window.prompt('Nhập địa chỉ liên kết');
    if (!href?.trim()) return;

    let url: URL;
    try {
      url = new URL(href.trim());
    } catch {
      toast.error('Địa chỉ liên kết không hợp lệ.');
      return;
    }
    if (!['http:', 'https:', 'mailto:'].includes(url.protocol)) {
      toast.error('Chỉ hỗ trợ liên kết web hoặc email.');
      return;
    }

    editorRef.current?.focus();
    document.execCommand?.('createLink', false, url.href);
    const nextBodyHtml = editorRef.current?.innerHTML ?? '';
    setBodyHtml(nextBodyHtml);
    setIsBodyEmpty(!(editorRef.current?.textContent ?? '').trim());
  }

  function handleEditorInput() {
    const nextBodyHtml = editorRef.current?.innerHTML ?? '';
    setBodyHtml(nextBodyHtml);
    setIsBodyEmpty(!(editorRef.current?.textContent ?? '').trim());
    if (invalidField === 'bodyHtml') {
      setInvalidField(null);
      setValidationError(null);
    }
  }

  const editorAccessibilityProps = {
    role: 'textbox' as const,
    'aria-label': 'Nội dung email',
    'aria-multiline': true,
    'aria-invalid': invalidField === 'bodyHtml',
    'aria-describedby': validationError ? 'draft-edit-error' : undefined,
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overscroll-contain">
        <DialogHeader>
          <DialogTitle>Sửa bản nháp email</DialogTitle>
          <DialogDescription>
            Chỉnh sửa tiêu đề và nội dung của bản nháp email nhắc thanh toán.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <div className="space-y-4">
            <Label className="block space-y-2">
              <span className="block">Tiêu đề</span>
              <Input
                ref={subjectRef}
                name="subject"
                autoComplete="off"
                aria-invalid={invalidField === 'subject'}
                aria-describedby={
                  validationError ? 'draft-edit-error' : undefined
                }
                value={subject}
                onChange={(event) => {
                  setSubject(event.target.value);
                  if (invalidField === 'subject') {
                    setInvalidField(null);
                    setValidationError(null);
                  }
                }}
              />
            </Label>
            <div className="space-y-2">
              <span className="block text-sm font-medium">Nội dung email</span>
              <div
                aria-label="Định dạng nội dung email"
                className="flex flex-wrap items-center gap-1 rounded-t-md border border-b-0 bg-muted/40 p-1"
                role="toolbar"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="In đậm"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyFormat('bold')}
                >
                  <Bold aria-hidden="true" className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="In nghiêng"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyFormat('italic')}
                >
                  <Italic aria-hidden="true" className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Danh sách"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyFormat('insertUnorderedList')}
                >
                  <List aria-hidden="true" className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Thêm liên kết"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={insertLink}
                >
                  <Link aria-hidden="true" className="size-4" />
                </Button>
              </div>
              <div className="relative">
                {isBodyEmpty && (
                  <span className="pointer-events-none absolute left-3 top-3 text-sm text-muted-foreground">
                    Nhập nội dung email…
                  </span>
                )}
                <div
                  ref={setEditorNode}
                  contentEditable
                  {...editorAccessibilityProps}
                  className="min-h-40 rounded-b-md border bg-background px-3 py-3 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onInput={handleEditorInput}
                  suppressContentEditableWarning
                />
              </div>
            </div>
            {validationError && (
              <p
                id="draft-edit-error"
                role="alert"
                className="text-sm text-destructive"
              >
                {validationError}
              </p>
            )}
          </div>
          <DialogFooter className="mt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? 'Đang lưu…' : 'Lưu'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
