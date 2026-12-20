import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import { CopilotChatUseCase } from './copilot-chat.usecase';
import { CopilotToolRegistry } from './copilot-tool-registry';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';

function buildRegistry(): CopilotToolRegistry {
  const registry = new CopilotToolRegistry();
  registry.register({
    name: 'getReceivableSummary',
    description: 'summary',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
  });
  registry.register({
    name: 'getExceptionQueueItems',
    description: 'exception queue',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true,
  });
  registry.register({
    name: 'findOverdueReceivables',
    description: 'overdue',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
  });
  registry.register({
    name: RankReceivablesByRiskTool.NAME,
    description: 'risk ranking',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
  });
  return registry;
}

async function* stream(chunks: unknown[]) {
  for (const chunk of chunks) yield chunk;
}

function buildUseCase(overrides: Record<string, unknown> = {}) {
  const deps = {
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
      findOrCreate: jest.fn(),
      listMessages: jest.fn().mockResolvedValue([]),
      getContextSummaryState: jest.fn().mockResolvedValue(null),
      listRecentMessages: jest.fn().mockResolvedValue([]),
      listMessagesAfterCursor: jest.fn().mockResolvedValue([]),
      countMessagesAfterCursor: jest
        .fn()
        .mockResolvedValue({ count: 0, chars: 0 }),
      persistConversationSummary: jest.fn().mockResolvedValue(true),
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
    ...overrides,
  };
  const useCase = new CopilotChatUseCase(
    deps.aiProvider as any,
    buildRegistry(),
    deps.summaryTool as any,
    deps.timelineTool as any,
    deps.paymentHistoryTool as any,
    deps.findOverdueReceivablesTool as any,
    deps.draftTool as any,
    deps.conversationRepo as any,
    deps.pendingActionRepo as any,
    deps.usageLogRepo as any,
    deps.planLimitService as any,
    deps.dataSource as any,
    deps.tenantContext as any,
  );
  return { useCase, deps };
}

