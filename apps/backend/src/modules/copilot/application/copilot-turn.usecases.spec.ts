import { Role } from '@casso-ar/shared-types';
import { buildUseCase } from '../../../../test/helpers/copilot-chat';
import { ErrorCode } from '../../../common/errors/error-code';
import type { CopilotTurn } from '../domain/copilot-turn';
import { ContinueCopilotTurnUseCase } from './continue-copilot-turn.usecase';
import { CopilotTurnRegistry } from './copilot-turn-registry';
import { GetCopilotTurnUseCase } from './get-copilot-turn.usecase';
import { ReplayCopilotTurnUseCase } from './replay-copilot-turn.usecase';
import { StopCopilotTurnUseCase } from './stop-copilot-turn.usecase';

const NOW = new Date('2026-12-22T10:00:00Z');
const LATER = new Date('2026-12-22T10:05:00Z');
const EARLIER = new Date('2026-12-22T09:55:00Z');
const OWNER = {
  organizationId: 'org-1',
  userId: 'user-1',
  conversationId: 'c1',
};

const turn = (changes: Partial<CopilotTurn> = {}): CopilotTurn => ({
  id: 'turn-1',
  organizationId: 'org-1',
  userId: 'user-1',
  conversationId: 'c1',
  turnKey: 'key-1',
  userMessageId: 'question-1',
  role: Role.FINANCE_MANAGER,
  draftChoice: {
    tone: 'FIRM' as never,
    language: null,
    organizationDefaultFields: ['tone'],
  },
  status: 'COMPLETED',
  attempt: 1,
  autoResumeCount: 0,
  leaseExpiresAt: null,
  stopRequested: false,
  checkpoint: null,
  checkpointExpiresAt: null,
  errorCode: null,
  assistantMessageId: 'answer-1',
  createdAt: EARLIER,
  updatedAt: EARLIER,
  ...changes,
});

const running = (changes: Partial<CopilotTurn> = {}) =>
  turn({
    status: 'RUNNING',
    leaseExpiresAt: LATER,
    checkpointExpiresAt: LATER,
    assistantMessageId: null,
    ...changes,
  });
const crashed = (changes: Partial<CopilotTurn> = {}) =>
  running({ leaseExpiresAt: EARLIER, ...changes });
const failed = () =>
  turn({
    status: 'INTERRUPTED',
    errorCode: ErrorCode.COPILOT_TIMEOUT,
    checkpointExpiresAt: LATER,
    assistantMessageId: null,
  });
const expired = () => crashed({ checkpointExpiresAt: EARLIER });

const question = {
  id: 'question-1',
  role: 'USER',
  content: 'Ai còn nợ?',
  toolCalls: null,
};

function setup() {
  const turns = {
    findByKey: jest.fn(),
    findLatest: jest.fn(),
    claim: jest.fn(),
    restart: jest.fn(),
    requestStop: jest.fn().mockResolvedValue(false),
  };
  const conversations = {
    findMessage: jest.fn().mockResolvedValue(question),
  };
  const pending = {
    findByIds: jest.fn().mockResolvedValue([]),
    findLatestForDraftIds: jest.fn().mockResolvedValue(new Map()),
  };
  const tenant = {
    getCurrentUser: () => ({
      userId: 'user-1',
      organizationId: 'org-1',
      role: Role.FINANCE_MANAGER,
    }),
  };
  const replay = new ReplayCopilotTurnUseCase(
    turns as never,
    conversations as never,
    pending as never,
    tenant as never,
  );
  return {
    turns,
    conversations,
    pending,
    replay,
    state: new GetCopilotTurnUseCase(turns as never, tenant as never),
    next: new ContinueCopilotTurnUseCase(
      turns as never,
      conversations as never,
      replay,
      tenant as never,
    ),
  };
}

const refused = (reason: string) => ({
  errorCode: ErrorCode.CONFLICT,
  details: { reason },
});

describe('GetCopilotTurnUseCase', () => {
  it.each([
    ['RUNNING', running(), false],
    ['CRASHED', crashed(), true],
    ['CRASHED', crashed({ autoResumeCount: 2 }), false],
    ['FAILED', failed(), false],
    ['EXPIRED', expired(), false],
    ['COMPLETED', turn(), false],
    ['STOPPED', turn({ status: 'STOPPED' }), false],
    ['CANCELLED', turn({ status: 'CANCELLED' }), false],
  ])('reports %s', async (status, stored, canAutoResume) => {
    const s = setup();
    s.turns.findLatest.mockResolvedValue({ turn: stored, now: NOW });

    expect(await s.state.execute('c1')).toEqual({
      turnKey: 'key-1',
      status,
      errorCode: stored.errorCode,
      canAutoResume,
    });
    expect(s.turns.findLatest).toHaveBeenCalledWith(OWNER);
  });

  it('is null without a turn', async () => {
    const s = setup();
    s.turns.findLatest.mockResolvedValue(null);

    expect(await s.state.execute('c1')).toBeNull();
  });
});

