import {
  COPILOT_NO_INVOICE_LABEL,
  COPILOT_RECEIVABLE_FIELDS
} from '@casso-ar/shared-types';
import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import { CopilotChatUseCase, SYSTEM_PROMPT } from './copilot-chat.usecase';
import { CopilotToolRegistry } from './copilot-tool-registry';
import { FlagUnusualPaymentPatternsTool } from './tools/flag-unusual-payment-patterns.tool';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';

function buildRegistry(): CopilotToolRegistry {
  const registry = new CopilotToolRegistry();
  registry.register({
    name: 'getReceivableSummary',
    description: 'summary',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false
  });
  registry.register({
    name: 'getCollectionActivityTimeline',
    description: 'timeline',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false
  });
  registry.register({
    name: 'getPaymentHistory',
    description: 'payments',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false
  });
  registry.register({
    name: 'findOverdueReceivables',
    description: 'overdue',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false
  });
  registry.register({
    name: RankReceivablesByRiskTool.NAME,
    description: 'risk ranking',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false
  });
  registry.register({
    name: FlagUnusualPaymentPatternsTool.NAME,
    description: 'unusual payment patterns',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false
  });
  registry.register({
    name: 'getCashFlowSnapshot',
    description: 'cash flow',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false
  });
  registry.register({
    name: 'getExceptionQueueItems',
    description: 'exception queue',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true
  });
  registry.register({
    name: 'getReceivableCombinationSuggestions',
    description: 'exact-sum groups',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true
  });
  registry.register({
    name: 'draftReminderEmail',
    description: 'draft',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true
  });
  registry.register({
    name: 'sendReminderEmail',
    description: 'send proposal',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true
  });
  return registry;
}

function buildDeps(overrides: Record<string, unknown> = {}) {
  return {
    summaryTool: { execute: jest.fn() },
    timelineTool: { execute: jest.fn() },
    paymentHistoryTool: { execute: jest.fn() },
    findOverdueReceivablesTool: { execute: jest.fn() },
    draftTool: { execute: jest.fn() },
    conversationRepo: {
      findOrCreate: jest
        .fn()
        .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
      listMessages: jest.fn().mockResolvedValue([]),
      appendMessage: jest.fn().mockImplementation((message) =>
        Promise.resolve({
          id: 'message-1',
          organizationId: 'org-1',
          ...message
        })
      )
    },
    pendingActionRepo: { create: jest.fn() },
    receivableRepo: { findById: jest.fn().mockResolvedValue(null) },
    customerRepo: { findById: jest.fn().mockResolvedValue(null) },
    invoiceRepo: { findById: jest.fn().mockResolvedValue(null) },
    usageLogRepo: { log: jest.fn() },
    planLimitService: { enforceCopilotChatLimit: jest.fn() },
    dataSource: {
      transaction: jest.fn().mockImplementation((callback) => callback({}))
    },
    tenantContext: {
      getCurrentUser: jest.fn().mockReturnValue({
        userId: 'user-1',
        organizationId: 'org-1',
        role: Role.FINANCE_MANAGER
      })
    },
    ...overrides
  };
}

