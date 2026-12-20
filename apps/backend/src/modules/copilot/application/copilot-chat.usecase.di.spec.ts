import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { AI_CHAT_PROVIDER } from '../../../common/ai/ai-chat-provider.port';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { PlanLimitService } from '../../billing/application/plan-limit.service';
import { CUSTOMER_REPOSITORY } from '../../customers/application/customer-repository.port';
import { INVOICE_REPOSITORY } from '../../invoices/application/invoice-repository.port';
import { RECEIVABLE_REPOSITORY } from '../../receivables/application/receivable-repository.port';
import { AI_USAGE_LOG_REPOSITORY } from './ai-usage-log-repository.port';
import { COPILOT_CONVERSATION_REPOSITORY } from './conversation-repository.port';
import { CopilotChatUseCase } from './copilot-chat.usecase';
import { CopilotToolRegistry } from './copilot-tool-registry';
import { COPILOT_TOOL_RETRY_DELAY } from './copilot-tool-retry-delay.port';
import { COPILOT_PENDING_ACTION_REPOSITORY } from './pending-action-repository.port';
import { DraftReminderEmailTool } from './tools/draft-reminder-email.tool';
import { FindOverdueReceivablesTool } from './tools/find-overdue-receivables.tool';
import { FlagUnusualPaymentPatternsTool } from './tools/flag-unusual-payment-patterns.tool';
import { GetCashFlowSnapshotTool } from './tools/get-cash-flow-snapshot.tool';
import { GetCollectionActivityTimelineTool } from './tools/get-collection-activity-timeline.tool';
import { GetExceptionQueueItemsTool } from './tools/get-exception-queue-items.tool';
import { GetPaymentHistoryTool } from './tools/get-payment-history.tool';
import { GetReceivableCombinationSuggestionsTool } from './tools/get-receivable-combination-suggestions.tool';
import { GetReceivableSummaryTool } from './tools/get-receivable-summary.tool';
import { PrepareBatchReminderDraftsTool } from './tools/prepare-batch-reminder-drafts.tool';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';

// Boots CopilotChatUseCase through the real Nest injector: every constructor
// parameter must be a resolvable provider token. A param typed as a bare
// function (e.g. an injected `sleep` with no token) resolves to `Function` and
// makes Nest 11 throw, which a plain `new CopilotChatUseCase(...)` unit test
// can never catch.
describe('CopilotChatUseCase DI wiring', () => {
  it('resolves every constructor dependency, including the retry delay port', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        CopilotChatUseCase,
        { provide: AI_CHAT_PROVIDER, useValue: {} },
        { provide: CopilotToolRegistry, useValue: {} },
        { provide: GetReceivableSummaryTool, useValue: {} },
        { provide: GetCollectionActivityTimelineTool, useValue: {} },
        { provide: GetPaymentHistoryTool, useValue: {} },
        { provide: FindOverdueReceivablesTool, useValue: {} },
        { provide: DraftReminderEmailTool, useValue: {} },
        { provide: COPILOT_CONVERSATION_REPOSITORY, useValue: {} },
        { provide: COPILOT_PENDING_ACTION_REPOSITORY, useValue: {} },
        { provide: AI_USAGE_LOG_REPOSITORY, useValue: {} },
        { provide: PlanLimitService, useValue: {} },
        { provide: getDataSourceToken(), useValue: {} },
        { provide: TenantContextService, useValue: {} },
        { provide: RECEIVABLE_REPOSITORY, useValue: {} },
        { provide: CUSTOMER_REPOSITORY, useValue: {} },
        { provide: INVOICE_REPOSITORY, useValue: {} },
        { provide: RankReceivablesByRiskTool, useValue: {} },
        { provide: GetCashFlowSnapshotTool, useValue: {} },
        { provide: GetExceptionQueueItemsTool, useValue: {} },
        { provide: GetReceivableCombinationSuggestionsTool, useValue: {} },
        { provide: FlagUnusualPaymentPatternsTool, useValue: {} },
        { provide: PrepareBatchReminderDraftsTool, useValue: {} },
        { provide: COPILOT_TOOL_RETRY_DELAY, useValue: async () => undefined },
      ],
    }).compile();

    expect(moduleRef.get(CopilotChatUseCase)).toBeInstanceOf(
      CopilotChatUseCase,
    );
  });
});
