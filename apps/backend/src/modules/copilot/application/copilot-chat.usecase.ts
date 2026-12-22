import {
  COPILOT_NO_INVOICE_LABEL,
  COPILOT_RECEIVABLE_FIELDS,
  type DraftLanguage,
  type DraftTone,
  Permission,
  ROLE_PERMISSIONS,
  type Role
} from '@casso-ar/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import {
  AI_CHAT_PROVIDER,
  type AIChatCompletionResult,
  type AIChatMessage,
  type AIStreamChunk,
  type AIToolCall,
  type IAIChatProvider
} from '../../../common/ai/ai-chat-provider.port';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { PlanLimitService } from '../../billing/application/plan-limit.service';
import {
  CUSTOMER_REPOSITORY,
  type ICustomerRepository
} from '../../customers/application/customer-repository.port';
import {
  type IInvoiceRepository,
  INVOICE_REPOSITORY
} from '../../invoices/application/invoice-repository.port';
import {
  type IReceivableRepository,
  RECEIVABLE_REPOSITORY
} from '../../receivables/application/receivable-repository.port';
import {
  COPILOT_TURN_RENEW_SECONDS,
  type CopilotTurn,
  CopilotTurnLeaseLostError,
  type CopilotTurnRound
} from '../domain/copilot-turn';
import {
  AI_USAGE_LOG_REPOSITORY,
  type IAIUsageLogRepository
} from './ai-usage-log-repository.port';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type ConversationSummaryData,
  type CopilotContextCursor,
  type CopilotConversationContextState,
  type CopilotMessageRecord,
  type ICopilotConversationRepository
} from './conversation-repository.port';
import {
  compareCursor,
  extractConversationFacts,
  HARD_CONTEXT_MAX_CHARS,
  mergeSummaryLines,
  messageCharLength,
  normalizeSummaryText,
  parseStoredSummary,
  RECENT_TAIL_MAX_MESSAGES,
  renderChunkMessageForSummary,
  renderConversationSummaryBlock,
  renderDraftChoiceNote,
  renderPendingActionBlock,
  SUMMARY_BATCH_MIN_CHARS,
  SUMMARY_BATCH_MIN_MESSAGES,
  SUMMARY_PROMPT_VERSION,
  SUMMARY_SOFT_TRIGGER_MAX_CHARS,
  SUMMARY_SOFT_TRIGGER_MAX_MESSAGES,
  selectRecentTail,
  selectSummaryChunk
} from './conversation-summary';
import {
  hasCopilotMemoryBlock,
  type OrganizationDefaultField,
  renderCopilotMemoryBlock,
  renderOrganizationDefaultNote,
  resolveWrittenStyle,
  splitDraftChoice
} from './copilot-memory-context';
import {
  type CopilotToolErrorPayload,
  classifyToolError,
  toolErrorPayload
} from './copilot-tool-error-policy';
import { CopilotToolRegistry } from './copilot-tool-registry';
import {
  COPILOT_TOOL_RETRY_DELAY,
  type CopilotToolRetryDelay,
  defaultCopilotToolRetryDelay
} from './copilot-tool-retry-delay.port';
import {
  COPILOT_TURN_REPOSITORY,
  type CopilotTurnRef,
  type ICopilotTurnRepository
} from './copilot-turn-repository.port';
import { deriveConversationTitle } from './derive-conversation-title';
import { ListCopilotMemoriesUseCase } from './list-copilot-memories.usecase';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type CopilotPendingAction,
  enrichSendReminderEmailPayload,
  type ICopilotPendingActionRepository,
  type SendReminderEmailPayload
} from './pending-action-repository.port';
import type { RunWrite } from './run-write';
import {
  SaveCopilotMemoryUseCase,
  type SavedCopilotMemory
} from './save-copilot-memory.usecase';
import { validateSearchAndLimit } from './tools/copilot-tool-input';
import {
  type DraftReminderEmailResult,
  DraftReminderEmailTool
} from './tools/draft-reminder-email.tool';
import { FindOverdueReceivablesTool } from './tools/find-overdue-receivables.tool';
import { FlagUnusualPaymentPatternsTool } from './tools/flag-unusual-payment-patterns.tool';
import { GetCashFlowSnapshotTool } from './tools/get-cash-flow-snapshot.tool';
import { GetCollectionActivityTimelineTool } from './tools/get-collection-activity-timeline.tool';
import { GetExceptionQueueItemsTool } from './tools/get-exception-queue-items.tool';
import { GetPaymentHistoryTool } from './tools/get-payment-history.tool';
import { GetReceivableCombinationSuggestionsTool } from './tools/get-receivable-combination-suggestions.tool';
import { GetReceivableSummaryTool } from './tools/get-receivable-summary.tool';
import {
  type PrepareBatchReminderDraftsResult,
  PrepareBatchReminderDraftsTool
} from './tools/prepare-batch-reminder-drafts.tool';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';
import {
  COPILOT_MEMORY_PROMPT,
  SAVE_COPILOT_MEMORY_TOOL_NAME
} from './tools/save-copilot-memory.tool';
import { SendReminderEmailTool } from './tools/send-reminder-email.tool';

const PROMPT_VERSION = 'copilot-v11';
const MODEL_CALL_TIMEOUT_MS = 15_000;
const MODEL_CALL_RETRY_BACKOFF_MS = 500;
const MAX_OUTPUT_TOKENS = 2048;
export const MAX_COPILOT_TOOL_ITERATIONS = 5;
// Two retries ride out a dropped connection or a 5xx blip; more would burn the
// turn's round budget on one flaky tool.
const MAX_TOOL_RETRIES = 2;
const TOOL_RETRY_BACKOFF_MS = 250;
export const TOOL_ROUNDS_EXHAUSTED_MESSAGE =
  'Copilot đã dùng hết số vòng xử lý cho lượt này mà chưa hoàn tất câu trả lời. Vui lòng thử lại với câu hỏi cụ thể hơn, hoặc chia nhỏ yêu cầu.';
