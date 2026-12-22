import type {
  DraftLanguage,
  DraftTone,
  ReceivableStatus,
} from '@casso-ar/shared-types';
import type { EntityManager } from 'typeorm';

export type CopilotGuidedEventStep =
  | 'STARTED'
  | 'CUSTOMER_SELECTED'
  | 'RECEIVABLE_SELECTED'
  | 'OPTIONS_SELECTED'
  | 'DRAFT_CREATED'
  | 'SEND_PROPOSED'
  | 'CANCELLED'
  | 'EXITED'
  | 'COMPLETED';

export type CopilotGuidedEventStatus =
  | 'ACTIVE'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXITED';

export interface CopilotGuidedEventRecord {
  flowId: string;
  step: CopilotGuidedEventStep;
  status: CopilotGuidedEventStatus;
  customerId?: string | null;
  receivableId?: string | null;
  draftId?: string | null;
  customerName?: string | null;
  invoiceNumber?: string | null;
  remainingAmount?: number | null;
  dueDate?: string | null;
  receivableStatus?: ReceivableStatus | null;
  isDisputed?: boolean | null;
  tone?: DraftTone | null;
  language?: DraftLanguage | null;
  reason?: string | null;
}

export type CopilotMessageRole = 'USER' | 'ASSISTANT' | 'TOOL' | 'GUIDED';

export interface CopilotConversation {
  id: string;
  organizationId: string;
  userId: string;
  customerId: string | null;
  title: string | null;
  createdAt: Date;
}

export interface CopilotConversationSummary {
  id: string;
  title: string | null;
  createdAt: Date;
  lastMessageAt: Date;
}

export interface CopilotMessageRecord {
  id: string;
  organizationId: string;
  conversationId: string;
  role: CopilotMessageRole;
  content: string;
  toolCalls: Array<{
    id: string;
    name: string;
    input: unknown;
    output: unknown;
  }> | null;
  guidedEvent?: CopilotGuidedEventRecord | null;
  createdAt: Date;
  /** Set when the assistant's answer was cut short by a client-initiated abort mid-stream. */
  isPartial?: boolean;
}

export interface CopilotSummaryLine {
  key: string;
  text: string;
}

export interface ConversationSummaryData {
  version: 1;
  goal: string;
  conclusions: string[];
  openItems: string[];
  facts: CopilotSummaryLine[];
  toolCalls: CopilotSummaryLine[];
}

export interface CopilotContextCursor {
  id: string;
  createdAt: Date;
}

export interface CopilotConversationContextState {
  summary: unknown;
  coveredThroughMessageId: string | null;
  coveredThroughCreatedAt: Date | null;
  summaryUpdatedAt: Date | null;
  summaryVersion: number;
}

export interface ICopilotConversationRepository {
  findOrCreate(
    conversationId: string,
    userId: string,
    title?: string,
    manager?: EntityManager,
  ): Promise<CopilotConversation>;
  findById(conversationId: string): Promise<CopilotConversation | null>;
  listByUser(
    userId: string,
    page: number,
    limit: number,
    search?: string,
  ): Promise<{ items: CopilotConversationSummary[]; total: number }>;
  listMessages(conversationId: string): Promise<CopilotMessageRecord[]>;
  getContextSummaryState(
    conversationId: string,
  ): Promise<CopilotConversationContextState | null>;
  listRecentMessages(
    conversationId: string,
    limit: number,
  ): Promise<CopilotMessageRecord[]>;
  /** null khi tin nhắn không thuộc hội thoại của người dùng hiện tại. */
  findMessage(
    conversationId: string,
    messageId: string,
  ): Promise<CopilotMessageRecord | null>;
  listMessagesAfterCursor(
    conversationId: string,
    cursor: CopilotContextCursor | null,
    limit: number,
  ): Promise<CopilotMessageRecord[]>;
  countMessagesAfterCursor(
    conversationId: string,
    cursor: CopilotContextCursor | null,
    beforeCursor?: CopilotContextCursor | null,
  ): Promise<{ count: number; chars: number }>;
  persistConversationSummary(
    conversationId: string,
    expectedVersion: number,
    summary: ConversationSummaryData,
    coveredThrough: CopilotContextCursor,
  ): Promise<boolean>;
  appendMessage(
    message: Omit<CopilotMessageRecord, 'id' | 'organizationId'>,
    manager?: EntityManager,
  ): Promise<CopilotMessageRecord>;
  appendGuidedEvent(
    message: Omit<CopilotMessageRecord, 'id' | 'organizationId'> & {
      role: 'GUIDED';
      guidedEvent: CopilotGuidedEventRecord;
    },
    manager?: EntityManager,
  ): Promise<CopilotMessageRecord>;
}

export const COPILOT_CONVERSATION_REPOSITORY = Symbol(
  'COPILOT_CONVERSATION_REPOSITORY',
);
