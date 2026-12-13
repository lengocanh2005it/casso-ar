import { formatInTimeZone } from 'date-fns-tz';
import type { CopilotMessageRecord } from '../application/conversation-repository.port';
import type {
  CopilotInsightCardDto,
  CopilotInsightPromptDto,
  CopilotOverdueInsightItemDto,
  CopilotRiskInsightItemDto,
  CopilotUnusualInsightItemDto,
} from './dto/copilot-insight-card.dto';

const TIMEZONE = 'Asia/Ho_Chi_Minh';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const WARNINGS: Record<string, string> = {
  PAYMENT_DATA_UNAVAILABLE: 'Chưa đọc được dữ liệu thanh toán.',
  ALLOCATION_DATA_UNAVAILABLE: 'Chưa đọc được dữ liệu phân bổ thanh toán.',
  BANK_TRANSACTION_DATA_UNAVAILABLE:
    'Chưa đọc được dữ liệu giao dịch ngân hàng.',
  HISTORY_DATA_UNAVAILABLE: 'Chưa đọc được lịch sử thanh toán.',
  RECEIVABLE_DATA_UNAVAILABLE: 'Chưa đọc được dữ liệu khoản phải thu.',
  CUSTOMER_DATA_UNAVAILABLE: 'Chưa đọc được dữ liệu khách hàng.',
  INVOICE_DATA_UNAVAILABLE: 'Chưa đọc được dữ liệu hóa đơn.',
};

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

function days(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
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

function explainPrompt(context: string, suffix = ''): CopilotInsightPromptDto {
  return {
    intent: 'EXPLAIN',
    label: 'Giải thích',
    prompt: `Giải thích khoản phải thu của ${context} trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại.${suffix}`,
  };
}

function prompts(
  customer: string,
  invoice: string | null,
  options: { checkCurrent?: boolean; explainSuffix?: string } = {},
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
      prompt: `${options.checkCurrent ? 'Kiểm tra khoản phải thu hiện tại trước, sau đó soạn' : 'Soạn'} email nhắc thanh toán cho ${context}.`,
    },
    explainPrompt(context, options.explainSuffix),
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
  const overdueDays = Math.max(
    0,
    Math.round((day(recordedAt) - day(value.dueDate)) / 86400000),
  );
  return {
    customerName,
    invoiceNumber,
    remainingAmount: value.remainingAmount,
    dueDate: value.dueDate,
    overdueDays,
    prompts: prompts(customerName, invoiceNumber, {
      explainSuffix: ` Số ngày quá hạn ghi trong thẻ: ${overdueDays} ngày.`,
    }),
  };
}

function unusual(
  value: unknown,
  ids: Set<string>,
): CopilotUnusualInsightItemDto | null {
  if (
    !object(value) ||
    !(value.customerName === null || typeof value.customerName === 'string') ||
    !(value.invoiceNumber === null || typeof value.invoiceNumber === 'string')
  )
    return null;
  const customerName = clean(value.customerName, ids) || null;
  const invoiceNumber = clean(value.invoiceNumber, ids) || null;
  if (!customerName && !invoiceNumber) return null;
  let description: string;
  const vnd = (amount: number) =>
    `${new Intl.NumberFormat('vi-VN').format(amount)} VNĐ`;
  if (
    value.kind === 'SHORTFALL' &&
    money(value.paymentAmount) &&
    money(value.expectedAmount) &&
    money(value.shortfallAmount)
  ) {
    description = `Đã thanh toán ${vnd(value.paymentAmount)}, số tiền dự kiến ${vnd(value.expectedAmount)}, còn thiếu ${vnd(value.shortfallAmount)}.`;
  } else if (
    value.kind === 'NEAR_DUPLICATE' &&
    object(value.first) &&
    object(value.second) &&
    money(value.first.amount) &&
    money(value.second.amount) &&
    iso(value.first.date) &&
    iso(value.second.date)
  ) {
    const date = (input: string) =>
      formatInTimeZone(input, TIMEZONE, 'dd/MM/yyyy');
    description = `Hai giao dịch gần trùng: ${vnd(value.first.amount)} ngày ${date(value.first.date)} và ${vnd(value.second.amount)} ngày ${date(value.second.date)}.`;
  } else if (
    value.kind === 'HISTORICAL_LATE' &&
    days(value.latestDelayDays) &&
    days(value.historicalMedianDelayDays) &&
    days(value.excessDelayDays)
  ) {
    const number = new Intl.NumberFormat('vi-VN', {
      maximumFractionDigits: 20,
    });
    description = `Lần thanh toán gần nhất chậm ${number.format(value.latestDelayDays)} ngày, trung vị lịch sử ${number.format(value.historicalMedianDelayDays)} ngày, chậm hơn ${number.format(value.excessDelayDays)} ngày.`;
  } else return null;
  const explainSuffix = ` Dấu hiệu bất thường ghi trong thẻ: ${description}`;
  return {
    kind: value.kind,
    customerName,
    invoiceNumber,
    description,
    prompts: customerName
      ? prompts(customerName, invoiceNumber, {
          checkCurrent: true,
          explainSuffix,
        }).filter(
          (prompt) =>
            invoiceNumber ||
            prompt.intent === 'PAYMENT_HISTORY' ||
            prompt.intent === 'EXPLAIN',
        )
      : invoiceNumber
        ? [
            explainPrompt(
              `hóa đơn ${JSON.stringify(invoiceNumber)}`,
              explainSuffix,
            ),
          ]
        : [],
  };
}