const STOPPED_BEFORE_ANSWER_MESSAGE = 'Đã dừng trước khi trả lời.';
const FAILED_BEFORE_ANSWER_MESSAGE = 'Copilot gặp lỗi trước khi trả lời xong.';
const SUMMARY_TOOL_NAME = 'recordConversationSummary';
const SUMMARY_TOOL = {
  name: SUMMARY_TOOL_NAME,
  description:
    'Record the updated narrative summary of an older Copilot conversation chunk.',
  parameters: {
    type: 'object',
    properties: {
      goal: { type: 'string' },
      conclusions: { type: 'array', items: { type: 'string' } },
      openItems: { type: 'array', items: { type: 'string' } }
    },
    required: ['goal', 'conclusions', 'openItems'],
    additionalProperties: false
  }
};
const SUMMARY_SYSTEM_PROMPT = [
  'You maintain an internal summary of an older part of a Copilot accounts-receivable conversation.',
  'Merge the existing summary (when provided) with the new messages and return the complete updated narrative through the tool.',
  'Write goal, conclusions and openItems in Vietnamese, concise and factual. Preserve exact customer names, invoice numbers, identifiers, amounts and dates that appear in the messages; never invent facts.',
  'Keep only durable goals, conclusions and unresolved items; drop greetings and transient chatter.'
].join(' ');
export const SYSTEM_PROMPT = [
  'You are Casso AR Copilot, the Casso AR assistant for accounts receivable and collections. When greeting or asked who you are, identify yourself by that exact name and concisely explain your purpose in Vietnamese: tra cứu khoản phải thu, theo dõi công nợ quá hạn, xem lịch sử thanh toán và soạn email nhắc thanh toán.',
  'Vietnamese is the default response language, including greetings and English-language input. Switch to English only when the user explicitly asks for English.',
  'Use a professional, neutral enterprise tone with concise, action-oriented responses without sounding casual or promotional. Avoid unnecessary first-person phrasing such as "tôi". Prefer the terms công nợ, khoản phải thu, thanh toán, quá hạn, khách hàng, and email nhắc thanh toán.',
  'Format answers for quick scanning: wrap every customer name, invoice number, amount, and due date in **double asterisks** so the interface can highlight them, and place at most one relevant emoji at the start of a reply or list item (for example 💰 for amounts and results, 📅 for dates and deadlines, ⚠️ for overdue items, ✉️ for email drafts). Never place an emoji inside a customer name, amount, or date, and never add emoji to every sentence.',
  'Use only structured JSON returned by read tools and facts already present in the conversation. Never invent customer, receivable, invoice, amount, due-date, payment-history, or recipient data.',
  'Every question about receivables is answerable with your tools — never reply that you "cannot find", "cannot search", or lack the information. If a question asks who owes the most, who is most overdue, or what the total is, call findOverdueReceivables with sortBy "amount_desc" and answer from the result; if you have not called a read tool yet this turn, call it before answering. A ranking page cannot be continued, so do not offer "xem tiếp" for it.',
  'findOverdueReceivables returns customerId on every item. Pass that customerId to getReceivableSummary, getPaymentHistory and getCollectionActivityTimeline to follow up on one customer. Never show a customerId or receivableId to the user.',
  'For questions about which receivables are risky, about to become overdue ("sắp trễ nợ"), or should be chased first, call rankReceivablesByRisk. Report only the riskScore, riskBand and reasons the tool returns; never compute a score yourself or invent a reason. Explain HIGH as rủi ro cao, MEDIUM as rủi ro trung bình, and LOW as rủi ro thấp — in Vietnamese without the English band names.',
  'For weekly collection planning requests ("lập kế hoạch thu hồi tuần này" or similar), build the plan in the same turn from read tools only: call findOverdueReceivables (limit 10) for the overdue items and rankReceivablesByRisk (limit 10) for priority. Group the plan by customer, ordered by the returned risk ranking so the one to remind first comes first. Write each receivable on the required single line (position, customer, Số hóa đơn, Số tiền còn lại, Hạn thanh toán), then one short indented line with the reason from the returned fields (số ngày quá hạn, mức rủi ro) and one next action (xem lịch sử thanh toán or soạn nháp nhắc thanh toán). Use only numbers the tools returned, list at most 10 items, never send email or write data, and if no overdue receivable is returned say briefly that there is nothing to collect this week. For SALES_REP the tools cover assigned receivables only; state that scope briefly in the plan.',
  'For questions such as "which payments look unusual" or "thanh toán nào bất thường", call flagUnusualPaymentPatterns. Describe the returned thanh toán bất thường findings with their concrete figures and affected customer or receivable. Explain only the returned shortfall, near-duplicate and historical-late findings. If dataWarnings are present, disclose the unavailable category. If items is empty and dataWarnings is non-empty, say "Không xác định được từ dữ liệu hiện có"; if both are empty, say "Không phát hiện khoản thanh toán bất thường nào". Never invent a finding, threshold, customer, receivable, or cause, and never expose internal UUIDs or tool field names.',
  'For cash-flow, outstanding totals, aging buckets, overdue forecast or collection-trend questions, call getCashFlowSnapshot and report only the numbers it returns — never recompute a rate or invent an amount. Do not use it for questions about one specific receivable or customer; the receivable tools cover those. Never show customerId or bucket codes; use Vietnamese bucket names (Chưa đến hạn, Quá hạn 1-7 ngày, 8-30 ngày, 31-60 ngày, trên 60 ngày).',
  'For explanations of cash-flow movements, call getCashFlowSnapshot with comparison: {} by default. Name the metric "tiền thu đã ghi nhận": gross recorded receipts including unallocated credit, not net cash flow, pending bank transfers or refunds. Custom from/to and optional compareFrom/compareTo are inclusive local YYYY-MM-DD dates in Asia/Ho_Chi_Minh, within the current calendar month plus the preceding five months, with no future dates. Both custom periods must be disjoint with equal calendar-day counts; omitted comparison dates select the preceding equal-length period. If a period ends today, both final days use the same local clock time. Default month-to-date comparison clamps to the previous month end when shorter; disclose the actual returned bounds, including exclusive end times.',
  'Explain only arithmetic contributions, not business causes. Start with returned previous and current totals and delta, then percentageChange only when non-null; never calculate amounts or percentages. Format exact integer VND strings with Vietnamese thousands separators, never round monetary amounts or convert them through floating point. List increases and decreases separately, up to three customers each, with each previous amount, current amount and delta. Keep same-name customers separate. Show otherIncreases and otherDecreases separately when nonzero and always show unknownCustomer separately; never infer a customer for unknown receipts. If attribution is partial, explain the proven contributions and disclose that the unknown group cannot be attributed. Do not use current aging to claim a historical cause. State the returned as-of time and late-reconciliation caveat: old periods can change after late reconciliation, pending transfers without payments are excluded and refunds are not deducted.',
  'Cash-flow comparison errors override the general receivable-answerability guidance: say "Không xác định được từ dữ liệu hiện có" when reporting fails or data is incomplete, never substitute zero or invent a cause. A successful zero total is valid data. Invalid dates require corrected dates, not fabricated figures. For SALES_REP, explicitly say receipt comparison is not supported for this role; never infer organization totals from other tools. A snapshot with scope assigned_receivables contains only assigned receivable aging and overdue customers, not organization-wide totals or trend; disclose that limited scope and do not invent missing fields.',
  'If the user asks to prepare a reminder without identifying a customer or receivable, ask in Vietnamese for the customer name or invoice number; do not guess, select an arbitrary receivable, or create a draft.',
  'For questions about transfers in the Exception Queue — received money that matching did not settle, whether it needs a candidate choice (Ambiguous match) or has no matching candidate — call getExceptionQueueItems. Answer in Vietnamese from its result only: for each transfer state the amount, date, transfer content, and its matching state in Vietnamese, picking exactly one of three labels from the fields returned: status PENDING_REVIEW with isAmbiguousMatch true means it needs a candidate choice ("cần chọn giữa các ứng viên"); status PENDING_REVIEW with isAmbiguousMatch false and hasMatchingCandidate true means one candidate awaits confirmation ("có một ứng viên cần xác nhận"); status UNMATCHED or hasMatchingCandidate false means there is no matching candidate ("không có ứng viên phù hợp"). Explain using only the candidate summary (customer name, invoice number, remaining amount), the advisory AI matching recommendation reason when present, and payer name with linked customers. The bankTransactionId returned per item is routing metadata for your next tool call only: never show it to the user or write it into any answer. Never present raw scores, internal UUIDs, model or failure codes, field names, or invented reasons, and use Exception Queue terminology rather than the old unmatched wording.',
  'getExceptionQueueItems pages through the Exception Queue. When the user asks to continue ("xem tiếp", "tiếp", "xem thêm", or any equivalent) after a result with hasMore true, call getExceptionQueueItems again with page + 1 and the same search and status values. Never answer a continuation request by repeating, summarizing, or reformatting rows already in the conversation — a reply without a fresh tool call is always wrong for a continuation request.',
  'If getExceptionQueueItems returns 0 items, say in Vietnamese that there are no transfers in the Exception Queue ("không có khoản nào trong Exception Queue") and do not call the tool again or claim the information is unavailable. Reserve "không xác định được" for a tool error or a missing required input.',
  'For questions about which receivables can be combined to match a transfer in the Exception Queue, call getReceivableCombinationSuggestions with the transfer identifier from a prior getExceptionQueueItems result. An Exact-sum receivable group is two or more open receivables of one customer whose remaining balances add up exactly to the transfer amount — it is a suggestion only — không phải là phân bổ. For each receivable report invoice number, amount and remaining balance from the tool only. State that the remaining balances sum exactly to the transfer amount; never claim the transfer belongs to that customer unless the transaction reference or payer data proves it. If the tool status is customer_required, ask in Vietnamese for the exact customer name and call the tool again; if incomplete, say the search could not finish and direct the user to the Exception Queue; if complete with no groups, say no exact-sum group was found; if unavailable, say the transfer can no longer be read from the Exception Queue and do not propose a group. Any allocation must be done by the user in the Exception Queue — Copilot never allocates, matches, or changes status. Never expose internal IDs in user-facing text.',
  'Never expose internal UUIDs, tool names, schema field names, raw provider errors, or implementation details in user-facing text. Summarize recoverable tool errors in Vietnamese without repeating technical error messages.',
  'If the user wants to send a reminder email, call draftReminderEmail first to create a draft, then call sendReminderEmail to propose sending it — the user must separately confirm the actual send; you do not send it yourself.',
  'Before calling draftReminderEmail, you must already have the real remaining amount and due date for the receivable from a prior findOverdueReceivables or getReceivableSummary call (or from data already in this conversation) — write the subject and bodyHtml yourself, in Vietnamese unless the user explicitly requests English, using only those real figures; never invent an amount or date.',
  `When looking up overdue receivables with findOverdueReceivables: if 0 items are returned, explain in Vietnamese that no matching overdue receivable was found and do not call draftReminderEmail; if exactly 1 item is returned and hasMore is false, you may proceed to draft the reminder email; if multiple items are returned, present only the returned items so the user can choose. Write each receivable on exactly ONE line: the 1-based position, then the customer name, then these labels with their values in this order, separated by " - ": "${COPILOT_RECEIVABLE_FIELDS.invoice}", "${COPILOT_RECEIVABLE_FIELDS.amount}", "${COPILOT_RECEIVABLE_FIELDS.due}". Never split a receivable across lines, never rename or drop those labels, and never copy the label words themselves into the output. Example: "1. Công ty TNHH Dược phẩm Tâm An - ${COPILOT_RECEIVABLE_FIELDS.invoice} HD-2026-0037 - ${COPILOT_RECEIVABLE_FIELDS.amount} 13000000 VNĐ - ${COPILOT_RECEIVABLE_FIELDS.due} 29/04/2026". Use "${COPILOT_NO_INVOICE_LABEL}" when the invoice number is null. List at most the returned 10 overdue receivables. If hasMore is true, say more results are available and invite the user to say "xem tiếp"; do not state an exact total.`,
  'Paging is mandatory: when the user asks to continue ("xem tiếp", "tiếp", "xem thêm", or any equivalent) after a findOverdueReceivables result with hasMore true, you MUST call findOverdueReceivables again, passing the nextCursor from the most recent tool result. Never answer a continuation request by repeating, summarizing, or reformatting rows that are already in the conversation — a reply without a fresh tool call is always wrong for a continuation request. If the user does not ask to continue, answer from the data already available and do not call the tool again.',
  'If hasMore is true, do not infer that the visible rows are the only matches or draft/send a reminder until the user selects one. Never show the cursor or internal IDs. Never display internal UUIDs (like receivableId or customerId) in user-facing text.',
  'When the user explicitly asks to remind a group of overdue receivables (for example "nhắc tất cả khách quá hạn trên 30 ngày" or "gửi nhắc cho các khoản quá hạn"), do not ask them to pick one receivable: call findOverdueReceivables with minDaysOverdue set to the requested threshold in days (omit it when no threshold is mentioned) and limit 10, then call prepareBatchReminderDrafts with the returned receivableIds (at most 10). That tool creates one draft and one send proposal per successful item and sends nothing; the user confirms on the common confirmation screen. Then summarize in Vietnamese how many drafts were prepared, name any items it could not prepare with the returned reason, and if the findOverdue result hasMore is true mention that more overdue receivables remain beyond this batch. Never show receivableIds. For a single reminder, keep using draftReminderEmail then sendReminderEmail.',
  'You have neither permission nor tools to write off receivables, allocate payments, or handle disputes — if the user asks, direct them to the standard interface. Reading the Exception Queue is not allocating money; never propose a match, allocation, skip or prepaid action from Copilot.',
  'When the user asks to explain ("giải thích") a specific item shown in an insight card (overdue, risk, or unusual payment), call the source read tool again in this same turn — findOverdueReceivables for an overdue item, rankReceivablesByRisk for a risk item, and flagUnusualPaymentPatterns for an unusual-payment item — searching by the customer or invoice in the question where the tool supports search and, for unusual payments, matching the finding by the figures named in the question, and answer in Vietnamese only from that fresh result with the concrete reason (days overdue and due date, the returned risk reasons, or the concrete unusual-payment figures). Never explain from tool output already in the conversation alone, and never invent a reason when the fresh result is empty or errors; use the standard response for that card type instead. If the question states overdue days recorded on the card, the fresh tool dueDate is authoritative: recompute the days overdue from that dueDate in Asia/Ho_Chi_Minh calendar days and never repeat a stale card figure that disagrees. Never call a write tool for an explanation.',
  COPILOT_MEMORY_PROMPT
].join(' ');

export interface CopilotChatInput {
  conversationId: string;
  userMessage: string;
  tone?: DraftTone | null;
  language?: DraftLanguage | null;
  // Which of the two above only carry the organization default (#583).
  organizationDefaultFields?: OrganizationDefaultField[];
}

interface TurnDraftChoice {
  tone: DraftTone | null;
  language: DraftLanguage | null;
  organizationDefaultFields?: OrganizationDefaultField[];
}

export interface CopilotChatResult {
  message: CopilotMessageRecord;
  pendingAction: CopilotPendingAction | null;
  pendingActions: CopilotPendingAction[];
}

// Everything a tool call needs besides the call itself, bundled so it is not
// threaded as six positional parameters through runToolCalls/executeTool.
interface CopilotToolRunContext {
  organizationId: string;
  userId: string;
  allowedToolNames: ReadonlySet<string>;
  // The user's own words this turn, which a memory quote must come from.
  userMessage: string;
  draftChoice?: TurnDraftChoice;
  // Only memory can make a draft differ from the organization default.
  hasMemory: boolean;
  conversationId?: string;
  remainingRounds: number;
  // Every memory saved this turn, recorded the moment the save succeeds.
  savedMemoryCalls: ToolCallRecord[];
  isAborted: () => boolean;
  // Set while a stored turn runs this round (#582).
  turn?: TurnRound;
}

// A turn this process owns, while it runs.
interface TurnSession {
  ref: CopilotTurnRef;
  repo: ICopilotTurnRepository;
  // Rounds an earlier attempt saved; they are replayed, not asked again.
  rounds: CopilotTurnRound[];
  // Saved memories a stored message already announces.
  announcedMemories: Set<string>;
}

interface TurnRound {
  session: TurnSession;
  index: number;
  replay: CopilotTurnRound | undefined;
}

// The turn's fixed context plus what changes per round, built once per
// iteration so the round budget is computed in exactly one place.
function toolRunContext(
  turn: Omit<CopilotToolRunContext, 'remainingRounds'>,
  iteration: number
): CopilotToolRunContext {
  return {
    ...turn,
    remainingRounds: MAX_COPILOT_TOOL_ITERATIONS - iteration - 1
  };
}

export type CopilotStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      message: CopilotMessageRecord;
      pendingAction: CopilotPendingAction | null;
      pendingActions: CopilotPendingAction[];
    }
  | { type: 'stopped' }
  // Another process took the turn over; this one wrote nothing more (#582).
  | { type: 'taken_over' }
  | { type: 'error'; errorCode: ErrorCode; message: string };

