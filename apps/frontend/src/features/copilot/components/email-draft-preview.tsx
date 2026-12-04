import { Copy, Mail } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createEmailPreviewDocument } from '@/lib/email-preview-document';
import { cn } from '@/lib/utils';

// The draft body is stored as a single-line HTML string, so the code tab
// would render as one long unreadable row. Break it before block-level tags
// and between tags so the markup reads as a document.
function formatHtmlForDisplay(html: string): string {
  return html
    .replace(/>\s*</g, '>\n<')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function EmailDraftPreview({
  subject,
  recipientEmail,
  bodyHtml,
  compact = false,
}: {
  subject: string;
  recipientEmail: string;
  bodyHtml: string;
  compact?: boolean;
}) {
  const [mode, setMode] = useState<'preview' | 'code'>('preview');

  async function copyHtml() {
    try {
      await navigator.clipboard.writeText(bodyHtml);
      toast.success('Đã sao chép nội dung email.');
    } catch {
      toast.error('Không thể sao chép nội dung email.');
    }
  }

  return (
    <Card
      className={cn(
        'overflow-hidden rounded-xl border-border/70 bg-background shadow-none',
        compact ? 'border-0 bg-transparent p-0' : 'border-border/70',
      )}
    >
      {!compact && (
        <CardHeader className="gap-3 border-b border-border/70 bg-muted/20 px-4 py-3 pb-3">
          <CardTitle className="break-words text-base leading-snug">
            {subject}
          </CardTitle>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Mail aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">Email nhắc thanh toán</p>
              <p className="text-[11px] font-medium text-muted-foreground">
                Đến
              </p>
              <p className="break-all text-xs text-muted-foreground">
                Gửi tới {recipientEmail}
              </p>
            </div>
          </div>
        </CardHeader>
      )}
      <CardContent className={cn('px-4 pb-4 pt-3', compact && 'p-0')}>
        {compact && (
          <div className="mb-3 overflow-hidden rounded-xl border border-border/70 bg-muted/20">
            <div className="flex min-w-0 items-start gap-3 px-3 py-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Mail aria-hidden="true" className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="break-words text-sm font-semibold leading-snug">
                  {subject}
                </p>
                <p className="mt-1 text-[11px] font-medium text-muted-foreground">
                  Đến
                </p>
                <p className="break-all text-xs text-muted-foreground">
                  Gửi tới {recipientEmail}
                </p>
              </div>
            </div>
          </div>
        )}
        <Tabs
          value={mode}
          onValueChange={(value) => setMode(value as 'preview' | 'code')}
        >
          <div className="flex items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="preview">Xem trước</TabsTrigger>
              <TabsTrigger value="code">Xem mã</TabsTrigger>
            </TabsList>
            {mode === 'code' && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void copyHtml()}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                Sao chép
              </Button>
            )}
          </div>
          <TabsContent value="preview" className="mt-3">
            <div
              data-testid="email-preview-surface"
              className="overflow-hidden rounded-xl border border-border/70 bg-white p-2 shadow-sm sm:p-3"
            >
              <iframe
                title="Xem trước email"
                sandbox=""
                srcDoc={createEmailPreviewDocument(bodyHtml)}
                className={cn(
                  'block w-full rounded-lg border border-border/70 bg-white',
                  compact ? 'h-36 sm:h-40' : 'h-72 sm:h-80',
                )}
              />
            </div>
          </TabsContent>
          <TabsContent value="code">
            <pre className="max-h-64 overflow-auto rounded-md border bg-muted p-3 text-xs leading-relaxed">
              <code>{formatHtmlForDisplay(bodyHtml)}</code>
            </pre>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
