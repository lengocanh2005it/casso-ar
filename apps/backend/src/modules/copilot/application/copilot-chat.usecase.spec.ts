import {
  COPILOT_NO_INVOICE_LABEL,
  COPILOT_RECEIVABLE_FIELDS
} from '@casso-ar/shared-types';
import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import {
  CopilotChatUseCase,
  SYSTEM_PROMPT,
  TOOL_ROUNDS_EXHAUSTED_MESSAGE
} from './copilot-chat.usecase';
import { CopilotToolRegistry } from './copilot-tool-registry';
import { FlagUnusualPaymentPatternsTool } from './tools/flag-unusual-payment-patterns.tool';
import { RankReceivablesByRiskTool } from './tools/rank-receivables-by-risk.tool';

function buildRegistry(): CopilotToolRegistry {
  const registry = new CopilotToolRegistry();
  registry.register({
    name: 'getReceivableSummary',
    description: 'summary',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    retryable: true
  });
  registry.register({
    name: 'getCollectionActivityTimeline',
    description: 'timeline',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    retryable: true
  });
  registry.register({
    name: 'getPaymentHistory',
    description: 'payments',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    retryable: true
  });
  registry.register({
    name: 'findOverdueReceivables',
    description: 'overdue',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    retryable: true
  });
  registry.register({
    name: RankReceivablesByRiskTool.NAME,
    description: 'risk ranking',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    retryable: true
  });
  registry.register({
    name: FlagUnusualPaymentPatternsTool.NAME,
    description: 'unusual payment patterns',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    retryable: true
  });
  registry.register({
    name: 'getCashFlowSnapshot',
    description: 'cash flow',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    retryable: true
  });
  registry.register({
    name: 'getExceptionQueueItems',
    description: 'exception queue',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true,
    retryable: true
  });
  registry.register({
    name: 'getReceivableCombinationSuggestions',
    description: 'exact-sum groups',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: false,
    requiresPaymentAllocatePermission: true,
    retryable: true
  });
  registry.register({
    name: 'draftReminderEmail',
    description: 'draft',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true,
    retryable: false
  });
  registry.register({
    name: 'sendReminderEmail',
    description: 'send proposal',
    inputSchema: { type: 'object', properties: {}, required: [] },
    requiresReminderPermission: true,
    retryable: false
  });
  return registry;
}

