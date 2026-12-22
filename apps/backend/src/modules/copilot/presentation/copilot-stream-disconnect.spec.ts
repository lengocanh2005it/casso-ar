import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { IdempotencyService } from '../../../common/idempotency/idempotency.service';
import { PermissionGuard } from '../../../common/rbac/permission.guard';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { Role } from '../../organizations/domain/membership';
import { BatchConfirmPendingActionsUseCase } from '../application/batch-confirm-pending-actions.usecase';
import { CancelPendingActionUseCase } from '../application/cancel-pending-action.usecase';
import { ConfirmPendingActionUseCase } from '../application/confirm-pending-action.usecase';
import { ContinueCopilotTurnUseCase } from '../application/continue-copilot-turn.usecase';
import { CopilotChatUseCase } from '../application/copilot-chat.usecase';
import { CopilotTurnRegistry } from '../application/copilot-turn-registry';
import { CreateGuidedReminderDraftUseCase } from '../application/create-guided-reminder-draft.usecase';
import { DeleteCopilotDraftUseCase } from '../application/delete-copilot-draft.usecase';
import { GetCopilotAttentionCardsUseCase } from '../application/get-copilot-attention-cards.usecase';
import { GetCopilotConversationMessagesUseCase } from '../application/get-copilot-conversation-messages.usecase';
import { GetCopilotSettingsUseCase } from '../application/get-copilot-settings.usecase';
import { GetCopilotTurnUseCase } from '../application/get-copilot-turn.usecase';
import { GetCopilotUsageUseCase } from '../application/get-copilot-usage.usecase';
import { ListCopilotConversationsUseCase } from '../application/list-copilot-conversations.usecase';
import { ListCopilotDraftsUseCase } from '../application/list-copilot-drafts.usecase';
import { ListGuidedCustomersUseCase } from '../application/list-guided-customers.usecase';
import { ListGuidedReceivablesUseCase } from '../application/list-guided-receivables.usecase';
import { ListPinnedPromptsUseCase } from '../application/list-pinned-prompts.usecase';
import { PinCopilotPromptUseCase } from '../application/pin-copilot-prompt.usecase';
import { RecordGuidedEventUseCase } from '../application/record-guided-event.usecase';
import { RegenerateCopilotDraftUseCase } from '../application/regenerate-copilot-draft.usecase';
import { ReopenCopilotDraftUseCase } from '../application/reopen-copilot-draft.usecase';
import { ReplayCopilotTurnUseCase } from '../application/replay-copilot-turn.usecase';
import { StopCopilotTurnUseCase } from '../application/stop-copilot-turn.usecase';
import { UnpinCopilotPromptUseCase } from '../application/unpin-copilot-prompt.usecase';
import { UpdateCopilotDraftUseCase } from '../application/update-copilot-draft.usecase';
import { UpdateCopilotSettingsUseCase } from '../application/update-copilot-settings.usecase';
import { CopilotController } from './copilot.controller';
import { CopilotRateLimitGuard } from './copilot-rate-limit.guard';

