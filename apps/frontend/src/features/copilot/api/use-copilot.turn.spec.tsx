import { act, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  streamCopilotMessage: vi.fn(),
  streamCopilotTurn: vi.fn(),
  getCopilotTurn: vi.fn(),
  getCopilotConversationMessages: vi.fn(),
  stopCopilotTurn: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('./copilot-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./copilot-api')>();
  return {
    CopilotStreamRequestError: actual.CopilotStreamRequestError,
    ...api,
    confirmCopilotAction: vi.fn(),
    confirmCopilotActionsBatch: vi.fn(),
    cancelCopilotAction: vi.fn(),
  };
});

import type { CopilotTurnState, CopilotTurnStatus } from '../types';
import {
  type CopilotStreamEvent,
  CopilotStreamRequestError,
} from './copilot-api';
import { useCopilotChat } from './use-copilot';

const AT = '2026-12-22T00:00:00Z';
const question = {
  id: 'q1',
  role: 'USER' as const,
  content: 'Ai còn nợ?',
  createdAt: AT,
};
const answer = {
  id: 'a1',
  role: 'ASSISTANT' as const,
  content: 'An Phát còn nợ.',
  createdAt: AT,
};
const proposal = {
  id: 'action-1',
  actionType: 'SEND_REMINDER_EMAIL' as const,
  status: 'PENDING' as const,
  payload: { draftId: 'draft-1', receivableId: 'rec-1' },
  receivableLabel: null,
  createdAt: new Date().toISOString(),
  resolvedAt: null,
};

const state = (
  status: CopilotTurnStatus,
  extra: Partial<CopilotTurnState> = {},
): CopilotTurnState => ({
  turnKey: 'server-key',
  status,
  errorCode: null,
  canAutoResume: false,
  ...extra,
});

type Emit = (event: CopilotStreamEvent) => void;
const sends =
  (...events: CopilotStreamEvent[]) =>
  async (
    _conversation: string,
    _content: string,
    onEvent: Emit,
    _signal: AbortSignal,
    onAccepted?: () => void,
  ) => {
    onAccepted?.();
    for (const event of events) onEvent(event);
  };
const continues =
  (...events: CopilotStreamEvent[]) =>
  async (
    _conversation: string,
    _turnKey: string,
    _action: unknown,
    onEvent: Emit,
    _signal: AbortSignal,
    onAccepted?: () => void,
  ) => {
    onAccepted?.();
    for (const event of events) onEvent(event);
  };
const done: CopilotStreamEvent = {
  type: 'done',
  data: { message: answer, pendingAction: null },
};
const refusal = (reason: string) =>
  new CopilotStreamRequestError('Từ chối', 409, 'CONFLICT', reason);

// Runs the timers due within `ms` and every promise they start.
const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(conversationId = 'c1') {
  const hook = renderHook(({ id }) => useCopilotChat(true, id), {
    initialProps: { id: conversationId },
  });
  await flush();
  return hook;
}

