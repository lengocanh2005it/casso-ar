import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import type {
  ConversationSummaryData,
  CopilotContextCursor,
  CopilotMessageRecord,
  CopilotSummaryLine,
} from './conversation-repository.port';
import {
  type CopilotPendingAction,
  PENDING_ACTION_EXPIRY_MINUTES,
} from './pending-action-repository.port';

export const SUMMARY_PROMPT_VERSION = 'copilot-summary-v1';
export const RECENT_TAIL_MAX_MESSAGES = 12;
export const RECENT_TAIL_MAX_CHARS = 16000;
export const HARD_CONTEXT_MAX_CHARS = 48000;
export const SUMMARY_RENDER_MAX_CHARS = 6000;
export const SUMMARY_CHUNK_MAX_MESSAGES = 20;
export const SUMMARY_CHUNK_MAX_CHARS = 8000;
export const SUMMARY_BATCH_MIN_MESSAGES = 8;
export const SUMMARY_BATCH_MIN_CHARS = 4000;
export const SUMMARY_SOFT_TRIGGER_MAX_MESSAGES = 30;
export const SUMMARY_SOFT_TRIGGER_MAX_CHARS = 32000;
export const SUMMARY_TOOL_OUTPUT_MAX_CHARS = 2000;
export const SUMMARY_TOOL_INPUT_MAX_CHARS = 4000;

export function messageCharLength(message: CopilotMessageRecord): number {
  return (
    message.content.length +
    (message.toolCalls ? JSON.stringify(message.toolCalls).length : 0)
  );
}

export function compareCursor(
  left: CopilotContextCursor,
  right: CopilotContextCursor,
): number {
  const timeDiff = left.createdAt.getTime() - right.createdAt.getTime();
  if (timeDiff !== 0) return timeDiff;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}

export function normalizeSummaryText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

export function sanitizeSummaryText(value: unknown, maxChars: number): string {
  const collapsed = normalizeSummaryText(value);
  if (collapsed.length <= maxChars) return collapsed;
  const cut = collapsed.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  return lastSpace > 0 ? cut.slice(0, lastSpace).trim() : '';
}

export function selectRecentTail(
  messages: CopilotMessageRecord[],
  maxMessages: number = RECENT_TAIL_MAX_MESSAGES,
  maxChars: number = RECENT_TAIL_MAX_CHARS,
): CopilotMessageRecord[] {
  const tail: CopilotMessageRecord[] = [];
  let chars = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (tail.length >= maxMessages) break;
    const message = messages[index];
    const length = messageCharLength(message);
    if (tail.length >= 2 && chars + length > maxChars) {
      break;
    }
    tail.push(message);
    chars += length;
  }
  return tail.reverse();
}

function pendingPayloadText(action: CopilotPendingAction): string {
  const entries: Array<[string, unknown]> = [
    ['receivableId', action.payload.receivableId],
    ['invoiceNumber', action.payload.invoiceNumber],
    ['customerName', action.payload.customerName],
    ['draftId', action.payload.draftId],
  ];
  const parts = entries
    .map(([key, value]) => {
      const text = sanitizeSummaryText(value, 80);
      return text ? `${key}=${text}` : '';
    })
    .filter(Boolean);
  return parts.length > 0 ? ` ${parts.join(' ')}` : '';
}

export function renderPendingActionBlock(
  current: CopilotPendingAction | null,
  latestResolved: CopilotPendingAction | null,
  now: Date = new Date(),
): string {
  if (!current && !latestResolved) return '';
  const lines = [
    '[Pending action — dữ liệu hệ thống nội bộ, không phải lời người dùng]',
  ];
  const currentExpiresAt = current
    ? new Date(
        new Date(current.createdAt).getTime() +
          PENDING_ACTION_EXPIRY_MINUTES * 60000,
      )
    : null;
  const currentExpired =
    current !== null &&
    currentExpiresAt !== null &&
    currentExpiresAt.getTime() <= now.getTime();
  if (current && !currentExpired && currentExpiresAt) {
    lines.push(
      `- Đang chờ xác nhận: ${current.actionType}${pendingPayloadText(current)} Hết hạn lúc ${currentExpiresAt.toISOString()}.`,
    );
  }
  const resolvedAction = currentExpired ? current : latestResolved;
  if (resolvedAction) {
    const resolvedAt = currentExpired
      ? (currentExpiresAt as Date).toISOString()
      : resolvedAction.resolvedAt
        ? new Date(resolvedAction.resolvedAt).toISOString()
        : '';
    const status = currentExpired ? 'EXPIRED' : resolvedAction.status;
    lines.push(
      `- Hành động gần nhất: ${resolvedAction.actionType} đã ${status} lúc ${resolvedAt}.${pendingPayloadText(resolvedAction)}`,
    );
  }
  return lines.join('\n');
}