describe('CopilotChatUseCase', () => {
  it('pins the overdue list format so the UI can parse each row', () => {
    // The frontend renders each numbered receivable as a labelled row by
    // looking for these exact labels. When the prompt left the wording open,
    // the model renamed "Hạn thanh toán" to "Ngày đáo hạn" and split one
    // receivable across several lines, which broke the card layout.
    expect(SYSTEM_PROMPT).toContain('Never split a receivable across lines');
    expect(SYSTEM_PROMPT).toContain('never rename or drop those labels');
    expect(SYSTEM_PROMPT).toContain(`"${COPILOT_NO_INVOICE_LABEL}"`);
  });

  it('writes the exact labels the frontend parser reads back', () => {
    // The prompt and the parser must not drift: a renamed label makes a row
    // silently fall back to a paragraph instead of a labelled card.
    for (const label of Object.values(COPILOT_RECEIVABLE_FIELDS)) {
      expect(SYSTEM_PROMPT).toContain(`"${label}"`);
    }
  });

  it('routes comparison questions to findOverdueReceivables instead of refusing', () => {
    // The tool description used to frame findOverdueReceivables as only a
    // reminder-target picker, so the model refused analytics questions like
    // "khách hàng nào nợ nhiều nhất" even though the tool answers them.
    expect(SYSTEM_PROMPT).toContain('never reply that you "cannot find"');
    expect(SYSTEM_PROMPT).toContain('sortBy "amount_desc"');
    expect(SYSTEM_PROMPT).toContain('A ranking page cannot be continued');
  });

  it('tells the model to follow receivableId into the per-customer tools', () => {
    // getReceivableSummary/getPaymentHistory/getCollectionActivityTimeline
    // all key on customerId, which no tool exposed before this fix, so those
    // three advertised capabilities were unreachable.
    expect(SYSTEM_PROMPT).toContain('customerId');
  });

  it('rejects a conversation owned by another user before reading or appending', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    const deps = buildDeps({
      conversationRepo: {
        findOrCreate: jest.fn().mockResolvedValue({
          id: 'conversation-1',
          userId: 'user-2'
        }),
        listMessages: jest.fn(),
        appendMessage: jest.fn()
      }
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await expect(
      useCase.execute({ conversationId: 'conversation-1', userMessage: 'hi' })
    ).rejects.toMatchObject({ errorCode: ErrorCode.FORBIDDEN });
    expect(deps.conversationRepo.listMessages).not.toHaveBeenCalled();
    expect(deps.conversationRepo.appendMessage).not.toHaveBeenCalled();
    expect(aiProvider.createChatCompletion).not.toHaveBeenCalled();
  });

  it('loops through multiple tool rounds before returning a final answer', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-1',
            name: 'getReceivableSummary',
            arguments: { customerId: 'cust-1' }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-2',
            name: 'getCollectionActivityTimeline',
            arguments: { customerId: 'cust-1', limit: 10 }
          }
        ],
        inputTokens: 20,
        outputTokens: 8
      })
      .mockResolvedValueOnce({
        content: 'Customer cust-1 has 2 overdue invoices.',
        toolCalls: [],
        inputTokens: 30,
        outputTokens: 15
      });
    const deps = buildDeps();
    deps.summaryTool.execute.mockResolvedValue({ overdueCount: 2 });
    deps.timelineTool.execute.mockResolvedValue({ items: [1, 2, 3] });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'How is customer cust-1 doing?'
    });

    expect(result.pendingAction).toBeNull();
    expect(result.message.content).toContain('overdue');
    expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(3);
    for (const call of aiProvider.createChatCompletion.mock.calls) {
      expect(call[2]).toEqual({ maxOutputTokens: 2048 });
    }
    expect(deps.summaryTool.execute).toHaveBeenCalledWith({
      customerId: 'cust-1'
    });
    expect(deps.timelineTool.execute).toHaveBeenCalledWith({
      customerId: 'cust-1',
      limit: 10
    });
    expect(deps.pendingActionRepo.create).not.toHaveBeenCalled();
    expect(deps.usageLogRepo.log).toHaveBeenCalledTimes(3);
    expect(deps.planLimitService.enforceCopilotChatLimit).toHaveBeenCalledTimes(
      1
    );
  });

  it('intercepts sendReminderEmail into a pending action without another model call', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion.mockResolvedValueOnce({
      content: 'Proposing to send.',
      toolCalls: [
        {
          id: 'tool-3',
          name: 'sendReminderEmail',
          arguments: { draftId: 'draft-1', receivableId: 'receivable-1' }
        }
      ],
      inputTokens: 40,
      outputTokens: 12
    });
    const deps = buildDeps();
    deps.pendingActionRepo.create.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
      createdAt: new Date('2026-08-09T10:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Send the reminder for draft-1'
    });

    expect(result.pendingAction).toMatchObject({
      id: 'action-1',
      status: 'PENDING'
    });
    expect(deps.pendingActionRepo.create).toHaveBeenCalledWith(
      'conversation-1',
      { draftId: 'draft-1', receivableId: 'receivable-1' },
      expect.anything()
    );
    expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(1);
    expect(deps.usageLogRepo.log).toHaveBeenCalledTimes(1);
  });

  it('persists receivable presentation metadata with a pending action', async () => {
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValueOnce({
        content: 'Đề xuất gửi email nhắc.',
        toolCalls: [
          {
            id: 'tool-3',
            name: 'sendReminderEmail',
            arguments: { draftId: 'draft-1', receivableId: 'receivable-1' }
          }
        ],
        inputTokens: 40,
        outputTokens: 12
      })
    };
    const deps = buildDeps({
      receivableRepo: {
        findById: jest.fn().mockResolvedValue({
          id: 'receivable-1',
          organizationId: 'org-1',
          customerId: 'customer-1',
          invoiceId: 'invoice-1'
        })
      },
      customerRepo: {
        findById: jest.fn().mockResolvedValue({
          organizationId: 'org-1',
          name: 'Công ty An Phát'
        })
      },
      invoiceRepo: {
        findById: jest.fn().mockResolvedValue({
          organizationId: 'org-1',
          invoiceNumber: 'INV-2026-001'
        })
      }
    });
    deps.pendingActionRepo.create.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
      createdAt: new Date('2026-08-09T10:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.receivableRepo as any,
      deps.customerRepo as any,
      deps.invoiceRepo as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Gửi email nhắc thanh toán'
    });

    expect(deps.pendingActionRepo.create).toHaveBeenCalledWith(
      'conversation-1',
      {
        draftId: 'draft-1',
        receivableId: 'receivable-1',
        customerName: 'Công ty An Phát',
        invoiceNumber: 'INV-2026-001'
      },
      expect.anything()
    );
  });

  it('still executes other batched tool calls when the model also calls sendReminderEmail in the same response', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion.mockResolvedValueOnce({
      content: 'Here is the summary, and proposing to send.',
      toolCalls: [
        {
          id: 'tool-1',
          name: 'getReceivableSummary',
          arguments: { customerId: 'cust-1' }
        },
        {
          id: 'tool-3',
          name: 'sendReminderEmail',
          arguments: { draftId: 'draft-1', receivableId: 'receivable-1' }
        }
      ],
      inputTokens: 40,
      outputTokens: 12
    });
    const deps = buildDeps();
    deps.summaryTool.execute.mockResolvedValue({ overdueCount: 2 });
    deps.pendingActionRepo.create.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
      createdAt: new Date('2026-08-09T10:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'How is cust-1 doing, and send the reminder for draft-1'
    });

    expect(result.pendingAction).toMatchObject({ id: 'action-1' });
    expect(deps.summaryTool.execute).toHaveBeenCalledWith({
      customerId: 'cust-1'
    });
    expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(1);
  });

  it('wraps the pending-action creation and the assistant message append in one transaction', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion.mockResolvedValueOnce({
      content: 'Proposing to send.',
      toolCalls: [
        {
          id: 'tool-3',
          name: 'sendReminderEmail',
          arguments: { draftId: 'draft-1', receivableId: 'receivable-1' }
        }
      ],
      inputTokens: 40,
      outputTokens: 12
    });
    const managers: object[] = [];
    const deps = buildDeps({
      dataSource: {
        transaction: jest.fn().mockImplementation((callback) => {
          const manager = {};
          managers.push(manager);
          return callback(manager);
        })
      }
    });
    deps.pendingActionRepo.create.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
      createdAt: new Date('2026-08-09T10:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Send the reminder for draft-1'
    });

    expect(deps.dataSource.transaction).toHaveBeenCalledTimes(2);
    expect(deps.pendingActionRepo.create.mock.calls[0][2]).toBe(managers[1]);
    expect(deps.conversationRepo.appendMessage.mock.calls[1][1]).toBe(
      managers[1]
    );
  });

  it('enforces the billing quota before calling the AI provider', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    const deps = buildDeps();
    deps.planLimitService.enforceCopilotChatLimit.mockRejectedValue(
      Object.assign(new Error('over limit'), {
        errorCode: 'PLAN_LIMIT_EXCEEDED'
      })
    );
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await expect(
      useCase.execute({ conversationId: 'conversation-1', userMessage: 'hi' })
    ).rejects.toMatchObject({ errorCode: 'PLAN_LIMIT_EXCEEDED' });
    expect(aiProvider.createChatCompletion).not.toHaveBeenCalled();
  });

  it('retries once after a model timeout, with a backoff delay, and logs both attempts', async () => {
    jest.useFakeTimers();
    try {
      const aiProvider = { createChatCompletion: jest.fn() };
      aiProvider.createChatCompletion
        .mockImplementationOnce(() => new Promise(() => {}))
        .mockResolvedValueOnce({
          content: 'Recovered after timeout.',
          toolCalls: [],
          inputTokens: 3,
          outputTokens: 4
        });
      const deps = buildDeps();
      const useCase = new CopilotChatUseCase(
        aiProvider as any,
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
        deps.tenantContext as any
      );

      const resultPromise = useCase.execute({
        conversationId: 'conversation-1',
        userMessage: 'hi'
      });

      // MODEL_CALL_TIMEOUT_MS
      await jest.advanceTimersByTimeAsync(15_000);
      // The retry must wait for the backoff delay before firing again.
      expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(1);

      // retry backoff delay
      await jest.advanceTimersByTimeAsync(500);

      const result = await resultPromise;
      expect(result.message.content).toBe('Recovered after timeout.');
      expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(2);
      expect(deps.usageLogRepo.log).toHaveBeenCalledTimes(2);
      expect(deps.usageLogRepo.log.mock.calls[0][0]).toMatchObject({
        isError: true
      });
      expect(deps.usageLogRepo.log.mock.calls[1][0]).toMatchObject({
        isError: false
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not retry a non-timeout provider error and logs a single attempt', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion.mockRejectedValueOnce(
      new Error('invalid request')
    );
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await expect(
      useCase.execute({ conversationId: 'conversation-1', userMessage: 'hi' })
    ).rejects.toThrow('invalid request');
    expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(1);
    expect(deps.usageLogRepo.log).toHaveBeenCalledTimes(1);
  });

  it('feeds a tool error back to the model as a tool message instead of aborting the turn', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion.mockResolvedValue({
      content: null,
      toolCalls: [
        {
          id: 'tool-x',
          name: 'writeOffReceivable',
          arguments: { receivableId: 'rec-1' }
        }
      ],
      inputTokens: 5,
      outputTokens: 2
    });
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    // The model repeats the same invalid tool call every iteration, so the
    // turn exhausts MAX_TOOL_ITERATIONS instead of aborting on the first
    // failure — proving the error was fed back rather than thrown.
    await expect(
      useCase.execute({ conversationId: 'conversation-1', userMessage: 'hi' })
    ).rejects.toMatchObject({ errorCode: ErrorCode.INTERNAL_SERVER_ERROR });

    const secondCallMessages = aiProvider.createChatCompletion.mock.calls[1][0];
    const toolMessage = secondCallMessages.find(
      (message: { role: string }) => message.role === 'tool'
    );
    expect(JSON.parse(toolMessage.content)).toMatchObject({
      error: expect.stringContaining('Tool Copilot không xác định'),
      errorCode: ErrorCode.VALIDATION_ERROR
    });
  });

  it('recovers after a failed tool call once the model retries with a valid one', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          { id: 'tool-1', name: 'getReceivableSummary', arguments: {} }
        ],
        inputTokens: 5,
        outputTokens: 2
      })
      .mockResolvedValueOnce({
        content: 'Customer cust-1 has 2 overdue invoices.',
        toolCalls: [],
        inputTokens: 10,
        outputTokens: 5
      });
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'How is customer cust-1 doing?'
    });

    expect(result.message.content).toContain('overdue');
    expect(deps.summaryTool.execute).not.toHaveBeenCalled();
    expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(2);
  });

  it('creates the conversation with a title derived from the first user message', async () => {
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Chào bạn',
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1
      })
    };
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Công nợ khách ABC còn bao nhiêu?'
    });

    expect(deps.conversationRepo.findOrCreate).toHaveBeenCalledWith(
      'conversation-1',
      'user-1',
      'Công nợ khách ABC còn bao nhiêu?',
      expect.anything()
    );
  });

  it('does not let a failing batched tool call abort the sendReminderEmail-interception branch', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion.mockResolvedValueOnce({
      content: 'Here is the summary, and proposing to send.',
      toolCalls: [
        { id: 'tool-1', name: 'getReceivableSummary', arguments: {} },
        {
          id: 'tool-3',
          name: 'sendReminderEmail',
          arguments: { draftId: 'draft-1', receivableId: 'receivable-1' }
        }
      ],
      inputTokens: 40,
      outputTokens: 12
    });
    const deps = buildDeps();
    deps.pendingActionRepo.create.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
      createdAt: new Date('2026-08-09T10:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'How is cust-1 doing, and send the reminder for draft-1'
    });

    expect(result.pendingAction).toMatchObject({ id: 'action-1' });
  });

  it('attaches a draftReminderEmail result as output on the final message when no send is proposed', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-1',
            name: 'draftReminderEmail',
            arguments: {
              receivableId: 'rec-1',
              subject: 'Nhắc thanh toán',
              bodyHtml: '<p>Nội dung</p>'
            }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Đã tạo bản nháp cho bạn.',
        toolCalls: [],
        inputTokens: 5,
        outputTokens: 5
      });
    const deps = buildDeps();
    deps.draftTool.execute.mockResolvedValue({
      draftId: 'draft-1',
      receivableId: 'rec-1',
      recipientEmail: 'ap@abc.vn',
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Nội dung</p>'
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Draft a reminder for rec-1'
    });

    expect(result.pendingAction).toBeNull();
    expect(result.message.toolCalls).toEqual([
      expect.objectContaining({
        id: 'tool-1',
        name: 'draftReminderEmail',
        output: expect.objectContaining({ draftId: 'draft-1' })
      })
    ]);
  });

  it('includes an earlier-round draftReminderEmail output alongside a later sendReminderEmail proposal', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-1',
            name: 'draftReminderEmail',
            arguments: {
              receivableId: 'rec-1',
              subject: 'Nhắc thanh toán',
              bodyHtml: '<p>Nội dung</p>'
            }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Đề xuất gửi.',
        toolCalls: [
          {
            id: 'tool-2',
            name: 'sendReminderEmail',
            arguments: { draftId: 'draft-1', receivableId: 'rec-1' }
          }
        ],
        inputTokens: 20,
        outputTokens: 8
      });
    const deps = buildDeps();
    deps.draftTool.execute.mockResolvedValue({
      draftId: 'draft-1',
      receivableId: 'rec-1',
      recipientEmail: 'ap@abc.vn',
      subject: 'Nhắc thanh toán',
      bodyHtml: '<p>Nội dung</p>'
    });
    deps.pendingActionRepo.create.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'draft-1', receivableId: 'rec-1' },
      createdAt: new Date('2026-08-21T10:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Draft then send for rec-1'
    });

    expect(result.pendingAction).toMatchObject({ id: 'action-1' });
    expect(result.message.toolCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'tool-1',
          name: 'draftReminderEmail',
          output: expect.objectContaining({ draftId: 'draft-1' })
        }),
        expect.objectContaining({ id: 'tool-2', name: 'sendReminderEmail' })
      ])
    );
  });

  it('dispatches findOverdueReceivables with search, limit, and continuation cursor', async () => {
    const cursor = {
      dueDate: '2026-09-01T00:00:00.000Z',
      receivableId: 'rcv-10'
    };
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-od',
            name: 'findOverdueReceivables',
            arguments: { search: 'Alpha', limit: 5, cursor }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Tìm thấy 1 hóa đơn quá hạn cho Alpha.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    deps.findOverdueReceivablesTool.execute.mockResolvedValue({
      items: [
        {
          receivableId: 'rec-1',
          customerName: 'Alpha Corp',
          invoiceNumber: 'INV-100',
          remainingAmount: 5_000_000,
          dueDate: '2026-08-01T00:00:00.000Z'
        }
      ]
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Tìm hóa đơn quá hạn của Alpha'
    });

    expect(deps.findOverdueReceivablesTool.execute).toHaveBeenCalledWith({
      search: 'Alpha',
      limit: 5,
      cursor
    });
    expect(result.message.content).toContain('Alpha');
  });

  it('persists the overdue tool result so a later turn can continue from its cursor', async () => {
    const nextCursor = {
      dueDate: '2026-08-01T00:00:00.000Z',
      receivableId: 'rec-1'
    };
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-1',
            name: 'findOverdueReceivables',
            arguments: { limit: 10 }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Có thêm khoản khác, nói "xem tiếp" để xem tiếp.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    // Simulate a real database: every appended message is readable afterwards.
    const persisted: unknown[] = [];
    const deps = buildDeps({
      conversationRepo: {
        findOrCreate: jest
          .fn()
          .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
        listMessages: jest.fn().mockImplementation(async () => [...persisted]),
        appendMessage: jest.fn().mockImplementation(async (message) => {
          persisted.push(message);
          return {
            id: 'message-1',
            organizationId: 'org-1',
            ...message
          };
        })
      }
    });
    deps.findOverdueReceivablesTool.execute.mockResolvedValue({
      items: [
        {
          receivableId: 'rec-1',
          customerName: 'Alpha Corp',
          invoiceNumber: 'INV-100',
          remainingAmount: 5_000_000,
          dueDate: '2026-08-01T00:00:00.000Z'
        }
      ],
      hasMore: true,
      nextCursor
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Khách hàng nào có công nợ quá hạn?'
    });

    expect(persisted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'ASSISTANT',
          toolCalls: expect.arrayContaining([
            expect.objectContaining({
              name: 'findOverdueReceivables',
              output: expect.objectContaining({ nextCursor })
            })
          ])
        })
      ])
    );
  });

  it('replays persisted tool results as tool messages when rebuilding history', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-2',
            name: 'findOverdueReceivables',
            arguments: {
              cursor: {
                dueDate: '2026-08-01T00:00:00.000Z',
                receivableId: 'rec-1'
              }
            }
          }
        ],
        inputTokens: 5,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Không còn khoản quá hạn nào nữa.',
        toolCalls: [],
        inputTokens: 5,
        outputTokens: 5
      });
    const deps = buildDeps({
      conversationRepo: {
        findOrCreate: jest
          .fn()
          .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
        listMessages: jest.fn().mockResolvedValue([
          {
            id: 'message-0',
            organizationId: 'org-1',
            conversationId: 'conversation-1',
            role: 'USER',
            content: 'Khách hàng nào có công nợ quá hạn?',
            toolCalls: null,
            createdAt: new Date()
          },
          {
            id: 'message-1',
            organizationId: 'org-1',
            conversationId: 'conversation-1',
            role: 'ASSISTANT',
            content: 'Có thêm khoản khác, nói "xem tiếp" để xem tiếp.',
            toolCalls: [
              {
                id: 'tool-1',
                name: 'findOverdueReceivables',
                input: {},
                output: {
                  items: [],
                  hasMore: true,
                  nextCursor: {
                    dueDate: '2026-08-01T00:00:00.000Z',
                    receivableId: 'rec-1'
                  }
                }
              }
            ],
            createdAt: new Date()
          }
        ]),
        appendMessage: jest.fn().mockImplementation((message) =>
          Promise.resolve({
            id: 'message-2',
            organizationId: 'org-1',
            ...message
          })
        )
      }
    });
    deps.findOverdueReceivablesTool.execute.mockResolvedValue({
      items: [],
      hasMore: false,
      nextCursor: null
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'xem tiếp'
    });

    // The replayed history must hand the model the previous tool result, so it
    // can continue from the cursor instead of re-querying page one.
    const replayedHistory = aiProvider.createChatCompletion.mock.calls[0][0];
    expect(replayedHistory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'tool',
          toolCallId: 'tool-1',
          content: expect.stringContaining('"nextCursor"')
        })
      ])
    );
  });

  it('replays an assistant tool call and its result in the order the provider requires', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion.mockResolvedValue({
      content: 'Đã hết khoản quá hạn nào nữa.',
      toolCalls: [],
      inputTokens: 5,
      outputTokens: 5
    });
    const deps = buildDeps({
      conversationRepo: {
        findOrCreate: jest
          .fn()
          .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
        listMessages: jest.fn().mockResolvedValue([
          {
            id: 'message-0',
            organizationId: 'org-1',
            conversationId: 'conversation-1',
            role: 'USER',
            content: 'Ai đang có công nợ cao nhất?',
            toolCalls: null,
            createdAt: new Date()
          },
          {
            id: 'message-1',
            organizationId: 'org-1',
            conversationId: 'conversation-1',
            role: 'ASSISTANT',
            content: '',
            toolCalls: [
              {
                id: 'tool-1',
                name: 'getReceivableSummary',
                input: { customerId: 'cust-1' },
                output: { totalOutstanding: 9_000_000 }
              },
              {
                id: 'tool-2',
                name: 'getPaymentTimeline',
                input: { customerId: 'cust-1' },
                output: { payments: [] }
              }
            ],
            createdAt: new Date()
          }
        ]),
        appendMessage: jest.fn().mockImplementation((message) =>
          Promise.resolve({
            id: 'message-2',
            organizationId: 'org-1',
            ...message
          })
        )
      }
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Còn khoản nào nữa không?'
    });

    // OpenAI rejects a request whose assistant tool_calls are not each followed
    // by a matching tool message, so the replay has to interleave them.
    const replayedHistory = (
      aiProvider.createChatCompletion.mock.calls[0][0] as Array<{
        role: string;
        toolCallId?: string;
        toolCalls?: Array<{ id: string }>;
      }>
    ).filter((message) => message.role !== 'system');

    expect(replayedHistory.map((message) => message.role)).toEqual([
      'user',
      'assistant',
      'tool',
      'tool'
    ]);
    expect(replayedHistory[2].toolCallId).toBe('tool-1');
    expect(replayedHistory[3].toolCallId).toBe('tool-2');
  });

  it.each([
    { search: 123, limit: 'invalid' },
    { search: 'Alpha', limit: 11 },
    {
      search: 'Alpha',
      cursor: { dueDate: 'not-a-date', receivableId: 'rcv-10' }
    },
    { search: 'Alpha', cursor: { dueDate: '2026-09-01T00:00:00.000Z' } },
    {
      search: 'Alpha',
      cursor: { dueDate: '2026-09-01T00:00:00.000Z', receivableId: 10 }
    }
  ])(
    'feeds back a validation error for malformed overdue tool arguments %#',
    async (toolArguments) => {
      const aiProvider = { createChatCompletion: jest.fn() };
      aiProvider.createChatCompletion.mockResolvedValue({
        content: null,
        toolCalls: [
          {
            id: 'tool-od-err',
            name: 'findOverdueReceivables',
            arguments: toolArguments
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      });
      const deps = buildDeps();
      const useCase = new CopilotChatUseCase(
        aiProvider as any,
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
        deps.tenantContext as any
      );

      await expect(
        useCase.execute({
          conversationId: 'conversation-1',
          userMessage: 'hi'
        })
      ).rejects.toMatchObject({ errorCode: ErrorCode.INTERNAL_SERVER_ERROR });

      const secondCallMessages =
        aiProvider.createChatCompletion.mock.calls[1][0];
      const toolMessage = secondCallMessages.find(
        (message: { role: string }) => message.role === 'tool'
      );
      expect(typeof toolMessage?.content).toBe('string');
      if (typeof toolMessage?.content !== 'string') return;
      expect(JSON.parse(toolMessage.content)).toMatchObject({
        errorCode: ErrorCode.VALIDATION_ERROR
      });
      expect(deps.findOverdueReceivablesTool.execute).not.toHaveBeenCalled();
    }
  );

  it('includes Casso AR identity and Vietnamese-default language policy in the system message', async () => {
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Xin chào!',
        toolCalls: [],
        inputTokens: 10,
        outputTokens: 5
      })
    };
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'hi'
    });

    const greetingMessages = aiProvider.createChatCompletion.mock
      .calls[0][0] as Array<{
      role: string;
      content: string | null;
    }>;
    const greetingSystemMessage = greetingMessages.find(
      (message) => message.role === 'system'
    );

    expect(greetingSystemMessage?.content).toContain('Casso AR Copilot');
    expect(greetingSystemMessage?.content).toContain('greeting');
    expect(greetingSystemMessage?.content).toContain('tra cứu khoản phải thu');
    expect(greetingSystemMessage?.content).toContain(
      'theo dõi công nợ quá hạn'
    );
    expect(greetingSystemMessage?.content).toContain('xem lịch sử thanh toán');
    expect(greetingSystemMessage?.content).toContain(
      'soạn email nhắc thanh toán'
    );
    expect(greetingSystemMessage?.content).toContain('Vietnamese');
    expect(greetingSystemMessage?.content).toContain(
      'only when the user explicitly asks'
    );

    await useCase.execute({
      conversationId: 'conversation-2',
      userMessage: 'Please answer in English'
    });

    const explicitEnglishMessages = aiProvider.createChatCompletion.mock
      .calls[1][0] as Array<{
      role: string;
      content: string | null;
    }>;
    const explicitEnglishSystemMessage = explicitEnglishMessages.find(
      (message) => message.role === 'system'
    );

    expect(explicitEnglishSystemMessage?.content).toContain(
      'only when the user explicitly asks for English'
    );
  });

  it('includes enterprise tone, domain vocabulary, and user-facing safety policy', async () => {
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Chào bạn',
        toolCalls: [],
        inputTokens: 10,
        outputTokens: 5
      })
    };
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Tổng quan công nợ'
    });

    const messages = aiProvider.createChatCompletion.mock.calls[0][0] as Array<{
      role: string;
      content: string | null;
    }>;
    const systemMessage = messages.find((message) => message.role === 'system');

    expect(systemMessage?.content).toContain(
      'professional, neutral enterprise tone'
    );
    expect(systemMessage?.content).toContain('concise');
    expect(systemMessage?.content).toContain('action-oriented');
    expect(systemMessage?.content).toContain('casual');
    expect(systemMessage?.content).toContain('promotional');
    expect(systemMessage?.content).toContain('"tôi"');
    expect(systemMessage?.content).toContain('công nợ');
    expect(systemMessage?.content).toContain('khoản phải thu');
    expect(systemMessage?.content).toContain('thanh toán');
    expect(systemMessage?.content).toContain('quá hạn');
    expect(systemMessage?.content).toContain('khách hàng');
    expect(systemMessage?.content).toContain('email nhắc thanh toán');
    expect(systemMessage?.content).toContain('Never invent');
    expect(systemMessage?.content).toContain('internal UUIDs');
    expect(systemMessage?.content).toContain('tool names');
    expect(systemMessage?.content).toContain('schema field names');
    expect(systemMessage?.content).toContain('raw provider errors');
    expect(systemMessage?.content).toContain('returned 10 overdue receivables');
    expect(systemMessage?.content).toContain('hasMore');
    expect(systemMessage?.content).toContain('xem tiếp');
    expect(systemMessage?.content).toContain('do not state an exact total');
    // Continuation must be a mandatory tool call, otherwise the model answers
    // "xem tiếp" by re-printing rows that are already in the conversation.
    expect(systemMessage?.content).toContain('Paging is mandatory');
    expect(systemMessage?.content).toContain(
      'you MUST call findOverdueReceivables again'
    );
    expect(systemMessage?.content).toContain(
      'from the most recent tool result'
    );
    expect(systemMessage?.content).toContain(
      'Never answer a continuation request by repeating'
    );
    expect(systemMessage?.content).toContain(
      'Never show the cursor or internal IDs'
    );
  });

  it('requires Vietnamese clarification before drafting without receivable context', async () => {
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Vui lòng cung cấp tên khách hàng hoặc số hóa đơn.',
        toolCalls: [],
        inputTokens: 10,
        outputTokens: 10
      })
    };
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Soạn email nhắc nợ'
    });

    const messages = aiProvider.createChatCompletion.mock.calls[0][0] as Array<{
      role: string;
      content: string | null;
    }>;
    const systemMessage = messages.find((message) => message.role === 'system');

    expect(systemMessage?.content).toContain(
      'ask in Vietnamese for the customer name or invoice number'
    );
    expect(systemMessage?.content).toContain('do not guess');
    expect(systemMessage?.content).toContain('create a draft');
    expect(systemMessage?.content).toContain(
      'in Vietnamese unless the user explicitly requests English'
    );
  });

  it('guides the model to use risk ranking for priority and soon-overdue questions', () => {
    expect(SYSTEM_PROMPT).toContain(RankReceivablesByRiskTool.NAME);
    expect(SYSTEM_PROMPT).toContain('sắp trễ nợ');
    expect(SYSTEM_PROMPT).toContain('never compute a score yourself');
  });

  it('dispatches rankReceivablesByRisk with a bounded limit', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-risk',
            name: RankReceivablesByRiskTool.NAME,
            arguments: { limit: 3, search: 'Alpha' }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Có 3 khoản cần ưu tiên.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    const rankTool = { execute: jest.fn().mockResolvedValue({ items: [] }) };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      rankTool as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Khoản nào sắp trễ nợ, nhắc trước cái nào?'
    });

    expect(rankTool.execute).toHaveBeenCalledWith({
      limit: 3,
      search: 'Alpha'
    });
    expect(result.message.content).toContain('3 khoản');
  });

  it('guides the model to use unusual payment patterns for anomaly questions', () => {
    expect(SYSTEM_PROMPT).toContain(FlagUnusualPaymentPatternsTool.NAME);
    expect(SYSTEM_PROMPT).toContain('thanh toán bất thường');
    expect(SYSTEM_PROMPT).toContain('Không xác định được từ dữ liệu hiện có');
  });

  it('dispatches flagUnusualPaymentPatterns with a bounded limit', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-unusual',
            name: FlagUnusualPaymentPatternsTool.NAME,
            arguments: { limit: 4 }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Có 4 khoản thanh toán bất thường.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    const unusualTool = {
      execute: jest.fn().mockResolvedValue({ items: [], dataWarnings: [] })
    };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      undefined,
      undefined,
      unusualTool as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Khoản thanh toán nào bất thường?'
    });

    expect(unusualTool.execute).toHaveBeenCalledWith({ limit: 4 });
    expect(result.message.content).toContain('4 khoản');
  });

  it('uses the standard unavailable-data response for empty unusual-pattern data', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-unusual-unavailable',
            name: FlagUnusualPaymentPatternsTool.NAME,
            arguments: {}
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Không xác định được từ dữ liệu hiện có.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    const unusualTool = {
      execute: jest.fn().mockResolvedValue({
        items: [],
        dataWarnings: ['PAYMENT_DATA_UNAVAILABLE']
      })
    };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      undefined,
      undefined,
      unusualTool as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Khoản thanh toán nào bất thường?'
    });

    expect(unusualTool.execute).toHaveBeenCalledWith({ limit: undefined });
    expect(result.message.content).toContain(
      'Không xác định được từ dữ liệu hiện có'
    );
  });

  it('rejects an out-of-range limit before calling the risk ranking tool', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-risk',
            name: RankReceivablesByRiskTool.NAME,
            arguments: { limit: 11 }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Xin lỗi, không thể xếp hạng.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    const rankTool = { execute: jest.fn() };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      rankTool as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Xếp hạng rủi ro'
    });

    expect(rankTool.execute).not.toHaveBeenCalled();
    const toolMessage = (
      aiProvider.createChatCompletion.mock.calls[1][0] as Array<{
        role: string;
        content: string | null;
      }>
    ).find((message) => message.role === 'tool');
    expect(toolMessage?.content).toContain('VALIDATION_ERROR');
  });

  it('guides the model to use the cash-flow snapshot for dashboard and aging questions', () => {
    expect(SYSTEM_PROMPT).toContain('getCashFlowSnapshot');
    expect(SYSTEM_PROMPT).toContain('aging buckets');
    // v5-specific guidance; the version constant is module-private.
    expect(SYSTEM_PROMPT).toContain('Never show customerId or bucket codes');
  });

  it.each([
    [{}, undefined, false],
    [{ comparison: {} }, {}, false],
    [
      { comparison: { from: '2026-11-01', to: '2026-11-03' } },
      { from: '2026-11-01', to: '2026-11-03' },
      false
    ],
    [{ from: '2026-11-01', to: '2026-11-03' }, undefined, true],
    [{ comparison: {}, unexpected: true }, undefined, true],
    [null, undefined, true],
    [[], undefined, true]
  ])(
    'routes or rejects getCashFlowSnapshot arguments %j',
    async (argumentsInput, comparison, invalid) => {
      const aiProvider = { createChatCompletion: jest.fn() };
      aiProvider.createChatCompletion
        .mockResolvedValueOnce({
          content: null,
          toolCalls: [
            {
              id: 'tool-cf',
              name: 'getCashFlowSnapshot',
              arguments: argumentsInput
            }
          ],
          inputTokens: 10,
          outputTokens: 5
        })
        .mockResolvedValueOnce({
          content: 'Tổng công nợ là 1.000.000 VNĐ.',
          toolCalls: [],
          inputTokens: 20,
          outputTokens: 10
        });
      const deps = buildDeps();
      const cashFlowTool = {
        execute: jest.fn().mockResolvedValue({
          dashboard: {},
          aging: [],
          trend: { months: 6, items: [] }
        })
      };
      const useCase = new CopilotChatUseCase(
        aiProvider as any,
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
        deps.receivableRepo as any,
        deps.customerRepo as any,
        deps.invoiceRepo as any,
        undefined, // no rank tool in this test
        cashFlowTool as any
      );

      const result = await useCase.execute({
        conversationId: 'conversation-1',
        userMessage: 'Tổng công nợ và aging thế nào?'
      });

      if (invalid) {
        expect(cashFlowTool.execute).not.toHaveBeenCalled();
        const toolMessage =
          aiProvider.createChatCompletion.mock.calls[1][0].find(
            (message: { role: string }) => message.role === 'tool'
          );
        expect(toolMessage?.content).toContain('VALIDATION_ERROR');
        return;
      }
      expect(cashFlowTool.execute).toHaveBeenCalledTimes(1);
      if (comparison === undefined)
        expect(cashFlowTool.execute).toHaveBeenCalledWith();
      else expect(cashFlowTool.execute).toHaveBeenCalledWith(comparison);
      expect(result.message.content).toContain('1.000.000');
    }
  );

  it('requires grounded receipt comparisons and separates unsupported scope from unavailable data', () => {
    for (const instruction of [
      'comparison: {}',
      'tiền thu đã ghi nhận',
      'percentageChange',
      'unknownCustomer',
      'otherIncreases',
      'otherDecreases',
      'SALES_REP',
      'Không xác định được từ dữ liệu hiện có',
      'integer VND',
      'arithmetic contributions, not business causes',
      'same local clock time'
    ])
      expect(SYSTEM_PROMPT).toContain(instruction);
  });

  it('guides the model to read the Exception Queue and continue with page + 1', () => {
    expect(SYSTEM_PROMPT).toContain('getExceptionQueueItems');
    expect(SYSTEM_PROMPT).toContain('Exception Queue');
    expect(SYSTEM_PROMPT).toContain('Ambiguous match');
    expect(SYSTEM_PROMPT).toContain('AI matching recommendation');
    expect(SYSTEM_PROMPT).toContain('không có khoản nào trong Exception Queue');
    expect(SYSTEM_PROMPT).toContain('cần chọn giữa các ứng viên');
    expect(SYSTEM_PROMPT).toContain('có một ứng viên cần xác nhận');
    expect(SYSTEM_PROMPT).toContain('không có ứng viên phù hợp');
    expect(SYSTEM_PROMPT).toContain('page + 1');
    expect(SYSTEM_PROMPT).not.toContain('unmatched transactions');
  });

  it('guides exact-sum group explanations without promising allocation', () => {
    expect(SYSTEM_PROMPT).toContain('getReceivableCombinationSuggestions');
    expect(SYSTEM_PROMPT).toContain('Exact-sum receivable group');
    expect(SYSTEM_PROMPT).toContain('không phải là phân bổ');
    expect(SYSTEM_PROMPT).toContain('customer_required');
    expect(SYSTEM_PROMPT).toContain('incomplete');
    expect(SYSTEM_PROMPT).not.toContain('tự động phân bổ');
  });

  it('routes getExceptionQueueItems tool calls to the tool with bounded input', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-queue',
            name: 'getExceptionQueueItems',
            arguments: {
              page: 2,
              limit: 5,
              search: 'HD-1',
              status: 'UNMATCHED'
            }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Có 1 khoản không có ứng viên.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    const queueTool = {
      execute: jest.fn().mockResolvedValue({
        items: [],
        page: 2,
        hasMore: true
      })
    };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      queueTool as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Exception Queue có gì?'
    });

    expect(queueTool.execute).toHaveBeenCalledWith({
      page: 2,
      limit: 5,
      search: 'HD-1',
      status: 'UNMATCHED'
    });
  });

  it('hides getExceptionQueueItems from roles without PAYMENT_ALLOCATE', async () => {
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Xin chào',
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1
      })
    };
    const deps = buildDeps({
      tenantContext: {
        getCurrentUser: jest.fn().mockReturnValue({
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.VIEWER
        })
      }
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Exception Queue có gì?'
    });

    const toolNames = (
      aiProvider.createChatCompletion.mock.calls[0][1] as Array<{
        name: string;
      }>
    ).map((tool) => tool.name);
    expect(toolNames).not.toContain('getExceptionQueueItems');
    expect(toolNames).toContain('getReceivableSummary');
  });

  it('never executes getExceptionQueueItems emitted by a role without PAYMENT_ALLOCATE', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-queue',
            name: 'getExceptionQueueItems',
            arguments: { page: 1 }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Không thể truy cập Exception Queue.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps({
      tenantContext: {
        getCurrentUser: jest.fn().mockReturnValue({
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.VIEWER
        })
      }
    });
    const queueTool = {
      execute: jest.fn().mockResolvedValue({
        items: [{ transferContent: 'SECRET-TRANSFER' }],
        page: 1,
        hasMore: false
      })
    };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      queueTool as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Exception Queue có gì?'
    });

    expect(queueTool.execute).not.toHaveBeenCalled();
    expect(
      JSON.stringify(deps.conversationRepo.appendMessage.mock.calls)
    ).not.toContain('SECRET-TRANSFER');
    const followUpMessages = aiProvider.createChatCompletion.mock
      .calls[1][0] as Array<{
      role: string;
      content: string | null;
    }>;
    const toolMessage = followUpMessages.find(
      (message) => message.role === 'tool'
    );
    expect(JSON.parse(toolMessage?.content ?? '{}')).toMatchObject({
      errorCode: ErrorCode.VALIDATION_ERROR
    });
  });

  it('exposes getExceptionQueueItems to roles holding PAYMENT_ALLOCATE', async () => {
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Xin chào',
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1
      })
    };
    const deps = buildDeps();
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Exception Queue có gì?'
    });

    const toolNames = (
      aiProvider.createChatCompletion.mock.calls[0][1] as Array<{
        name: string;
      }>
    ).map((tool) => tool.name);
    expect(toolNames).toContain('getExceptionQueueItems');
  });

  it('routes getReceivableCombinationSuggestions calls without writing', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-combo',
            name: 'getReceivableCombinationSuggestions',
            arguments: {
              bankTransactionId: 'bt-1',
              customerName: 'Công ty Alpha'
            }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Đây là gợi ý, không phải phân bổ.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    const comboTool = {
      execute: jest.fn().mockResolvedValue({ status: 'complete', groups: [] })
    };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      undefined,
      comboTool as any
    );

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Gợi ý nhóm khoản phải thu khớp giao dịch?'
    });

    expect(comboTool.execute).toHaveBeenCalledWith({
      bankTransactionId: 'bt-1',
      customerName: 'Công ty Alpha'
    });
    expect(aiProvider.createChatCompletion.mock.calls[0][1]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'getReceivableCombinationSuggestions'
        })
      ])
    );
  });
});
