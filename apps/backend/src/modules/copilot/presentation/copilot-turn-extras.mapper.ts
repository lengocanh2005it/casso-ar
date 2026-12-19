import { formatInTimeZone } from 'date-fns-tz';
import type { CopilotMessageRecord } from '../application/conversation-repository.port';

const TIMEZONE = 'Asia/Ho_Chi_Minh';
const MAX_SUGGESTIONS = 3;
const MAX_REFERENCES = 5;

export type CopilotEntityReferenceType =
  | 'RECEIVABLE'
  | 'CUSTOMER'
  | 'EXCEPTION_QUEUE';

export interface CopilotEntityReference {
  type: CopilotEntityReferenceType;
  id: string;
  label: string;
}

type ToolCall = NonNullable<CopilotMessageRecord['toolCalls']>[number];

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

// Only assistant answers carry tool calls worth following up on; a tool
// output that errored must suggest nothing.
function usableCalls(message: CopilotMessageRecord): ToolCall[] {
  if (message.role !== 'ASSISTANT') return [];
  return (message.toolCalls ?? []).filter(
    (call) => object(call) && object(call.output) && !('error' in call.output),
  );
}

function items(call: ToolCall): Record<string, unknown>[] {
  const rows = object(call.output) ? call.output.items : undefined;
  return Array.isArray(rows) ? rows.filter(object) : [];
}

function customerName(item: Record<string, unknown>): string | null {
  return nonEmptyString(item.customerName) ? item.customerName.trim() : null;
}

function vnd(amount: unknown): string | null {
  return typeof amount === 'number' && Number.isSafeInteger(amount)
    ? new Intl.NumberFormat('vi-VN').format(amount)
    : null;
}

/**
 * Follow-up questions derived from the tools a turn actually ran, so they are
 * always answerable in the next turn. At most three, deduped, in Vietnamese.
 * Drafting suggestions are gated by the reminder permission: the draft tool
 * is not registered for a user without it, so the chip would dead-end.
 */
export function toCopilotSuggestions(
  message: CopilotMessageRecord,
  canSendReminders = true,
): string[] {
  const suggestions: string[] = [];
  for (const call of usableCalls(message)) {
    const rows = items(call);
    const first = rows[0];
    switch (call.name) {
      case 'findOverdueReceivables': {
        const name = first ? customerName(first) : null;
        if (name) {
          suggestions.push(`Xem lịch sử thanh toán của khách hàng "${name}".`);
          if (canSendReminders) {
            suggestions.push(
              `Soạn email nhắc thanh toán cho khách hàng "${name}".`,
            );
          }
        }
        if (object(call.output) && call.output.hasMore === true) {
          suggestions.push('Xem tiếp công nợ quá hạn.');
        }
        break;
      }
      case 'rankReceivablesByRisk': {
        const name = first ? customerName(first) : null;
        if (name) {
          suggestions.push(`Giải thích rủi ro của khách hàng "${name}".`);
          if (canSendReminders) {
            suggestions.push(
              `Soạn email nhắc thanh toán cho khách hàng "${name}".`,
            );
          }
        }
        break;
      }
      case 'getExceptionQueueItems':
        if (object(call.output) && call.output.hasMore === true) {
          suggestions.push('Xem tiếp Exception Queue.');
        }
        break;
      case 'getCashFlowSnapshot':
        // A sales-only snapshot (assigned receivables) has no trend data and
        // the same tool rejects comparison requests for that role, so the
        // comparison follow-up would always dead-end.
        if (
          object(call.output) &&
          call.output.scope !== 'assigned_receivables'
        ) {
          suggestions.push('Giải thích thay đổi dòng tiền tháng này.');
        }
        break;
      case 'flagUnusualPaymentPatterns':
        if (rows.length > 0) {
          suggestions.push('Giải thích khoản thanh toán bất thường đầu tiên.');
        }
        break;
      default:
        break;
    }
  }
  return [...new Set(suggestions)].slice(0, MAX_SUGGESTIONS);
}

function receivableReference(
  item: Record<string, unknown>,
): CopilotEntityReference | null {
  if (!nonEmptyString(item.receivableId)) return null;
  const invoice = nonEmptyString(item.invoiceNumber)
    ? item.invoiceNumber.trim()
    : null;
  const name = customerName(item);
  const label = invoice ?? (name ? `Khoản phải thu của ${name}` : null);
  return label ? { type: 'RECEIVABLE', id: item.receivableId, label } : null;
}

function customerReference(
  item: Record<string, unknown>,
): CopilotEntityReference | null {
  const name = customerName(item);
  return nonEmptyString(item.customerId) && name
    ? { type: 'CUSTOMER', id: item.customerId, label: name }
    : null;
}

function exceptionReference(
  item: Record<string, unknown>,
): CopilotEntityReference | null {
  if (!nonEmptyString(item.bankTransactionId)) return null;
  const amount = vnd(item.amount);
  const date =
    typeof item.date === 'string' && Number.isFinite(Date.parse(item.date))
      ? formatInTimeZone(new Date(item.date), TIMEZONE, 'dd/MM/yyyy')
      : null;
  const label = ['Chuyển khoản', amount, date ? `ngày ${date}` : null]
    .filter(Boolean)
    .join(' ');
  return { type: 'EXCEPTION_QUEUE', id: item.bankTransactionId, label };
}

/**
 * Entity references behind one answer, for linking to the screen that holds
 * each item. Built only from the documented id fields of each tool output, so
 * nothing else (organizationId, arbitrary nested ids) can leak into the UI.
 */
export function toCopilotEntityReferences(
  message: CopilotMessageRecord,
): CopilotEntityReference[] {
  const references: CopilotEntityReference[] = [];
  const seen = new Set<string>();
  const push = (reference: CopilotEntityReference | null) => {
    if (!reference) return;
    const key = `${reference.type}:${reference.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    references.push(reference);
  };
  for (const call of usableCalls(message)) {
    for (const item of items(call)) {
      if (call.name === 'getExceptionQueueItems') {
        push(exceptionReference(item));
      } else if (
        call.name === 'findOverdueReceivables' ||
        call.name === 'rankReceivablesByRisk'
      ) {
        push(receivableReference(item));
        push(customerReference(item));
      }
    }
  }
  return references.slice(0, MAX_REFERENCES);
}
