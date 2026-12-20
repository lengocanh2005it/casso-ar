import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { AIUsageLogEntry } from '../../src/modules/copilot/application/ai-usage-log-repository.port';
import type {
  CopilotConversation,
  CopilotConversationContextState,
  CopilotMessageRecord,
  ICopilotConversationRepository,
} from '../../src/modules/copilot/application/conversation-repository.port';
import type {
  CopilotPendingAction,
  SendReminderEmailPayload,
} from '../../src/modules/copilot/application/pending-action-repository.port';

const ORGANIZATION_ID = 'org-eval';
const USER_ID = 'user-eval';

// Real-shaped in-memory ports: the production use case talks to these exactly
// as it would to the TypeORM repositories, but nothing touches a database.
export class InMemoryConversationRepository
  implements ICopilotConversationRepository
{
  readonly messages: CopilotMessageRecord[] = [];
  private readonly conversations = new Map<string, CopilotConversation>();

  constructor(seed: CopilotMessageRecord[] = []) {
    this.messages.push(...seed);
  }

  async findOrCreate(
    conversationId: string,
    userId: string,
    title?: string,
  ): Promise<CopilotConversation> {
    const existing = this.conversations.get(conversationId);
    if (existing) return existing;
    const created: CopilotConversation = {
      id: conversationId,
      organizationId: ORGANIZATION_ID,
      userId,
      customerId: null,
      title: title ?? null,
      createdAt: new Date(),
    };
    this.conversations.set(conversationId, created);
    return created;
  }

  async findById(conversationId: string) {
    return this.conversations.get(conversationId) ?? null;
  }

  async listByUser() {
    return { items: [], total: 0 };
  }

  async listMessages(conversationId: string) {
    return this.messages.filter(
      (message) => message.conversationId === conversationId,
    );
  }

  async getContextSummaryState(): Promise<CopilotConversationContextState | null> {
    return null;
  }

  async listRecentMessages(conversationId: string, limit: number) {
    return (await this.listMessages(conversationId)).slice(-limit);
  }

  async listMessagesAfterCursor() {
    return [];
  }

  async countMessagesAfterCursor() {
    return { count: 0, chars: 0 };
  }

  async persistConversationSummary() {
    return true;
  }

  async appendMessage(
    message: Omit<CopilotMessageRecord, 'id' | 'organizationId'>,
  ): Promise<CopilotMessageRecord> {
    const record: CopilotMessageRecord = {
      id: randomUUID(),
      organizationId: ORGANIZATION_ID,
      ...message,
    };
    this.messages.push(record);
    return record;
  }

  async appendGuidedEvent(
    message: Omit<CopilotMessageRecord, 'id' | 'organizationId'> & {
      role: 'GUIDED';
    },
  ): Promise<CopilotMessageRecord> {
    return this.appendMessage(message);
  }
}

export class InMemoryPendingActionRepository {
  readonly actions: CopilotPendingAction[] = [];

  async create(
    conversationId: string,
    payload: SendReminderEmailPayload,
  ): Promise<CopilotPendingAction> {
    const action: CopilotPendingAction = {
      id: randomUUID(),
      organizationId: ORGANIZATION_ID,
      conversationId,
      actionType: 'SEND_REMINDER_EMAIL',
      payload,
      status: 'PENDING',
      createdAt: new Date(),
      resolvedAt: null,
      resolvedByUserId: null,
    };
    this.actions.push(action);
    return action;
  }

  async findById(id: string) {
    return this.actions.find((action) => action.id === id) ?? null;
  }

  async markExpired(): Promise<void> {}

  async confirmIfPending() {
    return null;
  }

  async cancelIfPending() {
    return null;
  }

  async findLatestForDraftIds() {
    return new Map<string, CopilotPendingAction>();
  }

  async findCurrentPending() {
    return (
      this.actions.filter((action) => action.status === 'PENDING').at(-1) ??
      null
    );
  }

  async findCurrentPendings() {
    return this.actions.filter((action) => action.status === 'PENDING');
  }

  async findByIds(ids: string[]) {
    return this.actions.filter((action) => ids.includes(action.id));
  }

  async findLatestResolved() {
    return null;
  }
}

export class InMemoryUsageLogRepository {
  readonly entries: AIUsageLogEntry[] = [];

  async log(entry: AIUsageLogEntry): Promise<void> {
    this.entries.push(entry);
  }

  async deleteOlderThan() {
    return 0;
  }

  async aggregateByOrgAndModel() {
    return [];
  }

  async aggregateDailyTrend() {
    return [];
  }
}

export const EVAL_IDENTITY = {
  organizationId: ORGANIZATION_ID,
  userId: USER_ID,
};

export const evalDataSource = {
  transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
    callback({} as EntityManager),
} as unknown as import('typeorm').DataSource;