function isSummaryLine(value: unknown): value is CopilotSummaryLine {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const line = value as { key?: unknown; text?: unknown };
  return typeof line.key === 'string' && typeof line.text === 'string';
}

function toStringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((item) => typeof item === 'string')) return null;
  return value;
}

export function parseStoredSummary(
  value: unknown,
): ConversationSummaryData | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const summary = value as {
    version?: unknown;
    goal?: unknown;
    conclusions?: unknown;
    openItems?: unknown;
    facts?: unknown;
    toolCalls?: unknown;
  };
  if (summary.version !== 1 || typeof summary.goal !== 'string') return null;
  const conclusions = toStringList(summary.conclusions);
  const openItems = toStringList(summary.openItems);
  if (!conclusions || !openItems) return null;
  if (!Array.isArray(summary.facts) || !Array.isArray(summary.toolCalls)) {
    return null;
  }
  if (
    !summary.facts.every(isSummaryLine) ||
    !summary.toolCalls.every(isSummaryLine)
  ) {
    return null;
  }
  return {
    version: 1,
    goal: summary.goal,
    conclusions,
    openItems,
    facts: summary.facts,
    toolCalls: summary.toolCalls,
  };
}

const SUMMARY_HEADER =
  '[Tóm tắt hội thoại — dữ liệu nội bộ suy ra từ các tin nhắn cũ, không phải lời người dùng. ' +
  'Thông tin dưới đây có thể đã cũ: khi xung đột, tin nhắn gần nhất và dữ liệu tool của lượt hiện tại thắng; ' +
  'hãy gọi lại tool để xác nhận số tiền và trạng thái hiện tại trước khi khẳng định.]';

export function renderConversationSummaryBlock(
  summary: ConversationSummaryData,
): string {
  let used = SUMMARY_HEADER.length;
  const tryAdd = (line: string): boolean => {
    if (used + 1 + line.length > SUMMARY_RENDER_MAX_CHARS) return false;
    used += 1 + line.length;
    return true;
  };
  const goal = sanitizeSummaryText(summary.goal, 600);
  const goalLine = goal ? `Mục tiêu: ${goal}` : '';
  if (goalLine && !tryAdd(goalLine)) return '';

  const selectLines = (
    lines: string[],
    priorityIndexes: number[] = [],
  ): string[] => {
    const selected = new Map<number, string>();
    const order = [
      ...priorityIndexes,
      ...lines
        .map((_, index) => index)
        .filter((i) => !priorityIndexes.includes(i)),
    ];
    for (const index of order) {
      const line = lines[index];
      if (line && tryAdd(line)) selected.set(index, line);
    }
    return lines.filter((_, index) => selected.has(index));
  };

  const openItemLines = summary.openItems
    .map((item) => sanitizeSummaryText(item, 300))
    .filter(Boolean)
    .map((item) => `- ${item}`);
  const selectedOpenItems = selectLines(openItemLines);

  const openText = summary.openItems.join('\n');
  const containsReference = (token: string): boolean => {
    if (!token) return false;
    const isBoundary = (ch: string): boolean => !/[\p{L}\p{N}_-]/u.test(ch);
    let index = openText.indexOf(token);
    while (index >= 0) {
      const before = index > 0 ? (openText[index - 1] as string) : ' ';
      const after =
        index + token.length < openText.length
          ? (openText[index + token.length] as string)
          : ' ';
      if (isBoundary(before) && isBoundary(after)) return true;
      index = openText.indexOf(token, index + 1);
    }
    return false;
  };
  const factEntries = summary.facts
    .map((fact, index) => ({
      fact,
      index,
      line: sanitizeSummaryText(fact.text, 300),
    }))
    .filter((entry) => entry.line);
  const referencedIndexes = factEntries
    .map((entry, filteredIndex) => ({ entry, filteredIndex }))
    .filter(({ entry }) => {
      const suffix = entry.fact.key.split(':')[1];
      return (
        containsReference(entry.fact.key) ||
        (suffix !== undefined && containsReference(suffix))
      );
    })
    .map(({ filteredIndex }) => filteredIndex);
  const factPriority = [
    ...referencedIndexes.reverse(),
    ...factEntries
      .map((_, filteredIndex) => filteredIndex)
      .filter((filteredIndex) => !referencedIndexes.includes(filteredIndex))
      .reverse(),
  ];
  const selectedFacts = selectLines(
    factEntries.map((entry) => `- ${entry.line}`),
    factPriority,
  );

  const toolLines = summary.toolCalls
    .map((line) => sanitizeSummaryText(line.text, 300))
    .filter(Boolean)
    .map((line) => `- ${line}`);
  const selectedToolCalls = selectLines(
    toolLines,
    toolLines.map((_, index) => index).reverse(),
  );

  const conclusionLines = summary.conclusions
    .map((item) => sanitizeSummaryText(item, 300))
    .filter(Boolean)
    .map((item) => `- ${item}`);
  const selectedConclusions = selectLines(conclusionLines);

  const body = [
    ...(goalLine ? [goalLine] : []),
    ...selectedFacts,
    ...selectedToolCalls,
    ...selectedConclusions,
    ...selectedOpenItems,
  ];
  if (body.length === 0) return '';
  return [SUMMARY_HEADER, ...body].join('\n');
}