describe('ReplayCopilotTurnUseCase', () => {
  const found = (s: ReturnType<typeof setup>, stored: CopilotTurn) =>
    s.turns.findByKey.mockResolvedValue({ turn: stored, now: NOW });

  it('gives the saved answer with the proposal it made', async () => {
    const s = setup();
    found(s, turn());
    const message = {
      id: 'answer-1',
      toolCalls: [
        {
          id: 's',
          name: 'sendReminderEmail',
          input: { draftId: 'draft-1', receivableId: 'r1' },
          output: null,
        },
      ],
    };
    s.conversations.findMessage.mockResolvedValue(message);
    s.pending.findLatestForDraftIds.mockResolvedValue(
      new Map([['draft-1', { id: 'action-1' }]]),
    );

    expect(await s.replay.execute('c1', 'key-1')).toEqual({
      message,
      pendingAction: { id: 'action-1' },
      pendingActions: [{ id: 'action-1' }],
    });
    expect(s.conversations.findMessage).toHaveBeenCalledWith('c1', 'answer-1');
  });

  it('gives a batch back in its original order', async () => {
    const s = setup();
    found(s, turn());
    s.conversations.findMessage.mockResolvedValue({
      id: 'answer-1',
      toolCalls: [
        {
          id: 'b',
          name: 'prepareBatchReminderDrafts',
          input: {},
          output: {
            items: [
              { status: 'created', pendingActionId: 'a1' },
              { status: 'failed' },
              { status: 'created', pendingActionId: 'a2' },
            ],
          },
        },
      ],
    });
    s.pending.findByIds.mockResolvedValue([{ id: 'a2' }, { id: 'a1' }]);

    expect(await s.replay.execute('c1', 'key-1')).toMatchObject({
      pendingAction: null,
      pendingActions: [{ id: 'a1' }, { id: 'a2' }],
    });
  });

  it('is null for a turn stopped before any answer', async () => {
    const s = setup();
    found(s, turn({ status: 'STOPPED', assistantMessageId: null }));

    expect(await s.replay.execute('c1', 'key-1')).toBeNull();
  });

  it.each([
    ['TURN_RUNNING', running()],
    ['TURN_NEEDS_USER', crashed()],
    ['TURN_NEEDS_USER', failed()],
    ['TURN_EXPIRED', expired()],
    ['TURN_CANCELLED', turn({ status: 'CANCELLED' })],
  ])('refuses with %s', async (reason, stored) => {
    const s = setup();
    found(s, stored);

    await expect(s.replay.execute('c1', 'key-1')).rejects.toMatchObject(
      refused(reason),
    );
  });

  it('is not found for a key this user has no turn for', async () => {
    const s = setup();
    s.turns.findByKey.mockResolvedValue(null);

    await expect(s.replay.execute('c1', 'key-1')).rejects.toMatchObject({
      errorCode: ErrorCode.NOT_FOUND,
    });
  });
});