describe('CopilotChatUseCase.executeStreaming', () => {
  it('streams content deltas then a done event when the model returns no tool calls', async () => {
    const { useCase, deps } = buildUseCase();
    deps.aiProvider.streamChatCompletion.mockReturnValue(
      stream([
        {
          contentDelta: 'Xin ',
          toolCalls: null,
          inputTokens: null,
          outputTokens: null,
        },
        {
          contentDelta: 'chào',
          toolCalls: null,
          inputTokens: null,
          outputTokens: null,
        },
        {
          contentDelta: null,
          toolCalls: null,
          inputTokens: 3,
          outputTokens: 2,
        },
      ]),
    );

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Chào bạn' },
      () => false,
    )) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: 'status', text: 'Đang xử lý…' },
      { type: 'delta', text: 'Xin ' },
      { type: 'delta', text: 'chào' },
      {
        type: 'done',
        message: expect.objectContaining({ content: 'Xin chào' }),
        pendingAction: null,
        pendingActions: [],
      },
    ]);
    expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'ASSISTANT',
        content: 'Xin chào',
        toolCalls: null,
      }),
    );
    expect(deps.aiProvider.streamChatCompletion).toHaveBeenCalledWith(
      expect.any(Array),
      expect.any(Array),
      { maxOutputTokens: 2048 },
    );
  });

  it('resolves a tool call before continuing to a second, final iteration', async () => {
    const { useCase, deps } = buildUseCase();
    deps.summaryTool.execute.mockResolvedValue({ remaining: 1000 });
    deps.aiProvider.streamChatCompletion
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: null,
            toolCalls: [
              {
                id: 'call-1',
                name: 'getReceivableSummary',
                arguments: { customerId: 'c1' },
              },
            ],
            inputTokens: 4,
            outputTokens: 1,
          },
        ]),
      )
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: 'Còn 1000 VND',
            toolCalls: null,
            inputTokens: null,
            outputTokens: null,
          },
          {
            contentDelta: null,
            toolCalls: null,
            inputTokens: 5,
            outputTokens: 3,
          },
        ]),
      );

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Công nợ khách c1?' },
      () => false,
    )) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: 'status', text: 'Đang xử lý…' },
      { type: 'status', text: 'Đang xử lý…' },
      { type: 'delta', text: 'Còn 1000 VND' },
      {
        type: 'done',
        message: expect.objectContaining({ content: 'Còn 1000 VND' }),
        pendingAction: null,
        pendingActions: [],
      },
    ]);
    expect(deps.summaryTool.execute).toHaveBeenCalledWith({ customerId: 'c1' });
  });

  it('persists the partial content accumulated so far and yields a done event when aborted mid-stream', async () => {
    const { useCase, deps } = buildUseCase();
    let aborted = false;
    deps.aiProvider.streamChatCompletion.mockReturnValue(
      stream([
        {
          contentDelta: 'Đang',
          toolCalls: null,
          inputTokens: null,
          outputTokens: null,
        },
        {
          contentDelta: ' trả lời',
          toolCalls: null,
          inputTokens: null,
          outputTokens: null,
        },
      ]),
    );

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Câu hỏi dài' },
      () => aborted,
    )) {
      events.push(event);
      if (event.type === 'delta' && event.text === 'Đang') aborted = true;
    }

    expect(events).toEqual([
      { type: 'status', text: 'Đang xử lý…' },
      { type: 'delta', text: 'Đang' },
      {
        type: 'done',
        message: expect.objectContaining({ content: 'Đang', isPartial: true }),
        pendingAction: null,
        pendingActions: [],
      },
    ]);
    expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        role: 'ASSISTANT',
        content: 'Đang',
        isPartial: true,
      }),
    );
  });

  it('does not persist anything when aborted before any content was streamed', async () => {
    const { useCase, deps } = buildUseCase();
    deps.aiProvider.streamChatCompletion.mockReturnValue(
      stream([
        {
          contentDelta: 'Xin chào',
          toolCalls: null,
          inputTokens: null,
          outputTokens: null,
        },
      ]),
    );

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Câu hỏi' },
      () => true,
    )) {
      events.push(event);
    }

    expect(events).toEqual([]);
    expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
  });

  it('yields an error event instead of throwing when the model call fails', async () => {
    const { useCase, deps } = buildUseCase();
    deps.aiProvider.streamChatCompletion.mockImplementation(() => {
      throw new Error('provider down');
    });

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Xin chào' },
      () => false,
    )) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: 'status', text: 'Đang xử lý…' },
      {
        type: 'error',
        errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
        message: expect.any(String),
      },
    ]);
  });

  it('gates getExceptionQueueItems on PAYMENT_ALLOCATE in the streaming path', async () => {
    const allowed = buildUseCase();
    allowed.deps.aiProvider.streamChatCompletion.mockReturnValue(
      stream([
        {
          contentDelta: 'Xin chào',
          toolCalls: null,
          inputTokens: 1,
          outputTokens: 1,
        },
      ]),
    );
    for await (const _event of allowed.useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Exception Queue' },
      () => false,
    )) {
      // drain
    }
    const allowedTools = allowed.deps.aiProvider.streamChatCompletion.mock
      .calls[0][1] as Array<{ name: string }>;
    expect(allowedTools.map((tool) => tool.name)).toContain(
      'getExceptionQueueItems',
    );

    const denied = buildUseCase({
      tenantContext: {
        getCurrentUser: jest.fn().mockReturnValue({
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.VIEWER,
        }),
      },
    });
    denied.deps.aiProvider.streamChatCompletion.mockReturnValue(
      stream([
        {
          contentDelta: 'Xin chào',
          toolCalls: null,
          inputTokens: 1,
          outputTokens: 1,
        },
      ]),
    );
    for await (const _event of denied.useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Exception Queue' },
      () => false,
    )) {
      // drain
    }
    const deniedTools = denied.deps.aiProvider.streamChatCompletion.mock
      .calls[0][1] as Array<{ name: string }>;
    expect(deniedTools.map((tool) => tool.name)).not.toContain(
      'getExceptionQueueItems',
    );
  });

  it('never executes getExceptionQueueItems emitted by a role without PAYMENT_ALLOCATE', async () => {
    const { deps } = buildUseCase({
      tenantContext: {
        getCurrentUser: jest.fn().mockReturnValue({
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.VIEWER,
        }),
      },
    });
    const queueTool = {
      execute: jest.fn().mockResolvedValue({
        items: [{ transferContent: 'SECRET-TRANSFER' }],
        page: 1,
        hasMore: false,
      }),
    };
    const streamingUseCase = new CopilotChatUseCase(
      deps.aiProvider as any,
      buildRegistry(),
      deps.summaryTool as any,
      deps.timelineTool as any,
      deps.paymentHistoryTool as any,
      deps.findOverdueReceivablesTool as any,
      deps.draftTool as any,
      deps.conversationRepo as any,
      deps.pendingActionRepo as any,
      deps.usageLogRepo as any,
      deps.planLimitService as any,
      deps.dataSource as any,
      deps.tenantContext as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      queueTool as any,
    );
    deps.aiProvider.streamChatCompletion
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: null,
            toolCalls: [
              {
                id: 'call-queue',
                name: 'getExceptionQueueItems',
                arguments: { page: 1 },
              },
            ],
            inputTokens: 2,
            outputTokens: 1,
          },
        ]),
      )
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: 'Không xác định được.',
            toolCalls: null,
            inputTokens: 2,
            outputTokens: 2,
          },
        ]),
      );

    for await (const _event of streamingUseCase.executeStreaming(
      {
        conversationId: 'conversation-1',
        userMessage: 'Exception Queue có gì?',
      },
      () => false,
    )) {
      // drain
    }

    expect(queueTool.execute).not.toHaveBeenCalled();
    expect(
      JSON.stringify(deps.conversationRepo.appendMessage.mock.calls),
    ).not.toContain('SECRET-TRANSFER');
  });

  it('dispatches getExceptionQueueItems in the streaming path', async () => {
    const { deps } = buildUseCase();
    const queueTool = {
      execute: jest.fn().mockResolvedValue({
        items: [],
        page: 1,
        hasMore: false,
      }),
    };
    const streamingUseCase = new CopilotChatUseCase(
      deps.aiProvider as any,
      buildRegistry(),
      deps.summaryTool as any,
      deps.timelineTool as any,
      deps.paymentHistoryTool as any,
      deps.findOverdueReceivablesTool as any,
      deps.draftTool as any,
      deps.conversationRepo as any,
      deps.pendingActionRepo as any,
      deps.usageLogRepo as any,
      deps.planLimitService as any,
      deps.dataSource as any,
      deps.tenantContext as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      queueTool as any,
    );
    deps.aiProvider.streamChatCompletion
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: null,
            toolCalls: [
              {
                id: 'call-queue',
                name: 'getExceptionQueueItems',
                arguments: { page: 2, status: 'PENDING_REVIEW' },
              },
            ],
            inputTokens: 2,
            outputTokens: 1,
          },
        ]),
      )
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: 'Không có khoản nào trong Exception Queue.',
            toolCalls: null,
            inputTokens: 2,
            outputTokens: 2,
          },
        ]),
      );

    const events = [];
    for await (const event of streamingUseCase.executeStreaming(
      {
        conversationId: 'conversation-1',
        userMessage: 'Xem tiếp Exception Queue',
      },
      () => false,
    )) {
      events.push(event);
    }

    expect(queueTool.execute).toHaveBeenCalledWith({
      page: 2,
      limit: undefined,
      search: undefined,
      status: 'PENDING_REVIEW',
    });
    expect(events.at(-1)).toMatchObject({ type: 'done' });
  });

  it('sends recent tail plus live pending state in streaming ModelContext (#542)', async () => {
    const { useCase, deps } = buildUseCase();
    deps.conversationRepo.listRecentMessages.mockResolvedValue([
      {
        id: 'm1',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'USER',
        content: 'câu hỏi trước',
        toolCalls: null,
        createdAt: new Date('2026-12-11T00:00:00Z'),
      },
      {
        id: 'm2',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'USER',
        content: 'tin hiện tại',
        toolCalls: null,
        createdAt: new Date('2026-12-11T00:01:00Z'),
      },
    ]);
    deps.pendingActionRepo.findCurrentPending.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      payload: { draftId: 'draft-1', receivableId: 'receivable-7' },
      status: 'PENDING',
      createdAt: new Date('2026-12-11T00:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null,
    });
    deps.aiProvider.streamChatCompletion.mockReturnValue(
      stream([
        {
          contentDelta: 'Đã rõ.',
          toolCalls: null,
          inputTokens: 1,
          outputTokens: 1,
        },
      ]),
    );

    for await (const _event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'tin hiện tại' },
      () => false,
    )) {
      // drain
    }

    const sent = deps.aiProvider.streamChatCompletion.mock.calls[0][0];
    const contents = sent.map((message: { content: string | null }) =>
      typeof message.content === 'string' ? message.content : '',
    );
    expect(deps.conversationRepo.listMessages).not.toHaveBeenCalled();
    expect(contents).toContain('tin hiện tại');
    expect(
      contents.some((content: string) => content.includes('receivable-7')),
    ).toBe(true);
  });

  function mockSummaryMaintenance(
    deps: ReturnType<typeof buildUseCase>['deps'],
  ) {
    deps.conversationRepo.getContextSummaryState.mockResolvedValue({
      summary: null,
      coveredThroughMessageId: null,
      coveredThroughCreatedAt: null,
      summaryUpdatedAt: null,
      summaryVersion: 0,
    });
    deps.conversationRepo.countMessagesAfterCursor.mockResolvedValue({
      count: 31,
      chars: 20000,
    });
    deps.conversationRepo.listMessagesAfterCursor.mockResolvedValue([
      {
        id: 'chunk-1',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'USER',
        content: 'Khách Alpha nợ bao nhiêu?',
        toolCalls: null,
        createdAt: new Date('2026-12-11T00:00:00Z'),
      },
    ]);
    deps.aiProvider.createChatCompletion.mockImplementation(
      async (_messages: unknown, tools: Array<{ name: string }>) => {
        if (tools?.[0]?.name === 'recordConversationSummary') {
          return {
            content: null,
            toolCalls: [
              {
                id: 'sum-1',
                name: 'recordConversationSummary',
                arguments: {
                  goal: 'Theo dõi công nợ Alpha',
                  conclusions: [],
                  openItems: [],
                },
              },
            ],
            inputTokens: 5,
            outputTokens: 5,
          };
        }
        return {
          content: 'Đã rõ.',
          toolCalls: [],
          inputTokens: 1,
          outputTokens: 1,
        };
      },
    );
  }

  async function flushMaintenance(): Promise<void> {
    for (let i = 0; i < 10; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  it('maintains ConversationSummary after a completed streaming turn (#542)', async () => {
    const { useCase, deps } = buildUseCase();
    mockSummaryMaintenance(deps);
    deps.conversationRepo.listRecentMessages.mockResolvedValue([
      {
        id: 'm-current',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'USER',
        content: 'câu hiện tại',
        toolCalls: null,
        createdAt: new Date('2026-12-11T01:00:00Z'),
      },
    ]);
    deps.aiProvider.streamChatCompletion.mockReturnValue(
      stream([
        {
          contentDelta: 'Đã rõ.',
          toolCalls: null,
          inputTokens: 1,
          outputTokens: 1,
        },
      ]),
    );

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'câu hiện tại' },
      () => false,
    )) {
      events.push(event);
    }
    await flushMaintenance();

    expect(events.at(-1)).toMatchObject({ type: 'done' });
    expect(
      deps.conversationRepo.persistConversationSummary,
    ).toHaveBeenCalledTimes(1);
    expect(
      deps.conversationRepo.persistConversationSummary.mock.calls[0][2],
    ).toMatchObject({ goal: 'Theo dõi công nợ Alpha' });
  });

  it('does not maintain ConversationSummary for an aborted streaming turn (#542)', async () => {
    const { useCase, deps } = buildUseCase();
    mockSummaryMaintenance(deps);
    let aborted = false;
    async function* streamThenAbort() {
      yield {
        contentDelta: 'một phần',
        toolCalls: null,
        inputTokens: null,
        outputTokens: null,
      };
      aborted = true;
      yield {
        contentDelta: 'thêm',
        toolCalls: null,
        inputTokens: null,
        outputTokens: null,
      };
    }
    deps.aiProvider.streamChatCompletion.mockReturnValue(streamThenAbort());

    for await (const _event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'câu hiện tại' },
      () => aborted,
    )) {
      // drain
    }
    await flushMaintenance();

    expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ isPartial: true }),
    );
    expect(
      deps.conversationRepo.persistConversationSummary,
    ).not.toHaveBeenCalled();
  });

  it('builds a weekly collection plan across tool iterations (#541)', async () => {
    const { deps } = buildUseCase();
    const overdueTool = {
      execute: jest.fn().mockResolvedValue({
        items: [
          {
            receivableId: 'r1',
            customerId: 'c1',
            customerName: 'Công ty Alpha',
            invoiceNumber: 'HD-1',
            remainingAmount: 1_000_000,
            dueDate: '2026-12-01T00:00:00.000Z',
          },
        ],
        hasMore: false,
        nextCursor: null,
      }),
    };
    const rankTool = {
      execute: jest.fn().mockResolvedValue({
        items: [
          {
            receivableId: 'r1',
            customerId: 'c1',
            customerName: 'Công ty Alpha',
            invoiceNumber: 'HD-1',
            remainingAmount: 1_000_000,
            dueDate: '2026-12-01T00:00:00.000Z',
            riskScore: 70,
            riskBand: 'HIGH',
            reasons: [{ code: 'OVERDUE_DEPTH', message: 'Quá hạn 11 ngày' }],
          },
        ],
      }),
    };
    const streamingUseCase = new CopilotChatUseCase(
      deps.aiProvider as any,
      buildRegistry(),
      deps.summaryTool as any,
      deps.timelineTool as any,
      deps.paymentHistoryTool as any,
      overdueTool as any,
      deps.draftTool as any,
      deps.conversationRepo as any,
      deps.pendingActionRepo as any,
      deps.usageLogRepo as any,
      deps.planLimitService as any,
      deps.dataSource as any,
      deps.tenantContext as any,
      undefined,
      undefined,
      undefined,
      rankTool as any,
    );
    deps.aiProvider.streamChatCompletion
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: null,
            toolCalls: [
              {
                id: 'call-overdue',
                name: 'findOverdueReceivables',
                arguments: { limit: 10 },
              },
            ],
            inputTokens: 2,
            outputTokens: 1,
          },
        ]),
      )
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: null,
            toolCalls: [
              {
                id: 'call-rank',
                name: RankReceivablesByRiskTool.NAME,
                arguments: { limit: 10 },
              },
            ],
            inputTokens: 2,
            outputTokens: 1,
          },
        ]),
      )
      .mockReturnValueOnce(
        stream([
          {
            contentDelta:
              'Kế hoạch thu hồi tuần này: **Công ty Alpha** ưu tiên nhắc trước.',
            toolCalls: null,
            inputTokens: 2,
            outputTokens: 2,
          },
        ]),
      );

    const events = [];
    for await (const event of streamingUseCase.executeStreaming(
      {
        conversationId: 'conversation-1',
        userMessage: 'Lập kế hoạch thu hồi tuần này',
      },
      () => false,
    )) {
      events.push(event);
    }

    expect(overdueTool.execute).toHaveBeenCalledWith({
      search: undefined,
      limit: 10,
      cursor: undefined,
      sortBy: undefined,
    });
    expect(rankTool.execute).toHaveBeenCalledWith({
      search: undefined,
      limit: 10,
    });
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      message: expect.objectContaining({
        content: expect.stringContaining('Công ty Alpha'),
      }),
    });
    expect(deps.draftTool.execute).not.toHaveBeenCalled();
  });

  it('does not intercept a sendReminderEmail the current role was never offered', async () => {
    // Mirrors the execute() send gate: the streaming branch runs before
    // executeTool's role check, so without an explicit gate a VIEWER could get
    // a pending send action created from a hallucinated tool call.
    const { useCase, deps } = buildUseCase({
      tenantContext: {
        getCurrentUser: jest.fn().mockReturnValue({
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.VIEWER,
        }),
      },
    });
    deps.aiProvider.streamChatCompletion
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: null,
            toolCalls: [
              {
                id: 'call-send',
                name: 'sendReminderEmail',
                arguments: { draftId: 'draft-1', receivableId: 'rec-1' },
              },
            ],
            inputTokens: 4,
            outputTokens: 1,
          },
        ]),
      )
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: 'Bạn không có quyền gửi email nhắc.',
            toolCalls: null,
            inputTokens: 5,
            outputTokens: 3,
          },
        ]),
      );

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Gửi email nhắc' },
      () => false,
    )) {
      events.push(event);
    }

    expect(deps.pendingActionRepo.create).not.toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      pendingAction: null,
      pendingActions: [],
    });
  });
});
