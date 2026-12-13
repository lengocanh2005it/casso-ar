import { Bold, Italic, List } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TooltipLabel } from './tooltip-label';

interface EmailRichEditorProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function EmailRichEditor({
  id,
  value,
  onChange,
  placeholder = 'Nhập nội dung email…',
}: EmailRichEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [isEmpty, setIsEmpty] = useState(true);
  const [activeFormats, setActiveFormats] = useState({
    bold: false,
    italic: false,
    insertUnorderedList: false,
  });

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || document.activeElement === editor) return;
    editor.innerHTML = value;
    setIsEmpty(!(editor.textContent ?? '').trim());
  }, [value]);

  function updateToolbarState() {
    setActiveFormats({
      bold: document.queryCommandState?.('bold') ?? false,
      italic: document.queryCommandState?.('italic') ?? false,
      insertUnorderedList:
        document.queryCommandState?.('insertUnorderedList') ?? false,
    });
  }

  function applyFormat(command: 'bold' | 'italic' | 'insertUnorderedList') {
    editorRef.current?.focus();
    document.execCommand?.(command, false);
    const html = editorRef.current?.innerHTML ?? '';
    onChange(html);
    setIsEmpty(!(editorRef.current?.textContent ?? '').trim());
    updateToolbarState();
  }

  return (
    <div className="overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring">
      <div
        aria-label="Định dạng nội dung email"
        className="flex flex-wrap items-center gap-1 border-b bg-muted/40 p-1"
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
            onMouseDown={(event) => event.preventDefault()}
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
            onMouseDown={(event) => event.preventDefault()}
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
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => applyFormat('insertUnorderedList')}
          >
            <List aria-hidden="true" className="size-4" />
          </Button>
        </TooltipLabel>
        <span className="ml-2 text-xs text-muted-foreground">
          Soạn như email thông thường
        </span>
      </div>
      <div className="relative">
        {isEmpty && (
          <span className="pointer-events-none absolute top-3 right-3 left-3 text-sm text-muted-foreground">
            {placeholder}
          </span>
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: contenteditable needs rich text semantics */}
        <div
          ref={editorRef}
          id={id}
          role="textbox"
          aria-label="Nội dung email"
          aria-multiline="true"
          tabIndex={0}
          contentEditable
          className="min-h-64 max-h-[38vh] overflow-y-auto px-3 py-3 text-sm leading-6 outline-none"
          onInput={() => {
            const html = editorRef.current?.innerHTML ?? '';
            onChange(html);
            setIsEmpty(!(editorRef.current?.textContent ?? '').trim());
          }}
          onKeyUp={updateToolbarState}
          onMouseUp={updateToolbarState}
          onFocus={updateToolbarState}
          suppressContentEditableWarning
        />
      </div>
    </div>
  );
}
