import { useId, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type {
  CopilotInsightCard,
  CopilotInsightPrompt,
  CopilotOverdueInsightItem,
  CopilotRiskInsightItem,
  CopilotUnusualInsightItem,
} from '../types';

interface CopilotInsightCardsProps {
  cards: CopilotInsightCard[];
  onPromptSelect?: (prompt: string) => void;
  promptsDisabled?: boolean;
  canSendManual?: boolean;
}

const date = (value: string) =>
  Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
        new Date(value),
      )
    : '';

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
const text = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim();
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter(text) : [];
const nonnegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
function isPrompt(value: unknown): value is CopilotInsightPrompt {
  return (
    object(value) &&
    (value.intent === 'PAYMENT_HISTORY' ||
      value.intent === 'DRAFT_REMINDER' ||
      value.intent === 'CONTINUE') &&
    text(value.label) &&
    text(value.prompt)
  );
}
const readPrompts = (value: unknown): CopilotInsightPrompt[] =>
  Array.isArray(value) ? value.filter(isPrompt) : [];
function readOverdue(value: unknown): CopilotOverdueInsightItem | null {
  if (
    !object(value) ||
    !text(value.customerName) ||
    !(
      value.invoiceNumber === null || typeof value.invoiceNumber === 'string'
    ) ||
    !nonnegative(value.remainingAmount) ||
    !text(value.dueDate) ||
    !date(value.dueDate) ||
    !nonnegative(value.overdueDays)
  )
    return null;
  return {
    customerName: value.customerName,
    invoiceNumber: value.invoiceNumber,
    remainingAmount: value.remainingAmount,
    dueDate: value.dueDate,
    overdueDays: value.overdueDays,
    prompts: readPrompts(value.prompts),
  };
}
function readRisk(value: unknown): CopilotRiskInsightItem | null {
  const base = readOverdue(value);
  if (
    !base ||
    !object(value) ||
    !nonnegative(value.riskScore) ||
    value.riskScore > 100 ||
    !(
      value.riskBand === 'HIGH' ||
      value.riskBand === 'MEDIUM' ||
      value.riskBand === 'LOW'
    )
  )
    return null;
  return {
    ...base,
    riskScore: value.riskScore,
    riskBand: value.riskBand,
    reasons: strings(value.reasons),
  };
}
function readUnusual(value: unknown): CopilotUnusualInsightItem | null {
  if (
    !object(value) ||
    !(
      value.kind === 'SHORTFALL' ||
      value.kind === 'NEAR_DUPLICATE' ||
      value.kind === 'HISTORICAL_LATE'
    ) ||
    !(value.customerName === null || typeof value.customerName === 'string') ||
    !(
      value.invoiceNumber === null || typeof value.invoiceNumber === 'string'
    ) ||
    !text(value.description)
  )
    return null;
  return {
    kind: value.kind,
    customerName: value.customerName,
    invoiceNumber: value.invoiceNumber,
    description: value.description,
    prompts: readPrompts(value.prompts),
  };
}
function readCard(value: unknown): CopilotInsightCard | null {
  if (!object(value) || !Array.isArray(value.items)) return null;
  const base = {
    title: text(value.title) ? value.title : 'Thông tin công nợ',
    recordedAt: text(value.recordedAt) ? value.recordedAt : '',
  };
  if (value.kind === 'OVERDUE') {
    const items = value.items
      .map(readOverdue)
      .filter((item) => item !== null)
      .slice(0, 10);
    return items.length
      ? {
          ...base,
          kind: 'OVERDUE',
          items,
          continuationPrompt:
            isPrompt(value.continuationPrompt) &&
            value.continuationPrompt.intent === 'CONTINUE'
              ? value.continuationPrompt
              : null,
        }
      : null;
  }
  if (value.kind === 'RISK') {
    const items = value.items
      .map(readRisk)
      .filter((item) => item !== null)
      .slice(0, 10);
    return items.length ? { ...base, kind: 'RISK', items } : null;
  }
  if (value.kind === 'UNUSUAL_PAYMENT') {
    const items = value.items
      .map(readUnusual)
      .filter((item) => item !== null)
      .slice(0, 10);
    const warnings = strings(value.warnings);
    return items.length || warnings.length
      ? { ...base, kind: 'UNUSUAL_PAYMENT', items, warnings }
      : null;
  }
  return null;
}