describe('Copilot stream disconnect (real HTTP)', () => {
  let app: INestApplication;
  let turnRegistry: CopilotTurnRegistry;
  let copilotChatUseCase: {
    executeStreaming: jest.Mock;
    persistUserMessage: jest.Mock;
  };
  let port: number;

  const user = {
    userId: 'user-1',
    organizationId: 'org-1',
    role: Role.FINANCE_MANAGER,
  };

  beforeAll(async () => {
    turnRegistry = new CopilotTurnRegistry();
    copilotChatUseCase = {
      persistUserMessage: jest.fn().mockResolvedValue({ id: 'turn-1' }),
      executeStreaming: jest.fn(),
    };
    const idempotency = {
      execute: jest.fn(
        (
          _endpoint: string,
          _key: string,
          _input: unknown,
          op: () => Promise<unknown>,
        ) => op(),
      ),
    };
    const noop = { execute: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      controllers: [CopilotController],
      providers: [
        { provide: CopilotTurnRegistry, useValue: turnRegistry },
        {
          provide: StopCopilotTurnUseCase,
          useValue: new StopCopilotTurnUseCase(
            turnRegistry,
            { requestStop: jest.fn().mockResolvedValue(false) } as never,
            { getCurrentUser: () => user } as never,
          ),
        },
        { provide: GetCopilotTurnUseCase, useValue: noop },
        { provide: ReplayCopilotTurnUseCase, useValue: noop },
        { provide: ContinueCopilotTurnUseCase, useValue: noop },
        { provide: CopilotChatUseCase, useValue: copilotChatUseCase },
        { provide: IdempotencyService, useValue: idempotency },
        {
          provide: TenantContextService,
          useValue: {
            getCurrentUser: jest.fn().mockReturnValue(user),
            getOrganizationId: jest.fn().mockReturnValue('org-1'),
          },
        },
        { provide: ConfirmPendingActionUseCase, useValue: noop },
        { provide: CancelPendingActionUseCase, useValue: noop },
        { provide: GetCopilotUsageUseCase, useValue: noop },
        { provide: ListCopilotDraftsUseCase, useValue: noop },
        { provide: ReopenCopilotDraftUseCase, useValue: noop },
        { provide: UpdateCopilotDraftUseCase, useValue: noop },
        { provide: DeleteCopilotDraftUseCase, useValue: noop },
        { provide: ListCopilotConversationsUseCase, useValue: noop },
        { provide: GetCopilotConversationMessagesUseCase, useValue: noop },
        { provide: RegenerateCopilotDraftUseCase, useValue: noop },
        { provide: GetCopilotSettingsUseCase, useValue: noop },
        { provide: UpdateCopilotSettingsUseCase, useValue: noop },
        { provide: ListPinnedPromptsUseCase, useValue: noop },
        { provide: PinCopilotPromptUseCase, useValue: noop },
        { provide: UnpinCopilotPromptUseCase, useValue: noop },
        // Optional providers
        { provide: ListGuidedCustomersUseCase, useValue: undefined },
        { provide: ListGuidedReceivablesUseCase, useValue: undefined },
        { provide: RecordGuidedEventUseCase, useValue: undefined },
        { provide: CreateGuidedReminderDraftUseCase, useValue: undefined },
        { provide: BatchConfirmPendingActionsUseCase, useValue: noop },
        { provide: GetCopilotAttentionCardsUseCase, useValue: undefined },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: {
          switchToHttp: () => { getRequest: () => { user: typeof user } };
        }) => {
          const req = ctx.switchToHttp().getRequest();
          req.user = user;
          return true;
        },
      })
      .overrideGuard(PermissionGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(CopilotRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    const server = app.getHttpServer();
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const address = server.address();
    port = typeof address === 'object' && address !== null ? address.port : 0;
  });

  afterAll(async () => {
    await app.close();
    // Give the HTTP server time to fully close
    await new Promise((resolve) => setTimeout(resolve, 100));
  });

  function postStream(
    turnKey: string,
    onResponse?: (res: http.IncomingMessage) => void,
  ): http.ClientRequest {
    const body = JSON.stringify({ content: 'Xin chào' });
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: `/copilot/conversations/c1/messages/stream`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'Idempotency-Key': turnKey,
        },
      },
      (res) => {
        res.on('data', () => {});
        res.on('end', () => {});
        onResponse?.(res);
      },
    );
    req.on('error', () => {
      // Expected when we destroy the request mid-stream.
    });
    req.write(body);
    req.end();
    return req;
  }

  function postStop(
    turnKey: string,
  ): Promise<{ status: number; body: { stopped: boolean } }> {
    return new Promise((resolve, reject) => {
      const body = JSON.stringify({ turnKey });
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: `/copilot/conversations/c1/messages/stream/stop`,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
          },
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 0,
              body: JSON.parse(data) as { stopped: boolean },
            });
          });
        },
      );
      req.on('error', reject);
      req.write(body);
      req.end();
    });
  }

  it('disconnect does NOT abort the turn; the turn runs to completion', async () => {
    const turnKey = randomUUID();
    let signalRef: AbortSignal | null = null;
    let streamCompleted = false;
    let resolveCompleted: () => void;
    const completedPromise = new Promise<void>((resolve) => {
      resolveCompleted = resolve;
    });
    let responseStarted: () => void;
    const responseStartedPromise = new Promise<void>((resolve) => {
      responseStarted = resolve;
    });

    copilotChatUseCase.executeStreaming.mockImplementation(async function* (
      _input: unknown,
      isAborted: () => boolean,
      signal: AbortSignal,
    ) {
      signalRef = signal;
      yield { type: 'status', text: 'Đang xử lý…' };
      yield { type: 'delta', text: 'Xin chào' };
      // Simulate a long-running turn
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(isAborted()).toBe(false);
      expect(signal.aborted).toBe(false);
      streamCompleted = true;
      resolveCompleted();
      yield {
        type: 'done',
        message: {
          id: 'm1',
          organizationId: 'org-1',
          conversationId: 'c1',
          role: 'ASSISTANT',
          content: 'Xin chào',
          toolCalls: null,
          createdAt: new Date(),
        },
        pendingAction: null,
      };
    });

    const req = postStream(turnKey, () => responseStarted());
    // Wait for the response to start, then destroy the client socket
    await responseStartedPromise;
    await new Promise((resolve) => setTimeout(resolve, 20));
    req.socket?.destroy();

    // Wait for the turn to complete (with timeout)
    await Promise.race([
      completedPromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Turn did not complete')), 3000),
      ),
    ]);

    expect(streamCompleted).toBe(true);
    expect(signalRef).not.toBeNull();
    // biome-ignore lint/style/noNonNullAssertion: signalRef is set by the generator before this runs
    expect(signalRef!.aborted).toBe(false);
  });

  it('stop endpoint aborts the running turn', async () => {
    const turnKey = randomUUID();
    let signalRef: AbortSignal | null = null;
    let resolveAborted: () => void;
    const abortedPromise = new Promise<void>((resolve) => {
      resolveAborted = resolve;
    });

    copilotChatUseCase.executeStreaming.mockImplementation(async function* (
      _input: unknown,
      _isAborted: () => boolean,
      signal: AbortSignal,
    ) {
      signalRef = signal;
      yield { type: 'status', text: 'Đang xử lý…' };
      yield { type: 'delta', text: 'Xin chào' };
      // Wait until aborted
      while (!signal.aborted) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      resolveAborted();
      yield {
        type: 'done',
        message: {
          id: 'm1',
          organizationId: 'org-1',
          conversationId: 'c1',
          role: 'ASSISTANT',
          content: 'Xin chào',
          toolCalls: null,
          createdAt: new Date(),
          isPartial: true,
        },
        pendingAction: null,
      };
    });

    const req = postStream(turnKey, () => {});
    // Give the stream time to start
    await new Promise((resolve) => setTimeout(resolve, 100));

    const stopResult = await postStop(turnKey);
    expect(stopResult.status).toBe(200);
    expect(stopResult.body).toEqual({ stopped: true });

    // Wait for the turn to observe the abort (with timeout)
    await Promise.race([
      abortedPromise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Turn was not aborted')), 2000),
      ),
    ]);

    expect(signalRef).not.toBeNull();
    // biome-ignore lint/style/noNonNullAssertion: signalRef is set by the generator before this runs
    expect(signalRef!.aborted).toBe(true);
    req.destroy();
  });

  it('early Stop before stream registers: the signal given to executeStreaming is already aborted (#590)', async () => {
    const turnKey = randomUUID();
    let signalRef: AbortSignal | null = null;

    // First: POST the stop endpoint BEFORE the stream request
    const stopResult = await postStop(turnKey);
    expect(stopResult.status).toBe(200);
    expect(stopResult.body).toEqual({ stopped: false });

    // Now: start the stream with the same key
    copilotChatUseCase.executeStreaming.mockImplementation(async function* (
      _input: unknown,
      _isAborted: () => boolean,
      signal: AbortSignal,
    ) {
      signalRef = signal;
      // The signal should already be aborted because of the early Stop
      expect(signal.aborted).toBe(true);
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

    const req = postStream(turnKey);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(signalRef).not.toBeNull();
    // biome-ignore lint/style/noNonNullAssertion: signalRef is set by the generator
    expect(signalRef!.aborted).toBe(true);
    req.destroy();
  });
});
