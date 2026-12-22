import { buildUseCase } from '../../../../test/helpers/copilot-chat';
import type { AIChatMessage } from '../../../common/ai/ai-chat-provider.port';
import { ErrorCode } from '../../../common/errors/error-code';
import {
  type CopilotTurn,
  CopilotTurnLeaseLostError,
  type CopilotTurnRound,
} from '../domain/copilot-turn';
import type { CopilotStreamEvent } from './copilot-chat.usecase';
import type { RunWrite } from './run-write';
import { PrepareBatchReminderDraftsTool } from './tools/prepare-batch-reminder-drafts.tool';

const INPUT = { conversationId: 'conversation-1', userMessage: 'Nhớ giúp tôi' };

const chunk = (content: string | null, toolCalls: unknown[] | null = null) => ({
  contentDelta: content,
  toolCalls,
  inputTokens: null,
  outputTokens: null,
});

async function* stream(chunks: unknown[]) {
  for (const item of chunks) yield item;
}

const call = (
  id: string,
  name: string,
  args: Record<string, unknown> = {},
) => ({ id, name, arguments: args });

const summaryCall = (id = 'call-summary') =>
  call(id, 'getReceivableSummary', { customerId: 'c1' });
const draftCall = (id: string) =>
  call(id, 'draftReminderEmail', {
    receivableId: 'r1',
    subject: 'Nhắc thanh toán',
    bodyHtml: '<p>Nhắc</p>',
  });
const memoryCall = (id = 'call-memory') =>
  call(id, 'saveCopilotMemory', { content: 'Xưng anh', quote: 'Nhớ' });

const SAVED_MEMORY = {
  memoryId: 'memory-1',
  outcome: 'CREATED',
  content: 'Xưng anh',
  previousContent: null,
  customerName: null,
  expiresAt: new Date('2027-01-01T00:00:00.000Z'),
};

const round = (
  toolCalls: ReturnType<typeof call>[],
  results: Record<string, unknown> = {},
  content = '',
): CopilotTurnRound => ({ content, toolCalls, results, batchItems: {} });

// JSON round trip, like the jsonb column behind the real store.
const stored = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null));

interface Staged {
  staged: Array<() => void>;
}

