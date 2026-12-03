import { formatInTimeZone } from 'date-fns-tz';
import type { CopilotMessageRecord } from '../application/conversation-repository.port';
import type {
  CopilotInsightCardDto,
  CopilotInsightPromptDto,
  CopilotOverdueInsightItemDto,
} from './dto/copilot-insight-card.dto';

const TIMEZONE = 'Asia/Ho_Chi_Minh';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function routingValues(
  value: unknown,
  result = new Set<string>(),
): Set<string> {
  if (Array.isArray(value)) {
    for (const entry of value) routingValues(entry, result);
  } else if (object(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (/^(id|.*Id|.*Ids)$/.test(key)) {
        if (typeof entry === 'string' && entry) result.add(entry);
        if (Array.isArray(entry)) {
          for (const id of entry)
            if (typeof id === 'string' && id) result.add(id);
        }
      }
      routingValues(entry, result);
    }
  }
  return result;
}

function clean(value: unknown, ids: Set<string>): string {
  if (typeof value !== 'string') return '';
  let text = value;
  for (const id of [...ids].sort((a, b) => b.length - a.length))
    text = text.split(id).join('');
  return text.replace(UUID, '').trim();
}

function money(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function iso(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) ||
    !Number.isFinite(Date.parse(value))
  )
    return false;
  const local = new Date(`${value.slice(0, 19)}Z`);
  return (
    Number.isFinite(local.getTime()) &&
    local.toISOString().slice(0, 19) === value.slice(0, 19)
  );
}

function prompts(
  customer: string,
  invoice: string | null,
  checkCurrent = false,
): CopilotInsightPromptDto[] {
  const context = `khách hàng ${JSON.stringify(customer)}${invoice ? `, hóa đơn ${JSON.stringify(invoice)}` : ''}`;
  return [
    {
      intent: 'PAYMENT_HISTORY',
      label: 'Xem lịch sử thanh toán',
      prompt: `Xem lịch sử thanh toán của ${context}.`,
    },
    {
      intent: 'DRAFT_REMINDER',
      label: 'Soạn email nhắc',
      prompt: `${checkCurrent ? 'Kiểm tra khoản phải thu hiện tại trước, sau đó soạn' : 'Soạn'} email nhắc thanh toán cho ${context}.`,
    },
  ];
}

function overdue(
  value: unknown,
  recordedAt: string,
  ids: Set<string>,
): CopilotOverdueInsightItemDto | null {
  if (
    !object(value) ||
    !money(value.remainingAmount) ||
    !iso(value.dueDate) ||
    !(value.invoiceNumber === null || typeof value.invoiceNumber === 'string')
  )
    return null;
  const customerName = clean(value.customerName, ids);
  if (!customerName) return null;
  const invoiceNumber = clean(value.invoiceNumber, ids) || null;
  const day = (date: string) =>
    Date.parse(`${formatInTimeZone(date, TIMEZONE, 'yyyy-MM-dd')}T00:00:00Z`);
  return {
    customerName,
    invoiceNumber,
    remainingAmount: value.remainingAmount,
    dueDate: value.dueDate,
    overdueDays: Math.max(
      0,
      Math.round((day(recordedAt) - day(value.dueDate)) / 86400000),
    ),
    prompts: prompts(customerName, invoiceNumber),
  };
}

export function toCopilotInsightCards(
  message: CopilotMessageRecord,
): CopilotInsightCardDto[] {
  if (
    message.role !== 'ASSISTANT' ||
    !Array.isArray(message.toolCalls) ||
    !Number.isFinite(message.createdAt.getTime())
  )
    return [];
  const recordedAt = message.createdAt.toISOString();
  const cards: CopilotInsightCardDto[] = [];
  for (const call of message.toolCalls) {
    if (
      !object(call) ||
      !object(call.output) ||
      !Array.isArray(call.output.items) ||
      'error' in call.output
    )
      continue;
    const ids = routingValues(call);
    if (call.name === 'findOverdueReceivables') {
      const items = call.output.items
        .map((row) => overdue(row, recordedAt, ids))
        .filter((row) => row !== null)
        .slice(0, 10);
      if (!items.length) continue;
      const input = object(call.input) ? call.input : {};
      const cursor = call.output.nextCursor;
      const search = clean(input.search, ids);
      const canContinue =
        call.output.hasMore === true &&
        object(cursor) &&
        iso(cursor.dueDate) &&
        typeof cursor.receivableId === 'string' &&
        cursor.receivableId.trim() &&
        (input.sortBy === undefined ||
          input.sortBy === 'due_date_asc' ||
          object(input.cursor));
      cards.push({
        kind: 'OVERDUE',
        title: 'Công nợ quá hạn',
        recordedAt,
        items,
        continuationPrompt: canContinue
          ? {
              intent: 'CONTINUE',
              label: 'Xem tiếp',
              prompt: `Xem tiếp công nợ quá hạn${search ? ` theo tìm kiếm ${JSON.stringify(search)}` : ''}.`,
            }
          : null,
      });
    }
  }
  return cards;
}
