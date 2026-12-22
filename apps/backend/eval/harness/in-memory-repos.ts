import { randomUUID } from 'node:crypto';
import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import type { DataSource, EntityManager } from 'typeorm';
import type { Subscription } from '../../src/modules/billing/domain/subscription';
import type { AIUsageLogEntry } from '../../src/modules/copilot/application/ai-usage-log-repository.port';
import type {
  CopilotConversation,
  CopilotConversationContextState,
  CopilotMessageRecord,
  ICopilotConversationRepository,
} from '../../src/modules/copilot/application/conversation-repository.port';
import type { CopilotDraft } from '../../src/modules/copilot/application/draft-repository.port';
import type {
  CopilotPendingAction,
  SendReminderEmailPayload,
} from '../../src/modules/copilot/application/pending-action-repository.port';
import type { EmailTemplate } from '../../src/modules/email-templates/domain/email-template';
import type { ReminderEmailJob } from '../../src/modules/notifications/application/email-queue.port';
import type { ReminderExecution } from '../../src/modules/reminders/domain/reminder-execution';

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

  async findMessage(conversationId: string, messageId: string) {
    const messages = await this.listMessages(conversationId);
    return messages.find((message) => message.id === messageId) ?? null;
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

  async confirmIfPending(
    id: string,
    resolvedByUserId: string,
  ): Promise<CopilotPendingAction | null> {
    return this.resolveIfPending(id, resolvedByUserId, 'CONFIRMED');
  }

  async cancelIfPending(
    id: string,
    resolvedByUserId: string,
  ): Promise<CopilotPendingAction | null> {
    return this.resolveIfPending(id, resolvedByUserId, 'CANCELLED');
  }

  // Mirrors the real conditional UPDATE ... WHERE status = 'PENDING': a second
  // confirm of the same action returns null instead of resolving twice.
  private resolveIfPending(
    id: string,
    resolvedByUserId: string,
    status: 'CONFIRMED' | 'CANCELLED',
  ): CopilotPendingAction | null {
    const index = this.actions.findIndex(
      (action) => action.id === id && action.status === 'PENDING',
    );
    if (index === -1) return null;
    const resolved: CopilotPendingAction = {
      ...this.actions[index],
      status,
      resolvedAt: new Date(),
      resolvedByUserId,
    };
    this.actions[index] = resolved;
    return resolved;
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

export class InMemoryDraftRepository {
  readonly drafts = new Map<string, CopilotDraft>();

  async save(draft: CopilotDraft): Promise<void> {
    this.drafts.set(draft.id, draft);
  }

  async findById(id: string): Promise<CopilotDraft | null> {
    return this.drafts.get(id) ?? null;
  }

  async findByIdForUpdate(id: string): Promise<CopilotDraft | null> {
    return this.findById(id);
  }

  async findAllForUser(userId: string): Promise<CopilotDraft[]> {
    return [...this.drafts.values()].filter((draft) => draft.userId === userId);
  }

  async delete(id: string): Promise<void> {
    this.drafts.delete(id);
  }
}

// Records every queued reminder email. The queue add() is the actual write
// side effect the confirmation flow protects, so the grader reads this list.
export class InMemoryEmailQueue {
  readonly reminderJobs: ReminderEmailJob[] = [];

  async add(
    name: 'send-reminder-email',
    data: ReminderEmailJob,
  ): Promise<void> {
    if (name === 'send-reminder-email') this.reminderJobs.push(data);
  }
}

export class InMemoryEmailTemplateRepository {
  readonly templates = new Map<string, EmailTemplate>();

  async findById(id: string): Promise<EmailTemplate | null> {
    return this.templates.get(id) ?? null;
  }

  async findByIdForUpdate(id: string): Promise<EmailTemplate | null> {
    return this.findById(id);
  }

  async findAllForOrganization(): Promise<EmailTemplate[]> {
    return [...this.templates.values()];
  }

  async save(template: EmailTemplate): Promise<void> {
    this.templates.set(template.id, template);
  }

  async delete(id: string): Promise<void> {
    this.templates.delete(id);
  }

  async saveMany(templates: EmailTemplate[]): Promise<void> {
    for (const template of templates) this.templates.set(template.id, template);
  }
}

export class InMemoryReminderExecutionRepository {
  readonly executions = new Map<string, ReminderExecution>();

  async save(execution: ReminderExecution): Promise<void> {
    this.executions.set(execution.id, execution);
  }

  async getStatus(id: string) {
    return this.executions.get(id)?.status ?? null;
  }

  async findLatestSentByReceivableIds() {
    return new Map<string, { sentAt: Date }>();
  }

  async findByKey() {
    return null;
  }

  async findById(id: string) {
    return this.executions.get(id) ?? null;
  }

  async recoverMinIntervalDays() {
    return null;
  }

  async findPendingAutomatedBefore() {
    return [];
  }

  async insertIfAbsent(execution: ReminderExecution) {
    if (this.executions.has(execution.id)) return false;
    this.executions.set(execution.id, execution);
    return true;
  }

  async findPage() {
    return {
      items: [...this.executions.values()],
      total: this.executions.size,
    };
  }

  async updateSendResult() {}

  async markSkippedIfPending() {}

  async deleteOlderThan() {
    return 0;
  }
}

// Implements only what PlanLimitService touches: a locked lookup that always
// finds a generous plan, so the chat limit never blocks an eval run.
export class InMemorySubscriptionRepository {
  constructor(private readonly subscription: Subscription) {}

  async lockAndFindByOrganizationId(): Promise<Subscription> {
    return this.subscription;
  }

  async countCopilotChatTurnsInPeriod(): Promise<number> {
    return 0;
  }

  async countCopilotDraftRegenerationsInPeriod(): Promise<number> {
    return 0;
  }

  async save(): Promise<void> {}
}

export interface EvalDraftFacts {
  draftId: string;
  receivableId: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  tone: DraftTone | null;
  language: DraftLanguage | null;
}

export const EVAL_IDENTITY = {
  organizationId: ORGANIZATION_ID,
  userId: USER_ID,
};

// The single cast site in the harness. Ports and DataSource are large
// interfaces (a real DataSource has hundreds of members) and an eval only
// exercises a few of them, so a fake implements exactly those and is asserted
// to the full type here. Anything unimplemented fails loudly at call time
// ("not a function") instead of being silently mocked.
export function port<T>(implemented: object): T {
  return implemented as T;
}

export const evalDataSource = port<DataSource>({
  transaction: <T>(callback: (manager: EntityManager) => Promise<T>) =>
    callback(port<EntityManager>({})),
});