// A conversation whose transactional writes only appear on commit, plus a turn
// store that keeps the checkpoint in memory.
function setup(overrides: Record<string, unknown> = {}) {
  const log: string[] = [];
  const messages: Array<Record<string, unknown>> = [
    {
      id: 'user-message',
      role: 'USER',
      content: INPUT.userMessage,
      toolCalls: null,
      createdAt: new Date(),
    },
  ];
  const pending: Array<Record<string, unknown>> = [];
  const rounds: CopilotTurnRound[] = [];
  const commit = (manager: Staged | undefined, write: () => void) => {
    if (manager?.staged) manager.staged.push(write);
    else write();
  };
  const turnRepo = {
    saveRound: jest.fn(
      async (
        _ref: unknown,
        index: number,
        data: { content: string; toolCalls: ReturnType<typeof call>[] },
      ) => {
        expect(index).toBe(rounds.length);
        log.push(`saveRound:${index}`);
        rounds.push(round(stored(data.toolCalls), {}, data.content));
      },
    ),
    saveToolResult: jest.fn(
      async (
        _ref: unknown,
        index: number,
        callId: string,
        result: unknown,
        manager?: Staged,
      ) => {
        log.push(`saveToolResult:${callId}`);
        commit(manager, () => {
          rounds[index].results[callId] = stored(result);
        });
      },
    ),
    saveBatchItem: jest.fn(
      async (
        _ref: unknown,
        index: number,
        callId: string,
        receivableId: string,
        item: unknown,
        manager?: Staged,
      ) => {
        commit(manager, () => {
          rounds[index].batchItems[callId] ??= {};
          rounds[index].batchItems[callId][receivableId] = stored(item);
        });
      },
    ),
    renew: jest.fn().mockResolvedValue({ owned: true, stopRequested: false }),
    finish: jest.fn(async (..._args: unknown[]) => {
      log.push('finish');
    }),
    interrupt: jest.fn(async (..._args: unknown[]) => {
      log.push('interrupt');
    }),
  };
  const { useCase, deps } = buildUseCase({
    turnRepo,
    conversationRepo: {
      listRecentMessages: jest.fn(async (_id: string, limit: number) =>
        messages.slice(-limit),
      ),
      appendMessage: jest.fn(
        async (message: Record<string, unknown>, manager?: Staged) => {
          const saved = {
            id: `message-${messages.length + 1}`,
            organizationId: 'org-1',
            ...message,
          };
          commit(manager, () => messages.push(stored(saved)));
          return saved;
        },
      ),
    },
    dataSource: {
      transaction: jest.fn(async (work: (manager: Staged) => unknown) => {
        const manager: Staged = { staged: [] };
        const result = await work(manager);
        for (const write of manager.staged) write();
        return result;
      }),
    },
    ...overrides,
  });
  deps.pendingActionRepo.create.mockImplementation(
    async (_conversationId: string, payload: unknown, manager?: Staged) => {
      const action = {
        id: `action-${pending.length + 1}`,
        payload,
        status: 'PENDING',
        createdAt: new Date(),
      };
      commit(manager, () => pending.push(action));
      return action;
    },
  );
  deps.summaryTool.execute.mockImplementation(async () => {
    log.push('tool:getReceivableSummary');
    return { remaining: 1000 };
  });
  deps.paymentHistoryTool.execute.mockImplementation(async () => {
    log.push('tool:getPaymentHistory');
    return { payments: [] };
  });
  deps.draftTool.execute.mockImplementation(
    async (
      _input: unknown,
      _organizationId: unknown,
      _userId: unknown,
      runWrite?: RunWrite,
    ) => {
      log.push('tool:draftReminderEmail');
      const write = async () => ({ draftId: 'draft-1' });
      return runWrite ? runWrite(write) : write();
    },
  );
  deps.saveMemory.execute.mockImplementation(
    async (_input: unknown, runWrite?: RunWrite) => {
      const write = async () => SAVED_MEMORY;
      return runWrite ? runWrite(write) : write();
    },
  );

  const seen: AIChatMessage[][] = [];
  const answer = (...chunks: unknown[]) => {
    deps.aiProvider.streamChatCompletion.mockImplementationOnce(
      (input: AIChatMessage[]) => {
        seen.push(structuredClone(input));
        return stream(chunks);
      },
    );
  };
  const fail = (error: Error) => {
    deps.aiProvider.streamChatCompletion.mockImplementationOnce(
      (input: AIChatMessage[]) => {
        seen.push(structuredClone(input));
        return {
          [Symbol.asyncIterator]: () => ({
            next: () => Promise.reject(error),
          }),
        };
      },
    );
  };

  const turn = (checkpoint: CopilotTurnRound[] | null = null): CopilotTurn => ({
    id: 'turn-1',
    organizationId: 'org-1',
    userId: 'user-1',
    conversationId: 'conversation-1',
    turnKey: 'key-1',
    userMessageId: 'user-message',
    role: 'FINANCE_MANAGER' as CopilotTurn['role'],
    draftChoice: null,
    status: 'RUNNING',
    attempt: 1,
    autoResumeCount: 0,
    leaseExpiresAt: null,
    stopRequested: false,
    checkpoint: checkpoint ? { rounds: stored(checkpoint) } : null,
    checkpointExpiresAt: null,
    errorCode: null,
    assistantMessageId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // Continues from what the previous attempt stored.
  const resume = () => turn(rounds);

  const run = (
    current: CopilotTurn = turn(),
    isAborted: () => boolean = () => false,
  ) => useCase.executeStreaming(INPUT, isAborted, undefined, current);

  const answers = () => messages.filter((m) => m.role === 'ASSISTANT');

  return {
    useCase,
    deps,
    turnRepo,
    log,
    messages,
    answers,
    pending,
    rounds,
    seen,
    answer,
    fail,
    turn,
    resume,
    run,
  };
}

async function collect(events: AsyncGenerator<CopilotStreamEvent>) {
  const all: CopilotStreamEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

const memoryIds = (messages: Array<Record<string, unknown>>) =>
  messages.flatMap((message) =>
    ((message.toolCalls as Array<{ name: string }> | null) ?? []).filter(
      (toolCall) => toolCall.name === 'saveCopilotMemory',
    ),
  );

describe('CopilotChatUseCase turn checkpoint (#582)', () => {
  it('1. saves the round before any tool runs', async () => {
    const s = setup();
    s.answer(chunk(null, [summaryCall()]));
    s.answer(chunk('Còn 1000 VND'));

    const events = await collect(s.run());

    expect(s.log).toEqual([
      'saveRound:0',
      'tool:getReceivableSummary',
      'saveToolResult:call-summary',
      'finish',
    ]);
    expect(s.turnRepo.finish).toHaveBeenCalledWith(
      { id: 'turn-1', organizationId: 'org-1', attempt: 1 },
      { status: 'COMPLETED', assistantMessageId: 'message-2' },
      expect.anything(),
    );
    expect(events.at(-1)?.type).toBe('done');
  });

  it('2. continues a complete round with the same model input and no tool run', async () => {
    const s = setup();
    s.answer(chunk('Đang tra cứu'), chunk(null, [summaryCall()]));
    s.fail(new Error('provider down'));
    await collect(s.run());
    s.deps.summaryTool.execute.mockClear();
    s.deps.aiProvider.streamChatCompletion.mockClear();
    s.answer(chunk('Còn 1000 VND'));

    const events = await collect(s.run(s.resume()));

    expect(s.deps.aiProvider.streamChatCompletion).toHaveBeenCalledTimes(1);
    expect(s.deps.summaryTool.execute).not.toHaveBeenCalled();
    expect(s.seen.at(-1)).toEqual(s.seen.at(-2));
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'Còn 1000 VND' },
    ]);
  });

  it('3. runs only the missing tool of a half-finished round', async () => {
    const s = setup();
    s.rounds.push(
      round(
        [
          summaryCall(),
          call('call-history', 'getPaymentHistory', { customerId: 'c1' }),
        ],
        { 'call-summary': { remaining: 1000 } },
      ),
    );
    s.answer(chunk('Xong'));

    await collect(s.run(s.resume()));

    expect(s.deps.summaryTool.execute).not.toHaveBeenCalled();
    expect(s.deps.paymentHistoryTool.execute).toHaveBeenCalledTimes(1);
    expect(s.turnRepo.saveRound).not.toHaveBeenCalled();
    expect(s.seen[0].filter((message) => message.role === 'tool')).toHaveLength(
      2,
    );
  });

  it('4. counts replayed rounds in the 5-round limit', async () => {
    const s = setup();
    for (let i = 0; i < 4; i += 1) {
      s.rounds.push(round([summaryCall(`c${i}`)], { [`c${i}`]: {} }));
    }
    s.answer(chunk(null, [summaryCall('c4')]));

    const events = await collect(s.run(s.resume()));

    expect(s.deps.aiProvider.streamChatCompletion).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      message: { content: expect.stringContaining('số vòng xử lý') },
    });
  });

  describe('5. lease lost', () => {
    const takenOver = async (s: ReturnType<typeof setup>) => {
      const events = await collect(s.run());
      expect(events.at(-1)).toEqual({ type: 'taken_over' });
      expect(events.filter((event) => event.type === 'error')).toEqual([]);
      expect(s.answers()).toEqual([]);
      expect(s.deps.aiProvider.streamChatCompletion).toHaveBeenCalledTimes(1);
      expect(s.turnRepo.interrupt).not.toHaveBeenCalled();
    };

    it('inside a writing tool', async () => {
      const s = setup();
      s.answer(chunk(null, [memoryCall(), draftCall('d1')]));
      s.turnRepo.saveToolResult.mockRejectedValue(
        new CopilotTurnLeaseLostError(),
      );

      await takenOver(s);
    });

    it('inside a batch', async () => {
      const draft = { execute: jest.fn().mockResolvedValue({ draftId: 'd' }) };
      const batch = new PrepareBatchReminderDraftsTool(
        { findById: async () => RECEIVABLE } as never,
        { findById: async () => CUSTOMER } as never,
        {
          findCurrentPendings: async () => [],
          create: async () => ({ id: 'action-1' }),
        } as never,
        draft as never,
        { transaction: (work: (m: object) => unknown) => work({}) } as never,
      );
      const s = setup({ prepareBatchReminderDraftsTool: batch });
      s.answer(
        chunk(null, [
          call('b', 'prepareBatchReminderDrafts', {
            receivableIds: ['r1', 'r2'],
          }),
        ]),
      );
      s.turnRepo.saveBatchItem.mockRejectedValue(
        new CopilotTurnLeaseLostError(),
      );

      await takenOver(s);
      // The first item stops the batch: no second draft, no batch result.
      expect(draft.execute).toHaveBeenCalledTimes(1);
      expect(s.turnRepo.saveToolResult).not.toHaveBeenCalled();
    });

    it('at finish', async () => {
      const s = setup();
      s.answer(chunk('Xong'));
      s.turnRepo.finish.mockRejectedValue(new CopilotTurnLeaseLostError());

      await takenOver(s);
    });

    it('at finish of a send proposal leaves no pending action', async () => {
      const s = setup();
      s.deps.receivableRepo.findById.mockResolvedValue(RECEIVABLE);
      s.deps.customerRepo.findById.mockResolvedValue(CUSTOMER);
      s.answer(chunk(null, [SEND_CALL]));
      s.turnRepo.finish.mockRejectedValue(new CopilotTurnLeaseLostError());

      await takenOver(s);
      expect(s.pending).toEqual([]);
    });
  });

  describe('6. interruption', () => {
    it('records a provider error', async () => {
      const s = setup();
      s.fail(new Error('provider down'));

      const events = await collect(s.run());

      expect(s.turnRepo.interrupt).toHaveBeenCalledWith(
        expect.anything(),
        ErrorCode.INTERNAL_SERVER_ERROR,
      );
      expect(events.at(-1)?.type).toBe('error');
    });

    it('records a timeout', async () => {
      jest.useFakeTimers();
      try {
        const s = setup();
        s.deps.aiProvider.streamChatCompletion.mockReturnValue(
          (async function* () {
            await new Promise(() => {});
          })(),
        );

        const done = collect(s.run());
        await jest.advanceTimersByTimeAsync(15_000);
        const events = await done;

        expect(s.turnRepo.interrupt).toHaveBeenCalledWith(
          expect.anything(),
          ErrorCode.COPILOT_TIMEOUT,
        );
        expect(events.at(-1)).toMatchObject({
          errorCode: ErrorCode.COPILOT_TIMEOUT,
        });
      } finally {
        jest.useRealTimers();
      }
    });

    it('still gives the error event when interrupt fails', async () => {
      const s = setup();
      s.fail(new Error('provider down'));
      s.turnRepo.interrupt.mockRejectedValue(new Error('database down'));

      const events = await collect(s.run());

      expect(events.at(-1)?.type).toBe('error');
    });

    it('does not leave the turn running when nobody is signed in', async () => {
      const s = setup();
      s.deps.tenantContext.getCurrentUser.mockReturnValue(undefined);

      const events = await collect(s.run());

      expect(s.turnRepo.interrupt).toHaveBeenCalledWith(
        expect.anything(),
        ErrorCode.UNAUTHORIZED,
      );
      expect(events.at(-1)).toMatchObject({
        errorCode: ErrorCode.UNAUTHORIZED,
      });
    });
  });

  describe('7. heartbeat', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const hangAfter = (s: ReturnType<typeof setup>, text: string) => {
      s.deps.aiProvider.streamChatCompletion.mockReturnValue(
        (async function* () {
          yield chunk(text);
          await new Promise(() => {});
        })(),
      );
    };

    it('ends the turn as STOPPED with the partial text on a stop request', async () => {
      const s = setup();
      hangAfter(s, 'Một phần');
      s.turnRepo.renew.mockResolvedValue({ owned: true, stopRequested: true });

      const done = collect(s.run());
      await jest.advanceTimersByTimeAsync(10_000);
      const events = await done;

      expect(events.at(-1)).toMatchObject({
        type: 'done',
        message: { content: 'Một phần', isPartial: true },
      });
      expect(s.turnRepo.finish).toHaveBeenCalledWith(
        expect.anything(),
        { status: 'STOPPED', assistantMessageId: 'message-2' },
        expect.anything(),
      );
      expect(jest.getTimerCount()).toBe(0);
    });

    it('writes nothing after losing the lease', async () => {
      const s = setup();
      hangAfter(s, 'Một phần');
      s.turnRepo.renew.mockResolvedValue({
        owned: false,
        stopRequested: false,
      });
      s.turnRepo.finish.mockRejectedValue(new CopilotTurnLeaseLostError());

      const done = collect(s.run());
      await jest.advanceTimersByTimeAsync(10_000);

      expect((await done).at(-1)).toEqual({ type: 'taken_over' });
      expect(s.answers()).toEqual([]);
    });

    it('keeps going when renew fails and clears the timer at the end', async () => {
      const s = setup();
      s.turnRepo.renew.mockRejectedValue(new Error('database down'));
      let release = () => {};
      s.deps.aiProvider.streamChatCompletion.mockReturnValue(
        (async function* () {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          yield chunk('Xong');
        })(),
      );

      const done = collect(s.run());
      await jest.advanceTimersByTimeAsync(10_000);
      expect(s.turnRepo.renew).toHaveBeenCalledTimes(1);
      release();

      expect((await done).at(-1)).toMatchObject({
        type: 'done',
        message: { content: 'Xong' },
      });
      expect(jest.getTimerCount()).toBe(0);
    });

    it('never starts a renew while the previous one runs', async () => {
      const s = setup();
      hangAfter(s, 'a');
      s.turnRepo.renew.mockReturnValue(new Promise(() => {}));
      const events = s.run();
      await events.next();
      await events.next();
      const third = events.next();
      third.catch(() => {});

      await jest.advanceTimersByTimeAsync(14_000);

      expect(s.turnRepo.renew).toHaveBeenCalledTimes(1);
    });

    it('clears the timer after an error', async () => {
      const s = setup();
      s.fail(new Error('provider down'));

      await collect(s.run());

      expect(jest.getTimerCount()).toBe(0);
    });

    it('clears the timer when the consumer stops early', async () => {
      const s = setup();
      s.answer(chunk('Xin'), chunk(' chào'));
      const events = s.run();
      await events.next();
      await events.next();
      expect(jest.getTimerCount()).toBeGreaterThan(0);

      await events.return(undefined);

      expect(jest.getTimerCount()).toBe(0);
    });
  });

  describe('8. invalid send proposal', () => {
    it.each([
      [
        'missing draftId',
        call('s', 'sendReminderEmail', { receivableId: 'r1' }),
      ],
      [
        // e.g. an id that is not a uuid: the lookup itself fails every time.
        'unreadable receivable',
        call('s', 'sendReminderEmail', { draftId: 'd', receivableId: 'gone' }),
      ],
    ])('%s does not save its round', async (_label, sendCall) => {
      const s = setup();
      s.deps.receivableRepo.findById.mockRejectedValue(new Error('bad uuid'));
      s.answer(chunk(null, [sendCall]));

      const events = await collect(s.run());

      expect(events.at(-1)?.type).toBe('error');
      expect(s.turnRepo.saveRound).not.toHaveBeenCalled();
      expect(s.turnRepo.interrupt).toHaveBeenCalled();
    });

    it('a valid one finishes in the transaction of the pending action', async () => {
      const s = setup();
      s.deps.receivableRepo.findById.mockResolvedValue(RECEIVABLE);
      s.deps.customerRepo.findById.mockResolvedValue(CUSTOMER);
      s.answer(chunk(null, [SEND_CALL]));

      const events = await collect(s.run());

      expect(events.at(-1)).toMatchObject({
        type: 'done',
        pendingAction: { id: 'action-1' },
      });
      expect(s.turnRepo.finish).toHaveBeenCalledWith(
        expect.anything(),
        { status: 'COMPLETED', assistantMessageId: 'message-2' },
        expect.anything(),
      );
    });
  });

  describe('9. memory notice', () => {
    it('stores one notice when a saved memory turn fails and is continued', async () => {
      const s = setup();
      s.answer(chunk(null, [memoryCall()]));
      s.fail(new Error('provider down'));
      await collect(s.run());
      expect(memoryIds(s.messages)).toHaveLength(1);
      s.answer(chunk('Đã ghi nhớ'));

      await collect(s.run(s.resume()));

      expect(memoryIds(s.messages)).toHaveLength(1);
      expect(s.deps.saveMemory.execute).toHaveBeenCalledTimes(1);
      // The failed attempt's notice is not part of the continued context.
      expect(s.seen.at(-1)).toEqual(s.seen.at(-2));
    });

    it('stores no second notice when the continued attempt fails too', async () => {
      const s = setup();
      s.answer(chunk(null, [memoryCall()]));
      s.fail(new Error('provider down'));
      await collect(s.run());
      s.fail(new Error('provider still down'));

      await collect(s.run(s.resume()));

      expect(memoryIds(s.messages)).toHaveLength(1);
    });

    it('puts the memory on the final answer after a crash without a notice', async () => {
      const s = setup();
      s.rounds.push(
        round([memoryCall()], { 'call-memory': stored(SAVED_MEMORY) }),
      );
      s.answer(chunk('Đã ghi nhớ'));

      await collect(s.run(s.resume()));

      expect(memoryIds(s.answers())).toHaveLength(1);
      expect(s.answers()).toHaveLength(1);
      expect(s.deps.saveMemory.execute).not.toHaveBeenCalled();
    });

    it('keeps the saved work when Stop arrives before the replay', async () => {
      const s = setup();
      s.rounds.push(
        round(
          [memoryCall(), draftCall('d1'), draftCall('d2')],
          {
            'call-memory': stored(SAVED_MEMORY),
            d1: { draftId: 'draft-1' },
          },
          'Đang soạn',
        ),
      );

      const events = await collect(s.run(s.resume(), () => true));

      expect(events.at(-1)).toMatchObject({
        type: 'done',
        message: {
          content: 'Đang soạn',
          toolCalls: [
            expect.objectContaining({ id: 'call-memory' }),
            expect.objectContaining({ id: 'd1' }),
          ],
        },
      });
      expect(s.deps.draftTool.execute).not.toHaveBeenCalled();
      expect(s.deps.aiProvider.streamChatCompletion).not.toHaveBeenCalled();
      expect(s.turnRepo.finish).toHaveBeenCalledWith(
        expect.anything(),
        { status: 'STOPPED', assistantMessageId: 'message-2' },
        expect.anything(),
      );
    });
  });

  it('10. never runs two draft calls of one round at the same time', async () => {
    const s = setup();
    let running = 0;
    let most = 0;
    s.deps.draftTool.execute.mockImplementation(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return { draftId: 'draft' };
    });
    s.answer(chunk(null, [draftCall('d1'), draftCall('d2')]));
    s.answer(chunk('Xong'));

    await collect(s.run());

    expect(s.deps.draftTool.execute).toHaveBeenCalledTimes(2);
    expect(most).toBe(1);
  });

  it('writes a draft and its result through one transaction', async () => {
    const s = setup();
    s.answer(chunk(null, [draftCall('d1')]));
    s.answer(chunk('Xong'));

    await collect(s.run());

    const [, , , runWrite] = s.deps.draftTool.execute.mock.calls[0];
    expect(typeof runWrite).toBe('function');
    expect(s.turnRepo.saveToolResult).toHaveBeenCalledTimes(1);
    expect(s.turnRepo.saveToolResult.mock.calls[0][4]).toBeDefined();
  });

  it('opens the transaction after draft preflight reads and saves the checkpoint with the draft', async () => {
    const s = setup();
    const events: string[] = [];
    const managers: Staged[] = [];
    s.deps.dataSource.transaction.mockImplementation(
      async (work: (manager: Staged) => Promise<unknown>) => {
        events.push('transaction-open');
        const manager: Staged = { staged: [] };
        managers.push(manager);
        const result = await work(manager);
        for (const write of manager.staged) write();
        events.push('transaction-close');
        return result;
      },
    );
    s.deps.draftTool.execute.mockImplementation(
      async (
        _input: unknown,
        _organizationId: unknown,
        _userId: unknown,
        runner?: (
          write: (manager: Staged) => Promise<unknown>,
        ) => Promise<unknown>,
      ) => {
        events.push('read:receivable', 'read:customer');
        if (!runner) throw new Error('write runner missing');
        return runner(async () => {
          events.push('write:draft');
          return { draftId: 'draft-1' };
        });
      },
    );
    s.answer(chunk(null, [draftCall('d1')]));
    s.answer(chunk('Xong'));

    await collect(s.run());

    expect(events.slice(0, events.indexOf('transaction-open'))).toEqual([
      'read:receivable',
      'read:customer',
    ]);
    expect(events.slice(0, 4)).toEqual([
      'read:receivable',
      'read:customer',
      'transaction-open',
      'write:draft',
    ]);
    expect(s.turnRepo.saveToolResult.mock.calls[0][4]).toBe(managers[0]);
  });

  it('stores a failed tool call as its error result', async () => {
    const s = setup();
    s.deps.draftTool.execute.mockRejectedValue(new Error('down'));
    s.answer(chunk(null, [draftCall('d1')]));
    s.answer(chunk('Xong'));

    await collect(s.run());

    expect(s.rounds[0].results.d1).toMatchObject({
      errorCode: ErrorCode.INTERNAL_SERVER_ERROR,
    });
  });
});

const RECEIVABLE = {
  id: 'r1',
  organizationId: 'org-1',
  customerId: 'c1',
  invoiceId: null,
  remainingAmount: 1000,
  dueDate: new Date('2026-08-01T00:00:00.000Z'),
  status: 'OPEN',
};
const CUSTOMER = {
  id: 'c1',
  organizationId: 'org-1',
  name: 'Công ty A',
  email: 'a@example.com',
};
const SEND_CALL = call('s', 'sendReminderEmail', {
  draftId: 'draft-1',
  receivableId: 'r1',
});
