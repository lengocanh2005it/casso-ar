// Shared wiring for the CopilotChatUseCase unit specs. Lives under test/ so
// it is outside tsconfig.build.json's `src` include and never ships in dist.

import { CopilotChatUseCase } from '../../src/modules/copilot/application/copilot-chat.usecase';
import { CopilotToolRegistry } from '../../src/modules/copilot/application/copilot-tool-registry';
import { Role } from '../../src/modules/organizations/domain/membership';

export function buildRegistry(): CopilotToolRegistry {
  const registry = new CopilotToolRegistry();
  const read = (name: string) =>
    registry.register({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {}, required: [] },
      requiresReminderPermission: false,
      kind: 'read',
    });
  read('getReceivableSummary');
  read('getCollectionActivityTimeline');
  read('getPaymentHistory');
  read('findOverdueReceivables');
  read('rankReceivablesByRisk');
  read('flagUnusualPaymentPatterns');
  read('getCashFlowSnapshot');
  registry.register({
    name: 'getExceptionQueueItems',
    description: 'exception queue',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true,
    kind: 'read',
  });
  registry.register({
    name: 'getReceivableCombinationSuggestions',
    description: 'combination suggestions',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true,
    kind: 'read',
  });
  registry.register({
    name: 'draftReminderEmail',
    description: 'draft',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true,
    kind: 'write',
  });
  registry.register({
    name: 'prepareBatchReminderDrafts',
    description: 'batch drafts',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true,
    kind: 'write',
  });
  registry.register({
    name: 'sendReminderEmail',
    description: 'send proposal',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true,
    kind: 'write',
  });
  registry.register({
    name: 'saveCopilotMemory',
    description: 'save memory',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    kind: 'write',
  });
  return registry;
}

export interface CopilotChatTestDeps {
  aiProvider: {
    createChatCompletion: jest.Mock;
    streamChatCompletion: jest.Mock;
  };
  summaryTool: { execute: jest.Mock };
  timelineTool: { execute: jest.Mock };
  paymentHistoryTool: { execute: jest.Mock };
  findOverdueReceivablesTool: { execute: jest.Mock };
  draftTool: { execute: jest.Mock };
  conversationRepo: Record<string, jest.Mock>;
  pendingActionRepo: Record<string, jest.Mock>;
  usageLogRepo: { log: jest.Mock };
  planLimitService: { enforceCopilotChatLimit: jest.Mock };
  dataSource: { transaction: jest.Mock };
  tenantContext: { getCurrentUser: jest.Mock };
  retryDelay: jest.Mock;
  receivableRepo: { findById: jest.Mock };
  customerRepo: { findById: jest.Mock };
  invoiceRepo: { findById: jest.Mock };
  prepareBatchReminderDraftsTool: { execute: jest.Mock };
  listMemories: { execute: jest.Mock };
  saveMemory: { execute: jest.Mock };
  [key: string]: unknown;
}

export function buildDeps(
  overrides: Record<string, unknown> = {},
): CopilotChatTestDeps {
  const repoOverrides = (overrides.conversationRepo ?? {}) as Record<
    string,
    unknown
  >;
  const pendingOverrides = (overrides.pendingActionRepo ?? {}) as Record<
    string,
    unknown
  >;
  const conversationRepo = {
    getContextSummaryState: jest.fn().mockResolvedValue(null),
    listRecentMessages: jest
      .fn()
      .mockImplementation(async (conversationId: string, limit: number) => {
        const listMessages = repoOverrides.listMessages as
          | ((id: string) => Promise<unknown[]>)
          | undefined;
        const all = listMessages ? await listMessages(conversationId) : [];
        return all.slice(-limit);
      }),
    listMessagesAfterCursor: jest.fn().mockResolvedValue([]),
    countMessagesAfterCursor: jest
      .fn()
      .mockResolvedValue({ count: 0, chars: 0 }),
    persistConversationSummary: jest.fn().mockResolvedValue(true),
    findOrCreate: jest
      .fn()
      .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
    listMessages: jest.fn().mockResolvedValue([]),
    appendMessage: jest.fn().mockImplementation((message) =>
      Promise.resolve({
        id: 'message-1',
        organizationId: 'org-1',
        ...message,
      }),
    ),
    ...repoOverrides,
  };
  const pendingActionRepo = {
    create: jest.fn(),
    findByIds: jest.fn().mockResolvedValue([]),
    findCurrentPending: jest.fn().mockResolvedValue(null),
    findLatestResolved: jest.fn().mockResolvedValue(null),
    ...pendingOverrides,
  };
  // Spread overrides before the composed repos so an override of one repo
  return {
    aiProvider: {
      createChatCompletion: jest.fn(),
      streamChatCompletion: jest.fn(),
    },
    summaryTool: { execute: jest.fn() },
    timelineTool: { execute: jest.fn() },
    paymentHistoryTool: { execute: jest.fn() },
    findOverdueReceivablesTool: { execute: jest.fn() },
    draftTool: { execute: jest.fn() },
    prepareBatchReminderDraftsTool: { execute: jest.fn() },
    listMemories: { execute: jest.fn().mockResolvedValue([]) },
    saveMemory: { execute: jest.fn() },
    // Used by the pending-action enrichment (a send's payload).
    receivableRepo: { findById: jest.fn().mockResolvedValue(null) },
    customerRepo: { findById: jest.fn().mockResolvedValue(null) },
    invoiceRepo: { findById: jest.fn().mockResolvedValue(null) },
    usageLogRepo: { log: jest.fn() },
    planLimitService: { enforceCopilotChatLimit: jest.fn() },
    dataSource: { transaction: jest.fn().mockImplementation((cb) => cb({})) },
    tenantContext: {
      getCurrentUser: jest.fn().mockReturnValue({
        userId: 'user-1',
        organizationId: 'org-1',
        role: Role.FINANCE_MANAGER,
      }),
    },
    retryDelay: jest.fn().mockResolvedValue(undefined),
    // Overrides win, then the composed repos keep their merged defaults.
    ...overrides,
    conversationRepo,
    pendingActionRepo,
  } as CopilotChatTestDeps;
}

export function buildUseCase(overrides: Record<string, unknown> = {}): {
  useCase: CopilotChatUseCase;
  deps: CopilotChatTestDeps;
} {
  const deps = buildDeps(overrides);
  const useCase = new CopilotChatUseCase(
    deps.aiProvider as never,
    buildRegistry(),
    deps.summaryTool as never,
    deps.timelineTool as never,
    deps.paymentHistoryTool as never,
    deps.findOverdueReceivablesTool as never,
    deps.draftTool as never,
    deps.conversationRepo as never,
    deps.pendingActionRepo as never,
    deps.usageLogRepo as never,
    deps.planLimitService as never,
    deps.dataSource as never,
    deps.tenantContext as never,
    // Optional repos and tools: one is wired on purpose, the rest stay empty.
    deps.receivableRepo as never,
    deps.customerRepo as never,
    deps.invoiceRepo as never,
    undefined, // rankReceivablesByRiskTool
    undefined, // getCashFlowSnapshotTool
    undefined, // getExceptionQueueItemsTool
    undefined, // getReceivableCombinationSuggestionsTool
    undefined, // flagUnusualPaymentPatternsTool
    deps.prepareBatchReminderDraftsTool as never,
    deps.retryDelay as never,
    deps.listMemories as never,
    deps.saveMemory as never,
    // Only the turn specs wire a turn store (#582).
    deps.turnRepo as never,
  );
  return { useCase, deps };
}