function buildDeps(overrides: Record<string, unknown> = {}) {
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
        ...message
      })
    ),
    ...repoOverrides
  };
  const pendingActionRepo = {
    create: jest.fn(),
    findByIds: jest.fn().mockResolvedValue([]),
    findCurrentPending: jest.fn().mockResolvedValue(null),
    findLatestResolved: jest.fn().mockResolvedValue(null),
    ...pendingOverrides
  };
  return {
    summaryTool: { execute: jest.fn() },
    timelineTool: { execute: jest.fn() },
    paymentHistoryTool: { execute: jest.fn() },
    findOverdueReceivablesTool: { execute: jest.fn() },
    draftTool: { execute: jest.fn() },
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
    ...overrides,
    conversationRepo,
    pendingActionRepo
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

  it('does not intercept a sendReminderEmail the current role was never offered', async () => {
    // The model can hallucinate a function name that getTools never advertised
    // for this role. Every other tool is refused by executeTool, but the send
    // branch runs before that check, so without an explicit gate a VIEWER
    // could still get a pending send action created.
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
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
      .mockResolvedValueOnce({
        content: 'Bạn không có quyền gửi email nhắc.',
        toolCalls: [],
        inputTokens: 10,
        outputTokens: 5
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
      userMessage: 'Gửi email nhắc thanh toán'
    });

    expect(deps.pendingActionRepo.create).not.toHaveBeenCalled();
    expect(result.pendingAction).toBeNull();
    expect(result.message.content).toContain('quyền');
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
          invoiceId: 'invoice-1',
          remainingAmount: 8_000_000,
          dueDate: new Date('2026-08-01T00:00:00Z')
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
        invoiceNumber: 'INV-2026-001',
        remainingAmount: 8_000_000,
        dueDate: '2026-08-01T00:00:00.000Z'
      },
      expect.anything()
    );
  });

  it('collects batch pending actions from prepareBatchReminderDrafts into the turn result (#548)', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'call-batch',
            name: 'prepareBatchReminderDrafts',
            arguments: { receivableIds: ['rec-1', 'rec-2'] }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Đã chuẩn bị 2 bản nháp.',
        toolCalls: [],
        inputTokens: 10,
        outputTokens: 5
      });
    const action1 = {
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'draft-1', receivableId: 'rec-1' },
      createdAt: new Date('2026-12-13T10:00:00Z'),
      resolvedAt: null,
      resolvedByUserId: null
    };
    const action2 = {
      ...action1,
      id: 'action-2',
      payload: { draftId: 'draft-2', receivableId: 'rec-2' }
    };
    const deps = buildDeps({
      pendingActionRepo: {
        findByIds: jest.fn().mockResolvedValue([action1, action2])
      }
    });
    const batchTool = {
      execute: jest.fn().mockResolvedValue({
        items: [
          {
            status: 'created',
            receivableId: 'rec-1',
            draftId: 'draft-1',
            pendingActionId: 'action-1',
            recipientEmail: 'ap@alpha.vn',
            subject: 'Nhắc thanh toán',
            bodyHtml: '<p>Alpha</p>',
            tone: null,
            language: null
          },
          {
            status: 'created',
            receivableId: 'rec-2',
            draftId: 'draft-2',
            pendingActionId: 'action-2',
            recipientEmail: 'ap@beta.vn',
            subject: 'Nhắc thanh toán',
            bodyHtml: '<p>Beta</p>',
            tone: null,
            language: null
          }
        ],
        created: 2,
        failed: 0
      })
    };
    const registry = buildRegistry();
    registry.register({
      name: 'prepareBatchReminderDrafts',
      description: 'batch drafts',
      inputSchema: { type: 'object', properties: {}, required: [] },
      requiresReminderPermission: true
    });
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
      registry,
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
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      batchTool as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'nhắc tất cả khách quá hạn trên 30 ngày'
    });

    expect(batchTool.execute).toHaveBeenCalledWith(
      { receivableIds: ['rec-1', 'rec-2'] },
      'org-1',
      'user-1',
      'conversation-1',
      { tone: null, language: null }
    );
    expect(deps.pendingActionRepo.findByIds).toHaveBeenCalledWith([
      'action-1',
      'action-2'
    ]);
    expect(result.pendingAction).toBeNull();
    expect(result.pendingActions).toEqual([action1, action2]);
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
    // failure — proving the error was fed back rather than thrown. The turn
    // then ends with a clear Vietnamese answer, not a generic error (#581).
    const exhausted = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'hi'
    });
    expect(exhausted.message.content).toBe(TOOL_ROUNDS_EXHAUSTED_MESSAGE);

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

      // Rounds run out because the model repeats the same invalid call; the
      // turn ends with the clear Vietnamese message instead of an error.
      const exhausted = await useCase.execute({
        conversationId: 'conversation-1',
        userMessage: 'hi'
      });
      expect(exhausted.message.content).toBe(TOOL_ROUNDS_EXHAUSTED_MESSAGE);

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

  it('guides the model to re-call the source read tool when explaining an insight card item', () => {
    expect(SYSTEM_PROMPT).toContain(
      'explain ("giải thích") a specific item shown in an insight card'
    );
    expect(SYSTEM_PROMPT).toContain(
      'call the source read tool again in this same turn'
    );
    expect(SYSTEM_PROMPT).toContain(
      'Never explain from tool output already in the conversation alone'
    );
    expect(SYSTEM_PROMPT).toContain(
      'never invent a reason when the fresh result is empty or errors'
    );
    expect(SYSTEM_PROMPT).toContain(
      'matching the finding by the figures named in the question'
    );
    expect(SYSTEM_PROMPT).toContain('the fresh tool dueDate is authoritative');
  });

  it.each(['empty', 'error'] as const)(
    'dispatches findOverdueReceivables and surfaces the standard response for an explain question when the fresh result is %s',
    async (outcome) => {
      const finalText =
        outcome === 'empty'
          ? 'Không tìm thấy khoản phải thu quá hạn phù hợp.'
          : 'Không xác định được từ dữ liệu hiện có.';
      const aiProvider = { createChatCompletion: jest.fn() };
      aiProvider.createChatCompletion
        .mockResolvedValueOnce({
          content: null,
          toolCalls: [
            {
              id: 'tool-explain',
              name: 'findOverdueReceivables',
              arguments: { search: 'An Phát', limit: 5 }
            }
          ],
          inputTokens: 10,
          outputTokens: 5
        })
        .mockResolvedValueOnce({
          content: finalText,
          toolCalls: [],
          inputTokens: 20,
          outputTokens: 10
        });
      const deps = buildDeps();
      if (outcome === 'empty') {
        deps.findOverdueReceivablesTool.execute.mockResolvedValue({
          items: [],
          hasMore: false,
          nextCursor: null
        });
      } else {
        deps.findOverdueReceivablesTool.execute.mockRejectedValue(
          new Error('read source down')
        );
      }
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
        userMessage:
          'Giải thích khoản phải thu của khách hàng "An Phát", hóa đơn "HD-001" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại. Số ngày quá hạn ghi trong thẻ: 2 ngày.'
      });

      expect(deps.findOverdueReceivablesTool.execute).toHaveBeenCalledWith({
        search: 'An Phát',
        limit: 5
      });
      expect(result.message.content).toContain(finalText);
    }
  );

  it('dispatches rankReceivablesByRisk for a risk explain question when the fresh result is empty', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-risk-explain',
            name: RankReceivablesByRiskTool.NAME,
            arguments: { limit: 5, search: 'An Phát' }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Không tìm thấy khoản phải thu rủi ro phù hợp.',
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
      userMessage:
        'Giải thích khoản phải thu của khách hàng "An Phát" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại. Điểm rủi ro ghi trong thẻ: 75/100. Yếu tố rủi ro ghi trong thẻ: Có tranh chấp đang mở.'
    });

    expect(rankTool.execute).toHaveBeenCalledWith({
      limit: 5,
      search: 'An Phát'
    });
    expect(result.message.content).toContain(
      'Không tìm thấy khoản phải thu rủi ro phù hợp.'
    );
  });

  it('dispatches flagUnusualPaymentPatterns for an unusual explain question when the fresh result is empty with warnings', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-unusual-explain',
            name: FlagUnusualPaymentPatternsTool.NAME,
            arguments: { limit: 5 }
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
      userMessage:
        'Giải thích khoản phải thu của khách hàng "An Phát", hóa đơn "HD-001" trong thẻ thông tin trên: nêu lý do cụ thể từ dữ liệu hiện tại. Dấu hiệu bất thường ghi trong thẻ: Đã thanh toán 9.000.000 VNĐ, số tiền dự kiến 10.000.000 VNĐ, còn thiếu 1.000.000 VNĐ.'
    });

    expect(unusualTool.execute).toHaveBeenCalledWith({ limit: 5 });
    expect(result.message.content).toContain(
      'Không xác định được từ dữ liệu hiện có.'
    );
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

  it('sends legacy newest-20 window plus live pending state before any summary exists (#542)', async () => {
    const base = Date.parse('2026-12-11T00:00:00Z');
    const history = Array.from({ length: 25 }, (_, index) => ({
      id: `m${index + 1}`,
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      role: index % 2 === 1 ? 'ASSISTANT' : 'USER',
      content: `tin-${index + 1}`,
      toolCalls:
        index === 23
          ? [
              {
                id: 'call-24',
                name: 'getReceivableSummary',
                input: { customerId: 'cust-1' },
                output: { remainingAmount: 5000000 }
              }
            ]
          : null,
      createdAt: new Date(base + index * 60000)
    }));
    const conversationRepo = {
      findOrCreate: jest
        .fn()
        .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
      listMessages: jest.fn().mockResolvedValue([]),
      getContextSummaryState: jest.fn().mockResolvedValue(null),
      listRecentMessages: jest
        .fn()
        .mockImplementation((_id: string, limit: number) =>
          Promise.resolve(history.slice(-limit))
        ),
      appendMessage: jest.fn().mockImplementation((message) =>
        Promise.resolve({
          id: 'message-1',
          organizationId: 'org-1',
          ...message
        })
      )
    };
    const pendingActionRepo = {
      create: jest.fn(),
      findCurrentPending: jest.fn().mockResolvedValue({
        id: 'action-1',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        actionType: 'SEND_REMINDER_EMAIL',
        payload: {
          draftId: 'draft-1',
          receivableId: 'receivable-9',
          customerName: 'Công ty Alpha',
          invoiceNumber: 'HD-9'
        },
        status: 'PENDING',
        createdAt: new Date(),
        resolvedAt: null,
        resolvedByUserId: null
      }),
      findLatestResolved: jest.fn().mockResolvedValue({
        id: 'action-0',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        actionType: 'SEND_REMINDER_EMAIL',
        payload: { draftId: 'draft-0', receivableId: 'receivable-8' },
        status: 'CANCELLED',
        createdAt: new Date(base),
        resolvedAt: new Date(base + 3600000),
        resolvedByUserId: 'user-1'
      })
    };
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Đã rõ.',
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1
      })
    };
    const deps = buildDeps({ conversationRepo, pendingActionRepo });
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
      userMessage: 'tin-25'
    });

    const sent = aiProvider.createChatCompletion.mock.calls[0][0];
    const contents = sent.map((message: { content: string | null }) =>
      typeof message.content === 'string' ? message.content : ''
    );
    expect(sent[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
    expect(conversationRepo.listMessages).not.toHaveBeenCalled();
    expect(contents).not.toContain('tin-5');
    expect(contents.indexOf('tin-6')).toBeGreaterThan(-1);
    expect(contents.indexOf('tin-6')).toBeLessThan(contents.indexOf('tin-25'));
    const pendingBlock = contents.find((content: string) =>
      content.includes('SEND_REMINDER_EMAIL')
    );
    expect(pendingBlock).toContain('receivable-9');
    expect(pendingBlock).toContain('CANCELLED');
    expect(
      sent.some(
        (message: {
          role: string;
          toolCallId?: string;
          content: string | null;
        }) =>
          message.role === 'tool' &&
          message.toolCallId === 'call-24' &&
          (message.content ?? '').includes('5000000')
      )
    ).toBe(true);
  });

  it('renders stored ConversationSummary into ModelContext (#542)', async () => {
    const currentUser = {
      id: 'm-current',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      role: 'USER',
      content: 'khoản đó sao rồi?',
      toolCalls: null,
      createdAt: new Date('2026-12-11T01:00:00Z')
    };
    const conversationRepo = {
      findOrCreate: jest
        .fn()
        .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
      listMessages: jest.fn().mockResolvedValue([]),
      getContextSummaryState: jest.fn().mockResolvedValue({
        summary: {
          version: 1,
          goal: 'Theo dõi công nợ Công ty Alpha',
          conclusions: ['Ưu tiên thu HD-9 trước cuối tuần'],
          openItems: ['Chờ xác nhận gửi email cho receivable-9'],
          facts: [
            {
              key: 'receivable:receivable-9',
              text: 'receivable receivable-9 — invoiceNumber=HD-9 remainingAmount=5000000 status=OPEN'
            }
          ],
          toolCalls: [
            {
              key: 'findOverdueReceivables:receivable-9',
              text: 'findOverdueReceivables (receivable-9)'
            }
          ]
        },
        coveredThroughMessageId: 'm1',
        coveredThroughCreatedAt: new Date('2026-12-11T00:00:00Z'),
        summaryUpdatedAt: new Date('2026-12-11T00:30:00Z'),
        summaryVersion: 3
      }),
      listRecentMessages: jest.fn().mockResolvedValue([currentUser]),
      appendMessage: jest.fn().mockImplementation((message) =>
        Promise.resolve({
          id: 'message-1',
          organizationId: 'org-1',
          ...message
        })
      )
    };
    const aiProvider = {
      createChatCompletion: jest.fn().mockResolvedValue({
        content: 'Còn 5.000.000.',
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1
      })
    };
    const deps = buildDeps({ conversationRepo });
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
      userMessage: 'khoản đó sao rồi?'
    });

    const sent = aiProvider.createChatCompletion.mock.calls[0][0];
    const contents = sent.map((message: { content: string | null }) =>
      typeof message.content === 'string' ? message.content : ''
    );
    const summaryBlock = contents.find((content: string) =>
      content.includes('Tóm tắt hội thoại')
    );
    expect(summaryBlock).toContain('Theo dõi công nợ Công ty Alpha');
    expect(summaryBlock).toContain('remainingAmount=5000000');
    expect(summaryBlock).toContain('HD-9');
    expect(summaryBlock).toContain('gọi lại tool');
    expect(aiProvider.createChatCompletion).toHaveBeenCalledTimes(1);
  });

  it('maintains ConversationSummary after a turn once the batch floor is reached (#542)', async () => {
    const chunk = [
      {
        id: 'chunk-1',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'USER',
        content: 'Khách Alpha nợ bao nhiêu?',
        toolCalls: null,
        createdAt: new Date('2026-12-11T00:00:00Z')
      },
      {
        id: 'chunk-2',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'ASSISTANT',
        content: 'Alpha còn 7.000.000.',
        toolCalls: [
          {
            id: 'call-1',
            name: 'getReceivableSummary',
            input: { customerId: 'cust-1' },
            output: {
              customerId: 'cust-1',
              customerName: 'Công ty Alpha',
              totalOutstanding: 7000000,
              status: 'OPEN'
            }
          }
        ],
        createdAt: new Date('2026-12-11T00:01:00Z')
      }
    ];
    const conversationRepo = {
      findOrCreate: jest
        .fn()
        .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
      listMessages: jest.fn().mockResolvedValue([]),
      getContextSummaryState: jest.fn().mockResolvedValue({
        summary: null,
        coveredThroughMessageId: null,
        coveredThroughCreatedAt: null,
        summaryUpdatedAt: null,
        summaryVersion: 0
      }),
      listRecentMessages: jest.fn().mockResolvedValue([
        {
          id: 'm-current',
          organizationId: 'org-1',
          conversationId: 'conversation-1',
          role: 'USER',
          content: 'tuần này nhắc ai trước?',
          toolCalls: null,
          createdAt: new Date('2026-12-11T01:00:00Z')
        }
      ]),
      countMessagesAfterCursor: jest
        .fn()
        .mockResolvedValue({ count: 31, chars: 20000 }),
      listMessagesAfterCursor: jest.fn().mockResolvedValue(chunk),
      persistConversationSummary: jest.fn().mockResolvedValue(true),
      appendMessage: jest.fn().mockImplementation((message) =>
        Promise.resolve({
          id: 'message-1',
          organizationId: 'org-1',
          ...message
        })
      )
    };
    const aiProvider = {
      createChatCompletion: jest
        .fn()
        .mockImplementation(
          async (_messages: unknown, tools: Array<{ name: string }>) => {
            if (tools?.[0]?.name === 'recordConversationSummary') {
              return {
                content: null,
                toolCalls: [
                  {
                    id: 'sum-1',
                    name: 'recordConversationSummary',
                    arguments: {
                      goal: 'Theo dõi công nợ Công ty Alpha',
                      conclusions: ['Alpha còn nợ 7.000.000'],
                      openItems: ['Nhắc Alpha tuần này']
                    }
                  }
                ],
                inputTokens: 20,
                outputTokens: 10
              };
            }
            return {
              content: 'Đã rõ.',
              toolCalls: [],
              inputTokens: 1,
              outputTokens: 1
            };
          }
        )
    };
    const deps = buildDeps({ conversationRepo });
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
      userMessage: 'tuần này nhắc ai trước?'
    });
    for (let i = 0; i < 10; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }

    expect(conversationRepo.persistConversationSummary).toHaveBeenCalledTimes(
      1
    );
    const persistArgs =
      conversationRepo.persistConversationSummary.mock.calls[0];
    expect(persistArgs[0]).toBe('conversation-1');
    expect(persistArgs[1]).toBe(0);
    expect(persistArgs[2]).toMatchObject({
      version: 1,
      goal: 'Theo dõi công nợ Công ty Alpha'
    });
    expect(JSON.stringify(persistArgs[2].facts)).toContain('7000000');
    expect(JSON.stringify(persistArgs[2].facts)).toContain('Công ty Alpha');
    expect(persistArgs[3]).toMatchObject({ id: 'chunk-2' });
    expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
      expect.objectContaining({ promptVersion: 'copilot-summary-v1' })
    );
  });

  const validSummaryState = {
    summary: {
      version: 1,
      goal: 'Theo dõi công nợ',
      conclusions: [],
      openItems: [],
      facts: [],
      toolCalls: []
    },
    coveredThroughMessageId: 'chunk-2',
    coveredThroughCreatedAt: new Date('2026-12-11T00:01:00Z'),
    summaryUpdatedAt: new Date('2026-12-11T00:30:00Z'),
    summaryVersion: 1
  };

  function setupSummaryScenario(
    options: {
      count?: { count: number; chars: number };
      state?: unknown;
      summaryError?: boolean;
    } = {}
  ) {
    const conversationRepo = {
      findOrCreate: jest
        .fn()
        .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
      listMessages: jest.fn().mockResolvedValue([]),
      getContextSummaryState: jest.fn().mockResolvedValue(
        options.state ?? {
          summary: null,
          coveredThroughMessageId: null,
          coveredThroughCreatedAt: null,
          summaryUpdatedAt: null,
          summaryVersion: 0
        }
      ),
      listRecentMessages: jest.fn().mockResolvedValue([
        {
          id: 'm-current',
          organizationId: 'org-1',
          conversationId: 'conversation-1',
          role: 'USER',
          content: 'câu tiếp theo',
          toolCalls: null,
          createdAt: new Date('2026-12-11T01:00:00Z')
        }
      ]),
      countMessagesAfterCursor: jest
        .fn()
        .mockResolvedValue(options.count ?? { count: 31, chars: 20000 }),
      listMessagesAfterCursor: jest.fn().mockResolvedValue([
        {
          id: 'chunk-1',
          organizationId: 'org-1',
          conversationId: 'conversation-1',
          role: 'USER',
          content: 'Khách Alpha nợ bao nhiêu?',
          toolCalls: null,
          createdAt: new Date('2026-12-11T00:00:00Z')
        }
      ]),
      persistConversationSummary: jest.fn().mockResolvedValue(true),
      appendMessage: jest.fn().mockImplementation((message) =>
        Promise.resolve({
          id: 'message-1',
          organizationId: 'org-1',
          ...message
        })
      )
    };
    const aiProvider = {
      createChatCompletion: jest
        .fn()
        .mockImplementation(
          async (_messages: unknown, tools: Array<{ name: string }>) => {
            if (tools?.[0]?.name === 'recordConversationSummary') {
              if (options.summaryError) throw new Error('provider down');
              return {
                content: null,
                toolCalls: [
                  {
                    id: 'sum-1',
                    name: 'recordConversationSummary',
                    arguments: {
                      goal: 'Theo dõi công nợ',
                      conclusions: [],
                      openItems: []
                    }
                  }
                ],
                inputTokens: 5,
                outputTokens: 5
              };
            }
            return {
              content: 'Đã rõ.',
              toolCalls: [],
              inputTokens: 1,
              outputTokens: 1
            };
          }
        )
    };
    const deps = buildDeps({ conversationRepo });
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
    return { useCase, deps, conversationRepo, aiProvider };
  }

  async function flushSummaryMaintenance(): Promise<void> {
    for (let i = 0; i < 10; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  it('keeps chat working and the cursor unchanged when summarization fails (#542)', async () => {
    const { useCase, deps, conversationRepo } = setupSummaryScenario({
      summaryError: true
    });

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'câu tiếp theo'
    });
    await flushSummaryMaintenance();

    expect(result.message.content).toBe('Đã rõ.');
    expect(conversationRepo.persistConversationSummary).not.toHaveBeenCalled();
    expect(deps.usageLogRepo.log).toHaveBeenCalledWith(
      expect.objectContaining({
        promptVersion: 'copilot-summary-v1',
        isError: true
      })
    );
  });

  it('does not call the summarizer below the batch floor (#542)', async () => {
    const { useCase, conversationRepo, aiProvider } = setupSummaryScenario({
      state: validSummaryState,
      count: { count: 1, chars: 100 }
    });

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'câu tiếp theo'
    });
    await flushSummaryMaintenance();

    expect(conversationRepo.persistConversationSummary).not.toHaveBeenCalled();
    expect(conversationRepo.countMessagesAfterCursor).toHaveBeenCalledWith(
      'conversation-1',
      expect.objectContaining({ id: 'chunk-2' }),
      expect.objectContaining({ id: 'm-current' })
    );
    const summaryCalls = aiProvider.createChatCompletion.mock.calls.filter(
      (call) => call[1]?.[0]?.name === 'recordConversationSummary'
    );
    expect(summaryCalls).toHaveLength(0);
  });

  it('kill switch disables summary rendering and summarizer calls (#542)', async () => {
    const previous = process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED;
    process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED = 'false';
    try {
      const { useCase, conversationRepo, aiProvider } = setupSummaryScenario({
        state: validSummaryState,
        count: { count: 99, chars: 99999 }
      });

      await useCase.execute({
        conversationId: 'conversation-1',
        userMessage: 'câu tiếp theo'
      });
      await flushSummaryMaintenance();

      const chatCall = aiProvider.createChatCompletion.mock.calls.find(
        (call) => call[1]?.[0]?.name !== 'recordConversationSummary'
      );
      const contents = (chatCall?.[0] ?? []).map(
        (message: { content: string | null }) =>
          typeof message.content === 'string' ? message.content : ''
      );
      expect(
        contents.some((content: string) =>
          content.includes('Tóm tắt hội thoại')
        )
      ).toBe(false);
      expect(
        conversationRepo.persistConversationSummary
      ).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) {
        delete process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED;
      } else {
        process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED = previous;
      }
    }
  });

  function setupHardCapScenario(summaryError = false) {
    const huge = 'x'.repeat(50000);
    const conversationRepo = {
      findOrCreate: jest
        .fn()
        .mockResolvedValue({ id: 'conversation-1', userId: 'user-1' }),
      listMessages: jest.fn().mockResolvedValue([]),
      getContextSummaryState: jest.fn().mockResolvedValue({
        summary: null,
        coveredThroughMessageId: null,
        coveredThroughCreatedAt: null,
        summaryUpdatedAt: null,
        summaryVersion: 0
      }),
      listRecentMessages: jest.fn().mockResolvedValue([
        {
          id: 'm-huge',
          organizationId: 'org-1',
          conversationId: 'conversation-1',
          role: 'ASSISTANT',
          content: huge,
          toolCalls: null,
          createdAt: new Date('2026-12-11T00:00:00Z')
        },
        {
          id: 'm-current',
          organizationId: 'org-1',
          conversationId: 'conversation-1',
          role: 'USER',
          content: 'câu hiện tại',
          toolCalls: null,
          createdAt: new Date('2026-12-11T01:00:00Z')
        }
      ]),
      countMessagesAfterCursor: jest
        .fn()
        .mockResolvedValue({ count: 0, chars: 0 }),
      listMessagesAfterCursor: jest.fn().mockResolvedValue([
        {
          id: 'chunk-1',
          organizationId: 'org-1',
          conversationId: 'conversation-1',
          role: 'USER',
          content: 'mục tiêu cũ',
          toolCalls: null,
          createdAt: new Date('2026-12-10T23:00:00Z')
        }
      ]),
      persistConversationSummary: jest.fn().mockResolvedValue(true),
      appendMessage: jest.fn().mockImplementation((message) =>
        Promise.resolve({
          id: 'message-1',
          organizationId: 'org-1',
          ...message
        })
      )
    };
    const aiProvider = {
      createChatCompletion: jest
        .fn()
        .mockImplementation(
          async (_messages: unknown, tools: Array<{ name: string }>) => {
            if (tools?.[0]?.name === 'recordConversationSummary') {
              if (summaryError) throw new Error('provider down');
              return {
                content: null,
                toolCalls: [
                  {
                    id: 'sum-1',
                    name: 'recordConversationSummary',
                    arguments: {
                      goal: 'Mục tiêu cũ',
                      conclusions: [],
                      openItems: []
                    }
                  }
                ],
                inputTokens: 5,
                outputTokens: 5
              };
            }
            return {
              content: 'Đã rõ.',
              toolCalls: [],
              inputTokens: 1,
              outputTokens: 1
            };
          }
        )
    };
    const deps = buildDeps({ conversationRepo });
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
    return { useCase, aiProvider, huge };
  }

  it('summarizes synchronously before sending when context exceeds the hard cap (#542)', async () => {
    const { useCase, aiProvider, huge } = setupHardCapScenario();

    await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'câu hiện tại'
    });

    const calls = aiProvider.createChatCompletion.mock.calls;
    const summaryIndex = calls.findIndex(
      (call) => call[1]?.[0]?.name === 'recordConversationSummary'
    );
    const chatIndex = calls.findIndex(
      (call) => call[1]?.[0]?.name !== 'recordConversationSummary'
    );
    expect(summaryIndex).toBeGreaterThanOrEqual(0);
    expect(summaryIndex).toBeLessThan(chatIndex);
    const sent = calls[chatIndex][0] as Array<{
      content: string | null;
    }>;
    const totalChars = sent.reduce(
      (sum, message) => sum + (message.content?.length ?? 0),
      0
    );
    expect(totalChars).toBeLessThanOrEqual(48000);
    expect(JSON.stringify(sent)).not.toContain(huge.slice(0, 1000));
    expect(sent.map((m) => m.content)).toContain('câu hiện tại');
  });

  it('shrinks the tail instead of failing when emergency summarization fails (#542)', async () => {
    const { useCase, aiProvider, huge } = setupHardCapScenario(true);

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'câu hiện tại'
    });

    expect(result.message.content).toBe('Đã rõ.');
    const chatCall = aiProvider.createChatCompletion.mock.calls.find(
      (call) => call[1]?.[0]?.name !== 'recordConversationSummary'
    );
    const sent = chatCall?.[0] as Array<{ content: string | null }>;
    const totalChars = sent.reduce(
      (sum, message) => sum + (message.content?.length ?? 0),
      0
    );
    expect(totalChars).toBeLessThanOrEqual(48000);
    expect(JSON.stringify(sent)).not.toContain(huge.slice(0, 1000));
    expect(sent.map((m) => m.content)).toContain('câu hiện tại');
  });

  it('still shrinks the tail at the hard cap when the kill switch is off (#542)', async () => {
    const previous = process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED;
    process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED = 'false';
    try {
      const { useCase, aiProvider, huge } = setupHardCapScenario();

      await useCase.execute({
        conversationId: 'conversation-1',
        userMessage: 'câu hiện tại'
      });

      const summaryCalls = aiProvider.createChatCompletion.mock.calls.filter(
        (call) => call[1]?.[0]?.name === 'recordConversationSummary'
      );
      expect(summaryCalls).toHaveLength(0);
      const sent = aiProvider.createChatCompletion.mock.calls[0][0] as Array<{
        content: string | null;
      }>;
      const totalChars = sent.reduce(
        (sum, message) => sum + (message.content?.length ?? 0),
        0
      );
      expect(totalChars).toBeLessThanOrEqual(48000);
      expect(JSON.stringify(sent)).not.toContain(huge.slice(0, 1000));
      expect(sent.map((m) => m.content)).toContain('câu hiện tại');
    } finally {
      if (previous === undefined) {
        delete process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED;
      } else {
        process.env.COPILOT_CONVERSATION_SUMMARY_ENABLED = previous;
      }
    }
  });

  it('passes the turn tone/language choice into the draft instruction and the saved draft (#544)', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-draft',
            name: 'draftReminderEmail',
            arguments: {
              receivableId: 'rec-1',
              subject: 'Reminder',
              bodyHtml: '<p>Please pay.</p>'
            }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Đã soạn nháp.',
        toolCalls: [],
        inputTokens: 10,
        outputTokens: 5
      });
    const deps = buildDeps();
    deps.draftTool.execute.mockResolvedValue({
      draftId: 'draft-1',
      receivableId: 'rec-1',
      recipientEmail: 'alpha@example.com',
      subject: 'Reminder',
      bodyHtml: '<p>Please pay.</p>',
      tone: 'FIRM',
      language: 'EN'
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
      userMessage: 'soạn nháp nhắc nợ',
      tone: 'FIRM' as any,
      language: 'EN' as any
    });

    const sent = aiProvider.createChatCompletion.mock.calls[0][0];
    const contents = sent.map((message: { content: string | null }) =>
      typeof message.content === 'string' ? message.content : ''
    );
    expect(
      contents.some(
        (content: string) =>
          content.includes('FIRM') &&
          content.includes('EN') &&
          content.includes('Never threaten legal action')
      )
    ).toBe(true);
    expect(deps.draftTool.execute).toHaveBeenCalledWith(
      expect.objectContaining({ tone: 'FIRM', language: 'EN' }),
      'org-1',
      'user-1'
    );
  });

  it('guides the model to build a prioritized weekly collection plan (#541)', () => {
    expect(SYSTEM_PROMPT).toContain('lập kế hoạch thu hồi');
    expect(SYSTEM_PROMPT).toContain('findOverdueReceivables');
    expect(SYSTEM_PROMPT).toContain(RankReceivablesByRiskTool.NAME);
    expect(SYSTEM_PROMPT).toContain('next action');
    expect(SYSTEM_PROMPT).toContain('never send');
  });

  it('dispatches a weekly collection plan across read tools without drafting (#541)', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-overdue',
            name: 'findOverdueReceivables',
            arguments: { limit: 10 }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-rank',
            name: RankReceivablesByRiskTool.NAME,
            arguments: { limit: 10 }
          }
        ],
        inputTokens: 10,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content:
          'Kế hoạch thu hồi tuần này: **Công ty Alpha** - ưu tiên nhắc trước.',
        toolCalls: [],
        inputTokens: 20,
        outputTokens: 10
      });
    const deps = buildDeps();
    const overdueTool = {
      execute: jest
        .fn()
        .mockResolvedValue({ items: [], hasMore: false, nextCursor: null })
    };
    const rankTool = { execute: jest.fn().mockResolvedValue({ items: [] }) };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      rankTool as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Lập kế hoạch thu hồi tuần này'
    });

    expect(overdueTool.execute).toHaveBeenCalledWith({
      search: undefined,
      limit: 10,
      cursor: undefined,
      sortBy: undefined
    });
    expect(rankTool.execute).toHaveBeenCalledWith({
      search: undefined,
      limit: 10
    });
    expect(result.message.content).toContain('Công ty Alpha');
    expect(deps.draftTool.execute).not.toHaveBeenCalled();
  });

  it('keeps the weekly plan bounded and answers when nothing is overdue (#541)', async () => {
    const aiProvider = { createChatCompletion: jest.fn() };
    aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'tool-overdue-empty',
            name: 'findOverdueReceivables',
            arguments: { limit: 10 }
          }
        ],
        inputTokens: 5,
        outputTokens: 5
      })
      .mockResolvedValueOnce({
        content: 'Tuần này không có khoản nào quá hạn để thu hồi.',
        toolCalls: [],
        inputTokens: 5,
        outputTokens: 5
      });
    const deps = buildDeps();
    const overdueTool = {
      execute: jest.fn().mockResolvedValue({
        items: [],
        hasMore: false,
        nextCursor: null
      })
    };
    const useCase = new CopilotChatUseCase(
      aiProvider as any,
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
      deps.tenantContext as any
    );

    const result = await useCase.execute({
      conversationId: 'conversation-1',
      userMessage: 'Lập kế hoạch thu hồi tuần này'
    });

    expect(overdueTool.execute).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 10 })
    );
    expect(result.message.content).toContain('không có khoản nào quá hạn');
    expect(SYSTEM_PROMPT).toContain('list at most 10 items');
  });
});