function riskReceivable(
  value: unknown,
  ids: Set<string>,
): CopilotRiskInsightItemDto | null {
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
  return {
    customerName,
    invoiceNumber,
    remainingAmount: value.remainingAmount,
    dueDate: value.dueDate,
    prompts: prompts(customerName, invoiceNumber),
    riskScore: 0,
    riskBand: 'LOW',
    reasons: [],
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
    if (call.name === 'flagUnusualPaymentPatterns') {
      const items = call.output.items
        .map((row) => unusual(row, ids))
        .filter((row) => row !== null)
        .slice(0, 10);
      const warnings = [
        ...new Set(
          (Array.isArray(call.output.dataWarnings)
            ? call.output.dataWarnings
            : []
          ).map((code) =>
            typeof code === 'string' && Object.hasOwn(WARNINGS, code)
              ? WARNINGS[code]
              : 'Một phần dữ liệu chưa khả dụng.',
          ),
        ),
      ];
      if (items.length || warnings.length)
        cards.push({
          kind: 'UNUSUAL_PAYMENT',
          title: 'Thanh toán bất thường',
          items,
          warnings,
        });
    } else if (call.name === 'rankReceivablesByRisk') {
      const items: CopilotRiskInsightItemDto[] = [];
      for (const row of call.output.items) {
        const base = riskReceivable(row, ids);
        if (
          !base ||
          !object(row) ||
          !money(row.riskScore) ||
          row.riskScore > 100 ||
          !Array.isArray(row.reasons)
        )
          continue;
        const riskBand = row.riskBand;
        if (riskBand !== 'HIGH' && riskBand !== 'MEDIUM' && riskBand !== 'LOW')
          continue;
        const reasons = row.reasons.map((reason) => {
          if (!object(reason)) return null;
          const message = clean(reason.message, ids);
          return message || null;
        });
        if (reasons.some((reason) => reason === null)) continue;
        const riskItem: CopilotRiskInsightItemDto = {
          ...base,
          riskScore: row.riskScore,
          riskBand,
          reasons: reasons as string[],
        };
        riskItem.prompts = riskItem.prompts.map((prompt) =>
          prompt.intent === 'EXPLAIN'
            ? {
                ...prompt,
                prompt: `${prompt.prompt} Điểm rủi ro ghi trong thẻ: ${row.riskScore}/100. Yếu tố rủi ro ghi trong thẻ: ${reasons.join('; ') || 'chưa ghi nhận yếu tố cụ thể'}.`,
              }
            : prompt,
        );
        items.push(riskItem);
        if (items.length === 10) break;
      }
      if (items.length)
        cards.push({
          kind: 'RISK',
          title: 'Rủi ro công nợ',
          items,
        });
    } else if (call.name === 'findOverdueReceivables') {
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
        (input.sortBy === undefined || input.sortBy === 'due_date_asc');
      cards.push({
        kind: 'OVERDUE',
        title: 'Công nợ quá hạn',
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
