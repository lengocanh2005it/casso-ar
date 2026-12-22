import {
  buildRegistry,
  buildUseCase,
} from '../../../../test/helpers/copilot-chat';
import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import { CopilotChatUseCase } from './copilot-chat.usecase';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';

async function* stream(chunks: unknown[]) {
  for (const chunk of chunks) yield chunk;
}

describe('CopilotChatUseCase.executeStreaming', () => {
  it('with an already-aborted signal makes no model call, saves nothing, and yields stopped (#590)', async () => {
    const { useCase, deps } = buildUseCase();
    const controller = new AbortController();
    controller.abort(); // Already aborted before executeStreaming starts

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Xin chào' },
      () => true,
      controller.signal,
    )) {
      events.push(event);
    }

    // No model call was made
    expect(deps.aiProvider.streamChatCompletion).not.toHaveBeenCalled();
    // No message was saved
    expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
    // No pending action was created
    expect(deps.pendingActionRepo.create).not.toHaveBeenCalled();
    // No draft was created
    expect(deps.draftTool.execute).not.toHaveBeenCalled();
    // No tool was executed
    expect(deps.summaryTool.execute).not.toHaveBeenCalled();
    // Exactly one terminal event: stopped
    expect(events).toEqual([{ type: 'stopped' }]);
  });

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
      expect.objectContaining({ maxOutputTokens: 2048 }),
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

  it('yields stopped and does not persist anything when aborted before any content was streamed', async () => {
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

    expect(events).toEqual([{ type: 'stopped' }]);
    expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
  });

  it('yields stopped when Stop arrives during a tool run with no text (#590)', async () => {
    const { useCase, deps } = buildUseCase();
    let aborted = false;
    // First round: model returns a tool call (no text)
    deps.aiProvider.streamChatCompletion
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: null,
            toolCalls: [
              {
                id: 'call-1',
                name: 'findOverdueReceivables',
                arguments: { limit: 5 },
              },
            ],
            inputTokens: null,
            outputTokens: null,
          },
        ]),
      )
      // Second round would return text, but we abort before it
      .mockReturnValueOnce(
        stream([
          {
            contentDelta: 'Some text',
            toolCalls: null,
            inputTokens: null,
            outputTokens: null,
          },
        ]),
      );
    deps.findOverdueReceivablesTool.execute.mockImplementation(async () => {
      aborted = true; // Stop arrives during the tool run
      return { items: [] };
    });

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Câu hỏi' },
      () => aborted,
    )) {
      events.push(event);
    }

    // No text was ever streamed, so no message is saved
    expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
    // The terminal event is `stopped`, not `done` or `error`
    const terminalEvents = events.filter(
      (e) => e.type === 'done' || e.type === 'stopped' || e.type === 'error',
    );
    expect(terminalEvents).toEqual([{ type: 'stopped' }]);
  });

  it('yields stopped instead of error when an error occurs after Stop (#590)', async () => {
    const { useCase, deps } = buildUseCase();
    let aborted = false;
    deps.aiProvider.streamChatCompletion.mockImplementation(() => {
      aborted = true; // Stop arrives, then the provider throws
      throw new Error('provider down');
    });

    const events = [];
    for await (const event of useCase.executeStreaming(
      { conversationId: 'conversation-1', userMessage: 'Câu hỏi' },
      () => aborted,
    )) {
      events.push(event);
    }

    // The terminal event is `stopped`, not `error`
    const terminalEvents = events.filter(
      (e) => e.type === 'done' || e.type === 'stopped' || e.type === 'error',
    );
    expect(terminalEvents).toEqual([{ type: 'stopped' }]);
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
      undefined,
      undefined,
      deps.retryDelay as any,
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
      undefined,
      undefined,
      deps.retryDelay as any,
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

  it('maintains ConversationSummary after an aborted streaming turn saves a partial (#542, #551)', async () => {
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
    ).toHaveBeenCalledTimes(1);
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
      undefined,
      undefined,
      deps.retryDelay as any,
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

  describe('signal parameter (#551)', () => {
    it('passes the signal to the provider streamChatCompletion options', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      deps.aiProvider.streamChatCompletion.mockReturnValue(
        stream([
          {
            contentDelta: 'Xin chào',
            toolCalls: null,
            inputTokens: 1,
            outputTokens: 1,
          },
        ]),
      );

      for await (const _event of useCase.executeStreaming(
        { conversationId: 'conversation-1', userMessage: 'Chào' },
        () => false,
        controller.signal,
      )) {
        // drain
      }

      expect(deps.aiProvider.streamChatCompletion).toHaveBeenCalledWith(
        expect.any(Array),
        expect.any(Array),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    it('swallows a provider error caused by abort and saves the partial as done', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

      async function* streamThenThrowOnAbort() {
        yield {
          contentDelta: 'Đang trả lời',
          toolCalls: null,
          inputTokens: null,
          outputTokens: null,
        };
        // Simulate the provider throwing because the signal was aborted.
        isAborted = true;
        controller.abort();
        throw new Error('The operation was aborted');
      }
      deps.aiProvider.streamChatCompletion.mockReturnValue(
        streamThenThrowOnAbort(),
      );

      const events = [];
      for await (const event of useCase.executeStreaming(
        { conversationId: 'conversation-1', userMessage: 'Câu hỏi' },
        () => isAborted,
        controller.signal,
      )) {
        events.push(event);
      }

      expect(events.at(-1)).toMatchObject({ type: 'done' });
      expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'ASSISTANT',
          content: 'Đang trả lời',
          isPartial: true,
        }),
      );
    });

    it('still yields error when the provider throws without abort', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      deps.aiProvider.streamChatCompletion.mockImplementation(() => {
        throw new Error('provider down');
      });

      const events = [];
      for await (const event of useCase.executeStreaming(
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
      )) {
        events.push(event);
      }

      expect(events.at(-1)).toMatchObject({
        type: 'error',
        errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
      });
      expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
    });

    it('saves nothing when no text was ever streamed before Stop', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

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
        .mockImplementationOnce(() => {
          // Second round: abort during the stream, before any text.
          isAborted = true;
          controller.abort();
          return stream([
            {
              contentDelta: null,
              toolCalls: null,
              inputTokens: null,
              outputTokens: null,
            },
          ]);
        });

      const events = [];
      for await (const event of useCase.executeStreaming(
        { conversationId: 'conversation-1', userMessage: 'Công nợ khách c1?' },
        () => isAborted,
        controller.signal,
      )) {
        events.push(event);
      }

      // The first round had a tool call but no text. The second round was
      // aborted before any text. Since no text was ever streamed, nothing
      // should be saved.
      expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
      expect(events.at(-1)).not.toMatchObject({ type: 'done' });
    });

    it('saves round 1 text with toolCalls when Stop fires inside the tool mock (#551)', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

      deps.summaryTool.execute.mockImplementation(async () => {
        // Stop fires INSIDE the tool mock — during the tool run of round 1
        isAborted = true;
        controller.abort();
        return { remaining: 1000 };
      });
      deps.aiProvider.streamChatCompletion.mockReturnValueOnce(
        stream([
          {
            contentDelta: 'Đang tra cứu công nợ',
            toolCalls: [
              {
                id: 'call-1',
                name: 'getReceivableSummary',
                arguments: { customerId: 'c1' },
              },
            ],
            inputTokens: 4,
            outputTokens: 2,
          },
        ]),
      );

      const events = [];
      for await (const event of useCase.executeStreaming(
        { conversationId: 'conversation-1', userMessage: 'Công nợ khách c1?' },
        () => isAborted,
        controller.signal,
      )) {
        events.push(event);
      }

      // The provider was called exactly once (round 1 only, no round 2)
      expect(deps.aiProvider.streamChatCompletion).toHaveBeenCalledTimes(1);
      // Exactly one message was saved — the partial from round 1
      expect(deps.conversationRepo.appendMessage).toHaveBeenCalledTimes(1);
      const savedArg = deps.conversationRepo.appendMessage.mock.calls[0][0];
      expect(savedArg).toMatchObject({
        role: 'ASSISTANT',
        content: 'Đang tra cứu công nợ',
        isPartial: true,
      });
      expect(savedArg.toolCalls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'call-1',
            name: 'getReceivableSummary',
          }),
        ]),
      );
      expect(events.at(-1)).toMatchObject({ type: 'done' });
    });

    it('saves the earlier round text with toolCalls when Stop arrives between rounds', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

      deps.summaryTool.execute.mockResolvedValue({ remaining: 1000 });
      deps.aiProvider.streamChatCompletion
        .mockReturnValueOnce(
          stream([
            {
              contentDelta: 'Đang tra cứu',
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
        .mockImplementationOnce(() => {
          // Second round: abort immediately, before the provider yields.
          isAborted = true;
          controller.abort();
          return stream([]);
        });

      const events = [];
      for await (const event of useCase.executeStreaming(
        { conversationId: 'conversation-1', userMessage: 'Công nợ khách c1?' },
        () => isAborted,
        controller.signal,
      )) {
        events.push(event);
      }

      // The first round streamed text 'Đang tra cứu' and made a tool call.
      // The second round was aborted before any new text. The partial should
      // save the first round's text with its accumulated toolCalls.
      expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'ASSISTANT',
          content: 'Đang tra cứu',
          isPartial: true,
          toolCalls: expect.arrayContaining([
            expect.objectContaining({
              id: 'call-1',
              name: 'getReceivableSummary',
            }),
          ]),
        }),
      );
      expect(events.at(-1)).toMatchObject({ type: 'done' });
    });

    it('does not create a pending action when Stop fires during sendReminderEmail tool run (#551)', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

      // Round 1: model returns text + draftReminderEmail + sendReminderEmail
      deps.aiProvider.streamChatCompletion.mockReturnValueOnce(
        stream([
          {
            contentDelta: 'Soạn email nhắc cho bạn',
            toolCalls: [
              {
                id: 'call-draft',
                name: 'draftReminderEmail',
                arguments: {
                  receivableId: 'rec-1',
                  subject: 'Nhắc thanh toán',
                  bodyHtml: '<p>Xin chào</p>',
                },
              },
              {
                id: 'call-send',
                name: 'sendReminderEmail',
                arguments: { draftId: 'draft-1', receivableId: 'rec-1' },
              },
            ],
            inputTokens: 4,
            outputTokens: 2,
          },
        ]),
      );

      // The draft tool mock fires Stop while running
      deps.draftTool.execute.mockImplementation(async () => {
        isAborted = true;
        controller.abort();
        return {
          draftId: 'draft-1',
          receivableId: 'rec-1',
          recipientEmail: 'test@example.com',
          subject: 'Nhắc thanh toán',
          bodyHtml: '<p>Xin chào</p>',
        };
      });

      const events = [];
      for await (const event of useCase.executeStreaming(
        { conversationId: 'conversation-1', userMessage: 'Soạn email nhắc' },
        () => isAborted,
        controller.signal,
      )) {
        events.push(event);
      }

      // The pending action must NOT be created — the turn was stopped
      expect(deps.pendingActionRepo.create).not.toHaveBeenCalled();
      // A partial message should be saved with the draft tool call but not the send call
      expect(deps.conversationRepo.appendMessage).toHaveBeenCalledTimes(1);
      const savedArg = deps.conversationRepo.appendMessage.mock.calls[0][0];
      expect(savedArg).toMatchObject({
        role: 'ASSISTANT',
        content: 'Soạn email nhắc cho bạn',
        isPartial: true,
      });
      expect(savedArg.toolCalls).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'call-draft',
            name: 'draftReminderEmail',
          }),
        ]),
      );
      expect(savedArg.toolCalls).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: 'call-send',
            name: 'sendReminderEmail',
          }),
        ]),
      );
      expect(events.at(-1)).toMatchObject({ type: 'done' });
    });
  });

  describe('streamModel timeout and usage log (#551 part 2)', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    // Helper to collect events from executeStreaming with fake timers
    async function collectEvents(
      useCase: CopilotChatUseCase,
      input: { conversationId: string; userMessage: string },
      isAborted: () => boolean,
      signal?: AbortSignal,
      advanceMs = 0,
    ): Promise<unknown[]> {
      const events: unknown[] = [];
      const drainPromise = (async () => {
        for await (const event of useCase.executeStreaming(
          input,
          isAborted,
          signal,
        )) {
          events.push(event);
        }
      })();
      if (advanceMs > 0) {
        await jest.advanceTimersByTimeAsync(advanceMs);
      }
      await drainPromise;
      return events;
    }

    it('timeout before the first token: error event with COPILOT_TIMEOUT, nothing saved', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let providerSignal: AbortSignal | null = null;

      deps.aiProvider.streamChatCompletion.mockImplementation(
        (
          _messages: unknown,
          _tools: unknown,
          options: { signal?: AbortSignal },
        ) => {
          providerSignal = options.signal ?? null;
          return (async function* () {
            await new Promise(() => {}); // hang forever
          })();
        },
      );

      const events = await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
        15000,
      );

      expect(events.at(-1)).toMatchObject({
        type: 'error',
        errorCode: ErrorCode.COPILOT_TIMEOUT,
        message: 'Copilot phản hồi quá lâu. Vui lòng thử lại.',
      });
      expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
      // The signal passed to the provider must be aborted on timeout
      expect(providerSignal).not.toBeNull();
      // biome-ignore lint/style/noNonNullAssertion: providerSignal is set by the provider mock
      expect(providerSignal!.aborted).toBe(true);
      // Usage log written with isError: true
      expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
        expect.objectContaining({ isError: true }),
      );
    });

    it('timeout after one delta: error event with COPILOT_TIMEOUT, nothing saved', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();

      deps.aiProvider.streamChatCompletion.mockReturnValue(
        (async function* () {
          yield {
            contentDelta: 'Xin ',
            toolCalls: null,
            inputTokens: 5,
            outputTokens: 2,
          };
          await new Promise(() => {}); // hang forever
        })(),
      );

      const events = await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
        15000,
      );

      // The delta was yielded before the timeout
      expect(events).toContainEqual({ type: 'delta', text: 'Xin ' });
      expect(events.at(-1)).toMatchObject({
        type: 'error',
        errorCode: ErrorCode.COPILOT_TIMEOUT,
      });
      // No partial saved on timeout
      expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
      // Usage log written with the latest tokens and isError: true
      expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
        expect.objectContaining({
          inputTokens: 5,
          outputTokens: 2,
          isError: true,
        }),
      );
    });

    it('chunks arriving every 4 seconds do not extend the limit: times out at 15s after 3 deltas', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();

      // Provider yields a chunk every 4 seconds, forever. The deadline is
      // absolute from the start, so it fires at 15s — after chunks at 4s,
      // 8s, and 12s (3 deltas).
      deps.aiProvider.streamChatCompletion.mockImplementation(() =>
        (async function* () {
          for (let i = 0; ; i++) {
            await new Promise((resolve) => setTimeout(resolve, 4000));
            yield {
              contentDelta: `chunk-${i}`,
              toolCalls: null,
              inputTokens: null,
              outputTokens: null,
            };
          }
        })(),
      );

      const events = await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
        15000,
      );

      // Exactly 3 deltas (at 4s, 8s, 12s) before the timeout at 15s
      const deltas = events.filter(
        (e) => (e as { type: string }).type === 'delta',
      );
      expect(deltas).toHaveLength(3);
      expect(events.at(-1)).toMatchObject({
        type: 'error',
        errorCode: ErrorCode.COPILOT_TIMEOUT,
      });
      // No partial saved on timeout
      expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
    });

    it('Stop while the provider hangs: partial saved, done event, no error', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

      deps.aiProvider.streamChatCompletion.mockReturnValue(
        (async function* () {
          yield {
            contentDelta: 'Đang trả lời',
            toolCalls: null,
            inputTokens: null,
            outputTokens: null,
          };
          await new Promise(() => {}); // hang forever
        })(),
      );

      const events: unknown[] = [];
      const drainPromise = (async () => {
        for await (const event of useCase.executeStreaming(
          { conversationId: 'conversation-1', userMessage: 'Xin chào' },
          () => isAborted,
          controller.signal,
        )) {
          events.push(event);
          // Stop after the first delta
          if ((event as { type: string }).type === 'delta') {
            isAborted = true;
            controller.abort();
          }
        }
      })();

      await jest.advanceTimersByTimeAsync(100);
      await drainPromise;

      // The turn ended with done (partial saved), not an error
      expect(events.at(-1)).toMatchObject({ type: 'done' });
      expect(events).not.toContainEqual(
        expect.objectContaining({ type: 'error' }),
      );
      // Partial was saved
      expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ isPartial: true }),
      );
      // Usage log written with isError: false (Stop is not an error)
      expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
        expect.objectContaining({ isError: false }),
      );
    });

    it('usage log: success writes tokens', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();

      deps.aiProvider.streamChatCompletion.mockReturnValue(
        stream([
          {
            contentDelta: 'Xin chào',
            toolCalls: null,
            inputTokens: 10,
            outputTokens: 5,
          },
        ]),
      );

      await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
      );

      expect(deps.usageLogRepo.log).toHaveBeenCalledTimes(1);
      expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
        expect.objectContaining({
          inputTokens: 10,
          outputTokens: 5,
          isError: false,
          toolCallsCount: 0,
        }),
      );
    });

    it('usage log: a turn with one tool round and one answer round writes two rows', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();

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
              inputTokens: 5,
              outputTokens: 3,
            },
          ]),
        );

      await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Công nợ?' },
        () => false,
        controller.signal,
      );

      expect(deps.usageLogRepo.log).toHaveBeenCalledTimes(2);
    });

    it('usage log: provider error writes isError: true', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();

      deps.aiProvider.streamChatCompletion.mockImplementation(() => {
        throw new Error('provider down');
      });

      const events = await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
      );

      expect(events.at(-1)).toMatchObject({ type: 'error' });
      expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
        expect.objectContaining({ isError: true }),
      );
    });

    it('usage log: provider rejects because of Stop writes isError: false', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

      deps.aiProvider.streamChatCompletion.mockReturnValue(
        (async function* () {
          yield {
            contentDelta: 'Đang trả lời',
            toolCalls: null,
            inputTokens: null,
            outputTokens: null,
          };
          // Simulate the provider throwing because the signal was aborted
          isAborted = true;
          controller.abort();
          throw new Error('The operation was aborted');
        })(),
      );

      const events = await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => isAborted,
        controller.signal,
        100,
      );

      // The turn ends as a Stop (done), not an error
      expect(events.at(-1)).toMatchObject({ type: 'done' });
      expect(events).not.toContainEqual(
        expect.objectContaining({ type: 'error' }),
      );
      // Usage log written with isError: false (Stop is not an error)
      expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
        expect.objectContaining({ isError: false }),
      );
    });

    it('Stop and timeout both happened: turn ends as Stop, no error', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let isAborted = false;

      deps.aiProvider.streamChatCompletion.mockReturnValue(
        (async function* () {
          yield {
            contentDelta: 'Đang trả lời',
            toolCalls: null,
            inputTokens: null,
            outputTokens: null,
          };
          await new Promise(() => {}); // hang forever
        })(),
      );

      const events: unknown[] = [];
      const drainPromise = (async () => {
        for await (const event of useCase.executeStreaming(
          { conversationId: 'conversation-1', userMessage: 'Xin chào' },
          () => isAborted,
          controller.signal,
        )) {
          events.push(event);
          if ((event as { type: string }).type === 'delta') {
            // Stop fires, but we also advance past the timeout
            isAborted = true;
            controller.abort();
          }
        }
      })();

      // Advance past the timeout — Stop should win
      await jest.advanceTimersByTimeAsync(15000);
      await drainPromise;

      // The turn ends as a Stop (done), not a timeout error
      expect(events.at(-1)).toMatchObject({ type: 'done' });
      expect(events).not.toContainEqual(
        expect.objectContaining({
          type: 'error',
          errorCode: ErrorCode.COPILOT_TIMEOUT,
        }),
      );
      // Partial was saved
      expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ isPartial: true }),
      );
    });

    it('no listener leak: abort listeners added equals removed, does not grow with chunks', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();
      let addCount = 0;
      let removeCount = 0;

      const originalAdd = controller.signal.addEventListener.bind(
        controller.signal,
      );
      const originalRemove = controller.signal.removeEventListener.bind(
        controller.signal,
      );
      controller.signal.addEventListener = ((
        type: string,
        listener: unknown,
        options?: unknown,
      ) => {
        if (type === 'abort') addCount++;
        return originalAdd(type, listener as EventListener, options as boolean);
      }) as typeof controller.signal.addEventListener;
      controller.signal.removeEventListener = ((
        type: string,
        listener: unknown,
        options?: unknown,
      ) => {
        if (type === 'abort') removeCount++;
        return originalRemove(
          type,
          listener as EventListener,
          options as boolean,
        );
      }) as typeof controller.signal.removeEventListener;

      // Provider yields 50 chunks
      deps.aiProvider.streamChatCompletion.mockReturnValue(
        (async function* () {
          for (let i = 0; i < 50; i++) {
            yield {
              contentDelta: `chunk-${i}`,
              toolCalls: null,
              inputTokens: null,
              outputTokens: null,
            };
          }
        })(),
      );

      await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
      );

      // The number of abort listeners added equals the number removed,
      // and does not grow with the chunk count (should be ~1-2, not 50)
      expect(addCount).toBe(removeCount);
      expect(addCount).toBeLessThanOrEqual(2);
    });

    it('a rejected usageLogRepo.log does not break the stream', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();

      deps.usageLogRepo.log.mockRejectedValue(new Error('log failed'));
      deps.aiProvider.streamChatCompletion.mockReturnValue(
        stream([
          {
            contentDelta: 'Xin chào',
            toolCalls: null,
            inputTokens: 5,
            outputTokens: 2,
          },
        ]),
      );

      const events = await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
      );

      expect(events.at(-1)).toMatchObject({ type: 'done' });
    });

    it('no timer is left after a normal turn', async () => {
      const { useCase, deps } = buildUseCase();
      const controller = new AbortController();

      deps.aiProvider.streamChatCompletion.mockReturnValue(
        stream([
          {
            contentDelta: 'Xin chào',
            toolCalls: null,
            inputTokens: 5,
            outputTokens: 2,
          },
        ]),
      );

      await collectEvents(
        useCase,
        { conversationId: 'conversation-1', userMessage: 'Xin chào' },
        () => false,
        controller.signal,
      );

      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
