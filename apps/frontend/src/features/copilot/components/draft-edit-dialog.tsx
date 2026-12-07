import { Bold, Italic, Link, List } from 'lucide-react';
import type { FormEvent } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { TooltipLabel } from '@/components/shared/tooltip-label';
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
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
  const savedSelectionRef = useRef<Range | null>(null);
  const [isBodyEmpty, setIsBodyEmpty] = useState(true);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkHref, setLinkHref] = useState('');
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    insertUnorderedList: false,
  });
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
    setLinkOpen(false);
    setLinkHref('');
  }, [open, draft]);

  function saveSelection() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !editorRef.current) return;
    if (editorRef.current.contains(selection.anchorNode)) {
      savedSelectionRef.current = selection.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    const range = savedSelectionRef.current;
    if (!range) return;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  function updateToolbarState() {
    setActiveFormats({
      bold: document.queryCommandState?.('bold') ?? false,
      italic: document.queryCommandState?.('italic') ?? false,
      insertUnorderedList:
        document.queryCommandState?.('insertUnorderedList') ?? false,
    });
  }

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
    updateToolbarState();
    const nextBodyHtml = editorRef.current?.innerHTML ?? '';
    setBodyHtml(nextBodyHtml);
    setIsBodyEmpty(!(editorRef.current?.textContent ?? '').trim());
  }

  function insertLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const href = linkHref;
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
    restoreSelection();
    document.execCommand?.('createLink', false, url.href);
    setLinkOpen(false);
    setLinkHref('');
    const nextBodyHtml = editorRef.current?.innerHTML ?? '';
    setBodyHtml(nextBodyHtml);
    setIsBodyEmpty(!(editorRef.current?.textContent ?? '').trim());
    updateToolbarState();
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
      <DialogContent className="max-h-[90vh] overflow-y-auto overscroll-contain sm:max-w-2xl">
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
                <TooltipLabel label="In đậm">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="In đậm"
                    aria-pressed={activeFormats.bold}
                    className="aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      saveSelection();
                    }}
                    onClick={() => applyFormat('bold')}
                  >
                    <Bold aria-hidden="true" className="size-4" />
                  </Button>
                </TooltipLabel>
                <TooltipLabel label="In nghiêng">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="In nghiêng"
                    aria-pressed={activeFormats.italic}
                    className="aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      saveSelection();
                    }}
                    onClick={() => applyFormat('italic')}
                  >
                    <Italic aria-hidden="true" className="size-4" />
                  </Button>
                </TooltipLabel>
                <TooltipLabel label="Danh sách">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Danh sách"
                    aria-pressed={activeFormats.insertUnorderedList}
                    className="aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      saveSelection();
                    }}
                    onClick={() => applyFormat('insertUnorderedList')}
                  >
                    <List aria-hidden="true" className="size-4" />
                  </Button>
                </TooltipLabel>
                <Popover open={linkOpen} onOpenChange={setLinkOpen}>
                  <TooltipLabel label="Thêm liên kết">
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Thêm liên kết"
                        onMouseDown={(event) => {
                          event.preventDefault();
                          saveSelection();
                        }}
                      >
                        <Link aria-hidden="true" className="size-4" />
                      </Button>
                    </PopoverTrigger>
                  </TooltipLabel>
                  <PopoverContent className="p-3" align="start">
                    <form className="space-y-3" onSubmit={insertLink}>
                      <div className="space-y-1.5">
                        <Label htmlFor="draft-link-url">Địa chỉ liên kết</Label>
                        <Input
                          id="draft-link-url"
                          type="url"
                          inputMode="url"
                          placeholder="https://…"
                          value={linkHref}
                          onChange={(event) => setLinkHref(event.target.value)}
                          autoFocus
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setLinkOpen(false)}
                        >
                          Hủy
                        </Button>
                        <Button type="submit" size="sm">
                          Thêm liên kết
                        </Button>
                      </div>
                    </form>
                  </PopoverContent>
                </Popover>
              </div>
              <div className="relative">
                {isBodyEmpty && (
                  <span className="pointer-events-none absolute left-3 top-3 text-sm text-muted-foreground">
                    Nhập nội dung email…
                  </span>
                )}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: contenteditable is the visual email editor */}
                <div
                  ref={setEditorNode}
                  {...editorAccessibilityProps}
                  contentEditable
                  className="max-h-[38vh] min-h-48 overflow-y-auto rounded-b-md border bg-background px-3 py-3 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onInput={handleEditorInput}
                  onKeyUp={updateToolbarState}
                  onMouseUp={updateToolbarState}
                  onFocus={updateToolbarState}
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
