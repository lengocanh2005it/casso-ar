import { DraftTone, Permission } from '@casso-ar/shared-types';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { REQUIRED_PERMISSION_KEY } from '../../../common/rbac/require-permission.decorator';
import { Role } from '../../organizations/domain/membership';
import { CopilotTurnRegistry } from '../application/copilot-turn-registry';
import { CopilotController } from './copilot.controller';
import { CopilotRateLimitGuard } from './copilot-rate-limit.guard';

function buildController(role: Role = Role.FINANCE_MANAGER) {
  const copilotChatUseCase = {
    execute: jest.fn(),
    persistUserMessage: jest.fn(),
    executeStreaming: jest.fn(),
  };
  const confirmPendingActionUseCase = { execute: jest.fn() };
  const batchConfirmPendingActionsUseCase = { execute: jest.fn() };
  const cancelPendingActionUseCase = { execute: jest.fn() };
  const getCopilotUsageUseCase = { execute: jest.fn() };
  const listCopilotDraftsUseCase = { execute: jest.fn() };
  const reopenCopilotDraftUseCase = { execute: jest.fn() };
  const updateCopilotDraftUseCase = { execute: jest.fn() };
  const deleteCopilotDraftUseCase = { execute: jest.fn() };
  const listCopilotConversationsUseCase = { execute: jest.fn() };
  const getCopilotConversationMessagesUseCase = { execute: jest.fn() };
  const regenerateCopilotDraftUseCase = { execute: jest.fn() };
  const getCopilotSettingsUseCase = { execute: jest.fn() };
  const updateCopilotSettingsUseCase = { execute: jest.fn() };
  const listPinnedPromptsUseCase = { execute: jest.fn() };
  const pinCopilotPromptUseCase = { execute: jest.fn() };
  const unpinCopilotPromptUseCase = { execute: jest.fn() };
  const turnRegistry = new CopilotTurnRegistry();
  const idempotency = {
    execute: jest.fn((_endpoint, _key, _input, operation) => operation()),
  };
  const tenantContext = {
    getCurrentUser: jest.fn(() => ({ role })),
  };
  return {
    controller: new CopilotController(
      copilotChatUseCase as any,
      confirmPendingActionUseCase as any,
      cancelPendingActionUseCase as any,
      getCopilotUsageUseCase as any,
      listCopilotDraftsUseCase as any,
      reopenCopilotDraftUseCase as any,
      updateCopilotDraftUseCase as any,
      deleteCopilotDraftUseCase as any,
      listCopilotConversationsUseCase as any,
      getCopilotConversationMessagesUseCase as any,
      idempotency as any,
      regenerateCopilotDraftUseCase as any,
      getCopilotSettingsUseCase as any,
      updateCopilotSettingsUseCase as any,
      listPinnedPromptsUseCase as any,
      pinCopilotPromptUseCase as any,
      unpinCopilotPromptUseCase as any,
      turnRegistry,
      undefined,
      undefined,
      undefined,
      undefined,
      batchConfirmPendingActionsUseCase as any,
      undefined,
      tenantContext as any,
    ),
    copilotChatUseCase,
    confirmPendingActionUseCase,
    batchConfirmPendingActionsUseCase,
    cancelPendingActionUseCase,
    getCopilotUsageUseCase,
    listCopilotDraftsUseCase,
    reopenCopilotDraftUseCase,
    updateCopilotDraftUseCase,
    deleteCopilotDraftUseCase,
    listCopilotConversationsUseCase,
    getCopilotConversationMessagesUseCase,
    idempotency,
    regenerateCopilotDraftUseCase,
    getCopilotSettingsUseCase,
    updateCopilotSettingsUseCase,
    listPinnedPromptsUseCase,
    pinCopilotPromptUseCase,
    unpinCopilotPromptUseCase,
    turnRegistry,
  };
}

