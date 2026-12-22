import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AIProviderModule } from '../../common/ai/ai-provider.module';
import { CommonTokensModule } from '../../common/tokens/common-tokens.module';
import { BillingModule } from '../billing/billing.module';
import { CollectionActivityModule } from '../collection-activity/collection-activity.module';
import { CustomersModule } from '../customers/customers.module';
import { DisputesModule } from '../disputes/disputes.module';
import { EmailTemplatesModule } from '../email-templates/email-templates.module';
import { ExceptionQueueModule } from '../exception-queue/exception-queue.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { ReceivablesModule } from '../receivables/receivables.module';
import { RemindersModule } from '../reminders/reminders.module';
import { ReportingModule } from '../reporting/reporting.module';
import { WebhooksModule } from '../webhooks/webhooks.module';
import { AI_USAGE_LOG_REPOSITORY } from './application/ai-usage-log-repository.port';
import { BatchConfirmPendingActionsUseCase } from './application/batch-confirm-pending-actions.usecase';
import { CancelPendingActionUseCase } from './application/cancel-pending-action.usecase';
import { ConfirmPendingActionUseCase } from './application/confirm-pending-action.usecase';
import { ContinueCopilotTurnUseCase } from './application/continue-copilot-turn.usecase';
import { COPILOT_CONVERSATION_REPOSITORY } from './application/conversation-repository.port';
import { CopilotChatUseCase } from './application/copilot-chat.usecase';
import { COPILOT_SETTINGS_REPOSITORY } from './application/copilot-settings-repository.port';
import { CopilotToolRegistry } from './application/copilot-tool-registry';
import {
  COPILOT_TOOL_RETRY_DELAY,
  defaultCopilotToolRetryDelay
} from './application/copilot-tool-retry-delay.port';
import { CopilotTurnRegistry } from './application/copilot-turn-registry';
import { CreateGuidedReminderDraftUseCase } from './application/create-guided-reminder-draft.usecase';
import { DeleteAllCopilotMemoriesUseCase } from './application/delete-all-copilot-memories.usecase';
import { DeleteCopilotDraftUseCase } from './application/delete-copilot-draft.usecase';
import { DeleteCopilotMemoryUseCase } from './application/delete-copilot-memory.usecase';
import { COPILOT_DRAFT_REPOSITORY } from './application/draft-repository.port';
import { GetCopilotAttentionCardsUseCase } from './application/get-copilot-attention-cards.usecase';
import { GetCopilotConversationMessagesUseCase } from './application/get-copilot-conversation-messages.usecase';
import { GetCopilotSettingsUseCase } from './application/get-copilot-settings.usecase';
import { GetCopilotTurnUseCase } from './application/get-copilot-turn.usecase';
import { GetCopilotUsageUseCase } from './application/get-copilot-usage.usecase';
import { GUIDED_REMINDER_REPOSITORY } from './application/guided-reminder-repository.port';
import { ListCopilotConversationsUseCase } from './application/list-copilot-conversations.usecase';
import { ListCopilotDraftsUseCase } from './application/list-copilot-drafts.usecase';
import { ListCopilotMemoriesUseCase } from './application/list-copilot-memories.usecase';
import { ListGuidedCustomersUseCase } from './application/list-guided-customers.usecase';
import { ListGuidedReceivablesUseCase } from './application/list-guided-receivables.usecase';
import { ListPinnedPromptsUseCase } from './application/list-pinned-prompts.usecase';
import { COPILOT_PENDING_ACTION_REPOSITORY } from './application/pending-action-repository.port';
import { PinCopilotPromptUseCase } from './application/pin-copilot-prompt.usecase';
import { RecordGuidedEventUseCase } from './application/record-guided-event.usecase';
import { RegenerateCopilotDraftUseCase } from './application/regenerate-copilot-draft.usecase';
import { ReopenCopilotDraftUseCase } from './application/reopen-copilot-draft.usecase';
import { ReplayCopilotTurnUseCase } from './application/replay-copilot-turn.usecase';
import { SaveCopilotMemoryUseCase } from './application/save-copilot-memory.usecase';
import { StopCopilotTurnUseCase } from './application/stop-copilot-turn.usecase';
import {
  DraftReminderEmailTool,
  MAX_BODY_HTML_LENGTH,
  MAX_SUBJECT_LENGTH
} from './application/tools/draft-reminder-email.tool';
import {
  FIND_OVERDUE_RECEIVABLES_SCHEMA,
  FindOverdueReceivablesTool
} from './application/tools/find-overdue-receivables.tool';
import {
  FLAG_UNUSUAL_PAYMENT_PATTERNS_SCHEMA,
  FlagUnusualPaymentPatternsTool
} from './application/tools/flag-unusual-payment-patterns.tool';
import {
  CASH_FLOW_SNAPSHOT_SCHEMA,
  GetCashFlowSnapshotTool
} from './application/tools/get-cash-flow-snapshot.tool';
import { GetCollectionActivityTimelineTool } from './application/tools/get-collection-activity-timeline.tool';
import {
  GET_EXCEPTION_QUEUE_ITEMS_SCHEMA,
  GetExceptionQueueItemsTool
} from './application/tools/get-exception-queue-items.tool';
import { GetPaymentHistoryTool } from './application/tools/get-payment-history.tool';
import {
  GET_RECEIVABLE_COMBINATION_SUGGESTIONS_SCHEMA,
  GetReceivableCombinationSuggestionsTool
} from './application/tools/get-receivable-combination-suggestions.tool';
import { GetReceivableSummaryTool } from './application/tools/get-receivable-summary.tool';
import {
  PREPARE_BATCH_REMINDER_DRAFTS_SCHEMA,
  PrepareBatchReminderDraftsTool
} from './application/tools/prepare-batch-reminder-drafts.tool';
import {
  RANK_RECEIVABLES_BY_RISK_SCHEMA,
  RankReceivablesByRiskTool
} from './application/tools/rank-receivables-by-risk.tool';
import { SAVE_COPILOT_MEMORY_TOOL } from './application/tools/save-copilot-memory.tool';
import { SendReminderEmailTool } from './application/tools/send-reminder-email.tool';
import { UndoCopilotMemoryUseCase } from './application/undo-copilot-memory.usecase';
import { UnpinCopilotPromptUseCase } from './application/unpin-copilot-prompt.usecase';
import { UpdateCopilotDraftUseCase } from './application/update-copilot-draft.usecase';
import { UpdateCopilotSettingsUseCase } from './application/update-copilot-settings.usecase';
import { CopilotMemoryModule } from './copilot-memory.module';
import { CopilotTurnModule } from './copilot-turn.module';
import { AIUsageLogOrmEntity } from './infrastructure/ai-usage-log.orm-entity';
import { CopilotConversationOrmEntity } from './infrastructure/copilot-conversation.orm-entity';
import { CopilotDraftOrmEntity } from './infrastructure/copilot-draft.orm-entity';
import { CopilotMessageOrmEntity } from './infrastructure/copilot-message.orm-entity';
import { CopilotOrganizationSettingsOrmEntity } from './infrastructure/copilot-organization-settings.orm-entity';
import { CopilotPendingActionOrmEntity } from './infrastructure/copilot-pending-action.orm-entity';
import { CopilotPinnedPromptOrmEntity } from './infrastructure/copilot-pinned-prompt.orm-entity';
import { TypeOrmAIUsageLogRepository } from './infrastructure/typeorm-ai-usage-log.repository';
import { TypeOrmCopilotConversationRepository } from './infrastructure/typeorm-copilot-conversation.repository';
import { TypeOrmCopilotDraftRepository } from './infrastructure/typeorm-copilot-draft.repository';
import { TypeOrmCopilotPendingActionRepository } from './infrastructure/typeorm-copilot-pending-action.repository';
import { TypeOrmCopilotSettingsRepository } from './infrastructure/typeorm-copilot-settings.repository';
import { TypeOrmGuidedReminderRepository } from './infrastructure/typeorm-guided-reminder.repository';
import { CopilotController } from './presentation/copilot.controller';
import { CopilotMemoryController } from './presentation/copilot-memory.controller';