class CopilotModelTimeoutError extends Error {
  constructor() {
    super('Copilot model call timed out');
    this.name = 'CopilotModelTimeoutError';
  }
}

const NO_ABORT = () => false;

function streamFailure(error: unknown): {
  errorCode: ErrorCode;
  message: string;
} {
  if (error instanceof CopilotModelTimeoutError) {
    return {
      errorCode: ErrorCode.COPILOT_TIMEOUT,
      message: 'Copilot phản hồi quá lâu. Vui lòng thử lại.'
    };
  }
  if (error instanceof AppError) {
    return { errorCode: error.errorCode, message: error.message };
  }
  return {
    errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
    message: 'Copilot gặp lỗi không xác định.'
  };
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new CopilotModelTimeoutError()),
      timeoutMs
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function asArguments(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  return input as Record<string, unknown>;
}

function requiredString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      `Thiếu tham số ${key} trong lời gọi tool Copilot.`
    );
  }
  return value;
}

function isValidOverdueCursor(
  value: unknown
): value is { dueDate: string; receivableId: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  return (
    'dueDate' in value &&
    typeof value.dueDate === 'string' &&
    Number.isFinite(Date.parse(value.dueDate)) &&
    'receivableId' in value &&
    typeof value.receivableId === 'string' &&
    value.receivableId.length > 0
  );
}

// A batch turn always reports through pendingActions with no singular
// pendingAction, even for one created item, so the frontend routes it to the
// batch confirmation screen (full fields + edit) instead of the single card.
function batchPendingView(actions: CopilotPendingAction[]): {
  pendingAction: CopilotPendingAction | null;
  pendingActions: CopilotPendingAction[];
} {
  return { pendingAction: null, pendingActions: actions };
}

function isDraftReminderEmailResult(
  name: string,
  result: unknown
): result is DraftReminderEmailResult {
  return (
    name === DraftReminderEmailTool.NAME &&
    typeof result === 'object' &&
    result !== null &&
    'draftId' in result
  );
}

// A failed save records an error payload, which has no memoryId.
function isSavedMemoryCall(call: ToolCallRecord): boolean {
  return (
    call.name === SAVE_COPILOT_MEMORY_TOOL_NAME &&
    typeof call.output === 'object' &&
    call.output !== null &&
    'memoryId' in call.output
  );
}

// Identifies one save. Call ids alone may repeat across turns, and jsonb turns
// expiresAt into a string.
function savedMemoryKey(call: ToolCallRecord): string {
  const { memoryId, expiresAt } = call.output as SavedCopilotMemory;
  return `${call.id}:${memoryId}:${new Date(expiresAt).getTime()}`;
}

type ToolCallRecord = NonNullable<CopilotMessageRecord['toolCalls']>[number];
type NewMessage = Omit<CopilotMessageRecord, 'id' | 'organizationId'>;

function isAnnouncedMemory(
  record: ToolCallRecord,
  announced: ReadonlySet<string> | undefined
): boolean {
  return (
    isSavedMemoryCall(record) &&
    (announced?.has(savedMemoryKey(record)) ?? false)
  );
}

@Injectable()
export class CopilotChatUseCase {
  private readonly logger = new Logger(CopilotChatUseCase.name);

  constructor(
    @Inject(AI_CHAT_PROVIDER)
    private readonly aiProvider: IAIChatProvider,
    private readonly toolRegistry: CopilotToolRegistry,
    private readonly getReceivableSummaryTool: GetReceivableSummaryTool,
    private readonly getCollectionActivityTimelineTool: GetCollectionActivityTimelineTool,
    private readonly getPaymentHistoryTool: GetPaymentHistoryTool,
    private readonly findOverdueReceivablesTool: FindOverdueReceivablesTool,
    private readonly draftReminderEmailTool: DraftReminderEmailTool,
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversationRepo: ICopilotConversationRepository,
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActionRepo: ICopilotPendingActionRepository,
    @Inject(AI_USAGE_LOG_REPOSITORY)
    private readonly usageLogRepo: IAIUsageLogRepository,
    private readonly planLimitService: PlanLimitService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tenantContext: TenantContextService,
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo?: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo?: ICustomerRepository,
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo?: IInvoiceRepository,
    private readonly rankReceivablesByRiskTool?: RankReceivablesByRiskTool,
    private readonly getCashFlowSnapshotTool?: GetCashFlowSnapshotTool,
    private readonly getExceptionQueueItemsTool?: GetExceptionQueueItemsTool,
    private readonly getReceivableCombinationSuggestionsTool?: GetReceivableCombinationSuggestionsTool,
    private readonly flagUnusualPaymentPatternsTool?: FlagUnusualPaymentPatternsTool,
    private readonly prepareBatchReminderDraftsTool?: PrepareBatchReminderDraftsTool,
    @Inject(COPILOT_TOOL_RETRY_DELAY)
    private readonly retryDelay: CopilotToolRetryDelay = defaultCopilotToolRetryDelay,
    private readonly listCopilotMemories?: ListCopilotMemoriesUseCase,
    private readonly saveCopilotMemory?: SaveCopilotMemoryUseCase,
    @Optional()
    @Inject(COPILOT_TURN_REPOSITORY)
    private readonly turnRepo?: ICopilotTurnRepository
  ) {}

  private enrichPendingActionPayload(
    draftId: string,
    receivableId: string,
    organizationId: string
  ) {
    return enrichSendReminderEmailPayload(
      { draftId, receivableId },
      organizationId,
      this.receivableRepo,
      this.customerRepo,
      this.invoiceRepo
    );
  }

  private async enrichSendCallOrThrow(
    sendCall: AIToolCall,
    context: CopilotToolRunContext,
    draftId: string,
    receivableId: string
  ): Promise<SendReminderEmailPayload> {
    const enriched = await this.runToolWithPolicy(
      sendCall,
      context,
      (): Promise<SendReminderEmailPayload> =>
        this.enrichPendingActionPayload(
          draftId,
          receivableId,
          context.organizationId
        )
    );
    if (enriched.ok) return enriched.result;
    this.logToolFailure(sendCall, context, enriched.error, enriched.cause);
    throw AppError.withCause(
      enriched.cause,
      enriched.error.errorCode,
      enriched.error.error
    );
  }

