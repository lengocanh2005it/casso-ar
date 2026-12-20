// Shared wiring for the CopilotChatUseCase unit specs. Not a *.spec.ts file,
// so Jest never runs it as a suite.
import { Role } from '../../organizations/domain/membership';
import { CopilotChatUseCase } from './copilot-chat.usecase';
import { CopilotToolRegistry } from './copilot-tool-registry';

export function buildRegistry(): CopilotToolRegistry {
  const registry = new CopilotToolRegistry();
  const read = (name: string) =>
    registry.register({
      name,
      description: name,
      inputSchema: { type: 'object', properties: {}, required: [] },
      requiresReminderPermission: false,
      retryable: true,
    });
  read('getReceivableSummary');
  read('getCollectionActivityTimeline');
  read('getPaymentHistory');
  read('findOverdueReceivables');
  registry.register({
    name: 'draftReminderEmail',
    description: 'draft',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true,
    retryable: false,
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
  [key: string]: unknown;
}

export function buildDeps(
  overrides: Record<string, unknown> = {},
): CopilotChatTestDeps {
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
    conversationRepo: {
      getContextSummaryState: jest.fn().mockResolvedValue(null),
      listRecentMessages: jest.fn().mockResolvedValue([]),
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
    },
    pendingActionRepo: {
      create: jest.fn(),
      findByIds: jest.fn().mockResolvedValue([]),
      findCurrentPending: jest.fn().mockResolvedValue(null),
      findLatestResolved: jest.fn().mockResolvedValue(null),
    },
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
    ...overrides,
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
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    deps.retryDelay as never,
  );
  return { useCase, deps };
}
