import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { buildUseCase } from '../../../../test/helpers/copilot-chat';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import { toCopilotMessageDto } from '../presentation/dto/copilot-response.dto';
import { HARD_CONTEXT_MAX_CHARS } from './conversation-summary';
import type { CopilotStreamEvent } from './copilot-chat.usecase';

const SAVED = {
  memoryId: 'm-new',
  outcome: 'CREATED',
  content: 'viết email ngắn gọn',
  previousContent: null,
  customerName: null,
  expiresAt: new Date('2027-06-20T00:00:00Z'),
};
const SAVE_CALL = {
  id: 'call-save',
  name: 'saveCopilotMemory',
  arguments: {
    content: 'viết email ngắn gọn',
    quote: 'nhớ giúp tôi viết email ngắn gọn',
  },
};
const MEMORY = {
  id: 'm-1',
  organizationId: 'org-1',
  userId: 'user-1',
  customerId: null,
  content: 'Luôn dùng giọng thân thiện',
  createdAt: new Date('2026-12-01'),
  expiresAt: new Date('2027-06-01'),
  customerName: null,
  customerAccessible: true,
};

const reply = (content: string | null, toolCalls: unknown[] = []) => ({
  content,
  toolCalls,
  inputTokens: 1,
  outputTokens: 1,
});

function setup(
  responses: Array<ReturnType<typeof reply>>,
  overrides: Record<string, unknown> = {},
) {
  // Copy each request: the use case keeps pushing into the same array.
  const requests: Array<Array<{ role: string; content: string | null }>> = [];
  const queue = [...responses];
  const { useCase, deps } = buildUseCase({
    aiProvider: {
      createChatCompletion: jest.fn(async (messages) => {
        requests.push([...messages]);
        return queue.shift();
      }),
      streamChatCompletion: jest.fn(async function* (messages) {
        requests.push([...messages]);
        const next = queue.shift();
        yield { contentDelta: next?.content ?? undefined };
        yield { toolCalls: next?.toolCalls };
      }),
    },
    ...overrides,
  });
  return { useCase, deps, requests };
}

const input = {
  conversationId: 'conversation-1',
  userMessage: 'Nhớ giúp tôi viết email ngắn gọn',
};