describe('CopilotController', () => {
  it('rate-limits chat messages with the copilot guard', () => {
    expect(
      Reflect.getMetadata(
        GUARDS_METADATA,
        CopilotController.prototype.postMessage,
      ),
    ).toContain(CopilotRateLimitGuard);
  });

  it('wraps messages in idempotency and strips internal fields from responses', async () => {
    const deps = buildController();
    deps.copilotChatUseCase.execute.mockResolvedValue({
      message: {
        id: 'message-1',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'ASSISTANT',
        content: 'Summary',
        toolCalls: null,
        createdAt: new Date('2026-08-09T10:00:00Z'),
      },
      pendingAction: null,
    });

    await expect(
      deps.controller.postMessage(
        'conversation-1',
        { content: 'Show summary' },
        'key-1',
      ),
    ).resolves.toEqual({
      message: {
        id: 'message-1',
        role: 'ASSISTANT',
        content: 'Summary',
        createdAt: '2026-08-09T10:00:00.000Z',
        isPartial: false,
        drafts: [],
        insightCards: [],
        suggestions: [],
        references: [],
      },
      pendingAction: null,
      pendingActions: [],
    });
    expect(deps.copilotChatUseCase.execute).toHaveBeenCalledWith({
      conversationId: 'conversation-1',
      userMessage: 'Show summary',
      tone: null,
      language: null,
    });
    expect(deps.idempotency.execute).toHaveBeenCalledWith(
      'POST /copilot/conversations/conversation-1/messages',
      'key-1',
      { content: 'Show summary' },
      expect.any(Function),
    );
  });

  it('omits drafting suggestions for a role without the reminder permission', async () => {
    const deps = buildController(Role.SALES_REP);
    deps.copilotChatUseCase.execute.mockResolvedValue({
      message: {
        id: 'message-1',
        organizationId: 'org-1',
        conversationId: 'conversation-1',
        role: 'ASSISTANT',
        content: 'Công nợ quá hạn',
        toolCalls: [
          {
            id: 'call-1',
            name: 'findOverdueReceivables',
            input: {},
            output: {
              items: [
                {
                  receivableId: 'rec-1',
                  customerId: 'cus-1',
                  customerName: 'An Phát',
                  invoiceNumber: 'HD-001',
                  remainingAmount: 1000000,
                  dueDate: '2026-12-01T00:00:00Z',
                },
              ],
              hasMore: false,
              nextCursor: null,
            },
          },
        ],
        createdAt: new Date('2026-12-19T10:00:00Z'),
      },
      pendingAction: null,
      pendingActions: [],
    });

    const result = await deps.controller.postMessage(
      'conversation-1',
      { content: 'Công nợ' },
      'key-1',
    );

    expect(result.message.suggestions).toEqual([
      'Xem lịch sử thanh toán của khách hàng "An Phát".',
    ]);
  });

  it('wraps confirm and cancel and passes the authenticated user id', async () => {
    const deps = buildController();
    deps.confirmPendingActionUseCase.execute.mockResolvedValue({
      reminderExecutionId: 'execution-1',
    });
    deps.cancelPendingActionUseCase.execute.mockResolvedValue({
      id: 'action-1',
      organizationId: 'org-1',
      conversationId: 'conversation-1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'CANCELLED',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
      createdAt: new Date('2026-08-09T10:00:00Z'),
      resolvedAt: new Date('2026-08-09T10:01:00Z'),
      resolvedByUserId: 'user-1',
    });
    const req = {
      user: {
        userId: 'user-1',
        organizationId: 'org-1',
        role: Role.FINANCE_MANAGER,
      },
    };

    await expect(
      deps.controller.confirm('action-1', req as any, 'confirm-key'),
    ).resolves.toEqual({ reminderExecutionId: 'execution-1' });
    await expect(
      deps.controller.cancel('action-1', req as any, 'cancel-key'),
    ).resolves.toMatchObject({
      id: 'action-1',
      status: 'CANCELLED',
      payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
    });
    expect(deps.confirmPendingActionUseCase.execute).toHaveBeenCalledWith(
      'action-1',
      'user-1',
    );
    expect(deps.cancelPendingActionUseCase.execute).toHaveBeenCalledWith(
      'action-1',
      'user-1',
    );
  });

  it('wraps batch-confirm in idempotency and passes the authenticated user id', async () => {
    const deps = buildController();
    deps.batchConfirmPendingActionsUseCase.execute.mockResolvedValue({
      results: [
        {
          actionId: 'action-1',
          status: 'CONFIRMED',
          reminderExecutionId: 'execution-1',
          errorCode: null,
          message: null,
        },
        {
          actionId: 'action-2',
          status: 'FAILED',
          reminderExecutionId: null,
          errorCode: ErrorCode.CONFLICT,
          message: 'Đề xuất gửi email đã hết hạn.',
        },
      ],
      succeeded: 1,
      failed: 1,
    });
    const req = {
      user: {
        userId: 'user-1',
        organizationId: 'org-1',
        role: Role.FINANCE_MANAGER,
      },
    };
    const dto = { actionIds: ['action-1', 'action-2'] };

    await expect(
      deps.controller.batchConfirm(dto as never, req as any, 'batch-key'),
    ).resolves.toMatchObject({ succeeded: 1, failed: 1 });
    expect(deps.batchConfirmPendingActionsUseCase.execute).toHaveBeenCalledWith(
      ['action-1', 'action-2'],
      'user-1',
    );
    expect(deps.idempotency.execute).toHaveBeenCalledWith(
      'POST /copilot/actions/batch-confirm',
      'batch-key',
      dto,
      expect.any(Function),
    );
  });

  it('lists drafts through the query DTO', async () => {
    const deps = buildController();
    deps.listCopilotDraftsUseCase.execute.mockResolvedValue({
      items: [
        {
          id: 'draft-1',
          organizationId: 'org-1',
          userId: 'user-1',
          receivableId: 'receivable-1',
          recipientEmail: 'ap@abc.vn',
          subject: 'Nhắc thanh toán',
          bodyHtml: '<p>...</p>',
          tone: null,
          language: null,
          createdAt: new Date('2026-08-14T10:00:00Z'),
          status: 'DRAFTED',
          pendingActionId: null,
        },
      ],
      total: 1,
    });

    await expect(
      deps.controller.listDrafts({ page: 1, limit: 20 }),
    ).resolves.toEqual({
      items: [
        {
          id: 'draft-1',
          receivableId: 'receivable-1',
          recipientEmail: 'ap@abc.vn',
          subject: 'Nhắc thanh toán',
          bodyHtml: '<p>...</p>',
          tone: null,
          language: null,
          createdAt: '2026-08-14T10:00:00.000Z',
          status: 'DRAFTED',
          pendingActionId: null,
        },
      ],
      total: 1,
    });
    expect(deps.listCopilotDraftsUseCase.execute).toHaveBeenCalledWith(
      1,
      20,
      undefined,
      undefined,
    );
  });

  it('forwards the drafts search term', async () => {
    const deps = buildController();
    deps.listCopilotDraftsUseCase.execute.mockResolvedValue({
      items: [],
      total: 0,
    });

    await deps.controller.listDrafts({
      page: 2,
      limit: 10,
      status: 'DRAFTED',
      search: 'HD-9',
    });

    expect(deps.listCopilotDraftsUseCase.execute).toHaveBeenCalledWith(
      2,
      10,
      'DRAFTED',
      'HD-9',
    );
  });

  it('wraps reopen and returns the new conversation and pending action', async () => {
    const deps = buildController();
    deps.reopenCopilotDraftUseCase.execute.mockResolvedValue({
      conversationId: 'new-conv-1',
      pendingAction: {
        id: 'new-action-1',
        organizationId: 'org-1',
        conversationId: 'new-conv-1',
        actionType: 'SEND_REMINDER_EMAIL',
        status: 'PENDING',
        payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
        createdAt: new Date('2026-08-14T10:00:00Z'),
        resolvedAt: null,
        resolvedByUserId: null,
      },
    });

    await expect(
      deps.controller.reopenDraft('draft-1', 'reopen-key'),
    ).resolves.toEqual({
      conversationId: 'new-conv-1',
      pendingAction: {
        id: 'new-action-1',
        actionType: 'SEND_REMINDER_EMAIL',
        status: 'PENDING',
        payload: { draftId: 'draft-1', receivableId: 'receivable-1' },
        receivableLabel: null,
        createdAt: '2026-08-14T10:00:00.000Z',
        resolvedAt: null,
      },
    });
    expect(deps.reopenCopilotDraftUseCase.execute).toHaveBeenCalledWith(
      'draft-1',
    );
  });

  it('wraps update and returns the updated draft', async () => {
    const deps = buildController();
    deps.updateCopilotDraftUseCase.execute.mockResolvedValue({
      id: 'draft-1',
      organizationId: 'org-1',
      userId: 'user-1',
      receivableId: 'receivable-1',
      recipientEmail: 'ap@abc.vn',
      subject: 'Tiêu đề mới',
      bodyHtml: '<p>mới</p>',
      tone: 'FIRM',
      language: 'EN',
      createdAt: new Date('2026-08-14T10:00:00Z'),
      status: 'DRAFTED',
      pendingActionId: null,
    });

    await expect(
      deps.controller.updateDraft(
        'draft-1',
        { subject: 'Tiêu đề mới', bodyHtml: '<p>mới</p>' },
        'update-key',
      ),
    ).resolves.toEqual({
      id: 'draft-1',
      receivableId: 'receivable-1',
      recipientEmail: 'ap@abc.vn',
      subject: 'Tiêu đề mới',
      bodyHtml: '<p>mới</p>',
      tone: 'FIRM',
      language: 'EN',
      status: 'DRAFTED',
      pendingActionId: null,
      createdAt: '2026-08-14T10:00:00.000Z',
    });
    expect(deps.updateCopilotDraftUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'draft-1',
        subject: 'Tiêu đề mới',
        bodyHtml: '<p>mới</p>',
      }),
    );
  });

  it('wraps regenerate and returns the proposal (#544)', async () => {
    const deps = buildController();
    deps.regenerateCopilotDraftUseCase.execute.mockResolvedValue({
      subject: 'Reminder HD-9',
      bodyHtml: '<p>Please pay 7.000.000 VNĐ by 20/12/2026.</p>',
      tone: 'FIRM',
      language: 'EN',
    });

    await expect(
      deps.controller.regenerateDraft(
        'draft-1',
        { tone: 'FIRM' as never, language: 'EN' as never },
        'regen-key',
      ),
    ).resolves.toEqual({
      subject: 'Reminder HD-9',
      bodyHtml: '<p>Please pay 7.000.000 VNĐ by 20/12/2026.</p>',
      tone: 'FIRM',
      language: 'EN',
    });
    expect(deps.regenerateCopilotDraftUseCase.execute).toHaveBeenCalledWith({
      id: 'draft-1',
      tone: 'FIRM',
      language: 'EN',
    });
    expect(deps.idempotency.execute).toHaveBeenCalledWith(
      'POST /copilot/drafts/:id/regenerate',
      'regen-key',
      { id: 'draft-1', tone: 'FIRM', language: 'EN' },
      expect.any(Function),
    );
  });

  it('wraps delete and returns success', async () => {
    const deps = buildController();
    deps.deleteCopilotDraftUseCase.execute.mockResolvedValue(undefined);

    await expect(
      deps.controller.deleteDraft('draft-1', 'delete-key'),
    ).resolves.toEqual({ success: true });
    expect(deps.deleteCopilotDraftUseCase.execute).toHaveBeenCalledWith(
      'draft-1',
    );
  });

  describe('listConversations', () => {
    it('returns the mapped conversations page', async () => {
      const { controller, listCopilotConversationsUseCase } = buildController();
      listCopilotConversationsUseCase.execute.mockResolvedValue({
        items: [
          {
            id: 'c1',
            title: 'Hỏi về công nợ',
            createdAt: new Date('2026-08-09T00:00:00Z'),
            lastMessageAt: new Date('2026-08-09T01:00:00Z'),
          },
        ],
        total: 1,
      });

      const result = await controller.listConversations({ page: 1, limit: 20 });

      expect(result).toEqual({
        items: [
          {
            id: 'c1',
            title: 'Hỏi về công nợ',
            createdAt: '2026-08-09T00:00:00.000Z',
            lastMessageAt: '2026-08-09T01:00:00.000Z',
          },
        ],
        total: 1,
      });
    });

    it('falls back to a generated title for untitled conversations', async () => {
      const { controller, listCopilotConversationsUseCase } = buildController();
      listCopilotConversationsUseCase.execute.mockResolvedValue({
        items: [
          {
            id: 'c1',
            title: null,
            createdAt: new Date('2026-08-09T00:00:00Z'),
            lastMessageAt: new Date('2026-08-09T00:00:00Z'),
          },
        ],
        total: 1,
      });

      const result = await controller.listConversations({ page: 1, limit: 20 });

      expect(result.items[0].title).not.toBe('');
      expect(result.items[0].title).toMatch(/Cuộc trò chuyện/);
    });

    it('forwards the search term with pagination', async () => {
      const { controller, listCopilotConversationsUseCase } = buildController();
      listCopilotConversationsUseCase.execute.mockResolvedValue({
        items: [],
        total: 0,
      });

      await controller.listConversations({ page: 2, limit: 10, search: 'abc' });

      expect(listCopilotConversationsUseCase.execute).toHaveBeenCalledWith(
        2,
        10,
        'abc',
      );
    });
  });

  describe('getConversationMessages', () => {
    it('returns mapped messages for the conversation', async () => {
      const { controller, getCopilotConversationMessagesUseCase } =
        buildController();
      getCopilotConversationMessagesUseCase.execute.mockResolvedValue([
        {
          id: 'm1',
          organizationId: 'org-1',
          conversationId: 'c1',
          role: 'USER',
          content: 'Xin chào',
          toolCalls: null,
          createdAt: new Date('2026-08-09T00:00:00Z'),
        },
      ]);

      const result = await controller.getConversationMessages('c1');

      expect(result).toEqual({
        items: [
          {
            id: 'm1',
            role: 'USER',
            content: 'Xin chào',
            createdAt: '2026-08-09T00:00:00.000Z',
            isPartial: false,
            drafts: [],
            insightCards: [],
            suggestions: [],
            references: [],
          },
        ],
      });
    });
  });

  describe('streamMessage', () => {
    function buildRes() {
      const writes: string[] = [];
      return {
        setHeader: jest.fn(),
        flushHeaders: jest.fn(),
        write: jest.fn((chunk: string) => writes.push(chunk)),
        end: jest.fn(),
        on: jest.fn(),
        destroyed: false,
        writes,
      };
    }

    it('persists the user message once (via idempotency) then streams status/delta/done events', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      idempotency.execute.mockImplementation(
        (
          _endpoint: string,
          _key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      );
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield { type: 'status', text: 'Đang xử lý…' };
          yield { type: 'delta', text: 'Xin chào' };
          yield {
            type: 'done',
            message: {
              id: 'm1',
              organizationId: 'org-1',
              conversationId: 'c1',
              role: 'ASSISTANT',
              content: 'Xin chào',
              toolCalls: null,
              createdAt: new Date('2026-08-09T00:00:00Z'),
            },
            pendingAction: null,
          };
        })(),
      );
      const res = buildRes();
      const req = {
        on: jest.fn(),
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'key-1',
        req as any,
        res as any,
      );

      expect(copilotChatUseCase.persistUserMessage).toHaveBeenCalledWith(
        {
          conversationId: 'c1',
          userMessage: 'Xin chào',
          tone: null,
          language: null,
        },
        { userId: 'user-1', organizationId: 'org-1' },
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'text/event-stream',
      );
      expect(res.writes.join('')).toContain('event: status');
      expect(res.writes.join('')).toContain('event: delta');
      expect(res.writes.join('')).toContain('event: done');
      expect(res.writes.join('')).toContain('"content":"Xin chào"');
      expect(res.writes.join('')).not.toContain('organizationId');
      expect(res.end).toHaveBeenCalled();
    });

    it('response close does NOT abort the turn and nothing more is written', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      idempotency.execute.mockImplementation(
        (
          _endpoint: string,
          _key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      );
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      let closeHandler: () => void = () => {};
      const res = buildRes();
      res.on = jest.fn((event: string, handler: () => void) => {
        if (event === 'close') closeHandler = handler;
      });
      const req = {
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };
      copilotChatUseCase.executeStreaming.mockImplementation(async function* (
        _input: unknown,
        isAborted: () => boolean,
      ) {
        // Simulate the client disconnecting mid-stream.
        closeHandler();
        // The turn must NOT be aborted by the disconnect.
        expect(isAborted()).toBe(false);
        yield { type: 'delta', text: 'Xin chào' };
        yield {
          type: 'done',
          message: {
            id: 'm1',
            organizationId: 'org-1',
            conversationId: 'c1',
            role: 'ASSISTANT',
            content: 'Xin chào',
            toolCalls: null,
            createdAt: new Date('2026-08-09T00:00:00Z'),
          },
          pendingAction: null,
        };
      });

      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'key-1',
        req as any,
        res as any,
      );

      // After disconnect, no more events are written and response.end()
      // is skipped.
      const writesAfterClose = res.writes.length;
      expect(writesAfterClose).toBe(0);
      expect(res.end).not.toHaveBeenCalled();
    });

    it('skips headers and writes when response is already destroyed (#551)', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      idempotency.execute.mockImplementation(
        (
          _endpoint: string,
          _key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      );
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield { type: 'status', text: 'Đang xử lý…' };
          yield {
            type: 'done',
            message: {
              id: 'm1',
              organizationId: 'org-1',
              conversationId: 'c1',
              role: 'ASSISTANT',
              content: 'Xin chào',
              toolCalls: null,
              createdAt: new Date('2026-08-09T00:00:00Z'),
            },
            pendingAction: null,
          };
        })(),
      );
      const res = buildRes();
      // Simulate the client having already disconnected before the
      // first idempotency.execute completed (close fired early on Node 22).
      res.destroyed = true;
      const req = {
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'key-1',
        req as any,
        res as any,
      );

      // The turn still runs
      expect(copilotChatUseCase.executeStreaming).toHaveBeenCalled();
      // But no headers, writes, or end()
      expect(res.setHeader).not.toHaveBeenCalled();
      expect(res.flushHeaders).not.toHaveBeenCalled();
      expect(res.write).not.toHaveBeenCalled();
      expect(res.end).not.toHaveBeenCalled();
    });

    it('tells the streamed turn which draft fields only carry the organization default (#583)', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      idempotency.execute.mockImplementation(
        async (
          _operation: string,
          _key: string,
          _payload: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      );
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield { type: 'stopped' };
        })(),
      );
      const req = {
        on: jest.fn(),
        user: { userId: 'user-1', organizationId: 'org-1', role: Role.VIEWER },
      };

      await controller.streamMessage(
        'c1',
        {
          content: 'Xin chào',
          tone: 'FIRM' as any,
          organizationDefaultFields: ['tone'],
        },
        'default-fields-key',
        req as any,
        buildRes() as any,
      );

      expect(copilotChatUseCase.executeStreaming).toHaveBeenCalledWith(
        expect.objectContaining({ organizationDefaultFields: ['tone'] }),
        expect.any(Function),
        expect.anything(),
      );
    });

    it('does not re-run the model or duplicate the assistant message on an idempotent retry with the same key', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      const store = new Map<string, unknown>();
      idempotency.execute.mockImplementation(
        async (
          endpoint: string,
          key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => {
          const cacheKey = `${endpoint}:${key}`;
          if (store.has(cacheKey)) return store.get(cacheKey);
          const result = await operation();
          store.set(cacheKey, result);
          return result;
        },
      );
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield {
            type: 'done',
            message: {
              id: 'm1',
              organizationId: 'org-1',
              conversationId: 'c1',
              role: 'ASSISTANT',
              content: 'Xin chào',
              toolCalls: null,
              createdAt: new Date('2026-08-09T00:00:00Z'),
              isPartial: false,
            },
            pendingAction: null,
          };
        })(),
      );
      const req = {
        on: jest.fn(),
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'retry-key',
        req as any,
        buildRes() as any,
      );
      const res2 = buildRes();
      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'retry-key',
        req as any,
        res2 as any,
      );

      expect(copilotChatUseCase.persistUserMessage).toHaveBeenCalledTimes(1);
      expect(copilotChatUseCase.executeStreaming).toHaveBeenCalledTimes(1);
      expect(res2.writes.join('')).toContain('event: done');
      expect(res2.writes.join('')).toContain('"content":"Xin chào"');
    });

    it('turns a mid-stream error event into an SSE error event instead of throwing out of the handler', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      idempotency.execute.mockImplementation(
        (
          _endpoint: string,
          _key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      );
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield { type: 'status', text: 'Đang xử lý…' };
          yield {
            type: 'error',
            errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
            message: 'Copilot gặp lỗi không xác định.',
          };
        })(),
      );
      const res = buildRes();
      const req = {
        on: jest.fn(),
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      await expect(
        controller.streamMessage(
          'c1',
          { content: 'Xin chào' },
          'key-err',
          req as any,
          res as any,
        ),
      ).resolves.toBeUndefined();

      expect(res.writes.join('')).toContain('event: error');
      expect(res.writes.join('')).toContain('INTERNAL_SERVER_ERROR');
      expect(res.end).toHaveBeenCalled();
    });

    it('stopped event makes turn operation resolve { stopped: true } and SSE contains event: stopped (#590)', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      idempotency.execute.mockImplementation(
        (
          _endpoint: string,
          _key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      );
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield { type: 'status', text: 'Đang xử lý…' };
          yield { type: 'stopped' };
        })(),
      );
      const res = buildRes();
      const req = {
        on: jest.fn(),
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      await expect(
        controller.streamMessage(
          'c1',
          { content: 'Xin chào' },
          'key-stopped',
          req as any,
          res as any,
        ),
      ).resolves.toBeUndefined();

      // SSE contains `event: stopped` and NOT `event: error`
      expect(res.writes.join('')).toContain('event: stopped');
      expect(res.writes.join('')).not.toContain('event: error');
      expect(res.end).toHaveBeenCalled();
    });

    it('when idempotency returns stored { stopped: true }, response is event: stopped and executeStreaming is NOT called (#590)', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      const store = new Map<string, unknown>();
      idempotency.execute.mockImplementation(
        async (
          endpoint: string,
          key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => {
          const cacheKey = `${endpoint}:${key}`;
          if (store.has(cacheKey)) return store.get(cacheKey);
          const result = await operation();
          store.set(cacheKey, result);
          return result;
        },
      );
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield { type: 'stopped' };
        })(),
      );
      const req = {
        on: jest.fn(),
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      // First call: executeStreaming runs, yields stopped, stores { stopped: true }
      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'retry-stopped-key',
        req as any,
        buildRes() as any,
      );
      expect(copilotChatUseCase.executeStreaming).toHaveBeenCalledTimes(1);

      // Second call with same key: idempotency returns stored { stopped: true }
      // executeStreaming is NOT called again
      const res2 = buildRes();
      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'retry-stopped-key',
        req as any,
        res2 as any,
      );
      expect(copilotChatUseCase.executeStreaming).toHaveBeenCalledTimes(1);
      expect(res2.writes.join('')).toContain('event: stopped');
      expect(res2.writes.join('')).not.toContain('event: error');
    });

    it('error event causes idempotency to forget, so retry re-runs executeStreaming (#590)', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      const store = new Map<string, unknown>();
      idempotency.execute.mockImplementation(
        async (
          endpoint: string,
          key: string,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => {
          const cacheKey = `${endpoint}:${key}`;
          if (store.has(cacheKey)) return store.get(cacheKey);
          try {
            const result = await operation();
            store.set(cacheKey, result);
            return result;
          } catch (error) {
            // Real service deletes the row on error; the fake does the same
            store.delete(cacheKey);
            throw error;
          }
        },
      );
      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      copilotChatUseCase.executeStreaming.mockReturnValue(
        (async function* () {
          yield {
            type: 'error',
            errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
            message: 'Copilot gặp lỗi không xác định.',
          };
        })(),
      );
      const req = {
        on: jest.fn(),
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      // First call: executeStreaming yields error, operation throws, row is forgotten
      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'retry-error-key',
        req as any,
        buildRes() as any,
      );
      expect(copilotChatUseCase.executeStreaming).toHaveBeenCalledTimes(1);

      // Second call with same key: row was deleted, so executeStreaming runs again
      await controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        'retry-error-key',
        req as any,
        buildRes() as any,
      );
      expect(copilotChatUseCase.executeStreaming).toHaveBeenCalledTimes(2);
    });
  });

  describe('stopStream', () => {
    it('returns stopped: true when a turn is registered and stopped', async () => {
      const { controller, turnRegistry } = buildController();
      const turn = {
        organizationId: 'org-1',
        userId: 'user-1',
        conversationId: 'c1',
        turnKey: 'key-1',
      };
      const { signal } = turnRegistry.register(turn);
      expect(signal.aborted).toBe(false);

      const req = {
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      const result = await controller.stopStream(
        'c1',
        { turnKey: 'key-1' },
        req as any,
      );

      expect(result).toEqual({ stopped: true });
      expect(signal.aborted).toBe(true);
    });

    it('returns stopped: false when no turn is registered', async () => {
      const { controller } = buildController();
      const req = {
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      const result = await controller.stopStream(
        'c1',
        { turnKey: 'nonexistent' },
        req as any,
      );

      expect(result).toEqual({ stopped: false });
    });

    it('does not stop a turn belonging to another user', async () => {
      const { controller, turnRegistry } = buildController();
      const turn = {
        organizationId: 'org-1',
        userId: 'user-1',
        conversationId: 'c1',
        turnKey: 'key-1',
      };
      const { signal } = turnRegistry.register(turn);

      const req = {
        user: {
          userId: 'user-2',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      const result = await controller.stopStream(
        'c1',
        { turnKey: 'key-1' },
        req as any,
      );

      expect(result).toEqual({ stopped: false });
      expect(signal.aborted).toBe(false);
    });

    it('does not stop a turn belonging to another organization', async () => {
      const { controller, turnRegistry } = buildController();
      const turn = {
        organizationId: 'org-1',
        userId: 'user-1',
        conversationId: 'c1',
        turnKey: 'key-1',
      };
      const { signal } = turnRegistry.register(turn);

      const req = {
        user: {
          userId: 'user-1',
          organizationId: 'org-2',
          role: Role.FINANCE_MANAGER,
        },
      };

      const result = await controller.stopStream(
        'c1',
        { turnKey: 'key-1' },
        req as any,
      );

      expect(result).toEqual({ stopped: false });
      expect(signal.aborted).toBe(false);
    });

    it('requires RECEIVABLE_READ permission', () => {
      expect(
        Reflect.getMetadata(
          REQUIRED_PERMISSION_KEY,
          CopilotController.prototype.stopStream,
        ),
      ).toBe(Permission.RECEIVABLE_READ);
    });

    it('Stop still reaches the running duplicate after the first request lost the turn to a conflict (#590 round 2)', async () => {
      const { controller, copilotChatUseCase, idempotency } = buildController();
      const turnKey = 'shared-key-1';
      const signals: AbortSignal[] = [];

      // The first request loses the turn operation; the second runs the loop.
      let turnCalls = 0;
      idempotency.execute.mockImplementation(
        async (
          endpoint: string,
          _key: string,
          _input: unknown,
          op: () => Promise<unknown>,
        ) => {
          if (endpoint.endsWith(':turn')) {
            turnCalls += 1;
            if (turnCalls === 1) {
              throw new AppError(ErrorCode.CONFLICT, 'Đang xử lý.');
            }
          }
          return op();
        },
      );

      copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
      copilotChatUseCase.executeStreaming.mockImplementation(async function* (
        _input: unknown,
        _isAborted: () => boolean,
        signal: AbortSignal,
      ) {
        signals.push(signal);
        yield { type: 'status', text: 'Đang xử lý…' };
        // Hang until aborted
        while (!signal.aborted) {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        yield {
          type: 'done',
          message: {
            id: 'm1',
            organizationId: 'org-1',
            conversationId: 'c1',
            role: 'ASSISTANT',
            content: '',
            toolCalls: null,
            createdAt: new Date(),
            isPartial: true,
          },
          pendingAction: null,
        };
      });

      const buildRes = () => ({
        setHeader: jest.fn(),
        flushHeaders: jest.fn(),
        write: jest.fn(),
        end: jest.fn(),
        on: jest.fn(),
        destroyed: false,
      });
      const req = {
        user: {
          userId: 'user-1',
          organizationId: 'org-1',
          role: Role.FINANCE_MANAGER,
        },
      };

      // Start two overlapping streams with the same key
      const p1 = controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        turnKey,
        req as any,
        buildRes() as any,
      );
      const p2 = controller.streamMessage(
        'c1',
        { content: 'Xin chào' },
        turnKey,
        req as any,
        buildRes() as any,
      );

      // The first request ends and releases its hold while the second runs.
      await p1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(signals).toHaveLength(1);
      expect(signals[0].aborted).toBe(false);

      // POST stop — it should abort the shared signal
      const stopResult = await controller.stopStream(
        'c1',
        { turnKey },
        req as any,
      );
      expect(stopResult).toEqual({ stopped: true });

      expect(signals[0].aborted).toBe(true);
      await p2;
    });
  });
});

it('projects identical cards for regular, SSE completion and persisted history responses', async () => {
  const deps = buildController();
  const record = {
    id: 'insight-message',
    organizationId: 'org-1',
    conversationId: 'c1',
    role: 'ASSISTANT',
    content: 'Kết quả.',
    createdAt: new Date('2026-12-03T10:00:00Z'),
    toolCalls: [
      {
        id: 'read-call',
        name: 'findOverdueReceivables',
        input: {},
        output: {
          items: [
            {
              receivableId: 'private-receivable',
              customerId: 'private-customer',
              customerName: 'An Phát',
              invoiceNumber: 'HD-001',
              remainingAmount: 1000000,
              dueDate: '2026-12-01T00:00:00Z',
            },
          ],
          hasMore: false,
          nextCursor: null,
        },
      },
    ],
  };
  deps.copilotChatUseCase.execute.mockResolvedValue({
    message: record,
    pendingAction: null,
  });
  deps.getCopilotConversationMessagesUseCase.execute.mockResolvedValue([
    record,
  ]);
  deps.copilotChatUseCase.persistUserMessage.mockResolvedValue(undefined);
  deps.copilotChatUseCase.executeStreaming.mockReturnValue(
    (async function* () {
      yield { type: 'delta', text: 'Kết quả.' };
      yield { type: 'done', message: record, pendingAction: null };
    })(),
  );
  const regular = await deps.controller.postMessage(
    'c1',
    { content: 'Công nợ' },
    'regular-key',
  );
  const history = await deps.controller.getConversationMessages('c1');
  const writes: string[] = [];
  await deps.controller.streamMessage(
    'c1',
    { content: 'Công nợ' },
    'stream-key',
    {
      on: jest.fn(),
      user: {
        userId: 'user-1',
        organizationId: 'org-1',
        role: Role.FINANCE_MANAGER,
      },
    } as any,
    {
      setHeader: jest.fn(),
      flushHeaders: jest.fn(),
      write: (chunk: string) => writes.push(chunk),
      end: jest.fn(),
      on: jest.fn(),
    } as any,
  );
  const done = writes
    .join('')
    .split('\n\n')
    .find((event) => event.startsWith('event: done'));
  const streamed = JSON.parse(done?.split('data: ')[1] ?? '{}');
  expect(regular.message.insightCards).toHaveLength(1);
  expect(history.items[0].insightCards).toEqual(regular.message.insightCards);
  expect(streamed.message.insightCards).toEqual(regular.message.insightCards);
  // Entity ids are exposed only as routing targets for the reference links
  // (the UI renders the readable label, never the id), so they must not leak
  // into any other field of the message.
  const withoutReferences = (message: unknown) => ({
    ...(message as { references?: unknown }),
    references: undefined,
  });
  expect(JSON.stringify(withoutReferences(regular.message))).not.toContain(
    'private-receivable',
  );
  expect(JSON.stringify(withoutReferences(regular.message))).not.toContain(
    'private-customer',
  );
  expect(regular.message.references).toEqual([
    { type: 'RECEIVABLE', id: 'private-receivable', label: 'HD-001' },
    { type: 'CUSTOMER', id: 'private-customer', label: 'An Phát' },
  ]);
});

describe('CopilotController settings and pinned prompts (#575)', () => {
  it('returns only the organization defaults, never internal fields', async () => {
    const deps = buildController();
    deps.getCopilotSettingsUseCase.execute.mockResolvedValue({
      organizationId: 'org-1',
      defaultTone: 'FIRM',
      defaultLanguage: 'EN',
      version: 7,
    });

    await expect(deps.controller.getSettings()).resolves.toEqual({
      defaultTone: 'FIRM',
      defaultLanguage: 'EN',
    });
  });

  it('requires REMINDER_POLICY_WRITE to change the defaults', () => {
    expect(
      Reflect.getMetadata(
        REQUIRED_PERMISSION_KEY,
        CopilotController.prototype.updateSettings,
      ),
    ).toBe(Permission.REMINDER_POLICY_WRITE);
    // Reading is open to every Copilot user.
    expect(
      Reflect.getMetadata(
        REQUIRED_PERMISSION_KEY,
        CopilotController.prototype.getSettings,
      ),
    ).toBe(Permission.RECEIVABLE_READ);
  });

  it('writes settings through idempotency', async () => {
    const deps = buildController();
    deps.updateCopilotSettingsUseCase.execute.mockResolvedValue({
      organizationId: 'org-1',
      defaultTone: 'POLITE',
      defaultLanguage: null,
      version: 1,
    });

    await expect(
      deps.controller.updateSettings(
        { defaultTone: DraftTone.POLITE },
        'key-1',
      ),
    ).resolves.toEqual({ defaultTone: 'POLITE', defaultLanguage: null });
    expect(deps.updateCopilotSettingsUseCase.execute).toHaveBeenCalledWith({
      defaultTone: 'POLITE',
      defaultLanguage: undefined,
    });
    expect(deps.idempotency.execute).toHaveBeenCalledWith(
      'PATCH /copilot/settings',
      'key-1',
      { defaultTone: 'POLITE' },
      expect.any(Function),
    );
  });

  it('lists pins without leaking the owner or organization', async () => {
    const deps = buildController();
    deps.listPinnedPromptsUseCase.execute.mockResolvedValue([
      {
        id: 'pin-1',
        organizationId: 'org-1',
        userId: 'user-1',
        content: 'Công nợ quá hạn tháng này?',
        createdAt: new Date('2026-12-19T00:00:00Z'),
      },
    ]);

    await expect(deps.controller.listPinnedPrompts()).resolves.toEqual({
      items: [
        {
          id: 'pin-1',
          content: 'Công nợ quá hạn tháng này?',
          createdAt: '2026-12-19T00:00:00.000Z',
        },
      ],
    });
  });

  it('pins and unpins through idempotency', async () => {
    const deps = buildController();
    deps.pinCopilotPromptUseCase.execute.mockResolvedValue({
      id: 'pin-1',
      organizationId: 'org-1',
      userId: 'user-1',
      content: 'Soạn nhắc cho khách VIP',
      createdAt: new Date('2026-12-19T00:00:00Z'),
    });
    deps.unpinCopilotPromptUseCase.execute.mockResolvedValue(undefined);

    await expect(
      deps.controller.pinPrompt(
        { content: 'Soạn nhắc cho khách VIP' },
        'key-2',
      ),
    ).resolves.toEqual({
      id: 'pin-1',
      content: 'Soạn nhắc cho khách VIP',
      createdAt: '2026-12-19T00:00:00.000Z',
    });
    await expect(
      deps.controller.unpinPrompt('pin-1', 'key-3'),
    ).resolves.toEqual({ success: true });

    expect(deps.pinCopilotPromptUseCase.execute).toHaveBeenCalledWith({
      content: 'Soạn nhắc cho khách VIP',
    });
    expect(deps.unpinCopilotPromptUseCase.execute).toHaveBeenCalledWith(
      'pin-1',
    );
    expect(deps.idempotency.execute).toHaveBeenCalledWith(
      'DELETE /copilot/pinned-prompts/:id',
      'key-3',
      { id: 'pin-1' },
      expect.any(Function),
    );
  });
});