// Exported so the eval harness builds the agent's tool registry from this
// exact definition instead of re-declaring tool names and permissions.
export function copilotToolRegistryFactory(): CopilotToolRegistry {
  const registry = new CopilotToolRegistry();
  registry.register({
    name: GetReceivableSummaryTool.NAME,
    description: 'Summarize a customer receivable using structured data.',
    inputSchema: {
      type: 'object',
      properties: { customerId: { type: 'string' } },
      required: ['customerId']
    },
    requiresReminderPermission: false,
    kind: 'read'
  });
  registry.register({
    name: GetCollectionActivityTimelineTool.NAME,
    description: "A customer's collection activity history.",
    inputSchema: {
      type: 'object',
      properties: {
        customerId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50 }
      },
      required: ['customerId']
    },
    requiresReminderPermission: false,
    kind: 'read'
  });
  registry.register({
    name: GetPaymentHistoryTool.NAME,
    description: "A customer's payment history.",
    inputSchema: {
      type: 'object',
      properties: {
        customerId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50 }
      },
      required: ['customerId']
    },
    requiresReminderPermission: false,
    kind: 'read'
  });
  registry.register({
    name: FindOverdueReceivablesTool.NAME,
    description:
      'Search overdue receivables for the current organization. Use it for lists, totals and rankings (largest debt, most overdue) as well as for picking a reminder target. Returns receivableId, customerId, customer name, invoice number, remaining amount and due date per item.',
    inputSchema: FIND_OVERDUE_RECEIVABLES_SCHEMA,
    requiresReminderPermission: false,
    kind: 'read'
  });
  registry.register({
    name: RankReceivablesByRiskTool.NAME,
    description:
      'Rank overdue and soon-due receivables by risk. Use for questions about which receivables are about to become overdue, which are risky, or which to chase first. Returns riskScore (0-100), riskBand and Vietnamese reasons per item.',
    inputSchema: RANK_RECEIVABLES_BY_RISK_SCHEMA,
    requiresReminderPermission: false,
    kind: 'read'
  });
  registry.register({
    name: FlagUnusualPaymentPatternsTool.NAME,
    description:
      'Find unusual payment patterns in the current organization, including material shortfalls, near-duplicate bank transactions and payments materially later than a customer historical norm. Returns bounded Vietnamese-grounded findings and data warnings.',
    inputSchema: FLAG_UNUSUAL_PAYMENT_PATTERNS_SCHEMA,
    requiresReminderPermission: false,
    kind: 'read'
  });
  registry.register({
    name: GetCashFlowSnapshotTool.NAME,
    description:
      'Read a cash-flow snapshot or explain recorded receipt movements. Omit comparison for dashboard, aging and 6-month trend; SALES_REP receives only assigned receivable aging and overdue customers. Set comparison to {} for month-to-date versus the same elapsed period last month, or supply custom inclusive local dates. Comparison returns exact totals, deltas, percentage and bounded customer contributions; unavailable for SALES_REP. Never recompute or invent figures or business causes.',
    inputSchema: CASH_FLOW_SNAPSHOT_SCHEMA,
    requiresReminderPermission: false,
    kind: 'read'
  });
  registry.register({
    name: GetExceptionQueueItemsTool.NAME,
    description:
      'Read the Exception Queue: received transfers that matching did not settle, either needing a choice among candidates (Ambiguous match) or having no matching candidate. Use it for questions about the Exception Queue. Returns amount, date, transfer content, actionable status, candidate summary, AI matching recommendation reason, and payer details per item.',
    inputSchema: GET_EXCEPTION_QUEUE_ITEMS_SCHEMA,
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true,
    kind: 'read'
  });
  registry.register({
    name: GetReceivableCombinationSuggestionsTool.NAME,
    description:
      'Find Exact-sum receivable groups for one actionable transfer in the Exception Queue: two or more open receivables of one customer whose remaining balances add up exactly to the transfer amount. Use for questions about which receivables could be combined. Returns invoice number, amount and remaining balance per receivable. This is a suggestion only — never allocates or changes status.',
    inputSchema: GET_RECEIVABLE_COMBINATION_SUGGESTIONS_SCHEMA,
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true,
    kind: 'read'
  });
  registry.register({
    name: DraftReminderEmailTool.NAME,
    description:
      'Create a reminder email draft (subject + HTML body, written in the language and tone requested for this turn, Vietnamese and professional by default, using real receivable data) without sending it.',
    inputSchema: {
      type: 'object',
      properties: {
        receivableId: { type: 'string' },
        subject: { type: 'string', maxLength: MAX_SUBJECT_LENGTH },
        bodyHtml: { type: 'string', maxLength: MAX_BODY_HTML_LENGTH }
      },
      required: ['receivableId', 'subject', 'bodyHtml']
    },
    requiresReminderPermission: true,
    kind: 'write'
  });
  registry.register({
    name: PrepareBatchReminderDraftsTool.NAME,
    description:
      'Prepare reminder email drafts and send proposals for up to 10 receivables at once (for group requests such as "nhắc tất cả khách quá hạn trên 30 ngày"). Each created item is an independent draft plus send proposal awaiting the user confirmation on the common confirmation screen; nothing is sent. Returns per-item created/failed results with reasons.',
    inputSchema: PREPARE_BATCH_REMINDER_DRAFTS_SCHEMA,
    requiresReminderPermission: true,
    kind: 'write'
  });
  registry.register({
    name: SendReminderEmailTool.NAME,
    description: 'Propose sending an existing reminder draft for confirmation.',
    inputSchema: {
      type: 'object',
      properties: {
        draftId: { type: 'string' },
        receivableId: { type: 'string' }
      },
      required: ['draftId', 'receivableId']
    },
    requiresReminderPermission: true,
    kind: 'write'
  });
  registry.register(SAVE_COPILOT_MEMORY_TOOL);
  return registry;
}

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CopilotConversationOrmEntity,
      CopilotMessageOrmEntity,
      CopilotPendingActionOrmEntity,
      CopilotDraftOrmEntity,
      CopilotOrganizationSettingsOrmEntity,
      CopilotPinnedPromptOrmEntity,
      AIUsageLogOrmEntity
    ]),
    AIProviderModule,
    CommonTokensModule,
    ReceivablesModule,
    InvoicesModule,
    CustomersModule,
    CollectionActivityModule,
    DisputesModule,
    PaymentsModule,
    NotificationsModule,
    EmailTemplatesModule,
    RemindersModule,
    BillingModule,
    ReportingModule,
    ExceptionQueueModule,
    WebhooksModule,
    CopilotMemoryModule,
    CopilotTurnModule
  ],
  controllers: [CopilotController, CopilotMemoryController],
  providers: [
    {
      provide: COPILOT_CONVERSATION_REPOSITORY,
      useClass: TypeOrmCopilotConversationRepository
    },
    {
      provide: COPILOT_PENDING_ACTION_REPOSITORY,
      useClass: TypeOrmCopilotPendingActionRepository
    },
    {
      provide: COPILOT_DRAFT_REPOSITORY,
      useClass: TypeOrmCopilotDraftRepository
    },
    {
      provide: GUIDED_REMINDER_REPOSITORY,
      useClass: TypeOrmGuidedReminderRepository
    },
    {
      provide: COPILOT_SETTINGS_REPOSITORY,
      useClass: TypeOrmCopilotSettingsRepository
    },
    { provide: AI_USAGE_LOG_REPOSITORY, useClass: TypeOrmAIUsageLogRepository },
    { provide: CopilotToolRegistry, useFactory: copilotToolRegistryFactory },
    {
      provide: COPILOT_TOOL_RETRY_DELAY,
      useValue: defaultCopilotToolRetryDelay
    },
    GetReceivableSummaryTool,
    GetCollectionActivityTimelineTool,
    GetPaymentHistoryTool,
    FindOverdueReceivablesTool,
    RankReceivablesByRiskTool,
    FlagUnusualPaymentPatternsTool,
    GetCashFlowSnapshotTool,
    GetExceptionQueueItemsTool,
    GetReceivableCombinationSuggestionsTool,
    ListGuidedCustomersUseCase,
    ListGuidedReceivablesUseCase,
    RecordGuidedEventUseCase,
    CreateGuidedReminderDraftUseCase,
    DraftReminderEmailTool,
    PrepareBatchReminderDraftsTool,
    SendReminderEmailTool,
    CopilotChatUseCase,
    CopilotTurnRegistry,
    GetCopilotTurnUseCase,
    ReplayCopilotTurnUseCase,
    ContinueCopilotTurnUseCase,
    StopCopilotTurnUseCase,
    GetCopilotAttentionCardsUseCase,
    ListCopilotConversationsUseCase,
    GetCopilotConversationMessagesUseCase,
    ConfirmPendingActionUseCase,
    BatchConfirmPendingActionsUseCase,
    CancelPendingActionUseCase,
    GetCopilotUsageUseCase,
    ListCopilotDraftsUseCase,
    ReopenCopilotDraftUseCase,
    UpdateCopilotDraftUseCase,
    RegenerateCopilotDraftUseCase,
    DeleteCopilotDraftUseCase,
    GetCopilotSettingsUseCase,
    UpdateCopilotSettingsUseCase,
    ListPinnedPromptsUseCase,
    PinCopilotPromptUseCase,
    UnpinCopilotPromptUseCase,
    ListCopilotMemoriesUseCase,
    SaveCopilotMemoryUseCase,
    UndoCopilotMemoryUseCase,
    DeleteCopilotMemoryUseCase,
    DeleteAllCopilotMemoriesUseCase
  ],
  exports: [AI_USAGE_LOG_REPOSITORY]
})
export class CopilotModule {}