describe('useCopilotChat: a turn that outlives its stream (#582)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    for (const mock of Object.values(api)) mock.mockReset();
    api.getCopilotTurn.mockResolvedValue(null);
    api.getCopilotConversationMessages.mockResolvedValue({ items: [] });
    api.stopCopilotTurn.mockResolvedValue({ stopped: true });
    api.streamCopilotTurn.mockImplementation(continues(done));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('when the state is asked', () => {
    it('asks when a conversation is opened and does nothing without a turn', async () => {
      const { result } = await open();

      expect(api.getCopilotTurn).toHaveBeenCalledWith('c1');
      expect(result.current.turnAction).toBeNull();
      expect(result.current.isSending).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('asks after a lost stream', async () => {
      const { result } = await open();
      api.getCopilotTurn.mockResolvedValue(state('RUNNING'));
      api.streamCopilotMessage.mockImplementation(async (...args) => {
        await sends({ type: 'delta', text: 'An' })(
          ...(args as Parameters<ReturnType<typeof sends>>),
        );
        throw new TypeError('network');
      });

      await act(() => result.current.send('Ai còn nợ?'));
      await flush();

      expect(result.current.isTurnRunning).toBe(true);
      // The answer is on its way: the failure line would be wrong.
      expect(result.current.turnFailure).toBeNull();
    });

    it('asks after an error event', async () => {
      const { result } = await open();
      api.getCopilotTurn.mockResolvedValue(state('FAILED'));
      api.streamCopilotMessage.mockImplementation(
        sends({ type: 'error', errorCode: 'X', message: 'Mô hình lỗi.' }),
      );

      await act(() => result.current.send('Ai còn nợ?'));
      await flush();

      expect(api.getCopilotTurn).toHaveBeenCalledTimes(2);
      expect(result.current.turnFailure?.message).toBe('Mô hình lỗi.');
      expect(result.current.turnAction).toBe('resume');
    });

    it('keeps trying when the state cannot be read after a lost stream', async () => {
      const { result } = await open();
      api.getCopilotTurn
        .mockRejectedValueOnce(new TypeError('offline'))
        .mockResolvedValue(state('RUNNING'));
      api.streamCopilotMessage.mockImplementation(sends());

      await act(() => result.current.send('Ai còn nợ?'));
      await flush(2_000);

      expect(result.current.isTurnRunning).toBe(true);
    });

    it('takes a lost send as stored when the server has its turn', async () => {
      const { result } = await open();
      let sentKey = '';
      api.streamCopilotMessage.mockImplementation(async (...args) => {
        sentKey = args[6] as string;
        throw new TypeError('network');
      });
      api.getCopilotTurn.mockImplementation(async () =>
        state('RUNNING', { turnKey: sentKey }),
      );

      let accepted: boolean | undefined;
      await act(async () => {
        accepted = await result.current.send('Ai còn nợ?');
      });
      await flush();

      expect(accepted).toBe(true);
      expect(result.current.messages).toHaveLength(1);
      expect(result.current.isTurnRunning).toBe(true);
    });
  });

  describe('RUNNING', () => {
    beforeEach(() => {
      api.getCopilotConversationMessages.mockResolvedValue({
        items: [question],
      });
      api.getCopilotTurn.mockResolvedValue(state('RUNNING'));
    });

    it('asks again every 2 seconds with one timer and blocks sending', async () => {
      const { result } = await open();

      await flush(1_999);
      expect(api.getCopilotTurn).toHaveBeenCalledTimes(1);
      await flush(1);
      expect(api.getCopilotTurn).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(1);
      expect(result.current.isSending).toBe(true);
      await expect(result.current.send('Câu khác')).resolves.toBe(false);
      expect(api.streamCopilotMessage).not.toHaveBeenCalled();
    });

    it('keeps polling without a toast while the requests fail', async () => {
      const { result } = await open();
      api.getCopilotTurn.mockRejectedValue(new TypeError('offline'));

      await flush(6_000);

      expect(api.getCopilotTurn).toHaveBeenCalledTimes(4);
      expect(result.current.isTurnRunning).toBe(true);
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('stops the turn once with the key from the server and keeps polling', async () => {
      const { result } = await open();

      act(() => {
        result.current.stop();
        result.current.stop();
      });
      await flush(2_000);

      expect(api.stopCopilotTurn).toHaveBeenCalledTimes(1);
      expect(api.stopCopilotTurn).toHaveBeenCalledWith('c1', 'server-key');
      expect(api.getCopilotTurn).toHaveBeenCalledTimes(2);
    });

    it('lets Stop be pressed again when the stop request failed', async () => {
      const { result } = await open();
      api.stopCopilotTurn.mockRejectedValueOnce(new TypeError('offline'));

      act(() => result.current.stop());
      await flush();
      act(() => result.current.stop());

      expect(api.stopCopilotTurn).toHaveBeenCalledTimes(2);
    });
  });

  describe('finished while being followed', () => {
    it.each(['COMPLETED', 'STOPPED', 'CANCELLED'] as const)(
      '%s: stops polling and reloads the history once',
      async (status) => {
        api.getCopilotConversationMessages.mockResolvedValue({
          items: [question],
        });
        api.getCopilotTurn
          .mockResolvedValueOnce(state('RUNNING'))
          .mockResolvedValue(state(status));
        const { result } = await open();
        api.getCopilotConversationMessages.mockResolvedValue({
          items: [question, answer],
          pendingAction: proposal,
          pendingActions: [proposal],
        });

        await flush(10_000);

        expect(api.getCopilotConversationMessages).toHaveBeenCalledTimes(2);
        expect(result.current.messages).toEqual([question, answer]);
        expect(result.current.pendingAction).toEqual(proposal);
        expect(result.current.isSending).toBe(false);
        // No poll in the 10 seconds above beyond the one that saw it end.
        expect(api.getCopilotTurn).toHaveBeenCalledTimes(2);
      },
    );

    it('tries the reload again when it fails, without a toast', async () => {
      api.getCopilotConversationMessages.mockResolvedValueOnce({
        items: [question],
      });
      api.getCopilotTurn
        .mockResolvedValueOnce(state('RUNNING'))
        .mockResolvedValue(state('COMPLETED'));
      const { result } = await open();
      api.getCopilotConversationMessages
        .mockRejectedValueOnce(new TypeError('offline'))
        .mockResolvedValue({ items: [question, answer] });

      await flush(4_000);

      expect(result.current.messages).toEqual([question, answer]);
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('does not load the history twice for a turn finished before opening', async () => {
      api.getCopilotConversationMessages.mockResolvedValue({
        items: [question, answer],
      });
      api.getCopilotTurn.mockResolvedValue(state('COMPLETED'));

      await open();

      expect(api.getCopilotConversationMessages).toHaveBeenCalledTimes(1);
    });

    it('reloads once when the turn finished after the history was read', async () => {
      api.getCopilotConversationMessages
        .mockResolvedValueOnce({ items: [question] })
        .mockResolvedValue({ items: [question, answer] });
      api.getCopilotTurn.mockResolvedValue(state('COMPLETED'));

      const { result } = await open();

      expect(result.current.messages).toEqual([question, answer]);
      expect(api.getCopilotConversationMessages).toHaveBeenCalledTimes(2);
    });
  });

  describe('CRASHED, FAILED and EXPIRED', () => {
    beforeEach(() => {
      api.getCopilotConversationMessages.mockResolvedValue({
        items: [question],
      });
    });

    it('resumes a crashed turn by itself', async () => {
      api.getCopilotTurn.mockResolvedValueOnce(
        state('CRASHED', { canAutoResume: true }),
      );

      const { result } = await open();

      expect(api.streamCopilotTurn.mock.calls[0]?.slice(0, 3)).toEqual([
        'c1',
        'server-key',
        { kind: 'resume', manual: false },
      ]);
      expect(result.current.messages).toEqual([question, answer]);
      expect(result.current.turnAction).toBeNull();
      expect(result.current.turnFailure).toBeNull();
    });

    it('resumes by itself at most once per poll while offline', async () => {
      api.getCopilotTurn.mockResolvedValue(
        state('CRASHED', { canAutoResume: true }),
      );
      api.streamCopilotTurn.mockRejectedValue(new TypeError('offline'));

      await open();
      await flush(4_000);

      expect(api.streamCopilotTurn).toHaveBeenCalledTimes(3);
      expect(toast.error).not.toHaveBeenCalled();
    });

    it.each([
      ['CRASHED', { kind: 'resume', manual: true }, 'resume'],
      ['FAILED', { kind: 'resume', manual: true }, 'resume'],
      ['EXPIRED', { kind: 'rerun' }, 'rerun'],
    ] as const)('%s waits for the user', async (status, request, action) => {
      api.getCopilotTurn.mockResolvedValueOnce(state(status));
      const { result } = await open();

      expect(result.current.turnAction).toBe(action);
      expect(result.current.turnFailure?.message).toEqual(expect.any(String));
      expect(api.streamCopilotTurn).not.toHaveBeenCalled();

      act(() => result.current.continueTurn());
      await flush();

      expect(api.streamCopilotTurn.mock.calls[0]?.[2]).toEqual(request);
      expect(result.current.messages).toEqual([question, answer]);
      expect(result.current.turnFailure).toBeNull();
    });

    it('does not tell the user to send the question again after a timeout', async () => {
      api.getCopilotTurn.mockResolvedValue(
        state('FAILED', { errorCode: 'COPILOT_TIMEOUT' }),
      );

      const { result } = await open();

      expect(result.current.turnFailure?.message).toContain('quá lâu');
      expect(result.current.turnFailure?.message).not.toContain('gửi lại');
    });

    it('replaces the partial answer instead of adding to it', async () => {
      api.getCopilotConversationMessages.mockResolvedValue({ items: [] });
      const { result } = await open();
      api.getCopilotTurn.mockResolvedValueOnce(state('FAILED'));
      api.streamCopilotMessage.mockImplementation(
        sends(
          { type: 'delta', text: 'Nửa câu' },
          { type: 'error', errorCode: 'X', message: 'Lỗi.' },
        ),
      );
      await act(() => result.current.send('Ai còn nợ?'));
      await flush();
      let finish = () => {};
      api.streamCopilotTurn.mockImplementation(async (...args) => {
        const emit = args[3] as Emit;
        args[5]?.();
        emit({ type: 'delta', text: 'An Phát' });
        await new Promise<void>((resolve) => {
          finish = () => {
            emit(done);
            resolve();
          };
        });
      });

      act(() => result.current.continueTurn());
      await flush();

      expect(result.current.streamingContent).toBe('An Phát');
      expect(result.current.messages.map((m) => m.content)).toEqual([
        'Ai còn nợ?',
      ]);
      await act(async () => finish());
      expect(result.current.messages.map((m) => m.content)).toEqual([
        'Ai còn nợ?',
        answer.content,
      ]);
      expect(result.current.streamingContent).toBe('');
    });

    it('sends one request for two quick clicks', async () => {
      api.getCopilotTurn.mockResolvedValueOnce(state('FAILED'));
      const { result } = await open();

      act(() => {
        result.current.continueTurn();
        result.current.continueTurn();
      });
      await flush();

      expect(api.streamCopilotTurn).toHaveBeenCalledTimes(1);
    });

    it('lets a new question replace the old turn', async () => {
      api.getCopilotTurn.mockResolvedValueOnce(state('FAILED'));
      const { result } = await open();
      api.streamCopilotMessage.mockImplementation(sends(done));

      await act(() => result.current.send('Câu mới'));
      await flush();

      expect(api.streamCopilotMessage).toHaveBeenCalled();
      expect(result.current.turnAction).toBeNull();
      expect(result.current.turnFailure).toBeNull();
    });

    it('keeps "Tiếp tục" working when the quota is used up', async () => {
      api.getCopilotTurn.mockResolvedValue(state('FAILED'));
      const { result } = await open();
      api.streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError('Hết lượt.', 402, 'PLAN_LIMIT_EXCEEDED'),
      );
      await act(() => result.current.send('Câu mới'));
      await flush();

      expect(result.current.quotaExceededMessage).toBe('Hết lượt.');
      expect(result.current.turnAction).toBe('resume');
      act(() => result.current.continueTurn());
      await flush();
      expect(api.streamCopilotTurn).toHaveBeenCalledTimes(1);
    });

    it('takes back a question refused because a turn is running', async () => {
      const { result } = await open();
      api.getCopilotTurn.mockResolvedValue(state('RUNNING'));
      api.streamCopilotMessage.mockRejectedValue(refusal('TURN_RUNNING'));

      let accepted: boolean | undefined;
      await act(async () => {
        accepted = await result.current.send('Câu mới');
      });
      await flush();

      expect(accepted).toBe(false);
      expect(result.current.messages).toEqual([question]);
      expect(result.current.isTurnRunning).toBe(true);
    });
  });

  describe('a refused continue', () => {
    async function refused(reason: string, after: CopilotTurnState) {
      api.getCopilotConversationMessages.mockResolvedValue({
        items: [question],
      });
      api.getCopilotTurn
        .mockResolvedValueOnce(state('FAILED'))
        .mockResolvedValue(after);
      api.streamCopilotTurn.mockRejectedValueOnce(refusal(reason));
      const hook = await open();
      act(() => hook.result.current.continueTurn());
      await flush();
      return hook;
    }

    it('TURN_RUNNING: polls', async () => {
      const { result } = await refused('TURN_RUNNING', state('RUNNING'));

      expect(result.current.isTurnRunning).toBe(true);
    });

    it('TURN_NEEDS_USER: offers "Tiếp tục" and does not resume by itself', async () => {
      const { result } = await refused(
        'TURN_NEEDS_USER',
        state('CRASHED', { canAutoResume: true }),
      );

      expect(result.current.turnAction).toBe('resume');
      expect(api.streamCopilotTurn).toHaveBeenCalledTimes(1);
    });

    it('TURN_EXPIRED: offers "Chạy lại"', async () => {
      const { result } = await refused('TURN_EXPIRED', state('EXPIRED'));

      expect(result.current.turnAction).toBe('rerun');
    });

    it('TURN_ROLE_CHANGED: says the question must be asked again', async () => {
      const { result } = await refused('TURN_ROLE_CHANGED', state('CANCELLED'));

      expect(result.current.turnFailure?.message).toContain(
        'Quyền của bạn đã thay đổi',
      );
      expect(result.current.turnAction).toBeNull();
    });
  });

  describe('leaving', () => {
    it('stops polling on a switch without cancelling the turn on the server', async () => {
      api.getCopilotTurn.mockImplementation(async (id: string) =>
        id === 'c1' ? state('RUNNING') : null,
      );
      const { result, rerender } = await open();

      rerender({ id: 'c2' });
      await flush(6_000);

      expect(api.getCopilotTurn.mock.calls).toEqual([['c1'], ['c2']]);
      expect(api.stopCopilotTurn).not.toHaveBeenCalled();
      expect(result.current.isSending).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('stops polling on unmount without cancelling the turn', async () => {
      api.getCopilotTurn.mockResolvedValue(state('RUNNING'));
      const { unmount } = await open();

      unmount();

      expect(vi.getTimerCount()).toBe(0);
      expect(api.stopCopilotTurn).not.toHaveBeenCalled();
    });

    it('ignores a late answer for the old conversation', async () => {
      let answerOld = () => {};
      api.getCopilotTurn.mockImplementation((id: string) =>
        id === 'c1'
          ? new Promise((resolve) => {
              answerOld = () => resolve(state('FAILED'));
            })
          : Promise.resolve(null),
      );
      const { result, rerender } = await open();
      rerender({ id: 'c2' });
      await flush();

      await act(async () => answerOld());

      expect(result.current.turnAction).toBeNull();
      expect(result.current.turnFailure).toBeNull();
    });

    it('does not stop the server turn of a resume it walks away from', async () => {
      api.getCopilotTurn
        .mockResolvedValueOnce(state('CRASHED', { canAutoResume: true }))
        .mockResolvedValue(null);
      let signal: AbortSignal | undefined;
      api.streamCopilotTurn.mockImplementation((...args) => {
        signal = args[4] as AbortSignal;
        return new Promise<void>(() => {});
      });
      const { rerender } = await open();

      rerender({ id: 'c2' });
      await flush();

      expect(signal?.aborted).toBe(true);
      expect(api.stopCopilotTurn).not.toHaveBeenCalled();
    });
  });
});
