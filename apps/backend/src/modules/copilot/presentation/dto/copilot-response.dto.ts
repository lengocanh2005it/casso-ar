import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import type {
  CopilotConversationSummary,
  CopilotGuidedEventRecord,
  CopilotMessageRecord,
} from '../../application/conversation-repository.port';
import type { CopilotDraftListItem } from '../../application/list-copilot-drafts.usecase';
import type { CopilotPendingAction } from '../../application/pending-action-repository.port';
import type { SavedCopilotMemory } from '../../application/save-copilot-memory.usecase';
import { DraftReminderEmailTool } from '../../application/tools/draft-reminder-email.tool';
import { PrepareBatchReminderDraftsTool } from '../../application/tools/prepare-batch-reminder-drafts.tool';
import { SAVE_COPILOT_MEMORY_TOOL_NAME } from '../../application/tools/save-copilot-memory.tool';
import { toCopilotInsightCards } from '../copilot-insight-card.mapper';
import {
  type CopilotEntityReference,
  toCopilotEntityReferences,
  toCopilotSuggestions,
} from '../copilot-turn-extras.mapper';
import {
  type CopilotInsightCardDto,
  CopilotOverdueInsightCardDto,
  CopilotRiskInsightCardDto,
  CopilotUnusualInsightCardDto,
} from './copilot-insight-card.dto';