describe('CopilotChatUseCase long-term memory', () => {
  it('loads memory into the context of a new conversation, after the system prompt', async () => {
    const { useCase, requests } = setup([reply('Vâng.')], {
      listMemories: { execute: jest.fn().mockResolvedValue([MEMORY]) },
    });

    await useCase.execute({ ...input, userMessage: 'Soạn nháp giúp tôi' });

    const system = requests[0].filter((m) => m.role === 'system');
    expect(system).toHaveLength(2);
    expect(system[1].content).toContain('Luôn dùng giọng thân thiện');
  });

  it('leaves the context unchanged for a user without memory', async () => {
    const { useCase, requests } = setup([reply('Vâng.')]);
    await useCase.execute(input);
    expect(requests[0].filter((m) => m.role === 'system')).toHaveLength(1);
  });

  it('orders organization default, memory, then the choice for this turn', async () => {
    const { useCase, requests } = setup([reply('Vâng.')], {
      listMemories: { execute: jest.fn().mockResolvedValue([MEMORY]) },
    });

    await useCase.execute({
      ...input,
      tone: DraftTone.FIRM,
      language: DraftLanguage.EN,
      organizationDefaultFields: ['tone'],
    });

    const [, organizationDefault, memory, userChoice] = requests[0].map(
      (m) => m.content,
    );
    expect(organizationDefault).toContain('Mặc định của tổ chức');
    expect(organizationDefault).toContain('giọng điệu=FIRM');
    expect(memory).toContain('Luôn dùng giọng thân thiện');
    expect(userChoice).toContain('Lựa chọn nháp của người dùng');
    expect(userChoice).toContain('ngôn ngữ=EN');
    expect(userChoice).not.toContain('FIRM');
  });

  it('keeps today behaviour when an older client omits the default fields', async () => {
    const { useCase, requests } = setup([reply('Vâng.')]);
    await useCase.execute({ ...input, tone: DraftTone.FIRM });
    expect(requests[0][1].content).toContain('Lựa chọn nháp của người dùng');
    expect(requests[0][1].content).toContain('giọng điệu=FIRM');
  });

  it('gives the save tool the real user message and lets every role use it', async () => {
    const { useCase, deps, requests } = setup(
      [reply(null, [SAVE_CALL]), reply('Đã ghi nhớ.')],
      {
        saveMemory: { execute: jest.fn().mockResolvedValue(SAVED) },
        tenantContext: {
          getCurrentUser: jest.fn().mockReturnValue({
            userId: 'user-1',
            organizationId: 'org-1',
            role: Role.VIEWER,
          }),
        },
      },
    );

    const result = await useCase.execute(input);

    expect(deps.saveMemory.execute).toHaveBeenCalledWith({
      ...SAVE_CALL.arguments,
      customerId: undefined,
      replacesMemoryId: undefined,
      userMessage: input.userMessage,
    });
    expect(requests[1].at(-1)?.content).toContain('m-new');
    expect(result.message.toolCalls).toEqual([
      expect.objectContaining({ name: 'saveCopilotMemory', output: SAVED }),
    ]);
  });

  it('streams with the same user message and records the save once', async () => {
    const { useCase, deps } = setup(
      [reply(null, [SAVE_CALL]), reply('Đã ghi nhớ.')],
      { saveMemory: { execute: jest.fn().mockResolvedValue(SAVED) } },
    );

    const events: CopilotStreamEvent[] = [];
    for await (const event of useCase.executeStreaming(input, () => false)) {
      events.push(event);
    }

    expect(deps.saveMemory.execute).toHaveBeenCalledWith(
      expect.objectContaining({ userMessage: input.userMessage }),
    );
    expect(events.at(-1)).toMatchObject({
      type: 'done',
      message: {
        toolCalls: [{ name: 'saveCopilotMemory', output: SAVED }],
      },
    });
  });

  it('keeps a memory saved earlier in the turn when the turn ends in a send proposal', async () => {
    const { useCase } = setup(
      [
        reply(null, [SAVE_CALL]),
        reply('Mời xác nhận.', [
          {
            id: 'call-send',
            name: 'sendReminderEmail',
            arguments: { draftId: 'd-1', receivableId: 'r-1' },
          },
        ]),
      ],
      {
        saveMemory: { execute: jest.fn().mockResolvedValue(SAVED) },
        pendingActionRepo: {
          create: jest.fn().mockResolvedValue({ id: 'pending-1' }),
        },
      },
    );

    const { message } = await useCase.execute(input);

    expect(message.toolCalls?.map((call) => call.name)).toEqual([
      'saveCopilotMemory',
      'sendReminderEmail',
    ]);
  });

  it('returns a rejected save to the model once, without retrying the write', async () => {
    const execute = jest
      .fn()
      .mockRejectedValue(
        new AppError(
          ErrorCode.VALIDATION_ERROR,
          'Chỉ ghi nhớ khi chính người dùng yêu cầu trong tin nhắn hiện tại.',
        ),
      );
    const { useCase, requests } = setup(
      [reply(null, [SAVE_CALL]), reply('Không ghi nhớ.')],
      { saveMemory: { execute } },
    );

    await useCase.execute(input);

    expect(execute).toHaveBeenCalledTimes(1);
    expect(requests[1].at(-1)?.content).toContain('chính người dùng yêu cầu');
  });

  describe.each(['execute', 'executeStreaming'] as const)(
    'stored draft tone and language via %s',
    (path) => {
      const bothDefaults = ['tone', 'language'] as const;
      const reported = { tone: 'FRIENDLY', language: 'EN' };
      it.each([
        [
          'memory overrides the default',
          [MEMORY],
          bothDefaults,
          reported,
          reported,
        ],
        [
          'a user choice wins over the report',
          [MEMORY],
          [],
          reported,
          { tone: 'FIRM', language: 'VI' },
        ],
        [
          'a missing report falls back',
          [MEMORY],
          bothDefaults,
          {},
          { tone: 'FIRM', language: 'VI' },
        ],
        [
          'an invalid report falls back',
          [MEMORY],
          bothDefaults,
          { tone: 'ANGRY', language: 7 },
          { tone: 'FIRM', language: 'VI' },
        ],
        [
          'nothing changes without memory',
          [],
          bothDefaults,
          reported,
          { tone: 'FIRM', language: 'VI' },
        ],
      ])('%s', async (_name, memories, defaults, report, expected) => {
        const { useCase, deps } = setup(
          [
            reply(null, [
              {
                id: 'call-draft',
                name: 'draftReminderEmail',
                arguments: {
                  receivableId: 'r-1',
                  subject: 'Nhắc',
                  bodyHtml: '<p>x</p>',
                  ...report,
                },
              },
            ]),
            reply('Đã soạn.'),
          ],
          { listMemories: { execute: jest.fn().mockResolvedValue(memories) } },
        );
        const turn = {
          ...input,
          tone: DraftTone.FIRM,
          language: DraftLanguage.VI,
          organizationDefaultFields: [...defaults],
        };
        if (path === 'execute') await useCase.execute(turn);
        else for await (const _ of useCase.executeStreaming(turn, () => false));

        expect(deps.draftTool.execute).toHaveBeenCalledWith(
          expect.objectContaining(expected),
          'org-1',
          'user-1',
        );
      });
    },
  );

  describe('Stop while the tools of a round are running', () => {
    const READ_CALL = {
      id: 'call-read',
      name: 'findOverdueReceivables',
      arguments: { limit: 5 },
    };

    async function stopDuring(
      call: { name: string },
      text: string | null,
      save: () => unknown,
    ) {
      let stopped = false;
      const { useCase, deps } = setup([reply(text, [call])], {
        saveMemory: {
          execute: jest.fn(async () => {
            stopped = true;
            return save();
          }),
        },
      });
      deps.findOverdueReceivablesTool.execute.mockImplementation(async () => {
        stopped = true;
        return { items: [] };
      });
      const events: CopilotStreamEvent[] = [];
      for await (const event of useCase.executeStreaming(
        input,
        () => stopped,
      )) {
        events.push(event);
      }
      return {
        last: events.at(-1),
        append: deps.conversationRepo.appendMessage,
      };
    }

    it.each([
      ['no text', null, 'Đã dừng trước khi trả lời.'],
      ['text', 'Để tôi ghi nhớ.', 'Để tôi ghi nhớ.'],
    ])(
      'stores the saved memory of a turn stopped with %s',
      async (_name, text, content) => {
        const { last, append } = await stopDuring(SAVE_CALL, text, () => SAVED);

        expect(append).toHaveBeenCalledTimes(1);
        expect(append).toHaveBeenCalledWith(
          expect.objectContaining({
            role: 'ASSISTANT',
            content,
            isPartial: true,
            toolCalls: [
              expect.objectContaining({
                name: 'saveCopilotMemory',
                output: SAVED,
              }),
            ],
          }),
        );
        expect(last?.type).toBe('done');
        if (last?.type !== 'done') return;
        expect(
          toCopilotMessageDto({
            ...last.message,
            createdAt: new Date(),
          }).memoryChanges,
        ).toEqual([expect.objectContaining({ memoryId: 'm-new' })]);
      },
    );

    it.each([
      ['a failed save', SAVE_CALL],
      ['only a read tool', READ_CALL],
    ])('stores nothing after %s without text', async (_name, call) => {
      const { last, append } = await stopDuring(call, null, () => {
        throw new AppError(ErrorCode.VALIDATION_ERROR, 'Không ghi nhớ được.');
      });

      expect(last).toEqual({ type: 'stopped' });
      expect(append).not.toHaveBeenCalled();
    });
  });

  describe.each(['execute', 'executeStreaming'] as const)(
    'a turn that fails after saving a memory, via %s',
    (path) => {
      const ERROR_TEXT = 'Copilot gặp lỗi trước khi trả lời xong.';
      const SEND_CALL = {
        id: 'call-send',
        name: 'sendReminderEmail',
        arguments: { draftId: 'd-1', receivableId: 'r-1' },
      };

      // Runs one turn against a conversation that really keeps its messages.
      // An Error in `rounds` is what the model call of that round throws;
      // 'hang' is a model call that never answers.
      async function runTurn(
        rounds: Array<unknown[] | Error | 'hang'>,
        options: {
          save?: () => unknown;
          failStorage?: boolean;
          overrides?: Record<string, unknown>;
        } = {},
      ) {
        const stored: Array<Record<string, unknown>> = [];
        const queue = [...rounds];
        const nextRound = async () => {
          const round = queue.length > 1 ? queue.shift() : queue[0];
          if (round instanceof Error) throw round;
          if (round === 'hang') await new Promise(() => undefined);
          return reply(null, round as unknown[]);
        };
        const { useCase, deps } = buildUseCase({
          aiProvider: {
            createChatCompletion: jest.fn(async () => nextRound()),
            streamChatCompletion: jest.fn(async function* () {
              yield { toolCalls: (await nextRound()).toolCalls };
            }),
          },
          saveMemory: { execute: jest.fn(options.save ?? (async () => SAVED)) },
          conversationRepo: {
            appendMessage: jest.fn(async (message) => {
              if (message.role === 'ASSISTANT') {
                if (options.failStorage) throw new Error('storage down');
                stored.push(message);
              }
              return { id: 'm', organizationId: 'org-1', ...message };
            }),
            listRecentMessages: jest.fn(async () => [...stored]),
          },
          ...options.overrides,
        });
        let outcome: unknown;
        if (path === 'execute') {
          outcome = await useCase.execute(input).catch((error) => error);
        } else {
          for await (const event of useCase.executeStreaming(
            input,
            () => false,
          )) {
            outcome = event;
          }
        }
        return { stored, outcome, deps };
      }

      const notice = (content: string) => [
        expect.objectContaining({
          role: 'ASSISTANT',
          content,
          isPartial: true,
          toolCalls: [
            expect.objectContaining({ id: 'call-save', output: SAVED }),
          ],
        }),
      ];
      const failure = (error: Error, errorCode: ErrorCode) =>
        path === 'execute'
          ? error
          : expect.objectContaining({ type: 'error', errorCode });

      it('keeps the notice after a timeout', async () => {
        jest.useFakeTimers();
        try {
          const turn = runTurn([[SAVE_CALL], 'hang']);
          await jest.advanceTimersByTimeAsync(10 * 60_000);
          const { stored, outcome } = await turn;
          expect(stored).toEqual(notice(ERROR_TEXT));
          expect(outcome).toMatchObject(
            path === 'execute'
              ? { name: 'CopilotModelTimeoutError' }
              : { type: 'error', errorCode: ErrorCode.COPILOT_TIMEOUT },
          );
        } finally {
          jest.useRealTimers();
        }
      });

      it('keeps the notice after a model error', async () => {
        const error = new Error('provider down');
        const { stored, outcome } = await runTurn([[SAVE_CALL], error]);
        expect(stored).toEqual(notice(ERROR_TEXT));
        expect(outcome).toEqual(
          failure(error, ErrorCode.INTERNAL_SERVER_ERROR),
        );
      });

      it('keeps the notice when a tool of the same round fails the turn', async () => {
        const { stored, outcome } = await runTurn([[SAVE_CALL, SEND_CALL]], {
          overrides: {
            receivableRepo: {
              findById: jest.fn().mockRejectedValue(new Error('db down')),
            },
          },
        });
        expect(stored).toEqual(notice(ERROR_TEXT));
        if (path === 'execute') expect(outcome).toBeInstanceOf(AppError);
        else expect(outcome).toMatchObject({ type: 'error' });
      });

      it('keeps the notice when storing a send proposal fails and rolls back', async () => {
        const { stored } = await runTurn([[SAVE_CALL], [SEND_CALL]], {
          overrides: {
            pendingActionRepo: {
              create: jest.fn().mockRejectedValue(new Error('db down')),
            },
          },
        });
        expect(stored).toEqual(notice(ERROR_TEXT));
      });

      it('still reports the original error when the notice cannot be stored', async () => {
        const error = new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, 'Quá tải.');
        const { stored, outcome, deps } = await runTurn([[SAVE_CALL], error], {
          failStorage: true,
        });
        expect(deps.conversationRepo.appendMessage).toHaveBeenCalledWith(
          expect.objectContaining({ content: ERROR_TEXT }),
        );
        expect(stored).toEqual([]);
        expect(outcome).toEqual(failure(error, ErrorCode.RATE_LIMIT_EXCEEDED));
      });

      it('does not store the save twice when the error follows a stored answer', async () => {
        const error = new Error('connection lost after commit');
        const commitThenFail = {
          transaction: jest.fn(async (run: (m: unknown) => unknown) => {
            const result = await run({});
            // Only the transaction that stored the answer loses its reply.
            if (result) throw error;
            return result;
          }),
        };
        const { stored, outcome } = await runTurn([[SAVE_CALL], [SEND_CALL]], {
          overrides: {
            dataSource: commitThenFail,
            pendingActionRepo: { create: jest.fn().mockResolvedValue({}) },
          },
        });
        expect(stored).toHaveLength(1);
        expect(stored[0].isPartial).toBeUndefined();
        expect(outcome).toEqual(
          failure(error, ErrorCode.INTERNAL_SERVER_ERROR),
        );
      });

      it.each([
        ['no save', [new Error('provider down')], undefined],
        [
          'a failed save',
          [[SAVE_CALL], new Error('provider down')],
          async () => {
            throw new AppError(ErrorCode.VALIDATION_ERROR, 'Không ghi nhớ.');
          },
        ],
      ])('stores nothing on an error after %s', async (_name, rounds, save) => {
        const { stored } = await runTurn(rounds, { save });
        expect(stored).toEqual([]);
      });

      if (path === 'executeStreaming') {
        it('keeps the notice when an error in the saving round follows Stop', async () => {
          let stopped = false;
          const stored: unknown[] = [];
          const { useCase } = setup([reply(null, [SAVE_CALL, SEND_CALL])], {
            saveMemory: { execute: jest.fn().mockResolvedValue(SAVED) },
            receivableRepo: {
              findById: jest.fn(async () => {
                stopped = true;
                throw new Error('db down');
              }),
            },
            conversationRepo: {
              appendMessage: jest.fn(async (message) => {
                stored.push(message);
                return message;
              }),
            },
          });
          const events: CopilotStreamEvent[] = [];
          for await (const event of useCase.executeStreaming(
            input,
            () => stopped,
          )) {
            events.push(event);
          }
          expect(stored).toEqual(notice('Đã dừng trước khi trả lời.'));
          expect(events.at(-1)).toEqual({ type: 'stopped' });
        });
      }
    },
  );

  it('never exceeds the context budget because of memory', async () => {
    const memories = Array.from({ length: 30 }, (_, i) => ({
      ...MEMORY,
      id: `6f1f3a52-0b0f-4c39-9a0b-2f8f5f8f1a${i + 10}`,
      customerId: `7f1f3a52-0b0f-4c39-9a0b-2f8f5f8f1a${i + 10}`,
      customerName: 'K'.repeat(200),
      content: 'g'.repeat(200),
    }));
    const contextFor = async (userMessage: string) => {
      const { useCase, requests } = setup([reply('Vâng.')], {
        listMemories: { execute: jest.fn().mockResolvedValue(memories) },
        conversationRepo: {
          listMessages: jest.fn().mockResolvedValue([
            {
              id: 'old',
              role: 'ASSISTANT',
              content: 'c'.repeat(9_000),
              toolCalls: null,
              createdAt: new Date(1),
            },
            {
              id: 'current',
              role: 'USER',
              content: userMessage,
              toolCalls: null,
              createdAt: new Date(2),
            },
          ]),
        },
      });
      await useCase.execute({ ...input, userMessage });
      const text = requests[0].map((m) => m.content ?? '');
      return {
        chars: text.reduce((sum, content) => sum + content.length, 0),
        hasMemory: text.some((content) => content.includes('g'.repeat(200))),
        hasQuestion: text.includes(userMessage),
      };
    };

    // Lịch sử cũ nhường chỗ trước, ghi nhớ vẫn được dùng.
    const usual = await contextFor('u'.repeat(10_000));
    expect(usual.chars).toBeLessThanOrEqual(HARD_CONTEXT_MAX_CHARS);
    expect(usual).toMatchObject({ hasMemory: true, hasQuestion: true });

    // Câu hỏi quá dài: bỏ ghi nhớ chứ không bỏ câu hỏi hay vượt ngân sách.
    const huge = await contextFor('u'.repeat(26_000));
    expect(huge.chars).toBeLessThanOrEqual(HARD_CONTEXT_MAX_CHARS);
    expect(huge).toMatchObject({ hasMemory: false, hasQuestion: true });
  });
});