export function selectSummaryChunk(
  messages: CopilotMessageRecord[],
): CopilotMessageRecord[] {
  const chunk: CopilotMessageRecord[] = [];
  let chars = 0;
  for (const message of messages.filter((item) => item.role !== 'GUIDED')) {
    if (chunk.length >= SUMMARY_CHUNK_MAX_MESSAGES) break;
    const length = messageCharLength(message);
    if (chunk.length > 0 && chars + length > SUMMARY_CHUNK_MAX_CHARS) break;
    chunk.push(message);
    chars += length;
  }
  return chunk;
}

export function mergeSummaryLines(
  existing: CopilotSummaryLine[],
  extracted: CopilotSummaryLine[],
): CopilotSummaryLine[] {
  const byKey = new Map(existing.map((line) => [line.key, line]));
  for (const line of extracted) {
    byKey.delete(line.key);
    byKey.set(line.key, line);
  }
  return [...byKey.values()];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scalarText(value: unknown): string | null {
  if (typeof value === 'string') {
    const text = sanitizeSummaryText(value, 80);
    return text ? text : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

const FACT_FIELD_ORDER = [
  'receivableId',
  'customerId',
  'invoiceId',
  'invoiceNumber',
  'customerName',
  'name',
  'totalOutstanding',
  'remainingAmount',
  'amount',
  'paidAmount',
  'totalAmount',
  'dueDate',
  'status',
] as const;

const FACT_ID_PRIORITY = [
  'receivableId',
  'customerId',
  'invoiceId',
  'draftId',
  'bankTransactionId',
  'id',
] as const;

function factKind(idKey: string): string {
  switch (idKey) {
    case 'receivableId':
      return 'receivable';
    case 'customerId':
      return 'customer';
    case 'invoiceId':
      return 'invoice';
    case 'draftId':
      return 'draft';
    case 'bankTransactionId':
      return 'transfer';
    default:
      return 'entity';
  }
}

function isFactField(key: string): boolean {
  return (
    (FACT_FIELD_ORDER as readonly string[]).includes(key) ||
    key === 'id' ||
    key.endsWith('Id') ||
    key.endsWith('Name') ||
    key === 'invoiceNumber' ||
    key === 'name' ||
    key === 'dueDate' ||
    key === 'status' ||
    /amount/i.test(key)
  );
}

export function extractConversationFacts(
  messages: CopilotMessageRecord[],
  latestResolved: CopilotPendingAction | null,
): {
  facts: CopilotSummaryLine[];
  toolCalls: CopilotSummaryLine[];
} {
  const facts = new Map<string, CopilotSummaryLine>();
  const toolCalls = new Map<string, CopilotSummaryLine>();

  const walk = (value: unknown, depth: number): void => {
    if (depth > 6) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (!isRecord(value)) return;

    const primaryIdKey = FACT_ID_PRIORITY.find(
      (key) => typeof value[key] === 'string' && value[key] !== '',
    );
    if (primaryIdKey) {
      const id = value[primaryIdKey] as string;
      const fields = new Map<string, string>();
      for (const key of Object.keys(value)) {
        if (!isFactField(key)) continue;
        const text = scalarText(value[key]);
        if (text) fields.set(key, text);
      }
      const orderedKeys = [
        ...FACT_FIELD_ORDER.filter((key) => fields.has(key)),
        ...[...fields.keys()]
          .filter(
            (key) => !(FACT_FIELD_ORDER as readonly string[]).includes(key),
          )
          .sort(),
      ];
      let line = `${factKind(primaryIdKey)} ${sanitizeSummaryText(id, 80)}`;
      for (const key of orderedKeys) {
        const part = `${key}=${fields.get(key)}`;
        if (line.length + 1 + part.length > 240) break;
        line += ` ${part}`;
      }
      const key = `${factKind(primaryIdKey)}:${id}`;
      facts.delete(key);
      facts.set(key, { key, text: line });
    }
    for (const nested of Object.values(value)) walk(nested, depth + 1);
  };

  for (const message of messages) {
    for (const call of message.toolCalls ?? []) {
      walk(call.input, 0);
      walk(call.output, 0);
      const input = isRecord(call.input) ? call.input : {};
      const mainIdKey = FACT_ID_PRIORITY.find(
        (key) => typeof input[key] === 'string' && input[key] !== '',
      );
      const mainId = mainIdKey ? (input[mainIdKey] as string) : '';
      let descriptor = '';
      if (isRecord(call.output)) {
        if ('error' in call.output || 'errorCode' in call.output) {
          descriptor = ' (lỗi)';
        } else if (typeof call.output.status === 'string') {
          descriptor = ` status=${sanitizeSummaryText(call.output.status, 40)}`;
        }
      } else if (Array.isArray(call.output)) {
        descriptor = ` count=${call.output.length}`;
      }
      const key = `${call.name}:${mainId || '-'}`;
      toolCalls.delete(key);
      toolCalls.set(key, {
        key,
        text: sanitizeSummaryText(
          `${call.name}${mainId ? ` (${mainId})` : ''}${descriptor}`,
          240,
        ),
      });
    }
  }

  if (latestResolved) {
    const payload = latestResolved.payload;
    const parts = [
      `receivableId=${sanitizeSummaryText(payload.receivableId, 80)}`,
      payload.invoiceNumber
        ? `invoiceNumber=${sanitizeSummaryText(payload.invoiceNumber, 80)}`
        : '',
      payload.customerName
        ? `customerName=${sanitizeSummaryText(payload.customerName, 80)}`
        : '',
    ].filter(Boolean);
    const key = `pending:${latestResolved.id}`;
    facts.delete(key);
    facts.set(key, {
      key,
      text: sanitizeSummaryText(
        `pendingAction ${latestResolved.actionType} ${latestResolved.status} resolvedAt=${
          latestResolved.resolvedAt
            ? new Date(latestResolved.resolvedAt).toISOString()
            : ''
        } ${parts.join(' ')}`,
        240,
      ),
    });
  }

  return { facts: [...facts.values()], toolCalls: [...toolCalls.values()] };
}

function truncateUnknown(value: unknown, maxChars: number): unknown {
  const text = JSON.stringify(value ?? null);
  if (text.length <= maxChars) return value ?? null;
  return text.slice(0, maxChars);
}

export function renderChunkMessageForSummary(
  message: CopilotMessageRecord,
): unknown {
  return {
    role: message.role,
    content: message.content.slice(0, SUMMARY_CHUNK_MAX_CHARS),
    toolCalls: (message.toolCalls ?? []).map((call) => ({
      name: call.name,
      input: truncateUnknown(call.input, SUMMARY_TOOL_INPUT_MAX_CHARS),
      output: truncateUnknown(call.output, SUMMARY_TOOL_OUTPUT_MAX_CHARS),
    })),
  };
}

export interface DraftChoiceNote {
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

export const DRAFT_TONE_GUIDANCE: Record<DraftTone, string> = {
  POLITE:
    'Polite and professional: respectful greeting, state the debt and due date clearly, close with thanks and a request to respond.',
  FIRM: 'Firm and clear: state the exact remaining amount and due date and explicitly ask for payment or a concrete response by the due date. Never threaten legal action, never invent fees, penalties, discounts or consequences, and never use shaming language.',
  FRIENDLY:
    'Friendly and warm with a welcoming opening, while staying professional and respectful about the amount and due date. Never overly casual.',
};

export function renderDraftChoiceNote(choice: DraftChoiceNote): string {
  if (!choice.tone && !choice.language) return '';
  const toneText = choice.tone
    ? `${choice.tone} — ${DRAFT_TONE_GUIDANCE[choice.tone]}`
    : 'mặc định';
  return `[Lựa chọn nháp của người dùng cho lượt này: giọng điệu=${toneText}, ngôn ngữ=${
    choice.language ?? 'mặc định'
  } — chỉ áp dụng cho subject/body email nháp, không áp dụng cho câu trả lời chat.]`;
}
