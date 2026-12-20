import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { buildUseCase } from './copilot-chat.test-helpers';
import {
  type CopilotStreamEvent,
  MAX_COPILOT_TOOL_ITERATIONS,
  TOOL_ROUNDS_EXHAUSTED_MESSAGE,
} from './copilot-chat.usecase';

function transientError(): Error {
  return Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
}

async function drain(
  events: AsyncIterable<CopilotStreamEvent>,
): Promise<CopilotStreamEvent[]> {
  const collected: CopilotStreamEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
}

function lastToolMessage(provider: { createChatCompletion: jest.Mock }) {
  const messages = provider.createChatCompletion.mock.calls.at(-1)?.[0] as
    | Array<{ role: string; content: string }>
    | undefined;
  const toolMessage = messages?.find((message) => message.role === 'tool');
  return JSON.parse(toolMessage?.content ?? '{}');
}

describe('CopilotChatUseCase tool error policy', () => {
  it('never retries more times than the rounds the turn has left', async () => {
    const { useCase, deps } = buildUseCase();
    const summaryExecute = jest.fn();
    for (let round = 0; round < MAX_COPILOT_TOOL_ITERATIONS - 1; round += 1) {
      summaryExecute.mockResolvedValueOnce({ ok: true });
    }
    summaryExecute.mockRejectedValue(transientError());
    deps.summaryTool.execute = summaryExecute;
    // Four successful rounds first, so the fifth and last one has 0 left.
    for (let round = 0; round < MAX_COPILOT_TOOL_ITERATIONS - 1; round += 1) {
      deps.aiProvider.createChatCompletion.mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: `call-${round}`,
            name: 'getReceivableSummary',
            arguments: { customerId: 'c1' },
          },
        ],
        inputTokens: 1,
        outputTokens: 1,
      });
    }
    deps.aiProvider.createChatCompletion.mockResolvedValueOnce({
      content: null,
      toolCalls: [
        {
          id: 'call-last',
          name: 'getReceivableSummary',
          arguments: { customerId: 'c1' },
        },
      ],
      inputTokens: 1,
      outputTokens: 1,
    });

    await useCase.execute({ conversationId: 'c', userMessage: 'hi' });

    // 4 earlier rounds succeeded; the last round got exactly one attempt.
    expect(summaryExecute).toHaveBeenCalledTimes(5);
    expect(deps.retryDelay).not.toHaveBeenCalled();
  });

  it('stops retrying once the stream is aborted during backoff', async () => {
    let aborted = false;
    const sleep = jest.fn().mockImplementation(async () => {
      aborted = true;
    });
    const { useCase, deps } = buildUseCase({ retryDelay: sleep });
    deps.summaryTool.execute = jest.fn().mockRejectedValue(transientError());
    deps.aiProvider.streamChatCompletion.mockImplementation(() =>
      (async function* () {
        // The abort flag flips during backoff, so the loop must stop asking
        // the model (and running further attempts) after that.
        if (aborted) {
          yield {
            contentDelta: 'Đã dừng.',
            toolCalls: null,
            inputTokens: 1,
            outputTokens: 1,
          };
          return;
        }
        yield {
          contentDelta: null,
          toolCalls: [
            {
              id: 'call-1',
              name: 'getReceivableSummary',
              arguments: { customerId: 'c1' },
            },
          ],
          inputTokens: 1,
          outputTokens: 1,
        };
      })(),
    );

    await drain(
      useCase.executeStreaming(
        { conversationId: 'c', userMessage: 'hi' },
        () => aborted,
      ),
    );

    const execute = deps.summaryTool.execute as jest.Mock;
    expect(execute).toHaveBeenCalledTimes(1);
    expect(deps.retryDelay).toHaveBeenCalledTimes(1);
  });

  it('returns a structured permanent payload without retrying', async () => {
    const { useCase, deps } = buildUseCase();
    deps.summaryTool.execute = jest
      .fn()
      .mockRejectedValue(
        new AppError(ErrorCode.FORBIDDEN, 'Không có quyền truy cập.'),
      );
    deps.aiProvider.createChatCompletion
      .mockResolvedValueOnce({
        content: null,
        toolCalls: [
          {
            id: 'call-1',
            name: 'getReceivableSummary',
            arguments: { customerId: 'c1' },
          },
        ],
        inputTokens: 1,
        outputTokens: 1,
      })
      .mockResolvedValue({
        content: 'Xong.',
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1,
      });

    await useCase.execute({ conversationId: 'c', userMessage: 'hi' });

    expect(deps.summaryTool.execute).toHaveBeenCalledTimes(1);
    expect(deps.retryDelay).not.toHaveBeenCalled();
    expect(lastToolMessage(deps.aiProvider)).toMatchObject({
      kind: 'permanent',
      errorCode: ErrorCode.FORBIDDEN,
      error: 'Không có quyền truy cập.',
      retryable: false,
      attempts: 1,
      retryExhausted: false,
    });
  });

  describe.each(['execute', 'streaming'] as const)('%s', (path) => {
    function setup(summaryExecute: jest.Mock, draftExecute?: jest.Mock) {
      const { useCase, deps } = buildUseCase({
        draftTool: { execute: draftExecute ?? jest.fn() },
      });
      deps.summaryTool.execute = summaryExecute;
      const toolCall = (name: string) => ({
        content: null,
        toolCalls: [
          { id: `call-${name}`, name, arguments: { customerId: 'c1' } },
        ],
        inputTokens: 1,
        outputTokens: 1,
      });
      const finalTurn = {
        content: 'Xong.',
        toolCalls: [],
        inputTokens: 1,
        outputTokens: 1,
      };
      if (path === 'execute') {
        deps.aiProvider.createChatCompletion
          .mockResolvedValueOnce(toolCall('getReceivableSummary'))
          .mockResolvedValue(finalTurn);
      } else {
        deps.aiProvider.streamChatCompletion.mockImplementation(
          (messages: unknown[]) => {
            const alreadyLooped = messages.some(
              (message) => (message as { role?: string }).role === 'tool',
            );
            const turn = alreadyLooped
              ? finalTurn
              : toolCall('getReceivableSummary');
            return (async function* () {
              yield {
                contentDelta: turn.content,
                toolCalls: turn.toolCalls,
                inputTokens: 1,
                outputTokens: 1,
              };
            })();
          },
        );
      }
      return { useCase, deps };
    }

    it('retries a transient read-tool failure with backoff, then succeeds', async () => {
      const summaryExecute = jest
        .fn()
        .mockRejectedValueOnce(transientError())
        .mockResolvedValueOnce({ remaining: 1000 });
      const { useCase, deps } = setup(summaryExecute);

      if (path === 'execute') {
        await useCase.execute({ conversationId: 'c', userMessage: 'hi' });
      } else {
        await drain(
          useCase.executeStreaming(
            { conversationId: 'c', userMessage: 'hi' },
            () => false,
          ),
        );
      }

      expect(summaryExecute).toHaveBeenCalledTimes(2);
      expect(deps.retryDelay).toHaveBeenCalledTimes(1);
      expect(deps.retryDelay).toHaveBeenCalledWith(expect.any(Number));
    });

    it('gives up after N retries and returns a structured transient failure', async () => {
      const summaryExecute = jest.fn().mockRejectedValue(transientError());
      const { useCase, deps } = setup(summaryExecute);

      if (path === 'execute') {
        await useCase.execute({ conversationId: 'c', userMessage: 'hi' });
      } else {
        await drain(
          useCase.executeStreaming(
            { conversationId: 'c', userMessage: 'hi' },
            () => false,
          ),
        );
      }

      expect(summaryExecute).toHaveBeenCalledTimes(3);
      expect(deps.retryDelay).toHaveBeenCalledTimes(2);
      // Retries are spent, so the payload tells the model to re-plan.
      const lastStreamMessages =
        deps.aiProvider.streamChatCompletion.mock.calls.at(-1)?.[0] as Array<{
          role: string;
          content: string;
        }>;
      const fedBack =
        path === 'execute'
          ? lastToolMessage(deps.aiProvider)
          : JSON.parse(
              lastStreamMessages.find((message) => message.role === 'tool')
                ?.content ?? '{}',
            );
      expect(fedBack).toMatchObject({
        kind: 'transient',
        retryable: true,
        attempts: 3,
        retryExhausted: true,
      });
      expect(fedBack.hint).toEqual(expect.any(String));
    });

    it('never retries a write tool', async () => {
      const draftExecute = jest.fn().mockRejectedValue(transientError());
      const { useCase, deps } = setup(jest.fn(), draftExecute);
      const sendCall = {
        content: null,
        toolCalls: [
          {
            id: 'call-draft',
            name: 'draftReminderEmail',
            arguments: {
              receivableId: 'rec-1',
              subject: 's',
              bodyHtml: '<p>b</p>',
            },
          },
        ],
        inputTokens: 1,
        outputTokens: 1,
      };
      if (path === 'execute') {
        deps.aiProvider.createChatCompletion
          .mockResolvedValueOnce(sendCall)
          .mockResolvedValue({
            content: 'Xong.',
            toolCalls: [],
            inputTokens: 1,
            outputTokens: 1,
          });
      } else {
        deps.aiProvider.streamChatCompletion.mockImplementation(
          (messages: unknown[]) => {
            const alreadyLooped = messages.some(
              (message) => (message as { role?: string }).role === 'tool',
            );
            const turn = alreadyLooped
              ? { content: 'Xong.', toolCalls: null }
              : { content: null, toolCalls: sendCall.toolCalls };
            return (async function* () {
              yield { ...turn, inputTokens: 1, outputTokens: 1 };
            })();
          },
        );
      }

      if (path === 'execute') {
        await useCase.execute({ conversationId: 'c', userMessage: 'hi' });
      } else {
        await drain(
          useCase.executeStreaming(
            { conversationId: 'c', userMessage: 'hi' },
            () => false,
          ),
        );
      }

      expect(draftExecute).toHaveBeenCalledTimes(1);
      expect(deps.retryDelay).not.toHaveBeenCalled();
    });

    it('answers in Vietnamese instead of a generic error when rounds are exhausted', async () => {
      const { useCase, deps } = buildUseCase();
      const looping = {
        content: null,
        toolCalls: [
          {
            id: 'call-1',
            name: 'getReceivableSummary',
            arguments: { customerId: 'c1' },
          },
        ],
        inputTokens: 1,
        outputTokens: 1,
      };
      deps.summaryTool.execute.mockResolvedValue({ ok: true });
      if (path === 'execute') {
        deps.aiProvider.createChatCompletion.mockResolvedValue(looping);
        const result = await useCase.execute({
          conversationId: 'c',
          userMessage: 'hi',
        });
        expect(result.message.content).toBe(TOOL_ROUNDS_EXHAUSTED_MESSAGE);
      } else {
        deps.aiProvider.streamChatCompletion.mockImplementation(() =>
          (async function* () {
            yield {
              contentDelta: null,
              toolCalls: looping.toolCalls,
              inputTokens: 1,
              outputTokens: 1,
            };
          })(),
        );
        const events = await drain(
          useCase.executeStreaming(
            { conversationId: 'c', userMessage: 'hi' },
            () => false,
          ),
        );
        expect(events.at(-1)).toEqual({
          type: 'done',
          message: expect.objectContaining({
            content: TOOL_ROUNDS_EXHAUSTED_MESSAGE,
          }),
          pendingAction: null,
          pendingActions: [],
          roundsExhausted: { message: TOOL_ROUNDS_EXHAUSTED_MESSAGE },
        });
      }
      expect(
        deps.aiProvider.createChatCompletion.mock.calls.length +
          deps.aiProvider.streamChatCompletion.mock.calls.length,
      ).toBeGreaterThanOrEqual(MAX_COPILOT_TOOL_ITERATIONS);
    });

    it('does not retry after the last round, and shows the exhausted text the client gets', async () => {
      const { useCase, deps } = buildUseCase();
      deps.summaryTool.execute.mockRejectedValue(transientError());
      let round = 0;
      const turn = (content: string | null) => ({
        content,
        toolCalls: [
          {
            id: `call-${round}`,
            name: 'getReceivableSummary',
            arguments: { customerId: 'c1' },
          },
        ],
        inputTokens: 1,
        outputTokens: 1,
      });
      if (path === 'execute') {
        deps.aiProvider.createChatCompletion.mockImplementation(async () => {
          round += 1;
          // The last round is the fifth: its "remainingRounds" is 0.
          return turn(
            round === MAX_COPILOT_TOOL_ITERATIONS ? 'Đang kiểm tra…' : null,
          );
        });
        const result = await useCase.execute({
          conversationId: 'c',
          userMessage: 'hi',
        });
        expect(result.message.content).toBe(TOOL_ROUNDS_EXHAUSTED_MESSAGE);
      } else {
        deps.aiProvider.streamChatCompletion.mockImplementation(() =>
          (async function* () {
            round += 1;
            yield {
              contentDelta:
                round === MAX_COPILOT_TOOL_ITERATIONS ? 'Đang kiểm tra…' : null,
              toolCalls: turn(null).toolCalls,
              inputTokens: 1,
              outputTokens: 1,
            };
          })(),
        );
        const events = await drain(
          useCase.executeStreaming(
            { conversationId: 'c', userMessage: 'hi' },
            () => false,
          ),
        );
        // The client already saw the last round's text; the done event carries
        // the exhausted notice as metadata instead of contradicting it.
        expect(events.at(-1)).toMatchObject({
          type: 'done',
          message: expect.objectContaining({
            content: TOOL_ROUNDS_EXHAUSTED_MESSAGE,
          }),
          roundsExhausted: { message: TOOL_ROUNDS_EXHAUSTED_MESSAGE },
        });
      }
      // Rounds 1-3 have budget left, so each gets 1 attempt + 2 retries; round
      // 4 has one round left so it gets 1 retry; the last round gets exactly
      // one attempt: no retry after the budget is gone.
      expect(deps.summaryTool.execute).toHaveBeenCalledTimes(3 * 3 + 2 + 1);
      expect(deps.retryDelay).toHaveBeenCalledTimes(3 * 2 + 1);
    });

    it('does not retry an unavailable-tool AppError', async () => {
      const { useCase, deps } = buildUseCase();
      deps.summaryTool.execute.mockRejectedValue(
        new AppError(
          ErrorCode.INTERNAL_SERVER_ERROR,
          'Công cụ xếp hạng rủi ro không khả dụng.',
        ),
      );
      if (path === 'execute') {
        deps.aiProvider.createChatCompletion
          .mockResolvedValueOnce({
            content: null,
            toolCalls: [
              {
                id: 'call-1',
                name: 'getReceivableSummary',
                arguments: { customerId: 'c1' },
              },
            ],
            inputTokens: 1,
            outputTokens: 1,
          })
          .mockResolvedValue({
            content: 'Xong.',
            toolCalls: [],
            inputTokens: 1,
            outputTokens: 1,
          });
        await useCase.execute({ conversationId: 'c', userMessage: 'hi' });
      } else {
        deps.aiProvider.streamChatCompletion.mockImplementation(
          (messages: unknown[]) => {
            const looped = messages.some(
              (message) => (message as { role?: string }).role === 'tool',
            );
            return (async function* () {
              yield looped
                ? {
                    contentDelta: 'Xong.',
                    toolCalls: null,
                    inputTokens: 1,
                    outputTokens: 1,
                  }
                : {
                    contentDelta: null,
                    toolCalls: [
                      {
                        id: 'call-1',
                        name: 'getReceivableSummary',
                        arguments: { customerId: 'c1' },
                      },
                    ],
                    inputTokens: 1,
                    outputTokens: 1,
                  };
            })();
          },
        );
        await drain(
          useCase.executeStreaming(
            { conversationId: 'c', userMessage: 'hi' },
            () => false,
          ),
        );
      }
      expect(deps.summaryTool.execute).toHaveBeenCalledTimes(1);
      expect(deps.retryDelay).not.toHaveBeenCalled();
    });
  });

  it('honours abort on the send-interception path in streaming', async () => {
    const { useCase, deps } = buildUseCase();
    let aborted = false;
    deps.draftTool.execute.mockImplementation(async () => {
      // Flips while the send's sibling tool runs, before its retry decision.
      aborted = true;
      throw transientError();
    });
    deps.aiProvider.streamChatCompletion.mockImplementation(() =>
      (async function* () {
        yield {
          contentDelta: null,
          toolCalls: [
            {
              id: 'call-draft',
              name: 'draftReminderEmail',
              arguments: {
                receivableId: 'rec-1',
                subject: 's',
                bodyHtml: '<p>b</p>',
              },
            },
            {
              id: 'call-send',
              name: 'sendReminderEmail',
              arguments: { draftId: 'draft-1', receivableId: 'rec-1' },
            },
          ],
          inputTokens: 1,
          outputTokens: 1,
        };
      })(),
    );

    await drain(
      useCase.executeStreaming(
        { conversationId: 'c', userMessage: 'hi' },
        () => aborted,
      ),
    );

    // The abort reached the send-path policy: no retry was attempted.
    expect(deps.draftTool.execute).toHaveBeenCalledTimes(1);
    expect(deps.retryDelay).not.toHaveBeenCalled();
  });
});