describe('ContinueCopilotTurnUseCase', () => {
  const request = { conversationId: 'c1', turnKey: 'key-1' };

  it('claims for resume and loads the question and the stored draft choice', async () => {
    const s = setup();
    const claimed = running();
    s.turns.claim.mockResolvedValue({ kind: 'CLAIMED', turn: claimed });

    expect(
      await s.next.execute({ ...request, rerun: false, manual: false }),
    ).toEqual({
      kind: 'run',
      turn: claimed,
      input: {
        conversationId: 'c1',
        userMessage: 'Ai còn nợ?',
        tone: 'FIRM',
        language: null,
        organizationDefaultFields: ['tone'],
      },
    });
    expect(s.turns.claim).toHaveBeenCalledWith(OWNER, 'key-1', {
      manual: false,
      role: Role.FINANCE_MANAGER,
    });
    expect(s.conversations.findMessage).toHaveBeenCalledWith(
      'c1',
      'question-1',
    );
  });

  it('restarts for rerun', async () => {
    const s = setup();
    s.turns.restart.mockResolvedValue({ kind: 'CLAIMED', turn: running() });

    await s.next.execute({ ...request, rerun: true, manual: true });

    expect(s.turns.restart).toHaveBeenCalledWith(OWNER, 'key-1', {
      role: Role.FINANCE_MANAGER,
    });
    expect(s.turns.claim).not.toHaveBeenCalled();
  });

  it('gives the stored result of a finished turn', async () => {
    const s = setup();
    s.turns.claim.mockResolvedValue({ kind: 'FINISHED', status: 'STOPPED' });
    s.turns.findByKey.mockResolvedValue({
      turn: turn({ status: 'STOPPED', assistantMessageId: null }),
      now: NOW,
    });

    expect(
      await s.next.execute({ ...request, rerun: false, manual: true }),
    ).toEqual({ kind: 'finished', result: null });
  });

  it.each([
    ['RUNNING', 'TURN_RUNNING'],
    ['EXPIRED', 'TURN_EXPIRED'],
    ['NOT_EXPIRED', 'TURN_NOT_EXPIRED'],
    ['ROLE_CHANGED', 'TURN_ROLE_CHANGED'],
    ['NEEDS_USER', 'TURN_NEEDS_USER'],
  ])('refuses %s with %s', async (kind, reason) => {
    const s = setup();
    s.turns.claim.mockResolvedValue({ kind });

    await expect(
      s.next.execute({ ...request, rerun: false, manual: true }),
    ).rejects.toMatchObject(refused(reason));
  });

  it('is not found for an unknown turn', async () => {
    const s = setup();
    s.turns.claim.mockResolvedValue({ kind: 'NOT_FOUND' });

    await expect(
      s.next.execute({ ...request, rerun: false, manual: true }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.NOT_FOUND });
  });
});

describe('StopCopilotTurnUseCase', () => {
  const tenant = {
    getCurrentUser: () => ({
      userId: 'user-1',
      organizationId: 'org-1',
      role: Role.FINANCE_MANAGER,
    }),
  };

  it.each([
    [true, false, true],
    [false, true, true],
    [false, false, false],
  ])('running here %s, stored %s → %s', async (here, stored, stopped) => {
    const registry = new CopilotTurnRegistry();
    const signal = here
      ? registry.register({ ...OWNER, turnKey: 'key-1' }).signal
      : undefined;
    const turns = { requestStop: jest.fn().mockResolvedValue(stored) };
    const stop = new StopCopilotTurnUseCase(
      registry,
      turns as never,
      tenant as never,
    );

    expect(await stop.execute('c1', 'key-1')).toBe(stopped);
    expect(turns.requestStop).toHaveBeenCalledWith(OWNER, 'key-1');
    if (signal) expect(signal.aborted).toBe(true);
  });
});

describe('CopilotChatUseCase.persistUserMessage with a turn (#582)', () => {
  const user = { userId: 'user-1', organizationId: 'org-1' };
  const key = { turnKey: 'key-1', role: Role.FINANCE_MANAGER };
  const input = {
    conversationId: 'c1',
    userMessage: 'Ai còn nợ?',
    tone: 'FIRM' as never,
    organizationDefaultFields: ['tone' as const],
  };

  it('begins the turn in the transaction of the question', async () => {
    const turns = {
      begin: jest.fn().mockResolvedValue({ turn: turn(), existing: false }),
    };
    const manager = {};
    const { useCase } = buildUseCase({
      turnRepo: turns,
      dataSource: {
        transaction: jest.fn(async (work: (m: object) => unknown) =>
          work(manager),
        ),
      },
    });

    expect(await useCase.persistUserMessage(input, user, key)).toEqual(turn());
    expect(turns.begin).toHaveBeenCalledWith(
      {
        organizationId: 'org-1',
        userId: 'user-1',
        conversationId: 'c1',
        turnKey: 'key-1',
        userMessageId: 'message-1',
        role: Role.FINANCE_MANAGER,
        draftChoice: {
          tone: 'FIRM',
          language: null,
          organizationDefaultFields: ['tone'],
        },
      },
      manager,
    );
  });

  it('rolls the question back when the turn already exists', async () => {
    const turns = {
      begin: jest.fn().mockResolvedValue({ turn: turn(), existing: true }),
    };
    let rolledBack = false;
    const { useCase } = buildUseCase({
      turnRepo: turns,
      dataSource: {
        transaction: jest.fn(async (work: (m: object) => unknown) => {
          try {
            await work({});
          } catch (error) {
            rolledBack = true;
            throw error;
          }
        }),
      },
    });

    expect(await useCase.persistUserMessage(input, user, key)).toBeUndefined();
    expect(rolledBack).toBe(true);
  });

  it('creates no turn without a turn key', async () => {
    const turns = { begin: jest.fn() };
    const { useCase } = buildUseCase({ turnRepo: turns });

    await useCase.persistUserMessage(input, user);

    expect(turns.begin).not.toHaveBeenCalled();
  });
});