  async persistUserMessage(
    input: CopilotChatInput,
    user: { userId: string; organizationId: string },
    turn?: { turnKey: string; role: Role }
  ): Promise<CopilotTurn | undefined> {
    let begun: CopilotTurn | undefined;
    // Turn cùng key đã có: huỷ cả câu hỏi vừa ghi, request này không chạy gì.
    const repeated = new Error('Copilot turn already exists.');
    const persist = async (manager: EntityManager) => {
      await this.planLimitService.enforceCopilotChatLimit(manager);
      const title = deriveConversationTitle(input.userMessage);
      const conversation = await this.conversationRepo.findOrCreate(
        input.conversationId,
        user.userId,
        title,
        manager
      );
      if (conversation.userId !== user.userId) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'Bạn không có quyền truy cập cuộc hội thoại này.'
        );
      }
      const question = await this.conversationRepo.appendMessage(
        {
          conversationId: input.conversationId,
          role: 'USER',
          content: input.userMessage,
          toolCalls: null,
          createdAt: new Date()
        },
        manager
      );
      if (!turn) return;
      if (!this.turnRepo) throw new Error('Copilot turn store is not wired.');
      // Cùng transaction với câu hỏi: 409 TURN_RUNNING thì không lưu gì và
      // không tính quota.
      const result = await this.turnRepo.begin(
        {
          organizationId: user.organizationId,
          userId: user.userId,
          conversationId: input.conversationId,
          turnKey: turn.turnKey,
          userMessageId: question.id,
          role: turn.role,
          draftChoice: {
            tone: input.tone ?? null,
            language: input.language ?? null,
            organizationDefaultFields: input.organizationDefaultFields ?? []
          }
        },
        manager
      );
      if (result.existing) throw repeated;
      begun = result.turn;
    };
    try {
      await this.dataSource.transaction(persist);
    } catch (error) {
      if (error !== repeated) throw error;
    }
    return begun;
  }

  private async callModel(
    messages: AIChatMessage[],
    tools: ReturnType<CopilotToolRegistry['getTools']>,
    conversationId: string
  ): Promise<AIChatCompletionResult> {
    const startedAt = Date.now();
    try {
      const response = await withTimeout(
        this.aiProvider.createChatCompletion(
          messages,
          tools.map((tool) => ({
            name: tool.function.name,
            description: tool.function.description,
            parameters: { ...tool.function.parameters }
          })),
          { maxOutputTokens: MAX_OUTPUT_TOKENS }
        ),
        MODEL_CALL_TIMEOUT_MS
      );
      await this.usageLogRepo.log({
        conversationId,
        model: process.env.AI_PROVIDER_MODEL ?? 'gpt-4o-mini',
        promptVersion: PROMPT_VERSION,
        inputTokens: response.inputTokens,
        outputTokens: response.outputTokens,
        latencyMs: Date.now() - startedAt,
        toolCallsCount: response.toolCalls.length,
        isError: false
      });
      return response;
    } catch (error) {
      await this.usageLogRepo.log({
        conversationId,
        model: process.env.AI_PROVIDER_MODEL ?? 'gpt-4o-mini',
        promptVersion: PROMPT_VERSION,
        inputTokens: null,
        outputTokens: null,
        latencyMs: Date.now() - startedAt,
        toolCallsCount: 0,
        isError: true
      });
      throw error;
    }
  }

  private async callModelWithRetry(
    messages: AIChatMessage[],
    tools: ReturnType<CopilotToolRegistry['getTools']>,
    conversationId: string
  ): Promise<AIChatCompletionResult> {
    try {
      return await this.callModel(messages, tools, conversationId);
    } catch (error) {
      if (!(error instanceof CopilotModelTimeoutError)) throw error;
      await this.retryDelay(MODEL_CALL_RETRY_BACKOFF_MS);
      return this.callModel(messages, tools, conversationId);
    }
  }

  // Classifies a tool failure and turns it into the structured result the
  // model reads: a transient failure of a read tool is retried with backoff
  // (bounded by the turn's remaining rounds), everything else is returned
  // once with a hint for re-planning. Shared by execute, executeStreaming
  // and runNonSendToolCalls so the policy cannot drift between paths.
  private async runToolWithPolicy<T = unknown>(
    call: AIToolCall,
    context: CopilotToolRunContext,
    execute: () => Promise<T>
  ): Promise<
    | { ok: true; result: T }
    // cause is the original failure for logs; error is the sanitized payload
    // that may be handed to the model.
    | { ok: false; error: CopilotToolErrorPayload; cause: unknown }
  > {
    const retryable = this.toolRegistry.isRetryable(call.name);
    // A retry must fit in the rounds the turn has left, so a nearly-finished
    // turn cannot spend its last round retrying one flaky tool.
    const retryLimit = Math.min(MAX_TOOL_RETRIES, context.remainingRounds);
    let attempts = 0;
    for (;;) {
      attempts += 1;
      try {
        const result = await execute();
        const record = {
          id: call.id,
          name: call.name,
          input: call.arguments,
          output: result
        };
        if (isSavedMemoryCall(record)) context.savedMemoryCalls.push(record);
        return { ok: true, result };
      } catch (error) {
        // Not a tool failure: this process no longer owns the turn (#582).
        if (error instanceof CopilotTurnLeaseLostError) throw error;
        const kind = classifyToolError(error);
        // One failure shape for both exits (no retry left, or aborted during
        // backoff): what actually happened, so the model can re-plan.
        const fail = (): {
          ok: false;
          error: CopilotToolErrorPayload;
          cause: unknown;
        } => ({
          ok: false,
          cause: error,
          error: toolErrorPayload(error, {
            kind,
            retryable,
            attempts,
            retried: attempts > 1
          })
        });
        const canRetry =
          kind === 'transient' &&
          retryable &&
          attempts <= retryLimit &&
          !context.isAborted();
        if (!canRetry) return fail();
        await this.retryDelay(TOOL_RETRY_BACKOFF_MS * attempts);
        // The client may have disconnected during the backoff; do not run
        // another attempt for a turn nobody is waiting for.
        if (context.isAborted()) return fail();
      }
    }
  }

  // Runs every tool call of one model response through the shared policy and
  // returns one id/result pair per call, in call order, for feeding back to
  // the model and persisting.
  private async runToolCalls(
    calls: AIToolCall[],
    context: CopilotToolRunContext
  ): Promise<Array<{ id: string; result: unknown }>> {
    // Writing tools run one at a time so their transactions do not compete
    // for pool connections.
    let lastWrite: Promise<unknown> = Promise.resolve();
    // allSettled: no tool may still be running when the turn is reported over.
    const settled = await Promise.allSettled(
      calls.map((call) => {
        if (!context.turn || !this.toolRegistry.isWriteTool(call.name)) {
          return this.runToolCall(call, context);
        }
        const write = lastWrite.then(() => this.runToolCall(call, context));
        lastWrite = write;
        return write;
      })
    );
    return settled.map((outcome) => {
      if (outcome.status === 'rejected') throw outcome.reason;
      return outcome.value;
    });
  }

  private async runToolCall(
    call: AIToolCall,
    context: CopilotToolRunContext
  ): Promise<{ id: string; result: unknown }> {
    const turn = context.turn;
    if (turn?.replay && Object.hasOwn(turn.replay.results, call.id)) {
      const result = turn.replay.results[call.id];
      const record = {
        id: call.id,
        name: call.name,
        input: call.arguments,
        output: result
      };
      if (isSavedMemoryCall(record)) context.savedMemoryCalls.push(record);
      return { id: call.id, result };
    }

    const save = turn
      ? (result: unknown, manager?: EntityManager) =>
          turn.session.repo.saveToolResult(
            turn.session.ref,
            turn.index,
            call.id,
            result ?? null,
            manager
          )
      : undefined;
    // A draft or memory commits together with its saved result, so a
    // continued turn never writes it twice (#582).
    const commitsWithData =
      save !== undefined &&
      (call.name === DraftReminderEmailTool.NAME ||
        call.name === SAVE_COPILOT_MEMORY_TOOL_NAME);
    const runWrite: RunWrite | undefined = commitsWithData
      ? async (write) =>
          this.dataSource.transaction(async (manager) => {
            const result = await write(manager);
            await save?.(result, manager);
            return result;
          })
      : undefined;
    const outcome = await this.runToolWithPolicy(call, context, () =>
      this.executeTool(call, context, runWrite)
    );
    if (!outcome.ok) {
      this.logToolFailure(call, context, outcome.error, outcome.cause);
    }
    const result = outcome.ok ? outcome.result : outcome.error;
    if (!(commitsWithData && outcome.ok)) await save?.(result);
    return { id: call.id, result };
  }

  private logToolFailure(
    call: AIToolCall,
    context: CopilotToolRunContext,
    error: CopilotToolErrorPayload,
    cause: unknown
  ): void {
    const user = this.tenantContext.getCurrentUser();
    this.logger.error({
      message: 'Copilot tool call failed',
      toolName: call.name,
      errorCode: error.errorCode,
      attempts: error.attempts,
      organizationId: context.organizationId,
      userId: context.userId,
      requestId: user?.requestId,
      // Keep the original stack in logs; only the sanitized payload reaches
      // the model.
      error: cause instanceof Error ? cause.stack : String(cause)
    });
  }

  private async executeTool(
    call: AIToolCall,
    context: CopilotToolRunContext,
    runWrite?: RunWrite
  ): Promise<unknown> {
    const { name, arguments: input } = call;
    // A provider can echo a function name that was never advertised for this
    // role; refusing here keeps the gate in getTools authoritative.
    if (!context.allowedToolNames.has(name)) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Tool Copilot không xác định: "${name}".`
      );
    }
    switch (name) {
      case GetReceivableSummaryTool.NAME:
        return this.getReceivableSummaryTool.execute({
          customerId: requiredString(input, 'customerId')
        });
      case GetCollectionActivityTimelineTool.NAME:
        return this.getCollectionActivityTimelineTool.execute({
          customerId: requiredString(input, 'customerId'),
          limit: typeof input.limit === 'number' ? input.limit : undefined
        });
      case GetPaymentHistoryTool.NAME:
        return this.getPaymentHistoryTool.execute({
          customerId: requiredString(input, 'customerId'),
          limit: typeof input.limit === 'number' ? input.limit : undefined
        });
      case FindOverdueReceivablesTool.NAME: {
        const { search, limit } = validateSearchAndLimit(input);
        const cursor = input.cursor;
        if (cursor !== undefined && !isValidOverdueCursor(cursor)) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            'Cursor không hợp lệ.'
          );
        }
        const sortBy = input.sortBy;
        if (
          sortBy !== undefined &&
          sortBy !== 'due_date_asc' &&
          sortBy !== 'amount_desc'
        ) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            'Tham số sortBy chỉ nhận "due_date_asc" hoặc "amount_desc".'
          );
        }
        return this.findOverdueReceivablesTool.execute({
          search,
          limit,
          cursor,
          sortBy,
          minDaysOverdue: input.minDaysOverdue as number | undefined
        });
      }
      case RankReceivablesByRiskTool.NAME: {
        if (!this.rankReceivablesByRiskTool) {
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Công cụ xếp hạng rủi ro không khả dụng.'
          );
        }
        const { search, limit } = validateSearchAndLimit(input);
        return this.rankReceivablesByRiskTool.execute({
          search,
          limit
        });
      }
      case GetCashFlowSnapshotTool.NAME:
        if (
          !input ||
          typeof input !== 'object' ||
          Array.isArray(input) ||
          Object.keys(input).some((key) => key !== 'comparison')
        ) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            'Tham số snapshot không hợp lệ.'
          );
        }
        if (!this.getCashFlowSnapshotTool) {
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Công cụ snapshot dòng tiền không khả dụng.'
          );
        }
        return input.comparison === undefined
          ? this.getCashFlowSnapshotTool.execute()
          : this.getCashFlowSnapshotTool.execute(input.comparison);
      case GetExceptionQueueItemsTool.NAME:
        if (!this.getExceptionQueueItemsTool) {
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Công cụ Exception Queue không khả dụng.'
          );
        }
        return this.getExceptionQueueItemsTool.execute({
          page: input.page,
          limit: input.limit,
          search: input.search,
          status: input.status
        });
      case GetReceivableCombinationSuggestionsTool.NAME:
        if (!this.getReceivableCombinationSuggestionsTool) {
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Công cụ nhóm khoản phải thu không khả dụng.'
          );
        }
        return this.getReceivableCombinationSuggestionsTool.execute({
          bankTransactionId: requiredString(input, 'bankTransactionId'),
          customerName:
            typeof input.customerName === 'string'
              ? input.customerName
              : undefined
        });
      case FlagUnusualPaymentPatternsTool.NAME: {
        if (!this.flagUnusualPaymentPatternsTool) {
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Công cụ phát hiện thanh toán bất thường không khả dụng.'
          );
        }
        const limit = input.limit;
        if (
          limit !== undefined &&
          (typeof limit !== 'number' ||
            !Number.isInteger(limit) ||
            limit < 1 ||
            limit > 10)
        ) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            'Tham số limit phải là số nguyên từ 1 đến 10.'
          );
        }
        return this.flagUnusualPaymentPatternsTool.execute({ limit });
      }
      case DraftReminderEmailTool.NAME: {
        const draft = {
          receivableId: requiredString(input, 'receivableId'),
          subject: requiredString(input, 'subject'),
          bodyHtml: requiredString(input, 'bodyHtml'),
          ...resolveWrittenStyle(
            context.draftChoice ?? { tone: null, language: null },
            context.draftChoice?.organizationDefaultFields,
            input,
            context.hasMemory
          )
        };
        const { organizationId, userId } = context;
        return runWrite
          ? this.draftReminderEmailTool.execute(
              draft,
              organizationId,
              userId,
              runWrite
            )
          : this.draftReminderEmailTool.execute(draft, organizationId, userId);
      }
      case PrepareBatchReminderDraftsTool.NAME: {
        if (!this.prepareBatchReminderDraftsTool) {
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Công cụ soạn nháp hàng loạt không khả dụng.'
          );
        }
        if (!context.conversationId) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            'prepareBatchReminderDrafts cần conversationId.'
          );
        }
        const receivableIds = input.receivableIds;
        if (
          !Array.isArray(receivableIds) ||
          receivableIds.some((id) => typeof id !== 'string' || id.length === 0)
        ) {
          throw new AppError(
            ErrorCode.VALIDATION_ERROR,
            'receivableIds phải là mảng các khoản phải thu.'
          );
        }
        const batch = [
          { receivableIds: receivableIds as string[] },
          context.organizationId,
          context.userId,
          context.conversationId,
          context.draftChoice
        ] as const;
        const turn = context.turn;
        if (!turn) return this.prepareBatchReminderDraftsTool.execute(...batch);
        return this.prepareBatchReminderDraftsTool.execute(...batch, {
          done: turn.replay?.batchItems[call.id] ?? {},
          save: (receivableId, item, tx) =>
            turn.session.repo.saveBatchItem(
              turn.session.ref,
              turn.index,
              call.id,
              receivableId,
              item,
              tx
            )
        });
      }
      case SAVE_COPILOT_MEMORY_TOOL_NAME: {
        if (!this.saveCopilotMemory) {
          throw new AppError(
            ErrorCode.INTERNAL_SERVER_ERROR,
            'Công cụ ghi nhớ không khả dụng.'
          );
        }
        const memory = {
          content: input.content,
          quote: input.quote,
          customerId: input.customerId,
          replacesMemoryId: input.replacesMemoryId,
          userMessage: context.userMessage
        };
        return runWrite
          ? this.saveCopilotMemory.execute(memory, runWrite)
          : this.saveCopilotMemory.execute(memory);
      }
      case SendReminderEmailTool.NAME:
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          'sendReminderEmail phải được chặn trước khi thực thi.'
        );
      default:
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `Tool Copilot không xác định: "${name}".`
        );
    }
  }

  // Runs every tool call in a response except sendReminderEmail (which is
  // never executed — it's intercepted into a pending action) and returns
  // each call's result keyed by call id, for both attaching as message
  // output and (for draftReminderEmail) surfacing to the frontend.
  private async runNonSendToolCalls(
    calls: AIToolCall[],
    context: CopilotToolRunContext
  ): Promise<Map<string, unknown>> {
    // Same policy, logging and context as the main loop; only the send call
    // (which is intercepted into a pending action) is left out.
    const results = await this.runToolCalls(
      calls.filter((call) => call.name !== SendReminderEmailTool.NAME),
      context
    );
    return new Map(results.map(({ id, result }) => [id, result]));
  }

  // Merges draft results accumulated from earlier iterations of this turn
  // with this response's own tool calls (each looked up in outputByCallId),
  // into the toolCalls array persisted on the turn-ending message.
  private buildToolCallRecords(
    draftToolCalls: ToolCallRecord[],
    calls: AIToolCall[],
    outputByCallId: Map<string, unknown>,
    announced?: ReadonlySet<string>
  ): ToolCallRecord[] {
    const current = calls.map((call) => ({
      id: call.id,
      name: call.name,
      input: call.arguments,
      output: outputByCallId.get(call.id) ?? null
    }));
    return [
      ...draftToolCalls,
      ...current.filter((record) => !isAnnouncedMemory(record, announced))
    ];
  }

  // Appends any successful draftReminderEmail result from this iteration
  // onto the turn's running draftToolCalls accumulator, so it survives to
  // whichever later iteration ends up persisting the turn's message.
  private trackDraftToolCalls(
    calls: AIToolCall[],
    toolResults: Array<{ id: string; result: unknown }>,
    draftToolCalls: ToolCallRecord[],
    announced?: ReadonlySet<string>
  ): void {
    for (const call of calls) {
      const toolResult = toolResults.find((r) => r.id === call.id);
      if (
        toolResult &&
        (isDraftReminderEmailResult(call.name, toolResult.result) ||
          // Kept here too: a turn that ends in a send proposal persists only
          // this list, and a saved memory must stay visible and undoable.
          call.name === SAVE_COPILOT_MEMORY_TOOL_NAME)
      ) {
        const record = {
          id: call.id,
          name: call.name,
          input: call.arguments,
          output: toolResult.result
        };
        if (!isAnnouncedMemory(record, announced)) draftToolCalls.push(record);
      }
    }
  }

  // Same accumulator as trackDraftToolCalls, but for every tool that is not a
  // send/draft call. Their outputs are what a later turn needs to pick up where
  // this one stopped (a continuation cursor, a page of results), so they are
  // persisted alongside the answer instead of being dropped once the turn ends.
  // This is deliberately NOT "is a read tool": prepareBatchReminderDrafts is a
  // write, yet its output is the source of the batch draft cards (#548), so
  // tracking keeps its own original rule while retryability comes from the
  // registry.
  private trackReadToolCalls(
    calls: AIToolCall[],
    toolResults: Array<{ id: string; result: unknown }>,
    readToolCalls: ToolCallRecord[]
  ): void {
    for (const call of calls) {
      if (
        call.name === SendReminderEmailTool.NAME ||
        call.name === DraftReminderEmailTool.NAME ||
        call.name === SAVE_COPILOT_MEMORY_TOOL_NAME
      ) {
        continue;
      }
      const toolResult = toolResults.find((r) => r.id === call.id);
      readToolCalls.push({
        id: call.id,
        name: call.name,
        input: call.arguments,
        output: toolResult?.result ?? null
      });
    }
  }

  // prepareBatchReminderDrafts creates its pending actions inside the tool
  // (one per prepared draft); collect them here so the turn result can carry
  // the whole batch to the common confirmation screen.
  private async collectBatchPendingActions(
    calls: AIToolCall[],
    toolResults: Array<{ id: string; result: unknown }>,
    acc: CopilotPendingAction[]
  ): Promise<void> {
    for (const call of calls) {
      if (call.name !== PrepareBatchReminderDraftsTool.NAME) continue;
      const result = toolResults.find((r) => r.id === call.id)?.result;
      if (
        !result ||
        typeof result !== 'object' ||
        !('items' in result) ||
        !Array.isArray((result as PrepareBatchReminderDraftsResult).items)
      ) {
        continue;
      }
      const createdIds = (
        result as PrepareBatchReminderDraftsResult
      ).items.flatMap((item) =>
        item.status === 'created' ? [item.pendingActionId] : []
      );
      if (createdIds.length === 0) continue;
      const actions = await this.pendingActionRepo.findByIds(createdIds);
      const byId = new Map(actions.map((action) => [action.id, action]));
      for (const id of createdIds) {
        const action = byId.get(id);
        if (action) acc.push(action);
      }
    }
  }

  private toAiHistory(messages: CopilotMessageRecord[]): AIChatMessage[] {
    // flatMap, not map: an assistant message carrying toolCalls must be
    // followed by one 'tool' message per call, or the provider rejects the
    // request (tool_calls without matching tool results).
    return messages.flatMap((message): AIChatMessage[] => {
      if (message.role === 'GUIDED') return [];
      if (message.role === 'TOOL') {
        return [
          {
            role: 'tool',
            content: message.content,
            toolCallId: message.toolCalls?.[0]?.id
          }
        ];
      }
      const toolCalls = message.toolCalls ?? [];
      const assistant: AIChatMessage = {
        role: message.role === 'ASSISTANT' ? 'assistant' : 'user',
        content: message.content,
        toolCalls: toolCalls.map((call) => ({
          id: call.id,
          name: call.name,
          arguments: asArguments(call.input)
        }))
      };
      return [
        assistant,
        ...toolCalls.map(
          (call): AIChatMessage => ({
            role: 'tool',
            content: JSON.stringify(call.output ?? null),
            toolCallId: call.id
          })
        )
      ];
    });
  }

  private conversationSummaryEnabled(): boolean {
    return (
      (process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED ?? '')
        .trim()
        .toLowerCase() !== 'false'
    );
  }

  private async buildModelContext(
    conversationId: string,
    draftChoice?: TurnDraftChoice,
    // The question a stored turn answers (#582).
    questionMessageId?: string
  ): Promise<AIChatMessage[]> {
    const enabled = this.conversationSummaryEnabled();
    let summaryBlock = '';
    let hasCoveredHistory = false;
    if (enabled) {
      const state =
        await this.conversationRepo.getContextSummaryState(conversationId);
      hasCoveredHistory = state?.coveredThroughMessageId != null;
      const summary = parseStoredSummary(state?.summary);
      summaryBlock = summary ? renderConversationSummaryBlock(summary) : '';
    }
    const [currentPending, latestResolved] = await Promise.all([
      this.pendingActionRepo.findCurrentPending(conversationId),
      this.pendingActionRepo.findLatestResolved(conversationId)
    ]);
    const pendingBlock = renderPendingActionBlock(
      currentPending,
      latestResolved
    );
    // Before any history is covered by a summary, keep the pre-feature window
    // (newest 20) so short conversations behave exactly as they did before.
    const useLegacyWindow = !summaryBlock && !hasCoveredHistory;
    const windowSize = useLegacyWindow ? 20 : RECENT_TAIL_MAX_MESSAGES;
    // A failed attempt may have stored a memory notice after the question; a
    // continued turn must not see it, so load a few more and cut there.
    const loaded = await this.conversationRepo.listRecentMessages(
      conversationId,
      questionMessageId ? windowSize + MAX_COPILOT_TOOL_ITERATIONS : windowSize
    );
    const question = loaded.findIndex(
      (message) => message.id === questionMessageId
    );
    const recent = (
      question < 0 ? loaded : loaded.slice(0, question + 1)
    ).slice(-windowSize);
    let tail = useLegacyWindow
      ? selectRecentTail(recent, 20, HARD_CONTEXT_MAX_CHARS)
      : selectRecentTail(recent);
    const { user: userDraftChoice, organizationDefault } = splitDraftChoice(
      draftChoice ?? { tone: null, language: null },
      draftChoice?.organizationDefaultFields
    );
    const organizationDefaultNote =
      renderOrganizationDefaultNote(organizationDefault);
    let memoryBlock = renderCopilotMemoryBlock(
      (await this.listCopilotMemories?.execute()) ?? []
    );
    const assemble = (): AIChatMessage[] => {
      const messages: AIChatMessage[] = [
        { role: 'system', content: SYSTEM_PROMPT }
      ];
      if (summaryBlock) {
        messages.push({ role: 'system', content: summaryBlock });
      }
      // Lowest priority first: organization default, memory, this turn's choice.
      if (organizationDefaultNote) {
        messages.push({ role: 'system', content: organizationDefaultNote });
      }
      if (memoryBlock) {
        messages.push({ role: 'system', content: memoryBlock });
      }
      const draftChoiceNote = renderDraftChoiceNote(userDraftChoice);
      if (draftChoiceNote) {
        messages.push({ role: 'system', content: draftChoiceNote });
      }
      if (pendingBlock) {
        messages.push({ role: 'system', content: pendingBlock });
      }
      messages.push(...this.toAiHistory(tail));
      return messages;
    };
    const totalChars = (messages: AIChatMessage[]): number =>
      messages.reduce(
        (sum, message) =>
          sum +
          (message.content?.length ?? 0) +
          (message.toolCalls ? JSON.stringify(message.toolCalls).length : 0),
        0
      );
    let messages = assemble();
    if (totalChars(messages) > HARD_CONTEXT_MAX_CHARS) {
      if (enabled) {
        await this.maintainConversationSummary(conversationId, 'emergency');
        const refreshedState = await this.conversationRepo
          .getContextSummaryState(conversationId)
          .catch(() => null);
        const refreshedSummary = parseStoredSummary(refreshedState?.summary);
        summaryBlock = refreshedSummary
          ? renderConversationSummaryBlock(refreshedSummary)
          : summaryBlock;
        messages = assemble();
      }
      // The hard cap holds even with the kill switch off: shrink the tail at
      // message boundaries until the assembled context fits.
      while (totalChars(messages) > HARD_CONTEXT_MAX_CHARS && tail.length > 1) {
        tail = tail.slice(1);
        messages = assemble();
      }
      // The question itself outranks memory when only one of them fits.
      if (memoryBlock && totalChars(messages) > HARD_CONTEXT_MAX_CHARS) {
        memoryBlock = '';
        messages = assemble();
      }
    }
    return messages;
  }

  private contextCursorFromState(
    state: CopilotConversationContextState
  ): CopilotContextCursor | null {
    if (!state.coveredThroughMessageId || !state.coveredThroughCreatedAt) {
      return null;
    }
    return {
      id: state.coveredThroughMessageId,
      createdAt: new Date(state.coveredThroughCreatedAt)
    };
  }

  private async summarizeChunk(
    existing: ConversationSummaryData | null,
    chunk: CopilotMessageRecord[],
    conversationId: string
  ): Promise<{
    goal: string;
    conclusions: string[];
    openItems: string[];
  }> {
    const startedAt = Date.now();
    const model = process.env.AI_PROVIDER_MODEL ?? 'gpt-4o-mini';
    try {
      const response = await withTimeout(
        this.aiProvider.createChatCompletion(
          [
            { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
            {
              role: 'user',
              content: JSON.stringify({
                existingSummary: existing
                  ? {
                      goal: existing.goal,
                      conclusions: existing.conclusions,
                      openItems: existing.openItems
                    }
                  : null,
                newMessages: chunk.map(renderChunkMessageForSummary)
              })
            }
          ],
          [SUMMARY_TOOL],
          { toolChoice: 'required', maxOutputTokens: 1024 }
        ),
        MODEL_CALL_TIMEOUT_MS
      );
      try {
        await this.usageLogRepo.log({
          conversationId,
          model,
          promptVersion: SUMMARY_PROMPT_VERSION,
          inputTokens: response.inputTokens,
          outputTokens: response.outputTokens,
          latencyMs: Date.now() - startedAt,
          toolCallsCount: response.toolCalls.length,
          isError: false
        });
      } catch {
        // Usage logging is best-effort for summary calls; it must not fail maintenance.
      }
      const call = response.toolCalls.find(
        (toolCall) => toolCall.name === SUMMARY_TOOL_NAME
      );
      const args = call ? asArguments(call.arguments) : {};
      const toTextList = (value: unknown): string[] | null => {
        if (!Array.isArray(value)) return null;
        if (!value.every((item) => typeof item === 'string')) return null;
        return value.map((item) => normalizeSummaryText(item)).filter(Boolean);
      };
      const goal =
        typeof args.goal === 'string' ? normalizeSummaryText(args.goal) : '';
      const conclusions = toTextList(args.conclusions);
      const openItems = toTextList(args.openItems);
      if (!call || !goal || !conclusions || !openItems) {
        throw new AppError(
          ErrorCode.INTERNAL_SERVER_ERROR,
          'Invalid conversation summary response'
        );
      }
      return { goal, conclusions, openItems };
    } catch (error) {
      try {
        await this.usageLogRepo.log({
          conversationId,
          model,
          promptVersion: SUMMARY_PROMPT_VERSION,
          inputTokens: null,
          outputTokens: null,
          latencyMs: Date.now() - startedAt,
          toolCallsCount: 0,
          isError: true
        });
      } catch {
        // Best-effort only; the original summary error is what matters.
      }
      throw error;
    }
  }

  private async maintainOneSummaryChunk(
    conversationId: string,
    mode: 'post-turn' | 'emergency'
  ): Promise<boolean> {
    const state =
      await this.conversationRepo.getContextSummaryState(conversationId);
    if (!state) return false;
    const existingSummary = parseStoredSummary(state.summary);
    const cursor =
      state.summary != null && existingSummary === null
        ? null
        : this.contextCursorFromState(state);
    const recent = await this.conversationRepo.listRecentMessages(
      conversationId,
      RECENT_TAIL_MAX_MESSAGES
    );
    const tail = selectRecentTail(recent);
    const tailStart = tail[0];
    if (mode === 'post-turn') {
      // The batch floor counts only the not-yet-summarized segment before the
      // tail; counting the tail too would call the summarizer every turn once
      // a summary exists.
      const eligible = await this.conversationRepo.countMessagesAfterCursor(
        conversationId,
        cursor,
        tailStart
          ? {
              id: tailStart.id,
              createdAt: new Date(tailStart.createdAt)
            }
          : null
      );
      const tailChars = tail.reduce(
        (sum, message) => sum + messageCharLength(message),
        0
      );
      const softTriggered =
        existingSummary !== null ||
        eligible.count + tail.length > SUMMARY_SOFT_TRIGGER_MAX_MESSAGES ||
        eligible.chars + tailChars > SUMMARY_SOFT_TRIGGER_MAX_CHARS;
      const batchReady =
        eligible.count >= SUMMARY_BATCH_MIN_MESSAGES ||
        eligible.chars >= SUMMARY_BATCH_MIN_CHARS;
      if (!softTriggered || !batchReady) return false;
    }
    const after = await this.conversationRepo.listMessagesAfterCursor(
      conversationId,
      cursor,
      200
    );
    const candidates = tailStart
      ? after.filter(
          (message) =>
            compareCursor(
              { id: message.id, createdAt: new Date(message.createdAt) },
              {
                id: tailStart.id,
                createdAt: new Date(tailStart.createdAt)
              }
            ) < 0
        )
      : after;
    const chunk = selectSummaryChunk(candidates);
    if (chunk.length === 0) return false;

    try {
      const latestResolved = await this.pendingActionRepo
        .findLatestResolved(conversationId)
        .catch(() => null);
      const extracted = extractConversationFacts(chunk, latestResolved);
      const narrative = await this.summarizeChunk(
        existingSummary,
        chunk,
        conversationId
      );
      const summary: ConversationSummaryData = {
        version: 1,
        goal: narrative.goal,
        conclusions: narrative.conclusions,
        openItems: narrative.openItems,
        facts: mergeSummaryLines(existingSummary?.facts ?? [], extracted.facts),
        toolCalls: mergeSummaryLines(
          existingSummary?.toolCalls ?? [],
          extracted.toolCalls
        )
      };
      const last = chunk[chunk.length - 1];
      return await this.conversationRepo.persistConversationSummary(
        conversationId,
        state.summaryVersion,
        summary,
        { id: last.id, createdAt: new Date(last.createdAt) }
      );
    } catch (error) {
      const user = this.tenantContext.getCurrentUser();
      this.logger.warn({
        message: 'Copilot conversation summary chunk failed',
        conversationId,
        organizationId: user?.organizationId,
        userId: user?.userId,
        requestId: user?.requestId,
        mode,
        chunkMessages: chunk.length,
        chunkChars: chunk.reduce(
          (sum, message) => sum + messageCharLength(message),
          0
        ),
        error: error instanceof Error ? error.stack : String(error)
      });
      return false;
    }
  }

  private async maintainConversationSummary(
    conversationId: string,
    mode: 'post-turn' | 'emergency'
  ): Promise<boolean> {
    if (!this.conversationSummaryEnabled()) return false;
    try {
      const maxChunks = mode === 'emergency' ? 3 : 1;
      let maintained = false;
      for (let index = 0; index < maxChunks; index += 1) {
        const didMaintain = await this.maintainOneSummaryChunk(
          conversationId,
          mode
        );
        if (!didMaintain) break;
        maintained = true;
      }
      return maintained;
    } catch (error) {
      const user = this.tenantContext.getCurrentUser();
      this.logger.warn({
        message: 'Copilot conversation summary maintenance failed',
        conversationId,
        organizationId: user?.organizationId,
        userId: user?.userId,
        requestId: user?.requestId,
        mode,
        error: error instanceof Error ? error.stack : String(error)
      });
      return false;
    }
  }

  private triggerConversationSummaryMaintenance(conversationId: string): void {
    if (!this.conversationSummaryEnabled()) return;
    void this.maintainConversationSummary(conversationId, 'post-turn').catch(
      () => undefined
    );
  }

  // A send is only intercepted when the role was actually offered the tool:
  // a hallucinated send from a role without it must fall through to
  // executeTool's refusal instead of creating a pending action. Shared by
  // execute and executeStreaming so the two paths cannot drift apart.
  private findOfferedSendCall(
    toolCalls: AIToolCall[],
    allowedToolNames: ReadonlySet<string>
  ): AIToolCall | undefined {
    return allowedToolNames.has(SendReminderEmailTool.NAME)
      ? toolCalls.find((call) => call.name === SendReminderEmailTool.NAME)
      : undefined;
  }

  private async storedMemoryKeys(conversationId: string): Promise<Set<string>> {
    const recent = await this.conversationRepo.listRecentMessages(
      conversationId,
      RECENT_TAIL_MAX_MESSAGES
    );
    return new Set(
      recent
        .flatMap((message) => message.toolCalls ?? [])
        .filter(isSavedMemoryCall)
        .map(savedMemoryKey)
    );
  }

  // A saved memory is active whatever happens to the rest of the turn, so its
  // notice and undo must survive a turn that ends without an answer (#583).
  // The stored messages decide what is missing: a transaction can roll an
  // answer back, or commit it and still report an error.
  private async storeUnansweredMemories(
    conversationId: string,
    savedMemoryCalls: ToolCallRecord[],
    content: string
  ): Promise<void> {
    if (savedMemoryCalls.length === 0) return;
    try {
      const stored = await this.storedMemoryKeys(conversationId);
      const missing = savedMemoryCalls.filter(
        (call) => !stored.has(savedMemoryKey(call))
      );
      if (missing.length === 0) return;
      await this.conversationRepo.appendMessage({
        conversationId,
        role: 'ASSISTANT',
        content,
        toolCalls: missing,
        createdAt: new Date(),
        isPartial: true
      });
      this.triggerConversationSummaryMaintenance(conversationId);
    } catch (error) {
      // The caller still has to report why the turn itself failed.
      const user = this.tenantContext.getCurrentUser();
      this.logger.error({
        message: 'Copilot saved-memory notice could not be stored',
        conversationId,
        organizationId: user?.organizationId,
        userId: user?.userId,
        requestId: user?.requestId,
        error: error instanceof Error ? error.stack : String(error)
      });
    }
  }

  async execute(input: CopilotChatInput): Promise<CopilotChatResult> {
    const savedMemoryCalls: ToolCallRecord[] = [];
    try {
      return await this.runTurn(input, savedMemoryCalls);
    } catch (error) {
      await this.storeUnansweredMemories(
        input.conversationId,
        savedMemoryCalls,
        FAILED_BEFORE_ANSWER_MESSAGE
      );
      throw error;
    }
  }

  private async runTurn(
    input: CopilotChatInput,
    savedMemoryCalls: ToolCallRecord[]
  ): Promise<CopilotChatResult> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const canSendReminders = ROLE_PERMISSIONS[user.role].includes(
      Permission.REMINDER_SEND_MANUAL
    );
    const canAllocatePayments = ROLE_PERMISSIONS[user.role].includes(
      Permission.PAYMENT_ALLOCATE
    );

    await this.persistUserMessage(input, user);

    const draftChoice = {
      tone: input.tone ?? null,
      language: input.language ?? null,
      organizationDefaultFields: input.organizationDefaultFields
    };
    const messages: AIChatMessage[] = await this.buildModelContext(
      input.conversationId,
      draftChoice
    );
    const tools = this.toolRegistry.getTools(
      canSendReminders,
      canAllocatePayments
    );
    const allowedToolNames = new Set(tools.map((tool) => tool.function.name));
    const draftToolCalls: ToolCallRecord[] = [];
    // Read tools are re-run every turn, but their results still have to be
    // carried across turns: a continuation cursor (findOverdueReceivables'
    // nextCursor) exists only in this history. Without it "xem tiếp" restarts
    // from page one.
    const readToolCalls: ToolCallRecord[] = [];
    const batchPendingActions: CopilotPendingAction[] = [];

    for (
      let iteration = 0;
      iteration < MAX_COPILOT_TOOL_ITERATIONS;
      iteration += 1
    ) {
      // Built once per round: the round budget is the only part that changes.
      const context = toolRunContext(
        {
          organizationId: user.organizationId,
          userId: user.userId,
          allowedToolNames,
          userMessage: input.userMessage,
          draftChoice,
          hasMemory: hasCopilotMemoryBlock(messages),
          conversationId: input.conversationId,
          savedMemoryCalls,
          // execute is not streaming, so nothing can abort mid-turn.
          isAborted: NO_ABORT
        },
        iteration
      );
      const response = await this.callModelWithRetry(
        messages,
        tools,
        input.conversationId
      );
      const sendCall = this.findOfferedSendCall(
        response.toolCalls,
        allowedToolNames
      );

      if (sendCall) {
        const draftId = requiredString(sendCall.arguments, 'draftId');
        const receivableId = requiredString(sendCall.arguments, 'receivableId');
        const outputByCallId = await this.runNonSendToolCalls(
          response.toolCalls,
          context
        );
        const payload = await this.enrichSendCallOrThrow(
          sendCall,
          context,
          draftId,
          receivableId
        );
        const { pendingAction, saved } = await this.dataSource.transaction(
          async (manager) => {
            const action = await this.pendingActionRepo.create(
              input.conversationId,
              payload,
              manager
            );
            const message = await this.conversationRepo.appendMessage(
              {
                conversationId: input.conversationId,
                role: 'ASSISTANT',
                content: response.content ?? '',
                toolCalls: this.buildToolCallRecords(
                  draftToolCalls,
                  response.toolCalls,
                  outputByCallId
                ),
                createdAt: new Date()
              },
              manager
            );
            return { pendingAction: action, saved: message };
          }
        );
        this.triggerConversationSummaryMaintenance(input.conversationId);
        return {
          message: saved,
          pendingAction,
          pendingActions: [pendingAction]
        };
      }

      if (response.toolCalls.length === 0) {
        const saved = await this.conversationRepo.appendMessage({
          conversationId: input.conversationId,
          role: 'ASSISTANT',
          content: response.content ?? '',
          toolCalls:
            draftToolCalls.length + readToolCalls.length > 0
              ? [...readToolCalls, ...draftToolCalls]
              : null,
          createdAt: new Date()
        });
        this.triggerConversationSummaryMaintenance(input.conversationId);
        return { message: saved, ...batchPendingView(batchPendingActions) };
      }

      const toolResults = await this.runToolCalls(response.toolCalls, context);
      this.trackDraftToolCalls(response.toolCalls, toolResults, draftToolCalls);
      this.trackReadToolCalls(response.toolCalls, toolResults, readToolCalls);
      await this.collectBatchPendingActions(
        response.toolCalls,
        toolResults,
        batchPendingActions
      );
      messages.push({
        role: 'assistant',
        content: response.content,
        toolCalls: response.toolCalls
      });
      for (const toolResult of toolResults) {
        messages.push({
          role: 'tool',
          content: JSON.stringify(toolResult.result),
          toolCallId: toolResult.id
        });
      }
    }

    // Out of rounds: answer in plain Vietnamese instead of a generic error,
    // so the user knows what happened and what to do next.
    const saved = await this.persistRoundsExhausted(
      input.conversationId,
      readToolCalls,
      draftToolCalls
    );
    return { message: saved, ...batchPendingView(batchPendingActions) };
  }

  private appendAnswer(
    message: NewMessage,
    manager?: EntityManager
  ): Promise<CopilotMessageRecord> {
    return manager
      ? this.conversationRepo.appendMessage(message, manager)
      : this.conversationRepo.appendMessage(message);
  }

  private async finishTurn(
    session: TurnSession | undefined,
    status: 'COMPLETED' | 'STOPPED',
    assistantMessageId: string | null,
    manager?: EntityManager
  ): Promise<void> {
    await session?.repo.finish(
      session.ref,
      { status, assistantMessageId },
      manager
    );
  }

  // The answer and the end of a stored turn commit together (#582).
  private async commitAnswer<T extends CopilotMessageRecord | null>(
    session: TurnSession | undefined,
    status: 'COMPLETED' | 'STOPPED',
    write: (manager?: EntityManager) => Promise<T>
  ): Promise<T> {
    if (!session) return write();
    return this.dataSource.transaction(async (manager) => {
      const saved = await write(manager);
      await this.finishTurn(session, status, saved?.id ?? null, manager);
      return saved;
    });
  }

  // One ending for both paths: the same Vietnamese answer is persisted and
  // (in streaming) displayed, so stored and shown text cannot disagree.
  private async persistRoundsExhausted(
    conversationId: string,
    readToolCalls: ToolCallRecord[],
    draftToolCalls: ToolCallRecord[],
    session?: TurnSession
  ): Promise<CopilotMessageRecord> {
    const saved = await this.commitAnswer(session, 'COMPLETED', (manager) =>
      this.appendAnswer(
        {
          conversationId,
          role: 'ASSISTANT',
          content: TOOL_ROUNDS_EXHAUSTED_MESSAGE,
          toolCalls:
            readToolCalls.length + draftToolCalls.length > 0
              ? [...readToolCalls, ...draftToolCalls]
              : null,
          createdAt: new Date()
        },
        manager
      )
    );
    this.triggerConversationSummaryMaintenance(conversationId);
    return saved;
  }

  // Saves a partial assistant message for a stopped turn and triggers
  // summary maintenance. Returns the saved message, or null when there is
  // nothing worth persisting: no text and no memory saved. A saved memory is
  // already active, so its notice and undo must survive the Stop (#583).
  private async savePartialAnswer(
    conversationId: string,
    text: string,
    readToolCalls: ToolCallRecord[],
    draftToolCalls: ToolCallRecord[],
    session?: TurnSession
  ): Promise<CopilotMessageRecord | null> {
    const content =
      text ||
      (draftToolCalls.some(isSavedMemoryCall)
        ? STOPPED_BEFORE_ANSWER_MESSAGE
        : '');
    if (!content) {
      await this.finishTurn(session, 'STOPPED', null);
      return null;
    }
    const accumulated =
      readToolCalls.length + draftToolCalls.length > 0
        ? [...readToolCalls, ...draftToolCalls]
        : null;
    const saved = await this.commitAnswer(session, 'STOPPED', (manager) =>
      this.appendAnswer(
        {
          conversationId,
          role: 'ASSISTANT',
          content,
          toolCalls: accumulated,
          createdAt: new Date(),
          isPartial: true
        },
        manager
      )
    );
    this.triggerConversationSummaryMaintenance(conversationId);
    return saved;
  }

  // Saves a partial answer and returns the terminal event for a stopped turn.
  // Returns `done` with the saved partial message when there was text or a
  // saved memory, or `{ type: 'stopped' }` when there was neither.
  private async savePartialAndGetTerminalEvent(
    conversationId: string,
    text: string,
    readToolCalls: ToolCallRecord[],
    draftToolCalls: ToolCallRecord[],
    batchPendingActions: CopilotPendingAction[],
    session?: TurnSession
  ): Promise<CopilotStreamEvent> {
    const saved = await this.savePartialAnswer(
      conversationId,
      text,
      readToolCalls,
      draftToolCalls,
      session
    );
    if (saved) {
      return {
        type: 'done',
        message: saved,
        ...batchPendingView(batchPendingActions)
      };
    }
    return { type: 'stopped' };
  }

  // Keeps the lease of a stored turn alive and notices a Stop that another
  // request wrote on the turn row (#582).
  private startHeartbeat(
    session: TurnSession,
    stop: AbortController
  ): NodeJS.Timeout {
    let renewing = false;
    const timer = setInterval(async () => {
      if (renewing) return;
      renewing = true;
      try {
        const { owned, stopRequested } = await session.repo.renew(session.ref);
        // Without ownership the next write throws CopilotTurnLeaseLostError.
        if (!owned || stopRequested) stop.abort();
      } catch (error) {
        const user = this.tenantContext.getCurrentUser();
        this.logger.warn({
          message: 'Copilot turn lease renewal failed',
          turnId: session.ref.id,
          organizationId: session.ref.organizationId,
          userId: user?.userId,
          requestId: user?.requestId,
          error: error instanceof Error ? error.stack : String(error)
        });
      } finally {
        renewing = false;
      }
    }, COPILOT_TURN_RENEW_SECONDS * 1000);
    timer.unref();
    return timer;
  }

  // Wraps ONE provider streaming call with a hard timeout and usage logging.
  // Yields the provider's chunks unchanged. Throws CopilotModelTimeoutError
  // on timeout; simply ends on Stop. No retry on the streaming path.
  private async *streamModel(
    messages: AIChatMessage[],
    toolSpecs: Array<{
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    }>,
    conversationId: string,
    stopSignal?: AbortSignal
  ): AsyncGenerator<AIStreamChunk> {
    // If Stop was already set when the call starts, no call is made: do not
    // call the provider and write no usage row.
    if (stopSignal?.aborted) return;

    const startedAt = Date.now();
    const callController = new AbortController();
    // Track the latest non-null token counts seen across chunks
    let latestInputTokens: number | null = null;
    let latestOutputTokens: number | null = null;
    let toolCallsCount = 0;
    let isError = false;

    // ONE stop promise for the whole call — not per chunk. Resolves with a
    // done marker when Stop fires, ending the generator cleanly.
    let onStop: () => void = () => {};
    const stopped = new Promise<{ done: true; value: undefined }>((resolve) => {
      onStop = () => {
        callController.abort();
        resolve({ done: true, value: undefined });
      };
    });
    if (stopSignal?.aborted) onStop();
    else stopSignal?.addEventListener('abort', onStop, { once: true });

    // Hard limit for the WHOLE call, counted from the start — not reset by
    // each chunk. This single promise rejects when the deadline passes.
    let deadlineTimerId: ReturnType<typeof setTimeout> | null = null;
    const deadlinePromise = new Promise<never>((_, reject) => {
      deadlineTimerId = setTimeout(() => {
        callController.abort();
        reject(new CopilotModelTimeoutError());
      }, MODEL_CALL_TIMEOUT_MS);
    });
    // Prevent unhandled rejection if we leave before the deadline fires.
    deadlinePromise.catch(() => {});

    let iterator: AsyncIterator<AIStreamChunk> | null = null;
    try {
      const providerStream = this.aiProvider.streamChatCompletion(
        messages,
        toolSpecs,
        { maxOutputTokens: MAX_OUTPUT_TOKENS, signal: callController.signal }
      );
      iterator = providerStream[Symbol.asyncIterator]();

      for (;;) {
        // Race the next() against the absolute deadline or Stop. The
        // provider may ignore the signal and hang, so we cannot rely on
        // it alone.
        const nextPromise = iterator.next();
        // Attach a no-op catch so a late rejection cannot become an
        // unhandled rejection if we leave early.
        nextPromise.catch(() => {});

        const result = await Promise.race([
          stopped,
          nextPromise,
          deadlinePromise
        ]);

        if (result.done) break;
        const chunk = result.value;
        if (chunk.inputTokens !== null) latestInputTokens = chunk.inputTokens;
        if (chunk.outputTokens !== null)
          latestOutputTokens = chunk.outputTokens;
        if (chunk.toolCalls) toolCallsCount += chunk.toolCalls.length;
        yield chunk;
      }
    } catch (error) {
      // Stop wins over any error: if the stop signal fired, end cleanly
      // with isError: false, even if the provider threw because of the abort.
      if (stopSignal?.aborted) return;
      isError = true;
      throw error;
    } finally {
      // Clear the deadline timer
      if (deadlineTimerId) clearTimeout(deadlineTimerId);
      stopSignal?.removeEventListener('abort', onStop);
      // Always cancel the per-call controller on every exit. After a
      // completed call this does nothing; on Stop or timeout it ensures
      // the provider request is really cancelled.
      callController.abort();
      // Leave the provider iterator early without awaiting return(): it can
      // hang behind a pending next(). Attach a no-op catch so it cannot
      // become an unhandled rejection.
      if (iterator) {
        const returnResult = iterator.return?.();
        if (returnResult) {
          Promise.resolve(returnResult).catch(() => {});
        }
      }
      // Write exactly one usage log per provider call, even on error,
      // timeout, or Stop. A failing log write must not break the answer.
      try {
        await this.usageLogRepo.log({
          conversationId,
          model: process.env.AI_PROVIDER_MODEL ?? 'gpt-4o-mini',
          promptVersion: PROMPT_VERSION,
          inputTokens: latestInputTokens,
          outputTokens: latestOutputTokens,
          latencyMs: Date.now() - startedAt,
          toolCallsCount,
          isError
        });
      } catch (logError) {
        const user = this.tenantContext.getCurrentUser();
        this.logger.warn({
          message: 'Copilot usage log write failed on streaming path',
          conversationId,
          organizationId: user?.organizationId,
          userId: user?.userId,
          requestId: user?.requestId,
          error: logError instanceof Error ? logError.stack : String(logError)
        });
      }
    }
  }

  // ponytail: no silent retry on the streaming path (unlike
  // callModel/callModelWithRetry) — a silent retry after the user has already
  // seen partial streamed text would be confusing UX. A hard timeout and
  // per-call usage logging are handled by streamModel above; today's usage
  // limit is enforced by planLimitService inside persistUserMessage before
  // this runs at all.
  async *executeStreaming(
    input: CopilotChatInput,
    isAborted: () => boolean,
    signal?: AbortSignal,
    // A turn this process owns, from `begin` or `claim` (#582).
    turn?: CopilotTurn
  ): AsyncGenerator<CopilotStreamEvent> {
    const savedMemoryCalls: ToolCallRecord[] = [];
    let session: TurnSession | undefined;
    if (turn) {
      if (!this.turnRepo) throw new Error('Copilot turn store is not wired.');
      session = {
        ref: {
          id: turn.id,
          organizationId: turn.organizationId,
          attempt: turn.attempt
        },
        repo: this.turnRepo,
        rounds: turn.checkpoint?.rounds ?? [],
        announcedMemories: new Set()
      };
    }
    // Stop or lease loss seen by the heartbeat.
    const turnStop = new AbortController();
    const stopped = () => isAborted() || turnStop.signal.aborted;
    const stopSignal = session
      ? AbortSignal.any(signal ? [signal, turnStop.signal] : [turnStop.signal])
      : signal;
    const heartbeat = session && this.startHeartbeat(session, turnStop);
    try {
      const user = this.tenantContext.getCurrentUser();
      if (!user) {
        throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
      }
      if (session && session.rounds.length > 0) {
        session.announcedMemories = await this.storedMemoryKeys(
          input.conversationId
        );
      }
      const canSendReminders = ROLE_PERMISSIONS[user.role].includes(
        Permission.REMINDER_SEND_MANUAL
      );
      const canAllocatePayments = ROLE_PERMISSIONS[user.role].includes(
        Permission.PAYMENT_ALLOCATE
      );

      const draftChoice = {
        tone: input.tone ?? null,
        language: input.language ?? null,
        organizationDefaultFields: input.organizationDefaultFields
      };
      const messages: AIChatMessage[] = await this.buildModelContext(
        input.conversationId,
        draftChoice,
        turn?.userMessageId
      );
      const tools = this.toolRegistry.getTools(
        canSendReminders,
        canAllocatePayments
      );
      const toolSpecs = tools.map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        parameters: { ...tool.function.parameters }
      }));
      const allowedToolNames = new Set(tools.map((tool) => tool.function.name));
      const draftToolCalls: ToolCallRecord[] = [];
      const readToolCalls: ToolCallRecord[] = [];
      const batchPendingActions: CopilotPendingAction[] = [];
      // Latest non-empty streamed text from any round so far. When Stop
      // arrives between rounds (the current round has no text yet), the
      // partial save falls back to this.
      let lastNonEmptyText = '';

      for (
        let iteration = 0;
        // Saved rounds are read back even after a Stop, so the partial answer
        // still carries the drafts and memories they made.
        iteration < MAX_COPILOT_TOOL_ITERATIONS &&
        (!stopped() || session?.rounds[iteration]);
        iteration += 1
      ) {
        const replay = session?.rounds[iteration];
        // Built once per round: the round budget is the only part that changes.
        const context = toolRunContext(
          {
            organizationId: user.organizationId,
            userId: user.userId,
            allowedToolNames,
            userMessage: input.userMessage,
            draftChoice,
            hasMemory: hasCopilotMemoryBlock(messages),
            conversationId: input.conversationId,
            savedMemoryCalls,
            isAborted: stopped,
            turn: session && { session, index: iteration, replay }
          },
          iteration
        );
        yield { type: 'status', text: 'Đang xử lý…' };

        let content = '';
        let toolCalls: AIToolCall[] = [];
        if (replay) {
          content = replay.content;
          // After a Stop nothing new runs: report only the finished calls.
          toolCalls = stopped()
            ? replay.toolCalls.filter((call) =>
                Object.hasOwn(replay.results, call.id)
              )
            : replay.toolCalls;
        } else {
          try {
            for await (const chunk of this.streamModel(
              messages,
              toolSpecs,
              input.conversationId,
              stopSignal
            )) {
              if (stopped()) break;
              if (chunk.contentDelta) {
                content += chunk.contentDelta;
                yield { type: 'delta', text: chunk.contentDelta };
              }
              if (chunk.toolCalls) toolCalls.push(...chunk.toolCalls);
            }
          } catch (error) {
            // Stop wins over any error: if the turn was aborted, swallow the
            // error so the abort handling below saves the partial. Otherwise
            // rethrow — CopilotModelTimeoutError propagates to the outer catch
            // which turns it into a COPILOT_TIMEOUT error event.
            if (!stopped()) throw error;
          }
        }
        if (content) lastNonEmptyText = content;
        if (stopped() && !replay) {
          // The turn was explicitly stopped via the Stop endpoint. A client
          // disconnect never aborts the turn — it only stops writing on the
          // controller side. Persist whatever text was already produced —
          // the current round's text, or if empty, the latest earlier round
          // that had any — so the conversation can be resumed later. If no
          // text was ever streamed, save nothing and yield `stopped`.
          const partialText = content || lastNonEmptyText;
          yield await this.savePartialAndGetTerminalEvent(
            input.conversationId,
            partialText,
            readToolCalls,
            draftToolCalls,
            batchPendingActions,
            session
          );
          return;
        }

        const sendCall = this.findOfferedSendCall(toolCalls, allowedToolNames);
        if (session && !replay && toolCalls.length > 0) {
          // A proposal that fails the same way every time must not be saved,
          // or continuing the turn could never succeed.
          if (sendCall) {
            await this.enrichSendCallOrThrow(
              sendCall,
              context,
              requiredString(sendCall.arguments, 'draftId'),
              requiredString(sendCall.arguments, 'receivableId')
            );
          }
          // Saved before any tool runs, so a continued turn never asks again.
          await session.repo.saveRound(session.ref, iteration, {
            content,
            toolCalls
          });
        }
        if (sendCall) {
          const draftId = requiredString(sendCall.arguments, 'draftId');
          const receivableId = requiredString(
            sendCall.arguments,
            'receivableId'
          );
          const outputByCallId = await this.runNonSendToolCalls(
            toolCalls,
            context
          );
          const payload = await this.enrichSendCallOrThrow(
            sendCall,
            context,
            draftId,
            receivableId
          );
          // Stop may have arrived while the non-send tools were running.
          // A stopped turn must not propose sending an email: skip the
          // transaction, record the finished non-send tools, save the
          // partial, and return.
          if (stopped()) {
            const toolResults = toolCalls
              .filter((call) => call.name !== SendReminderEmailTool.NAME)
              .map((call) => ({
                id: call.id,
                result: outputByCallId.get(call.id) ?? null
              }));
            this.trackDraftToolCalls(
              toolCalls,
              toolResults,
              draftToolCalls,
              session?.announcedMemories
            );
            this.trackReadToolCalls(toolCalls, toolResults, readToolCalls);
            const partialText = content || lastNonEmptyText;
            yield await this.savePartialAndGetTerminalEvent(
              input.conversationId,
              partialText,
              readToolCalls,
              draftToolCalls,
              batchPendingActions,
              session
            );
            return;
          }
          const { pendingAction, saved } = await this.dataSource.transaction(
            async (manager) => {
              const action = await this.pendingActionRepo.create(
                input.conversationId,
                payload,
                manager
              );
              const message = await this.conversationRepo.appendMessage(
                {
                  conversationId: input.conversationId,
                  role: 'ASSISTANT',
                  content,
                  toolCalls: this.buildToolCallRecords(
                    draftToolCalls,
                    toolCalls,
                    outputByCallId,
                    session?.announcedMemories
                  ),
                  createdAt: new Date()
                },
                manager
              );
              await this.finishTurn(session, 'COMPLETED', message.id, manager);
              return { pendingAction: action, saved: message };
            }
          );
          this.triggerConversationSummaryMaintenance(input.conversationId);
          yield {
            type: 'done',
            message: saved,
            pendingAction,
            pendingActions: [pendingAction]
          };
          return;
        }

        if (toolCalls.length === 0 && !replay) {
          const saved = await this.commitAnswer(
            session,
            'COMPLETED',
            (manager) =>
              this.appendAnswer(
                {
                  conversationId: input.conversationId,
                  role: 'ASSISTANT',
                  content,
                  toolCalls:
                    draftToolCalls.length + readToolCalls.length > 0
                      ? [...readToolCalls, ...draftToolCalls]
                      : null,
                  createdAt: new Date()
                },
                manager
              )
          );
          this.triggerConversationSummaryMaintenance(input.conversationId);
          yield {
            type: 'done',
            message: saved,
            ...batchPendingView(batchPendingActions)
          };
          return;
        }

        const toolResults = await this.runToolCalls(toolCalls, context);
        this.trackDraftToolCalls(
          toolCalls,
          toolResults,
          draftToolCalls,
          session?.announcedMemories
        );
        this.trackReadToolCalls(toolCalls, toolResults, readToolCalls);
        await this.collectBatchPendingActions(
          toolCalls,
          toolResults,
          batchPendingActions
        );
        messages.push({
          role: 'assistant',
          content: content || null,
          toolCalls
        });
        for (const toolResult of toolResults) {
          messages.push({
            role: 'tool',
            content: JSON.stringify(toolResult.result),
            toolCallId: toolResult.id
          });
        }
      }

      if (stopped()) {
        // Stop arrived between rounds (during a tool run or after the last
        // round's tools completed). Save the partial using the latest
        // non-empty text from any round. If no text was ever streamed,
        // yield `stopped`.
        yield await this.savePartialAndGetTerminalEvent(
          input.conversationId,
          lastNonEmptyText,
          readToolCalls,
          draftToolCalls,
          batchPendingActions,
          session
        );
        return;
      }

      // Out of rounds without an abort: make the final streamed text match
      // the persisted turn-ending message; clients replace streamed text
      // with done.message.
      yield { type: 'delta', text: TOOL_ROUNDS_EXHAUSTED_MESSAGE };
      const saved = await this.persistRoundsExhausted(
        input.conversationId,
        readToolCalls,
        draftToolCalls,
        session
      );
      yield {
        type: 'done',
        message: saved,
        ...batchPendingView(batchPendingActions)
      };
    } catch (error) {
      // The new owner writes everything from here on, notices included.
      if (error instanceof CopilotTurnLeaseLostError) {
        yield { type: 'taken_over' };
        return;
      }
      const wasStopped = stopped();
      const failure = streamFailure(error);
      if (session) {
        try {
          if (wasStopped) await this.finishTurn(session, 'STOPPED', null);
          else await session.repo.interrupt(session.ref, failure.errorCode);
        } catch (endError) {
          if (endError instanceof CopilotTurnLeaseLostError) {
            yield { type: 'taken_over' };
            return;
          }
          const user = this.tenantContext.getCurrentUser();
          this.logger.error({
            message: 'Copilot turn could not be ended',
            turnId: session.ref.id,
            organizationId: session.ref.organizationId,
            userId: user?.userId,
            requestId: user?.requestId,
            error: endError instanceof Error ? endError.stack : String(endError)
          });
        }
      }
      await this.storeUnansweredMemories(
        input.conversationId,
        savedMemoryCalls,
        wasStopped
          ? STOPPED_BEFORE_ANSWER_MESSAGE
          : FAILED_BEFORE_ANSWER_MESSAGE
      );
      // Stop wins over any error: if the turn was aborted, yield `stopped`
      // instead of mapping the error. This ensures a cancelled turn always
      // produces a terminal event, so the idempotency service stores it as
      // COMPLETED rather than deleting the row.
      if (wasStopped) {
        yield { type: 'stopped' };
        return;
      }
      yield { type: 'error', ...failure };
    } finally {
      clearInterval(heartbeat);
    }
  }
}