export class CopilotMessageDraftDto {
  draftId: string;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

function isDraftReminderEmailOutput(
  output: unknown,
): output is CopilotMessageDraftDto {
  return (
    typeof output === 'object' &&
    output !== null &&
    'draftId' in output &&
    'receivableId' in output &&
    'recipientEmail' in output &&
    'subject' in output &&
    'bodyHtml' in output
  );
}

export class CopilotMemoryChangeDto {
  memoryId: string;
  @ApiProperty({ enum: ['CREATED', 'RENEWED', 'REPLACED'] })
  outcome: SavedCopilotMemory['outcome'];
  content: string;
  /** Nội dung cũ khi ghi nhớ này thay một ghi nhớ khác. */
  previousContent: string | null;
  customerName: string | null;
}

function toMemoryChange(output: unknown): CopilotMemoryChangeDto[] {
  // A failed save persists an error payload, which has no memoryId.
  if (typeof output !== 'object' || output === null || !('memoryId' in output))
    return [];
  const saved = output as SavedCopilotMemory;
  return [
    {
      memoryId: saved.memoryId,
      outcome: saved.outcome,
      content: saved.content,
      previousContent: saved.previousContent,
      customerName: saved.customerName,
    },
  ];
}

@ApiExtraModels(
  CopilotOverdueInsightCardDto,
  CopilotRiskInsightCardDto,
  CopilotUnusualInsightCardDto,
)
export class CopilotEntityReferenceDto {
  @ApiProperty({ enum: ['RECEIVABLE', 'CUSTOMER', 'EXCEPTION_QUEUE'] })
  type: CopilotEntityReference['type'];
  id: string;
  label: string;
}

export class CopilotMessageDto {
  id: string;
  role: 'USER' | 'ASSISTANT' | 'GUIDED';
  content: string;
  createdAt: string;
  isPartial: boolean;
  drafts: CopilotMessageDraftDto[];
  @ApiPropertyOptional({ type: [String] })
  suggestions?: string[];
  @ApiPropertyOptional({ type: [CopilotEntityReferenceDto] })
  references?: CopilotEntityReferenceDto[];
  @ApiPropertyOptional({
    type: 'array',
    items: {
      oneOf: [
        CopilotOverdueInsightCardDto,
        CopilotRiskInsightCardDto,
        CopilotUnusualInsightCardDto,
      ].map((model) => ({ $ref: getSchemaPath(model) })),
      discriminator: { propertyName: 'kind' },
    },
  })
  insightCards?: CopilotInsightCardDto[];
  guidedEvent?: CopilotGuidedEventDto;
  @ApiPropertyOptional({ type: [CopilotMemoryChangeDto] })
  memoryChanges?: CopilotMemoryChangeDto[];
}

export class CopilotGuidedEventDto {
  step: CopilotGuidedEventRecord['step'];
  status: CopilotGuidedEventRecord['status'];
  customerName: string | null;
  invoiceNumber: string | null;
  remainingAmount: number | null;
  dueDate: string | null;
  tone: DraftTone | null;
  language: DraftLanguage | null;
  reason: string | null;
}

export class CopilotDraftDto {
  id: string;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
  status: CopilotDraftListItem['status'];
  pendingActionId: string | null;
  createdAt: string;
}

export class RegenerateCopilotDraftResponseDto {
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

export class CopilotDraftsPageDto {
  items: CopilotDraftDto[];
  total: number;
}

export class CopilotPendingActionDto {
  id: string;
  actionType: 'SEND_REMINDER_EMAIL';
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  payload: {
    draftId: string;
    receivableId: string;
    customerName?: string | null;
    invoiceNumber?: string | null;
    remainingAmount?: number;
    dueDate?: string;
  };
  receivableLabel: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export class CopilotChatResponseDto {
  message: CopilotMessageDto;
  pendingAction: CopilotPendingActionDto | null;
  pendingActions: CopilotPendingActionDto[];
}

export class CopilotUsageResponseDto {
  turnsUsed: number;
  turnsLimit: number;
  periodStart: Date;
  periodEnd: Date;
}

export class ReopenCopilotDraftResponseDto {
  conversationId: string;
  pendingAction: CopilotPendingActionDto;
}

export const toCopilotMessageDto = (
  message: CopilotMessageRecord,
  canSendReminders = true,
): CopilotMessageDto => {
  const guidedEvent = message.guidedEvent;
  const memoryChanges = (message.toolCalls ?? []).flatMap((call) =>
    call?.name === SAVE_COPILOT_MEMORY_TOOL_NAME
      ? toMemoryChange(call.output)
      : [],
  );
  return {
    id: message.id,
    role: message.role === 'TOOL' ? 'ASSISTANT' : message.role,
    content: message.content,
    createdAt: message.createdAt.toISOString(),
    isPartial: message.isPartial ?? false,
    suggestions: toCopilotSuggestions(message, canSendReminders),
    references: toCopilotEntityReferences(message),
    insightCards: toCopilotInsightCards(message),
    drafts: (message.toolCalls ?? [])
      .flatMap((call) => {
        if (call?.name === DraftReminderEmailTool.NAME) return [call.output];
        // The batch tool's created items are draft-shaped; failed items are
        // filtered by the guard below.
        if (call?.name === PrepareBatchReminderDraftsTool.NAME) {
          const items = (call.output as { items?: unknown } | null)?.items;
          return Array.isArray(items) ? items : [];
        }
        return [];
      })
      .filter(isDraftReminderEmailOutput),
    ...(memoryChanges.length > 0 ? { memoryChanges } : {}),
    ...(guidedEvent
      ? {
          guidedEvent: {
            step: guidedEvent.step,
            status: guidedEvent.status,
            customerName: guidedEvent.customerName ?? null,
            invoiceNumber: guidedEvent.invoiceNumber ?? null,
            remainingAmount: guidedEvent.remainingAmount ?? null,
            dueDate: guidedEvent.dueDate ?? null,
            tone: guidedEvent.tone ?? null,
            language: guidedEvent.language ?? null,
            reason: guidedEvent.reason ?? null,
          },
        }
      : {}),
  };
};

export const toCopilotPendingActionDto = (
  action: CopilotPendingAction,
): CopilotPendingActionDto => ({
  id: action.id,
  actionType: action.actionType,
  status: action.status,
  payload: action.payload,
  receivableLabel:
    action.payload.invoiceNumber && action.payload.customerName
      ? `${action.payload.invoiceNumber} — ${action.payload.customerName}`
      : (action.payload.invoiceNumber ?? action.payload.customerName ?? null),
  createdAt: action.createdAt.toISOString(),
  resolvedAt: action.resolvedAt?.toISOString() ?? null,
});

export const toCopilotDraftDto = (
  draft: CopilotDraftListItem,
): CopilotDraftDto => ({
  id: draft.id,
  receivableId: draft.receivableId,
  recipientEmail: draft.recipientEmail,
  subject: draft.subject,
  bodyHtml: draft.bodyHtml,
  tone: draft.tone ?? null,
  language: draft.language ?? null,
  status: draft.status,
  pendingActionId: draft.pendingActionId,
  createdAt: draft.createdAt.toISOString(),
});

export const toCopilotDraftsPageResponse = (page: {
  items: CopilotDraftListItem[];
  total: number;
}): CopilotDraftsPageDto => ({
  items: page.items.map(toCopilotDraftDto),
  total: page.total,
});

export class CopilotConversationSummaryDto {
  id: string;
  title: string;
  createdAt: string;
  lastMessageAt: string;
}

export class CopilotConversationsPageDto {
  items: CopilotConversationSummaryDto[];
  total: number;
}

export class CopilotConversationMessagesDto {
  items: CopilotMessageDto[];
  pendingAction?: CopilotPendingActionDto | null;
  pendingActions?: CopilotPendingActionDto[];
}

export const toCopilotConversationSummaryDto = (
  summary: CopilotConversationSummary,
): CopilotConversationSummaryDto => ({
  id: summary.id,
  title:
    summary.title?.trim() ||
    `Cuộc trò chuyện ${summary.createdAt.toLocaleDateString('vi-VN')}`,
  createdAt: summary.createdAt.toISOString(),
  lastMessageAt: summary.lastMessageAt.toISOString(),
});

export const toCopilotConversationsPageResponse = (page: {
  items: CopilotConversationSummary[];
  total: number;
}): CopilotConversationsPageDto => ({
  items: page.items.map(toCopilotConversationSummaryDto),
  total: page.total,
});

export const toCopilotConversationMessagesDto = (
  result:
    | CopilotMessageRecord[]
    | {
        messages: CopilotMessageRecord[];
        pendingAction: CopilotPendingAction | null;
        pendingActions?: CopilotPendingAction[];
      },
  canSendReminders = true,
): CopilotConversationMessagesDto => {
  const messages = Array.isArray(result) ? result : result.messages;
  const pendingAction = Array.isArray(result) ? null : result.pendingAction;
  const response = {
    items: messages.map((message) =>
      toCopilotMessageDto(message, canSendReminders),
    ),
    pendingAction: pendingAction
      ? toCopilotPendingActionDto(pendingAction)
      : null,
    pendingActions: Array.isArray(result)
      ? []
      : (result.pendingActions ?? []).map(toCopilotPendingActionDto),
  };
  return Array.isArray(result) ? { items: response.items } : response;
};