function InsightCard({
  card,
  onPromptSelect,
  promptsDisabled = false,
  canSendManual = false,
}: Omit<CopilotInsightCardsProps, 'cards'> & { card: CopilotInsightCard }) {
  const [expanded, setExpanded] = useState(false);
  const rowsId = useId();
  const items: (
    | CopilotOverdueInsightItem
    | CopilotRiskInsightItem
    | CopilotUnusualInsightItem
  )[] = card.items;
  const snapshot = Number.isFinite(Date.parse(card.recordedAt))
    ? new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(card.recordedAt))
    : '';
  const actions = (prompts: CopilotInsightPrompt[]) => (
    <div className="flex min-w-0 flex-wrap gap-2">
      {prompts
        .filter((prompt) => canSendManual || prompt.intent !== 'DRAFT_REMINDER')
        .map((prompt) => (
          <Button
            key={prompt.intent}
            variant="outline"
            size="sm"
            className="h-auto min-h-9 max-w-full whitespace-normal text-left"
            disabled={promptsDisabled || !onPromptSelect}
            onClick={() => onPromptSelect?.(prompt.prompt)}
          >
            {prompt.label}
          </Button>
        ))}
    </div>
  );
  return (
    <Card className="min-w-0 shadow-none">
      <CardHeader className="px-4">
        <CardTitle className="break-words text-sm">{card.title}</CardTitle>
        <p className="text-xs text-muted-foreground">
          {card.items.length} kết quả trả về
          {snapshot && ` · Dữ liệu tại thời điểm trả lời: ${snapshot}`}
        </p>
      </CardHeader>
      <CardContent className="min-w-0 space-y-3 px-4">
        <div id={rowsId} className="min-w-0 space-y-3">
          {(expanded ? items : items.slice(0, 3)).map((item, row) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: Snapshot row order is immutable and business labels may repeat.
              key={`${card.kind}-${row}`}
              className="min-w-0 space-y-2 border-t pt-3 text-sm [overflow-wrap:anywhere]"
            >
              <p className="font-medium">
                {item.customerName ?? 'Chưa xác định khách hàng'}
              </p>
              {item.invoiceNumber && (
                <p className="text-muted-foreground">{item.invoiceNumber}</p>
              )}
              {'remainingAmount' in item && (
                <>
                  <p className="font-semibold tabular-nums">
                    {new Intl.NumberFormat('vi-VN').format(
                      item.remainingAmount,
                    )}{' '}
                    VNĐ
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Hạn thanh toán {date(item.dueDate)} · Quá hạn{' '}
                    {item.overdueDays} ngày
                  </p>
                </>
              )}
              {'riskBand' in item && (
                <>
                  <Badge
                    variant={
                      item.riskBand === 'HIGH' ? 'destructive' : 'secondary'
                    }
                  >
                    {
                      {
                        HIGH: 'Rủi ro cao',
                        MEDIUM: 'Rủi ro trung bình',
                        LOW: 'Rủi ro thấp',
                      }[item.riskBand]
                    }{' '}
                    · {item.riskScore}/100
                  </Badge>
                  <ul className="list-inside list-disc">
                    {item.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </>
              )}
              {'description' in item && (
                <>
                  <Badge variant="outline">
                    {
                      {
                        SHORTFALL: 'Thanh toán thiếu',
                        NEAR_DUPLICATE: 'Giao dịch gần trùng',
                        HISTORICAL_LATE: 'Thanh toán chậm hơn lịch sử',
                      }[item.kind]
                    }
                  </Badge>
                  <p>{item.description}</p>
                </>
              )}
              {actions(item.prompts)}
            </div>
          ))}
        </div>
        {card.items.length > 3 && (
          <Button
            variant="ghost"
            size="sm"
            className="min-h-9"
            aria-expanded={expanded}
            aria-controls={rowsId}
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? 'Thu gọn' : 'Xem thêm'}
          </Button>
        )}
        {card.kind === 'UNUSUAL_PAYMENT' && card.warnings.length > 0 && (
          <aside
            aria-label="Cảnh báo dữ liệu"
            className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm"
          >
            <ul className="space-y-1">
              {card.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </aside>
        )}
        {card.kind === 'OVERDUE' && card.continuationPrompt && (
          <>
            <p className="text-xs text-muted-foreground">Còn kết quả khác</p>
            {actions([card.continuationPrompt])}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function CopilotInsightCards({
  cards,
  ...props
}: CopilotInsightCardsProps) {
  const usable = Array.isArray(cards)
    ? cards.map(readCard).filter((card) => card !== null)
    : [];
  if (!usable.length) return null;
  return (
    <section aria-label="Thông tin công nợ" className="min-w-0 space-y-3">
      {usable.map((card, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: Persisted tool-call positions are stable within a message.
        <InsightCard key={`${card.kind}-${index}`} card={card} {...props} />
      ))}
    </section>
  );
}
