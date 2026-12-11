import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  useRegenerateCopilotDraft,
  useUpdateCopilotDraft,
} from '../api/use-copilot-drafts';
import type { CopilotDraft, CopilotDraftRegeneration } from '../types';
import {
  DRAFT_CHOICE_DEFAULT_VALUE,
  DRAFT_LANGUAGE_OPTIONS,
  DRAFT_TONE_OPTIONS,
} from '../types';
import {
  DraftRegenerationDiff,
  htmlToPlainText,
  isRegenerationUnchanged,
} from './draft-regeneration-diff';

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
  const [toneChoice, setToneChoice] = useState<DraftTone | null>(null);
  const [languageChoice, setLanguageChoice] = useState<DraftLanguage | null>(
    null,
  );
  const [proposal, setProposal] = useState<CopilotDraftRegeneration | null>(
    null,
  );
  const [baseline, setBaseline] = useState<{
    subject: string;
    bodyHtml: string;
    appliedChoice: {
      tone: DraftTone | null;
      language: DraftLanguage | null;
    } | null;
  } | null>(null);
  const [appliedChoice, setAppliedChoice] = useState<{
    tone: DraftTone | null;
    language: DraftLanguage | null;
  } | null>(null);
  const [unchangedNotice, setUnchangedNotice] = useState(false);
  const update = useUpdateCopilotDraft();
  const regenerate = useRegenerateCopilotDraft();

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
    setToneChoice(draft?.tone ?? null);
    setLanguageChoice(draft?.language ?? null);
    setProposal(null);
    setBaseline(null);
    setAppliedChoice(null);
    setUnchangedNotice(false);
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

  function handleRegenerate() {
    if (!draft) return;
    const currentBodyHtml = editorRef.current?.innerHTML ?? bodyHtml;
    const activeBaseline = baseline ?? {
      subject,
      bodyHtml: currentBodyHtml,
      appliedChoice,
    };
    if (!baseline) setBaseline(activeBaseline);
    setUnchangedNotice(false);
    regenerate.mutate(
      { id: draft.id, input: { tone: toneChoice, language: languageChoice } },
      {
        onSuccess: (nextProposal) => {
          if (isRegenerationUnchanged(nextProposal, activeBaseline)) {
            setProposal(null);
            setUnchangedNotice(true);
            return;
          }
          setProposal(nextProposal);
        },
        onError: () =>
          toast.error('Không tạo lại được bản nháp. Vui lòng thử lại.'),
      },
    );
  }

  function handleKeepCurrent() {
    if (!baseline) return;
    setSubject(baseline.subject);
    setBodyHtml(baseline.bodyHtml);
    if (editorRef.current) editorRef.current.innerHTML = baseline.bodyHtml;
    setIsBodyEmpty(!htmlToPlainText(baseline.bodyHtml).trim());
    setToneChoice(
      baseline.appliedChoice
        ? baseline.appliedChoice.tone
        : (draft?.tone ?? null),
    );
    setLanguageChoice(
      baseline.appliedChoice
        ? baseline.appliedChoice.language
        : (draft?.language ?? null),
    );
    setProposal(null);
    setBaseline(null);
    setAppliedChoice(baseline.appliedChoice);
    setUnchangedNotice(false);
  }

  function handleUseProposal() {
    if (!proposal) return;
    setSubject(proposal.subject);
    setBodyHtml(proposal.bodyHtml);
    if (editorRef.current) editorRef.current.innerHTML = proposal.bodyHtml;
    setIsBodyEmpty(!htmlToPlainText(proposal.bodyHtml).trim());
    setToneChoice(proposal.tone);
    setLanguageChoice(proposal.language);
    setAppliedChoice({ tone: proposal.tone, language: proposal.language });
    setProposal(null);
    setBaseline(null);
    setUnchangedNotice(false);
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
      {
        id: draft.id,
        input: {
          subject,
          bodyHtml,
          ...(appliedChoice
            ? { tone: appliedChoice.tone, language: appliedChoice.language }
            : {}),
        },
      },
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
    setAppliedChoice(null);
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
    setAppliedChoice(null);
    setIsBodyEmpty(!(editorRef.current?.textContent ?? '').trim());
    updateToolbarState();
  }

  function handleEditorInput() {
    const nextBodyHtml = editorRef.current?.innerHTML ?? '';
    setBodyHtml(nextBodyHtml);
    setAppliedChoice(null);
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
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="draft-tone-select">Giọng điệu nháp</Label>
                <Select
                  value={toneChoice ?? DRAFT_CHOICE_DEFAULT_VALUE}
                  onValueChange={(value) => {
                    const next =
                      DRAFT_TONE_OPTIONS.find(
                        (option) =>
                          (option.value ?? DRAFT_CHOICE_DEFAULT_VALUE) ===
                          value,
                      )?.value ?? null;
                    setToneChoice(next);
                    setUnchangedNotice(false);
                    if (appliedChoice && appliedChoice.tone !== next) {
                      setAppliedChoice(null);
                    }
                  }}
                >
                  <SelectTrigger
                    id="draft-tone-select"
                    aria-label="Giọng điệu nháp"
                    className="w-44"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRAFT_TONE_OPTIONS.map((option) => (
                      <SelectItem
                        key={option.label}
                        value={option.value ?? DRAFT_CHOICE_DEFAULT_VALUE}
                      >
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="draft-language-select">Ngôn ngữ nháp</Label>
                <Select
                  value={languageChoice ?? DRAFT_CHOICE_DEFAULT_VALUE}
                  onValueChange={(value) => {
                    const next =
                      DRAFT_LANGUAGE_OPTIONS.find(
                        (option) =>
                          (option.value ?? DRAFT_CHOICE_DEFAULT_VALUE) ===
                          value,
                      )?.value ?? null;
                    setLanguageChoice(next);
                    setUnchangedNotice(false);
                    if (appliedChoice && appliedChoice.language !== next) {
                      setAppliedChoice(null);
                    }
                  }}
                >
                  <SelectTrigger
                    id="draft-language-select"
                    aria-label="Ngôn ngữ nháp"
                    className="w-44"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRAFT_LANGUAGE_OPTIONS.map((option) => (
                      <SelectItem
                        key={option.label}
                        value={option.value ?? DRAFT_CHOICE_DEFAULT_VALUE}
                      >
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={
                  regenerate.isPending ||
                  !draft ||
                  draft.status === 'PENDING' ||
                  draft.status === 'CONFIRMED'
                }
                onClick={handleRegenerate}
              >
                {regenerate.isPending
                  ? 'Đang tạo lại…'
                  : 'Tạo lại với lựa chọn này'}
              </Button>
            </div>
            {unchangedNotice && (
              <p role="status" className="text-sm text-muted-foreground">
                Nội dung không đổi so với bản hiện tại.
              </p>
            )}
            {proposal && baseline && (
              <div className="space-y-2">
                <DraftRegenerationDiff
                  baselineSubject={baseline.subject}
                  baselineBodyText={htmlToPlainText(baseline.bodyHtml)}
                  proposalSubject={proposal.subject}
                  proposalBodyText={htmlToPlainText(proposal.bodyHtml)}
                />
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleKeepCurrent}
                  >
                    Giữ bản hiện tại
                  </Button>
                  <Button type="button" onClick={handleUseProposal}>
                    Dùng bản mới
                  </Button>
                </div>
              </div>
            )}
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
                  setAppliedChoice(null);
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
