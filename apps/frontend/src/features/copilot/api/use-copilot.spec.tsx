import { act, renderHook, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  streamCopilotMessage,
  confirmCopilotAction,
  confirmCopilotActionsBatch,
  cancelCopilotAction,
  getCopilotConversationMessages,
  stopCopilotTurn,
  getCopilotTurn,
} = vi.hoisted(() => ({
  // No turn to follow: the specs of #582 are in use-copilot.turn.spec.tsx.
  getCopilotTurn: vi.fn(async () => null),
  streamCopilotMessage: vi.fn(),
  confirmCopilotAction: vi.fn(),
  confirmCopilotActionsBatch: vi.fn(),
  cancelCopilotAction: vi.fn(),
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
    streamCopilotMessage: (...args: unknown[]) => streamCopilotMessage(...args),
    confirmCopilotAction: (...args: unknown[]) => confirmCopilotAction(...args),
    confirmCopilotActionsBatch: (...args: unknown[]) =>
      confirmCopilotActionsBatch(...args),
    cancelCopilotAction: (...args: unknown[]) => cancelCopilotAction(...args),
    getCopilotConversationMessages: (...args: unknown[]) =>
      getCopilotConversationMessages(...args),
    stopCopilotTurn: (...args: unknown[]) => stopCopilotTurn(...args),
    getCopilotTurn: () => getCopilotTurn(),
    streamCopilotTurn: vi.fn(),
  };
});

import type { CopilotPendingAction } from '../types';
import { CopilotStreamRequestError } from './copilot-api';
import { useCopilotChat } from './use-copilot';

describe('useCopilotChat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    streamCopilotMessage.mockReset();
    getCopilotConversationMessages.mockReset();
    stopCopilotTurn.mockReset();
    stopCopilotTurn.mockResolvedValue({ stopped: true });
    getCopilotConversationMessages.mockResolvedValue({ items: [] });
  });

  it('loads the conversation history when switching to an existing conversation', async () => {
    getCopilotConversationMessages.mockResolvedValue({
      items: [
        {
          id: 'm1',
          role: 'USER',
          content: 'Câu hỏi cũ',
          createdAt: '2026-08-09T00:00:00Z',
        },
        {
          id: 'm2',
          role: 'ASSISTANT',
          content: 'Câu trả lời cũ',
          createdAt: '2026-08-09T00:00:01Z',
        },
      ],
    });
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));

    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(getCopilotConversationMessages).toHaveBeenCalledWith(
      'conversation-1',
    );
    expect(result.current.messages[0]).toMatchObject({
      content: 'Câu hỏi cũ',
    });
  });

  describe('batch pending actions (#548)', () => {
    const batchAction = (id: string): CopilotPendingAction => ({
      id,
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: `draft-${id}`, receivableId: 'rec-1' },
      receivableLabel: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    });

    beforeEach(() => {
      confirmCopilotActionsBatch.mockReset();
    });

    it('restores a batch from history into batch state', async () => {
      const first = batchAction('action-1');
      const second = batchAction('action-2');
      getCopilotConversationMessages.mockResolvedValue({
        items: [],
        pendingAction: first,
        pendingActions: [first, second],
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await waitFor(() =>
        expect(result.current.batchPendingActions).toEqual([first, second]),
      );
      expect(result.current.pendingAction).toBeNull();
      expect(result.current.blockedByPendingAction).toBe(true);
    });

    it('routes a one-item batch turn result to batch state', async () => {
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      act(() => {
        result.current.applyTurnResult({
          message: {
            id: 'm-batch',
            role: 'ASSISTANT',
            content: 'Đã chuẩn bị bản nháp.',
            createdAt: new Date().toISOString(),
          },
          pendingAction: null,
          pendingActions: [batchAction('action-1')],
        });
      });

      expect(result.current.batchPendingActions).toHaveLength(1);
      expect(result.current.pendingAction).toBeNull();
    });

    it('keeps failed items with their reasons after a partial batch confirm', async () => {
      const first = batchAction('action-1');
      const second = batchAction('action-2');
      getCopilotConversationMessages.mockResolvedValue({
        items: [],
        pendingAction: first,
        pendingActions: [first, second],
      });
      confirmCopilotActionsBatch.mockResolvedValue({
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
            errorCode: 'CONFLICT',
            message: 'Đề xuất gửi email đã hết hạn.',
          },
        ],
        succeeded: 1,
        failed: 1,
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(result.current.batchPendingActions).toHaveLength(2),
      );

      await act(async () => {
        await result.current.confirmBatchPendingActions([
          'action-1',
          'action-2',
        ]);
      });

      expect(result.current.batchPendingActions).toEqual([second]);
      expect(result.current.batchItemErrors).toEqual({
        'action-2': 'Đề xuất gửi email đã hết hạn.',
      });
    });

    it('reuses the same idempotency key when retrying the same batch selection', async () => {
      const first = batchAction('action-1');
      getCopilotConversationMessages.mockResolvedValue({
        items: [],
        pendingAction: null,
        pendingActions: [first, batchAction('action-2')],
      });
      confirmCopilotActionsBatch
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValue({
          results: [],
          succeeded: 0,
          failed: 0,
        });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(result.current.batchPendingActions).toHaveLength(2),
      );

      await act(async () => {
        await result.current.confirmBatchPendingActions([
          'action-1',
          'action-2',
        ]);
      });
      await act(async () => {
        await result.current.confirmBatchPendingActions([
          'action-2',
          'action-1',
        ]);
      });

      const keys = confirmCopilotActionsBatch.mock.calls.map((call) => call[1]);
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBeTruthy();
      expect(keys[1]).toBe(keys[0]);
    });
  });

  it('reports isLoadingHistory as true only while a conversation is being fetched', async () => {
    let resolveLoad: (page: { items: never[] }) => void = () => {};
    getCopilotConversationMessages.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveLoad = resolve;
      }),
    );
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));

    expect(result.current.isLoadingHistory).toBe(true);

    await act(async () => {
      resolveLoad({ items: [] });
      await Promise.resolve();
    });

    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
  });

  it('clears messages and loads the new conversation when conversationId changes', async () => {
    getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
    const { result, rerender } = renderHook(
      ({ conversationId }) => useCopilotChat(true, conversationId),
      { initialProps: { conversationId: 'conversation-1' } },
    );
    await waitFor(() =>
      expect(getCopilotConversationMessages).toHaveBeenCalledWith(
        'conversation-1',
      ),
    );

    getCopilotConversationMessages.mockResolvedValueOnce({
      items: [
        {
          id: 'm3',
          role: 'USER',
          content: 'Câu hỏi khác',
          createdAt: '2026-08-09T00:00:00Z',
        },
      ],
    });
    rerender({ conversationId: 'conversation-2' });

    await waitFor(() => expect(result.current.messages).toHaveLength(1));
    expect(result.current.messages[0]).toMatchObject({
      content: 'Câu hỏi khác',
    });
    expect(getCopilotConversationMessages).toHaveBeenCalledWith(
      'conversation-2',
    );
  });

  it('accumulates delta events into streamingContent, then commits the done message', async () => {
    let fireDone: () => void = () => {};
    streamCopilotMessage.mockImplementation(
      async (_id, _content, onEvent) =>
        new Promise<void>((resolve) => {
          onEvent({ type: 'delta', text: 'Xin' });
          onEvent({ type: 'delta', text: ' chào' });
          fireDone = () => {
            onEvent({
              type: 'done',
              data: {
                message: {
                  id: 'm1',
                  role: 'ASSISTANT',
                  content: 'Xin chào',
                  createdAt: '2026-08-09T00:00:00Z',
                },
                pendingAction: null,
              },
            });
            resolve();
          };
        }),
    );
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));

    let sendPromise: Promise<boolean>;
    act(() => {
      sendPromise = result.current.send('Xin chào');
    });
    expect(result.current.streamingContent).toBe('Xin chào');

    act(() => fireDone());

    // The done message now carries the text. Keeping the streaming bubble up
    // renders the same answer twice until the stream closes.
    expect(result.current.streamingContent).toBe('');
    expect(result.current.messages.at(-1)).toMatchObject({
      role: 'ASSISTANT',
      content: 'Xin chào',
    });
    await act(async () => {
      await sendPromise;
    });
  });

  it('locks sending and rolls back the optimistic message when the plan quota is exceeded', async () => {
    streamCopilotMessage.mockRejectedValue(
      new CopilotStreamRequestError(
        'Đã đạt giới hạn gói FREE; vui lòng nâng cấp để tiếp tục.',
        402,
        'PLAN_LIMIT_EXCEEDED',
      ),
    );
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

    await act(async () => {
      await result.current.send('Câu hỏi thừa quota');
    });

    expect(result.current.quotaExceededMessage).toBe(
      'Đã đạt giới hạn gói FREE; vui lòng nâng cấp để tiếp tục.',
    );
    expect(result.current.messages).toHaveLength(0);

    streamCopilotMessage.mockClear();
    await act(async () => {
      await result.current.send('Thử lại');
    });
    expect(streamCopilotMessage).not.toHaveBeenCalled();
  });

  it('stop() aborts the in-flight stream without throwing an unhandled error', async () => {
    let rejectStream: (reason: unknown) => void = () => {};
    streamCopilotMessage.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectStream = reject;
        }),
    );
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));

    let sendPromise: Promise<boolean>;
    act(() => {
      sendPromise = result.current.send('Câu hỏi dài');
    });
    act(() => {
      result.current.stop();
      rejectStream(new DOMException('aborted', 'AbortError'));
    });

    await act(async () => {
      await sendPromise;
    });
    expect(result.current.isSending).toBe(false);
  });

  it('keeps the streamed-so-far text as a partial message when aborted mid-stream', async () => {
    let rejectStream: (reason: unknown) => void = () => {};
    let capturedOnEvent: ((event: unknown) => void) | null = null;
    streamCopilotMessage.mockImplementation(
      (
        _id: string,
        _content: string,
        onEvent: (event: unknown) => void,
        _signal: AbortSignal,
        onAccepted?: () => void,
      ) => {
        onAccepted?.();
        return new Promise((_resolve, reject) => {
          capturedOnEvent = onEvent;
          rejectStream = reject;
        });
      },
    );
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));

    let sendPromise: Promise<boolean>;
    act(() => {
      sendPromise = result.current.send('Câu hỏi dài');
    });
    act(() => {
      capturedOnEvent?.({ type: 'delta', text: 'Đang trả lời' });
    });
    act(() => {
      result.current.stop();
      rejectStream(new DOMException('aborted', 'AbortError'));
    });

    await act(async () => {
      await sendPromise;
    });

    expect(result.current.streamingContent).toBe('');
    expect(result.current.messages.at(-1)).toMatchObject({
      role: 'ASSISTANT',
      content: 'Đang trả lời',
      isPartial: true,
    });
  });

  it('does not append the streamed text twice when Stop follows a done event', async () => {
    let rejectStream: (reason: unknown) => void = () => {};
    let capturedOnEvent: ((event: unknown) => void) | null = null;
    streamCopilotMessage.mockImplementation(
      (
        _id: string,
        _content: string,
        onEvent: (event: unknown) => void,
        _signal: AbortSignal,
        onAccepted?: () => void,
      ) => {
        onAccepted?.();
        capturedOnEvent = onEvent;
        return new Promise((_resolve, reject) => {
          rejectStream = reject;
        });
      },
    );
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));

    let sendPromise: Promise<boolean>;
    act(() => {
      sendPromise = result.current.send('Câu hỏi dài');
    });
    act(() => {
      capturedOnEvent?.({ type: 'delta', text: 'Đang trả lời' });
      capturedOnEvent?.({
        type: 'done',
        data: {
          message: {
            id: 'm1',
            role: 'ASSISTANT',
            content: 'Đang trả lời',
            createdAt: '2026-08-09T00:00:00Z',
          },
          pendingAction: null,
        },
      });
    });
    act(() => {
      result.current.stop();
      rejectStream(new DOMException('aborted', 'AbortError'));
    });

    await act(async () => {
      await sendPromise;
    });

    const assistantMessages = result.current.messages.filter(
      (message) => message.role === 'ASSISTANT',
    );
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0]).toMatchObject({ id: 'm1' });
    expect(assistantMessages[0].isPartial).toBeUndefined();
  });

  it('reports whether a conversation is still the live one', async () => {
    const { result, rerender } = renderHook(
      ({ conversationId }) => useCopilotChat(true, conversationId),
      { initialProps: { conversationId: 'conversation-a' } },
    );
    expect(result.current.isActiveConversation('conversation-a')).toBe(true);

    getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
    await act(async () => {
      rerender({ conversationId: 'conversation-b' });
    });
    expect(result.current.isActiveConversation('conversation-a')).toBe(false);
    expect(result.current.isActiveConversation('conversation-b')).toBe(true);
  });

  it('does not add a partial message when aborted before any delta arrived', async () => {
    let rejectStream: (reason: unknown) => void = () => {};
    streamCopilotMessage.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectStream = reject;
        }),
    );
    const { result } = renderHook(() => useCopilotChat(true, 'conversation-1'));

    let sendPromise: Promise<boolean>;
    act(() => {
      sendPromise = result.current.send('Câu hỏi dài');
    });
    act(() => {
      result.current.stop();
      rejectStream(new DOMException('aborted', 'AbortError'));
    });

    await act(async () => {
      await sendPromise;
    });

    expect(
      result.current.messages.filter((message) => message.role === 'ASSISTANT'),
    ).toEqual([]);
  });

  it('reports the turn as complete when the stream is aborted mid-answer', async () => {
    let rejectStream: (reason: unknown) => void = () => {};
    streamCopilotMessage.mockImplementation(
      (
        _id: string,
        _content: string,
        _onEvent: (event: unknown) => void,
        _signal: AbortSignal,
        onAccepted?: () => void,
      ) => {
        onAccepted?.();
        return new Promise((_resolve, reject) => {
          rejectStream = reject;
        });
      },
    );
    const onTurnComplete = vi.fn();
    const { result } = renderHook(() =>
      useCopilotChat(true, 'conversation-1', { onTurnComplete }),
    );

    let sendPromise: Promise<boolean>;
    act(() => {
      sendPromise = result.current.send('Câu hỏi dài');
    });
    act(() => {
      result.current.stop();
      rejectStream(new DOMException('aborted', 'AbortError'));
    });

    await act(async () => {
      await sendPromise;
    });

    expect(onTurnComplete).toHaveBeenCalledTimes(1);
  });

  it('does not report a turn that was rejected before it was persisted', async () => {
    streamCopilotMessage.mockRejectedValue(
      new CopilotStreamRequestError(
        'Câu hỏi không hợp lệ.',
        400,
        'VALIDATION_ERROR',
      ),
    );
    const onTurnComplete = vi.fn();
    const { result } = renderHook(() =>
      useCopilotChat(true, 'conversation-1', { onTurnComplete }),
    );

    await act(async () => {
      await result.current.send('Câu hỏi dài');
    });

    expect(onTurnComplete).not.toHaveBeenCalled();
  });

  describe('pending action expiry', () => {
    const PENDING_ACTION = {
      id: 'pa1',
      actionType: 'SEND_REMINDER_EMAIL',
      status: 'PENDING',
      payload: { draftId: 'd1', receivableId: 'r1' },
      receivableLabel: null,
      createdAt: '2026-08-09T00:00:00Z',
      resolvedAt: null,
    };

    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      // The fixture's createdAt is 2026-08-09; start just after it so the
      // proposal is live, then let each test move the clock.
      vi.setSystemTime(new Date('2026-08-09T00:05:00Z'));
      confirmCopilotAction.mockReset();
      cancelCopilotAction.mockReset();
      vi.mocked(toast.info).mockReset();
      vi.mocked(toast.error).mockReset();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    function sendWithPendingAction() {
      streamCopilotMessage.mockImplementation(
        async (_id, _content, onEvent) => {
          onEvent({
            type: 'done',
            data: {
              message: {
                id: 'm1',
                role: 'ASSISTANT',
                content: 'Đã soạn đề xuất.',
                createdAt: '2026-08-09T00:00:00Z',
              },
              pendingAction: PENDING_ACTION,
            },
          });
        },
      );
    }

    it('clears an expired pending action, toasts, and unblocks sending', async () => {
      sendWithPendingAction();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      expect(result.current.pendingAction).not.toBeNull();
      expect(result.current.blockedByPendingAction).toBe(true);

      await act(async () => {
        vi.advanceTimersByTime(10 * 60 * 1000 + 1);
      });

      expect(result.current.pendingAction).toBeNull();
      expect(result.current.blockedByPendingAction).toBe(false);
      expect(toast.info).toHaveBeenCalledWith(
        'Email nhắc thanh toán đã hết thời gian chờ xác nhận.',
      );

      streamCopilotMessage.mockClear();
      await act(async () => {
        await result.current.send('Câu hỏi tiếp theo');
      });
      expect(streamCopilotMessage).toHaveBeenCalledTimes(1);
    });

    it('clears a pending action that is already expired when set', async () => {
      vi.setSystemTime(new Date('2026-08-09T00:30:00Z'));
      sendWithPendingAction();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });

      expect(result.current.pendingAction).toBeNull();
      expect(toast.info).toHaveBeenCalledWith(
        'Email nhắc thanh toán đã hết thời gian chờ xác nhận.',
      );
    });

    it('shows the in-chat notice when the pending action times out', async () => {
      sendWithPendingAction();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });

      await act(async () => {
        vi.advanceTimersByTime(10 * 60 * 1000 + 1);
      });

      expect(result.current.pendingAction).toBeNull();
      expect(result.current.pendingActionNotice).toBe(
        'Email chờ đã hết hạn. Hãy yêu cầu Copilot soạn lại.',
      );
    });

    it('shows the notice instead of a card when history restores an expired proposal', async () => {
      getCopilotConversationMessages.mockResolvedValue({
        items: [],
        pendingAction: { ...PENDING_ACTION, status: 'EXPIRED' },
        pendingActions: [],
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      expect(result.current.pendingAction).toBeNull();
      expect(result.current.pendingActionNotice).toBe(
        'Email chờ đã hết hạn. Hãy yêu cầu Copilot soạn lại.',
      );
    });

    it('drops the notice once a new proposal arrives', async () => {
      getCopilotConversationMessages.mockResolvedValue({
        items: [],
        pendingAction: { ...PENDING_ACTION, status: 'EXPIRED' },
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(result.current.pendingActionNotice).not.toBeNull(),
      );

      sendWithPendingAction();
      await act(async () => {
        await result.current.send('Soạn lại email nhắc');
      });

      expect(result.current.pendingAction).not.toBeNull();
      expect(result.current.pendingActionNotice).toBeNull();
    });

    it('shows the notice when confirm reports the proposal expired', async () => {
      sendWithPendingAction();
      confirmCopilotAction.mockRejectedValue({
        response: {
          status: 409,
          data: {
            errorCode: 'CONFLICT',
            message: 'Đề xuất gửi email đã hết hạn.',
            details: { reason: 'EXPIRED' },
          },
        },
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      await act(async () => {
        await result.current.confirm();
      });

      expect(result.current.pendingAction).toBeNull();
      expect(result.current.pendingActionNotice).toBe(
        'Email chờ đã hết hạn. Hãy yêu cầu Copilot soạn lại.',
      );
    });

    it('clears the pending action when confirm reports it is no longer pending', async () => {
      sendWithPendingAction();
      confirmCopilotAction.mockRejectedValue({
        response: {
          status: 409,
          data: {
            errorCode: 'CONFLICT',
            message: 'Email nhắc thanh toán đã hết thời gian chờ xác nhận.',
          },
        },
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      await act(async () => {
        await result.current.confirm();
      });

      expect(result.current.pendingAction).toBeNull();
      expect(toast.info).toHaveBeenCalledWith(
        'Email nhắc thanh toán không còn hiệu lực. Vui lòng kiểm tra lại.',
      );
    });

    it('keeps the pending action when confirm fails for another reason', async () => {
      sendWithPendingAction();
      confirmCopilotAction.mockRejectedValue({
        response: {
          status: 500,
          data: { errorCode: 'INTERNAL_SERVER_ERROR', message: 'Lỗi.' },
        },
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      await act(async () => {
        await result.current.confirm();
      });

      expect(result.current.pendingAction).not.toBeNull();
      expect(toast.error).toHaveBeenCalledWith(
        'Không thể gửi email nhắc thanh toán.',
      );
    });

    it('leaves the next conversation pending action alone when a confirm resolves late', async () => {
      sendWithPendingAction();
      let resolveConfirm: () => void = () => {};
      confirmCopilotAction.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveConfirm = () => resolve({ reminderExecutionId: 'r1' });
          }),
      );
      const NEXT_ACTION = {
        id: 'pa2',
        actionType: 'SEND_REMINDER_EMAIL',
        status: 'PENDING',
        payload: { draftId: 'd2', receivableId: 'r2' },
        receivableLabel: null,
        createdAt: new Date().toISOString(),
        resolvedAt: null,
      };
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-a' } },
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });

      let confirmPromise: Promise<void>;
      act(() => {
        confirmPromise = result.current.confirm();
      });

      getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
      rerender({ conversationId: 'conversation-b' });
      // Conversation B has its own fresh proposal to resolve.
      act(() => {
        streamCopilotMessage.mockImplementationOnce(
          async (_id, _content, onEvent, _signal, onAccepted?: () => void) => {
            onAccepted?.();
            onEvent({
              type: 'done',
              data: {
                message: {
                  id: 'm2',
                  role: 'ASSISTANT',
                  content: 'Đã soạn đề xuất khác.',
                  createdAt: new Date().toISOString(),
                },
                pendingAction: NEXT_ACTION,
              },
            });
          },
        );
      });
      await act(async () => {
        await result.current.send('Soạn email nhắc lần hai');
      });
      expect(result.current.pendingAction?.id).toBe('pa2');

      await act(async () => {
        resolveConfirm();
        await confirmPromise;
      });

      expect(result.current.pendingAction?.id).toBe('pa2');
      expect(result.current.busy).toBe(false);
      expect(result.current.busyAction).toBeNull();
    });

    it('does not show the expiry notice in another conversation when a confirm resolves late', async () => {
      sendWithPendingAction();
      let rejectConfirm: (error: unknown) => void = () => {};
      confirmCopilotAction.mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            rejectConfirm = reject;
          }),
      );
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-a' } },
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });

      let confirmPromise: Promise<void>;
      act(() => {
        confirmPromise = result.current.confirm();
      });

      getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
      rerender({ conversationId: 'conversation-b' });

      await act(async () => {
        rejectConfirm({
          response: {
            status: 409,
            data: {
              errorCode: 'CONFLICT',
              message: 'Đề xuất gửi email đã hết hạn.',
              details: { reason: 'EXPIRED' },
            },
          },
        });
        await confirmPromise;
      });

      expect(result.current.pendingActionNotice).toBeNull();
    });

    it('does not carry a busy action into the next conversation', async () => {
      sendWithPendingAction();
      const resolvers: Array<() => void> = [];
      confirmCopilotAction.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolvers.push(() => resolve({ reminderExecutionId: 'r1' }));
          }),
      );
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-a' } },
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      let confirmA: Promise<void>;
      act(() => {
        confirmA = result.current.confirm();
      });
      expect(result.current.busyAction).toBe('confirm');

      getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
      rerender({ conversationId: 'conversation-b' });
      expect(result.current.busyAction).toBeNull();
      expect(result.current.busy).toBe(false);

      // B has its own proposal, and its own in-flight confirm.
      streamCopilotMessage.mockImplementationOnce(
        async (_id, _content, onEvent, _signal, onAccepted?: () => void) => {
          onAccepted?.();
          onEvent({
            type: 'done',
            data: {
              message: {
                id: 'm2',
                role: 'ASSISTANT',
                content: 'Đã soạn đề xuất khác.',
                createdAt: new Date().toISOString(),
              },
              pendingAction: {
                id: 'pa2',
                actionType: 'SEND_REMINDER_EMAIL',
                status: 'PENDING',
                payload: { draftId: 'd2', receivableId: 'r2' },
                receivableLabel: null,
                createdAt: new Date().toISOString(),
                resolvedAt: null,
              },
            },
          });
        },
      );
      await act(async () => {
        await result.current.send('Soạn email nhắc lần hai');
      });
      let confirmB: Promise<void>;
      act(() => {
        confirmB = result.current.confirm();
      });
      expect(result.current.busyAction).toBe('confirm');

      // A settling must not clear B's in-flight state.
      await act(async () => {
        resolvers[0]();
        await confirmA;
      });
      expect(result.current.busyAction).toBe('confirm');
      expect(result.current.pendingAction?.id).toBe('pa2');

      await act(async () => {
        resolvers[1]();
        await confirmB;
      });
      expect(result.current.busyAction).toBeNull();
    });

    it('reports which action is running while it is busy', async () => {
      sendWithPendingAction();
      let resolveConfirm: () => void = () => {};
      confirmCopilotAction.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveConfirm = () => resolve({ reminderExecutionId: 'r1' });
          }),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      expect(result.current.busyAction).toBeNull();

      let confirmPromise: Promise<void>;
      act(() => {
        confirmPromise = result.current.confirm();
      });
      expect(result.current.busy).toBe(true);
      expect(result.current.busyAction).toBe('confirm');

      await act(async () => {
        resolveConfirm();
        await confirmPromise;
      });
      expect(result.current.busy).toBe(false);
      expect(result.current.busyAction).toBeNull();
    });

    it('scopes a busy confirm to its own proposal', async () => {
      sendWithPendingAction();
      let resolveConfirmA: () => void = () => {};
      confirmCopilotAction.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveConfirmA = () => resolve({ reminderExecutionId: 'r1' });
          }),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      let confirmA: Promise<void>;
      act(() => {
        confirmA = result.current.confirm();
      });
      expect(result.current.busyAction).toBe('confirm');

      // A expires while its confirm is still in flight, then B arrives.
      await act(async () => {
        vi.advanceTimersByTime(10 * 60 * 1000 + 1);
      });
      expect(result.current.pendingAction).toBeNull();
      streamCopilotMessage.mockImplementation(
        async (_id, _content, onEvent) => {
          onEvent({
            type: 'done',
            data: {
              message: {
                id: 'm2',
                role: 'ASSISTANT',
                content: 'Đã soạn đề xuất khác.',
                createdAt: '2026-08-09T00:00:00Z',
              },
              pendingAction: {
                ...PENDING_ACTION,
                id: 'pa2',
                // Fresh, or the TTL timer would expire it on arrival.
                createdAt: new Date().toISOString(),
              },
            },
          });
        },
      );
      await act(async () => {
        await result.current.send('Soạn email khác');
      });
      expect(result.current.pendingAction?.id).toBe('pa2');

      // A's progress must not surface on B, and B must be resolvable.
      expect(result.current.busy).toBe(false);
      expect(result.current.busyAction).toBeNull();
      confirmCopilotAction.mockResolvedValue({ reminderExecutionId: 'r2' });
      await act(async () => {
        await result.current.confirm();
      });
      expect(confirmCopilotAction).toHaveBeenLastCalledWith('pa2');

      // A settling later must not disturb B's already-idle state.
      await act(async () => {
        resolveConfirmA();
        await confirmA;
      });
      expect(result.current.busyAction).toBeNull();
    });

    it('reports cancel as the running action', async () => {
      sendWithPendingAction();
      let resolveCancel: () => void = () => {};
      cancelCopilotAction.mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveCancel = () => resolve(PENDING_ACTION);
          }),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });

      let cancelPromise: Promise<void>;
      act(() => {
        cancelPromise = result.current.cancel();
      });
      expect(result.current.busyAction).toBe('cancel');

      await act(async () => {
        resolveCancel();
        await cancelPromise;
      });
      expect(result.current.busyAction).toBeNull();
    });

    it('clears the pending action when cancel reports it is no longer pending', async () => {
      sendWithPendingAction();
      cancelCopilotAction.mockRejectedValue({
        response: {
          status: 409,
          data: {
            errorCode: 'CONFLICT',
            message: 'Đề xuất gửi email đã được xử lý.',
          },
        },
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });
      await act(async () => {
        await result.current.cancel();
      });

      expect(result.current.pendingAction).toBeNull();
      expect(toast.info).toHaveBeenCalledWith(
        'Email nhắc thanh toán không còn hiệu lực. Vui lòng kiểm tra lại.',
      );
    });

    it('does not expire a pending action whose createdAt cannot be parsed', async () => {
      sendWithPendingAction();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      streamCopilotMessage.mockImplementation(
        async (_id, _content, onEvent) => {
          onEvent({
            type: 'done',
            data: {
              message: {
                id: 'm1',
                role: 'ASSISTANT',
                content: 'Đã soạn đề xuất.',
                createdAt: '2026-08-09T00:00:00Z',
              },
              pendingAction: { ...PENDING_ACTION, createdAt: 'not-a-date' },
            },
          });
        },
      );
      await act(async () => {
        await result.current.send('Soạn email nhắc');
      });

      await act(async () => {
        vi.advanceTimersByTime(60 * 60 * 1000);
      });

      expect(result.current.pendingAction).not.toBeNull();
      expect(toast.info).not.toHaveBeenCalledWith(
        'Email nhắc thanh toán đã hết thời gian chờ xác nhận.',
      );
    });
  });

  describe('send result', () => {
    it('resolves true when the stream is accepted', async () => {
      streamCopilotMessage.mockImplementation(
        async (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      let accepted = false;
      await act(async () => {
        accepted = await result.current.send('Câu hỏi');
      });

      expect(accepted).toBe(true);
    });

    it('resolves false when the request is rejected before it is accepted', async () => {
      streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError(
          'Câu hỏi không hợp lệ.',
          400,
          'VALIDATION_ERROR',
        ),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Câu hỏi');
      });

      expect(accepted).toBe(false);
    });

    it('resolves false when the network fails and the history lacks the question', async () => {
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Câu hỏi');
      });

      expect(accepted).toBe(false);
    });

    it('drops the optimistic question when the request never reached the server', async () => {
      streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError(
          'Câu hỏi không hợp lệ.',
          400,
          'VALIDATION_ERROR',
        ),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Câu hỏi bị mất');
      });

      // The page hands the question back to the composer, so keeping the
      // bubble would show the same question twice.
      expect(result.current.messages).toEqual([]);
    });

    it('resolves true when the user aborts after the stream was accepted', async () => {
      let rejectStream: (reason: unknown) => void = () => {};
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          return new Promise((_resolve, reject) => {
            rejectStream = reject;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        result.current.stop();
        rejectStream(new DOMException('aborted', 'AbortError'));
      });

      let accepted = false;
      await act(async () => {
        accepted = await sendPromise;
      });
      expect(accepted).toBe(true);
    });
  });

  describe('a transport failure before the response headers', () => {
    it('keeps a question the server persisted even though no response arrived', async () => {
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages
        .mockResolvedValueOnce({ items: [] })
        .mockResolvedValue({
          items: [
            {
              id: 'u1',
              role: 'USER',
              content: 'Phân tích công nợ',
              createdAt: '2026-08-09T00:00:00Z',
            },
            {
              id: 'a1',
              role: 'ASSISTANT',
              content: 'Câu trả lời cũ',
              createdAt: '2026-08-09T00:00:01Z',
            },
          ],
        });
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let accepted = false;
      await act(async () => {
        accepted = await result.current.send('Phân tích công nợ');
      });

      // The backend persists the question before it flushes headers, so this
      // turn was counted: the page must not hand the question back to resend.
      expect(accepted).toBe(true);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'u1',
        'a1',
      ]);
    });

    it('treats an absent question as unknown, never as lost', async () => {
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      const toastCalls = vi.mocked(toast.error).mock.calls.length;

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Câu hỏi bị mất');
      });

      // The write can still commit after this read, so absence proves nothing:
      // the page hands the question back and refreshes usage.
      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastCalls + 1);
    });

    it('refreshes usage when the reconcile itself fails', async () => {
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages
        .mockResolvedValueOnce({ items: [] })
        .mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Câu hỏi chưa rõ');
      });

      // Unknown outcome: usage may have been billed, but the question may also
      // be lost, so the page still hands it back.
      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      expect(toast.error).toHaveBeenCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
    });

    it('does not reconcile a rejection that proves the turn was not taken', async () => {
      streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError(
          'Câu hỏi không hợp lệ.',
          400,
          'VALIDATION_ERROR',
        ),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      await act(async () => {
        await result.current.send('Câu hỏi');
      });

      // Only the mount load: a 4xx status is the one failure that proves the
      // question never reached the database.
      expect(getCopilotConversationMessages).toHaveBeenCalledTimes(1);
    });

    it('leaves the new conversation untouched when the switch lands during the reconcile', async () => {
      const captured: { reject: (reason: unknown) => void } = {
        reject: () => {},
      };
      streamCopilotMessage.mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            captured.reject = reject;
          }),
      );
      let resolveReconcile: (page: unknown) => void = () => {};
      let loadsForA = 0;
      getCopilotConversationMessages.mockImplementation((id: unknown) => {
        if (id === 'conversation-b') {
          return Promise.resolve({
            items: [
              {
                id: 'b1',
                role: 'USER',
                content: 'Câu hỏi của B',
                createdAt: '2026-08-09T00:00:00Z',
              },
            ],
          });
        }
        loadsForA += 1;
        // First load is the mount history; the second is the reconcile, held
        // open so the switch can land while it is still in flight.
        if (loadsForA === 1) return Promise.resolve({ items: [] });
        return new Promise((resolve) => {
          resolveReconcile = resolve;
        });
      });
      const onTurnComplete = vi.fn();
      const { result, rerender } = renderHook(
        ({ conversationId }) =>
          useCopilotChat(true, conversationId, { onTurnComplete }),
        { initialProps: { conversationId: 'conversation-a' } },
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi cho A');
      });
      await act(async () => {
        captured.reject(new TypeError('Failed to fetch'));
        await Promise.resolve();
      });

      rerender({ conversationId: 'conversation-b' });
      await waitFor(() =>
        expect(result.current.messages.map((message) => message.id)).toEqual([
          'b1',
        ]),
      );

      let accepted = false;
      await act(async () => {
        resolveReconcile({
          items: [
            {
              id: 'u-a',
              role: 'USER',
              content: 'Câu hỏi cho A',
              createdAt: '2026-08-09T00:00:00Z',
            },
          ],
        });
        accepted = await sendPromise;
      });

      expect(accepted).toBe(true);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'b1',
      ]);
      expect(result.current.streamingContent).toBe('');
      expect(result.current.pendingAction).toBeNull();
      expect(result.current.isSending).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
    });
  });

  describe('a reconcile that settles after a switch', () => {
    function holdAHistory(reconcile: 'abort' | 'resolve'): {
      loads: () => number;
      resolveReconcile: (page: unknown) => void;
    } {
      let loadsForA = 0;
      let resolveReconcile: (page: unknown) => void = () => {};
      getCopilotConversationMessages.mockImplementation(
        (id: unknown, signal?: AbortSignal) => {
          if (id === 'conversation-b') {
            return Promise.resolve({
              items: [
                {
                  id: 'b1',
                  role: 'USER',
                  content: 'Câu hỏi của B',
                  createdAt: '2026-08-09T00:00:00Z',
                },
              ],
            });
          }
          loadsForA += 1;
          if (loadsForA === 1) return Promise.resolve({ items: [] });
          if (reconcile === 'resolve') {
            return new Promise((resolve) => {
              resolveReconcile = resolve;
            });
          }
          // The switch aborts the reconcile through its own signal.
          return new Promise((_resolve, reject) => {
            const abort = () =>
              reject(new DOMException('aborted', 'AbortError'));
            if (signal?.aborted) abort();
            else signal?.addEventListener('abort', abort);
          });
        },
      );
      return {
        loads: () => loadsForA,
        resolveReconcile: (page) => resolveReconcile(page),
      };
    }

    function holdSend() {
      const captured: { reject: (reason: unknown) => void } = {
        reject: () => {},
      };
      streamCopilotMessage.mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            captured.reject = reject;
          }),
      );
      return captured;
    }

    it('shows no toast for a read the switch cancelled', async () => {
      const history = holdAHistory('abort');
      const captured = holdSend();
      const onTurnComplete = vi.fn();
      const { result, rerender } = renderHook(
        ({ conversationId }) =>
          useCopilotChat(true, conversationId, { onTurnComplete }),
        { initialProps: { conversationId: 'conversation-a' } },
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      const toastCalls = vi.mocked(toast.error).mock.calls.length;

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi cho A');
      });
      await act(async () => {
        captured.reject(new TypeError('Failed to fetch'));
      });
      await waitFor(() => expect(history.loads()).toBe(2));

      rerender({ conversationId: 'conversation-b' });
      await waitFor(() =>
        expect(result.current.messages.map((message) => message.id)).toEqual([
          'b1',
        ]),
      );

      let accepted = true;
      await act(async () => {
        accepted = await sendPromise;
      });

      // The toast belongs to A's dead send and must not surface in B.
      expect(accepted).toBe(false);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'b1',
      ]);
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastCalls);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
    });

    it('shows no toast when the old send turns out to be saved after the switch', async () => {
      const history = holdAHistory('resolve');
      const captured = holdSend();
      const onTurnComplete = vi.fn();
      const { result, rerender } = renderHook(
        ({ conversationId }) =>
          useCopilotChat(true, conversationId, { onTurnComplete }),
        { initialProps: { conversationId: 'conversation-a' } },
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      const toastCalls = vi.mocked(toast.error).mock.calls.length;

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi cho A');
      });
      await act(async () => {
        captured.reject(new TypeError('Failed to fetch'));
      });
      await waitFor(() => expect(history.loads()).toBe(2));

      rerender({ conversationId: 'conversation-b' });
      await waitFor(() =>
        expect(result.current.messages.map((message) => message.id)).toEqual([
          'b1',
        ]),
      );

      let accepted = false;
      await act(async () => {
        history.resolveReconcile({
          items: [
            {
              id: 'u-a',
              role: 'USER',
              content: 'Câu hỏi cho A',
              createdAt: '2026-08-09T00:00:00Z',
            },
          ],
        });
        accepted = await sendPromise;
      });

      // The turn was taken, but the sentence still belongs to A: no history
      // swap into B and no "recorded" toast in front of the user reading B.
      expect(accepted).toBe(true);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'b1',
      ]);
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastCalls);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
    });
  });

  describe('a Stop before the server accepted the turn', () => {
    function captureStream(rejectWith: DOMException) {
      const captured: {
        reject: (reason: unknown) => void;
        signal?: AbortSignal;
      } = { reject: () => {} };
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          signal: AbortSignal,
        ) => {
          captured.signal = signal;
          return new Promise((_resolve, reject) => {
            captured.reject = (reason) => reject(reason);
            signal.addEventListener('abort', () => reject(rejectWith));
          });
        },
      );
      return captured;
    }

    // The reconcile must not reuse the stopped POST's controller: its signal is
    // already aborted, so this mock would reject before any read and every
    // saved question would look lost. Only a live signal gets an answer.
    function historyNeedsLiveSignal(
      pages: Array<{ items: Array<Record<string, unknown>> }>,
    ) {
      let call = 0;
      getCopilotConversationMessages.mockImplementation(
        (_id: unknown, signal?: AbortSignal) => {
          if (signal?.aborted) {
            return Promise.reject(new DOMException('aborted', 'AbortError'));
          }
          const page = pages[call] ?? pages.at(-1) ?? { items: [] };
          call += 1;
          return Promise.resolve(page);
        },
      );
    }

    it('hands the question back as unknown when the history does not hold it', async () => {
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      captureStream(new DOMException('aborted', 'AbortError'));
      historyNeedsLiveSignal([{ items: [] }]);

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi chưa gửi');
      });
      act(() => result.current.stop());

      let accepted = true;
      await act(async () => {
        accepted = await sendPromise;
      });

      // The POST may still commit after this read, so the page restores the
      // draft and still refreshes usage for a turn that may be billed.
      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
    });

    it('keeps the question when the history proves it was persisted', async () => {
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      captureStream(new DOMException('aborted', 'AbortError'));
      historyNeedsLiveSignal([
        {
          items: [
            {
              id: 'u1',
              role: 'USER',
              content: 'Câu hỏi đã tới',
              createdAt: '2026-08-09T00:00:00Z',
            },
          ],
        },
      ]);

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi đã tới');
      });
      act(() => result.current.stop());

      let accepted = false;
      await act(async () => {
        accepted = await sendPromise;
      });

      expect(accepted).toBe(true);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'u1',
      ]);
    });

    it('stays unknown when the history read wins the race against the write', async () => {
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      const captured = captureStream(new DOMException('aborted', 'AbortError'));
      // The POST is already on the wire; its write commits after this read, so
      // the empty page is a race, not proof that nothing was saved.
      historyNeedsLiveSignal([{ items: [] }]);

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi đang ghi');
      });
      act(() => {
        result.current.stop();
        captured.reject(new DOMException('aborted', 'AbortError'));
      });

      let accepted = true;
      await act(async () => {
        accepted = await sendPromise;
      });

      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
    });
  });

  describe('an older identical question', () => {
    const repeat = {
      id: 'u1',
      role: 'USER' as const,
      content: 'Tóm tắt công nợ',
      createdAt: '2026-08-09T00:00:00Z',
    };

    it('reports an unsaved repeat as unknown instead of persisted', async () => {
      const onTurnComplete = vi.fn();
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [repeat],
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.messages).toHaveLength(1));
      const toastCalls = vi.mocked(toast.error).mock.calls.length;

      // Offline repeat: the history returns only the first copy, so the page
      // cannot tell this send apart from never having arrived.
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [repeat],
      });

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Tóm tắt công nợ');
      });

      // Unknown still costs the draft, but the page must not claim it is saved.
      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'u1',
      ]);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastCalls + 1);
    });

    it('treats a repeat as persisted when the history holds a second copy', async () => {
      const onTurnComplete = vi.fn();
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [repeat],
      });
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.messages).toHaveLength(1));
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [
          repeat,
          {
            id: 'u2',
            role: 'USER',
            content: 'Tóm tắt công nợ',
            createdAt: '2026-08-09T00:00:05Z',
          },
        ],
      });

      let accepted = false;
      await act(async () => {
        accepted = await result.current.send('Tóm tắt công nợ');
      });

      expect(accepted).toBe(true);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'u1',
        'u2',
      ]);
    });

    it('never reports persisted when the local history was still loading', async () => {
      let resolveHistory: (page: unknown) => void = () => {};
      getCopilotConversationMessages.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveHistory = resolve;
          }),
      );
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );

      // The old copy arrives from the reconcile read while the mount load is
      // still pending, so it could be any older question, not this one.
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [repeat],
      });

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Tóm tắt công nợ');
      });

      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
      await act(async () => {
        resolveHistory({ items: [] });
      });
    });
  });

  describe('a server error after the write may have landed', () => {
    it('keeps the question when a 5xx arrives but the history holds it', async () => {
      streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError('Lỗi máy chủ.', 500),
      );
      getCopilotConversationMessages
        .mockResolvedValueOnce({ items: [] })
        .mockResolvedValueOnce({
          items: [
            {
              id: 'u1',
              role: 'USER',
              content: 'Câu hỏi đã lưu',
              createdAt: '2026-08-09T00:00:00Z',
            },
          ],
        });
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let accepted = false;
      await act(async () => {
        accepted = await result.current.send('Câu hỏi đã lưu');
      });

      expect(accepted).toBe(true);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'u1',
      ]);
    });

    it('treats a 5xx with an absent question as unknown, not lost', async () => {
      streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError('Lỗi máy chủ.', 500),
      );
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Câu hỏi bị mất');
      });

      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
    });

    it('leaves a 4xx alone and never reads the history', async () => {
      streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError(
          'Đã đạt giới hạn gói.',
          402,
          'PLAN_LIMIT_EXCEEDED',
        ),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      await act(async () => {
        await result.current.send('Câu hỏi');
      });

      // Only the mount load: a 4xx proves the write never happened.
      expect(getCopilotConversationMessages).toHaveBeenCalledTimes(1);
    });
  });

  describe('Stop during the reconcile', () => {
    it('resolves promptly as unknown and still refreshes usage', async () => {
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      let rejectReconcile: (reason: unknown) => void = () => {};
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      getCopilotConversationMessages.mockImplementationOnce(
        (_id: unknown, signal?: AbortSignal) =>
          new Promise((_resolve, reject) => {
            rejectReconcile = reject;
            signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      );

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi chưa rõ');
      });
      await act(async () => {
        await Promise.resolve();
      });
      act(() => result.current.stop());

      let accepted = true;
      await act(async () => {
        accepted = await sendPromise;
      });

      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      expect(toast.error).toHaveBeenCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
      rejectReconcile(new DOMException('aborted', 'AbortError'));
    });

    it('lets a second Stop cut a history read that is still pending', async () => {
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      let reconcileSignal: AbortSignal | undefined;
      let settleReconcile: (reason: unknown) => void = () => {};
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      getCopilotConversationMessages.mockImplementationOnce(
        (_id: unknown, signal?: AbortSignal) => {
          reconcileSignal = signal;
          return new Promise((_resolve, reject) => {
            settleReconcile = reject;
            signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          });
        },
      );

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi chưa rõ');
      });
      await act(async () => {
        await Promise.resolve();
      });

      // The read is running with its own live signal, not the aborted POST's.
      expect(reconcileSignal?.aborted).toBe(false);
      act(() => result.current.stop());
      expect(reconcileSignal?.aborted).toBe(true);

      let accepted = true;
      await act(async () => {
        accepted = await sendPromise;
      });

      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages).toEqual([]);
      settleReconcile(new DOMException('aborted', 'AbortError'));
    });
  });

  describe('a stale reconcile for the same conversation', () => {
    it('does not wipe a newer send when the conversation is revisited', async () => {
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      let resolveReconcile: (page: unknown) => void = () => {};
      let messageLoads = 0;
      getCopilotConversationMessages.mockImplementation(() => {
        messageLoads += 1;
        if (messageLoads === 1) return Promise.resolve({ items: [] });
        if (messageLoads === 2) {
          return new Promise((resolve) => {
            resolveReconcile = resolve;
          });
        }
        return Promise.resolve({ items: [] });
      });
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-a' } },
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let firstSend: Promise<boolean>;
      act(() => {
        firstSend = result.current.send('Câu hỏi cũ');
      });
      await act(async () => {
        await Promise.resolve();
      });

      rerender({ conversationId: 'conversation-b' });
      rerender({ conversationId: 'conversation-a' });
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      // The second send is still streaming when the first reconcile resolves.
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          signal: AbortSignal,
        ) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      );
      let secondSend: Promise<boolean>;
      act(() => {
        secondSend = result.current.send('Câu hỏi mới');
      });
      await act(async () => {
        await Promise.resolve();
      });

      await act(async () => {
        resolveReconcile({
          items: [
            {
              id: 'a1',
              role: 'USER',
              content: 'Câu hỏi cũ',
              createdAt: '2026-08-09T00:00:00Z',
            },
          ],
        });
        await firstSend;
      });

      // Writing the old history here would hide the question the new stream
      // is answering.
      expect(
        result.current.messages.map((message) => message.content),
      ).toContain('Câu hỏi mới');
      act(() => result.current.stop());
      await act(async () => {
        await secondSend;
      });
    });
  });

  describe('failures after the server accepted the turn', () => {
    it('keeps the turn counted and the streamed text when the read fails mid-stream', async () => {
      const onTurnComplete = vi.fn();
      streamCopilotMessage.mockImplementation(
        async (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          onEvent({ type: 'delta', text: 'Đang phân tích' });
          throw new TypeError('network error while reading the stream');
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );

      let accepted = false;
      await act(async () => {
        accepted = await result.current.send('Phân tích công nợ');
      });

      expect(accepted).toBe(true);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages.at(-1)).toMatchObject({
        role: 'ASSISTANT',
        content: 'Đang phân tích',
        isPartial: true,
      });
      expect(toast.error).toHaveBeenCalledWith(
        'Kết nối với Copilot bị gián đoạn.',
      );
    });

    it('adds no message when the read fails before any delta', async () => {
      const onTurnComplete = vi.fn();
      streamCopilotMessage.mockImplementation(
        async (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          throw new TypeError('network error while reading the stream');
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );

      let accepted = false;
      await act(async () => {
        accepted = await result.current.send('Phân tích công nợ');
      });

      expect(accepted).toBe(true);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(
        result.current.messages.filter(
          (message) => message.role === 'ASSISTANT',
        ),
      ).toHaveLength(0);
      expect(toast.error).toHaveBeenCalledWith(
        'Không thể gửi câu hỏi cho Copilot.',
      );
    });
  });

  describe('stream error events', () => {
    it('keeps the text streamed before an error event as a partial message', async () => {
      streamCopilotMessage.mockImplementation(
        async (_id, _content, onEvent) => {
          onEvent({ type: 'delta', text: 'Đang phân tích' });
          onEvent({
            type: 'error',
            errorCode: 'INTERNAL_SERVER_ERROR',
            message: 'Copilot tạm thời không phản hồi.',
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Phân tích công nợ');
      });

      expect(result.current.messages.at(-1)).toMatchObject({
        role: 'ASSISTANT',
        content: 'Đang phân tích',
        isPartial: true,
      });
      expect(result.current.streamingContent).toBe('');
      expect(toast.error).toHaveBeenCalledWith(
        'Copilot tạm thời không phản hồi.',
      );
    });

    it('drops the streaming bubble as soon as the error event lands', async () => {
      let fireError: () => void = () => {};
      streamCopilotMessage.mockImplementation(
        (_id: string, _content: string, onEvent: (event: unknown) => void) =>
          new Promise<void>((resolve) => {
            onEvent({ type: 'delta', text: 'Đang phân tích' });
            fireError = () => {
              onEvent({
                type: 'error',
                errorCode: 'INTERNAL_SERVER_ERROR',
                message: 'Copilot tạm thời không phản hồi.',
              });
              resolve();
            };
          }),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Phân tích công nợ');
      });
      expect(result.current.streamingContent).toBe('Đang phân tích');

      act(() => fireError());

      // The partial message already carries the text: leaving the streaming
      // bubble up would render the same answer twice until the stream closes.
      expect(result.current.streamingContent).toBe('');
      expect(
        result.current.messages.filter(
          (message) => message.role === 'ASSISTANT',
        ),
      ).toHaveLength(1);

      await act(async () => {
        await sendPromise;
      });
    });

    it('adds no message when the error arrives before any delta', async () => {
      streamCopilotMessage.mockImplementation(
        async (_id, _content, onEvent) => {
          onEvent({
            type: 'error',
            errorCode: 'INTERNAL_SERVER_ERROR',
            message: 'Copilot tạm thời không phản hồi.',
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Phân tích công nợ');
      });

      expect(
        result.current.messages.filter(
          (message) => message.role === 'ASSISTANT',
        ),
      ).toHaveLength(0);
      expect(toast.error).toHaveBeenCalledWith(
        'Copilot tạm thời không phản hồi.',
      );
    });

    it('keeps the done message and does not append the streamed text twice', async () => {
      streamCopilotMessage.mockImplementation(
        async (_id, _content, onEvent) => {
          onEvent({ type: 'delta', text: 'Xin chào' });
          onEvent({
            type: 'done',
            data: {
              message: {
                id: 'm1',
                role: 'ASSISTANT',
                content: 'Xin chào',
                createdAt: '2026-08-09T00:00:00Z',
              },
              pendingAction: null,
            },
          });
          onEvent({
            type: 'error',
            errorCode: 'INTERNAL_SERVER_ERROR',
            message: 'Copilot tạm thời không phản hồi.',
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Xin chào');
      });

      expect(
        result.current.messages.filter(
          (message) => message.role === 'ASSISTANT',
        ),
      ).toHaveLength(1);
      expect(result.current.messages.at(-1)).toMatchObject({
        id: 'm1',
        content: 'Xin chào',
      });
    });
  });

  describe('clean stream close', () => {
    it('keeps the streamed text when the stream closes without a done event', async () => {
      streamCopilotMessage.mockImplementation(
        async (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          onEvent({ type: 'delta', text: 'Đang phân tích' });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      const errorToastsBefore = vi.mocked(toast.error).mock.calls.length;

      await act(async () => {
        await result.current.send('Phân tích công nợ');
      });

      const assistantMessages = result.current.messages.filter(
        (message) => message.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        content: 'Đang phân tích',
        isPartial: true,
      });
      expect(result.current.streamingContent).toBe('');
      expect(vi.mocked(toast.error).mock.calls.length).toBe(errorToastsBefore);
    });

    it('adds no message when the stream closes without any delta', async () => {
      streamCopilotMessage.mockImplementation(
        async (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      await act(async () => {
        await result.current.send('Phân tích công nợ');
      });

      expect(
        result.current.messages.filter(
          (message) => message.role === 'ASSISTANT',
        ),
      ).toHaveLength(0);
    });
  });

  describe('a send that outlives its hook', () => {
    it('starts no history read once the hook unmounted', async () => {
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          signal: AbortSignal,
        ) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            );
          }),
      );
      const onTurnComplete = vi.fn();
      const { result, unmount } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      const loadsBefore = getCopilotConversationMessages.mock.calls.length;
      const toastsBefore = vi.mocked(toast.error).mock.calls.length;

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      unmount();

      let accepted = false;
      await act(async () => {
        accepted = await sendPromise;
      });

      // A read started here would toast on whatever page mounts next, and no
      // state may be written for a conversation nobody is looking at.
      expect(getCopilotConversationMessages).toHaveBeenCalledTimes(loadsBefore);
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastsBefore);
      expect(accepted).toBe(true);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
    });
  });

  describe('a discarded history baseline', () => {
    const oldQuestion = {
      id: 'u1',
      role: 'USER' as const,
      content: 'Tóm tắt công nợ',
      createdAt: '2026-08-09T00:00:00Z',
    };

    it('never confirms a send from a history page the load discarded', async () => {
      let resolveHistory: (page: unknown) => void = () => {};
      getCopilotConversationMessages.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveHistory = resolve;
          }),
      );
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );

      // A send lands first, so the late history page is dropped instead of
      // becoming the list the reconcile compares against.
      streamCopilotMessage.mockResolvedValue(undefined);
      await act(async () => {
        await result.current.send('Câu hỏi khác');
      });
      await act(async () => {
        resolveHistory({ items: [oldQuestion] });
      });
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      const turnsBefore = onTurnComplete.mock.calls.length;
      const toastCalls = vi.mocked(toast.error).mock.calls.length;

      // Offline repeat of the old question: the reconcile read returns the
      // copy the local list never learned about.
      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [oldQuestion],
      });

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Tóm tắt công nợ');
      });

      // Without an applied baseline the old copy proves nothing about this
      // send, so the page must not claim it is saved.
      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(turnsBefore + 1);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastCalls + 1);
    });

    it('still applies the fetched history when the early send was rejected', async () => {
      const history = [
        {
          id: 'u1',
          role: 'USER' as const,
          content: 'Câu hỏi cũ',
          createdAt: '2026-08-09T00:00:00Z',
        },
        {
          id: 'a1',
          role: 'ASSISTANT' as const,
          content: 'Câu trả lời cũ',
          createdAt: '2026-08-09T00:00:01Z',
        },
      ];
      let resolveHistory: (page: unknown) => void = () => {};
      getCopilotConversationMessages.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveHistory = resolve;
          }),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );

      // The send fails before the history lands; its bubble goes away again,
      // so the fetched page is the best history this conversation has.
      streamCopilotMessage.mockRejectedValue(
        new CopilotStreamRequestError(
          'Câu hỏi không hợp lệ.',
          400,
          'VALIDATION_ERROR',
        ),
      );
      await act(async () => {
        await result.current.send('Câu hỏi bị từ chối');
      });
      expect(result.current.messages).toEqual([]);

      await act(async () => {
        resolveHistory({ items: history });
      });

      await waitFor(() =>
        expect(result.current.messages.map((message) => message.id)).toEqual([
          'u1',
          'a1',
        ]),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
    });

    it('counts the loaded history even from a send created before it committed', async () => {
      let resolveHistory: (page: unknown) => void = () => {};
      getCopilotConversationMessages.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveHistory = resolve;
          }),
      );
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      // A handler captured before the history commits: its closure still sees
      // an empty transcript, so the count must come from the shared list ref.
      const earlySend = result.current.send;
      await act(async () => {
        resolveHistory({ items: [oldQuestion] });
      });
      await waitFor(() =>
        expect(result.current.messages.map((message) => message.id)).toEqual([
          'u1',
        ]),
      );

      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [oldQuestion],
      });

      let accepted = true;
      await act(async () => {
        accepted = await earlySend('Tóm tắt công nợ');
      });

      // The only copy in history is the one already loaded: it proves nothing
      // about this repeat, so the page must not claim it was recorded.
      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
    });

    it('never confirms a send when the history load failed', async () => {
      getCopilotConversationMessages.mockRejectedValueOnce(
        new TypeError('Failed to fetch'),
      );
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      const toastCalls = vi.mocked(toast.error).mock.calls.length;

      streamCopilotMessage.mockRejectedValue(new TypeError('Failed to fetch'));
      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [oldQuestion],
      });

      let accepted = true;
      await act(async () => {
        accepted = await result.current.send('Tóm tắt công nợ');
      });

      expect(accepted).toBe(false);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenLastCalledWith(
        'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
      );
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastCalls + 1);
    });
  });

  describe('waiting for the first reply', () => {
    it('stops waiting at the first delta', async () => {
      let emit: (event: unknown) => void = () => {};
      let resolveStream: () => void = () => {};
      streamCopilotMessage.mockImplementation(
        (_id: string, _content: string, onEvent: (event: unknown) => void) =>
          new Promise<void>((resolve) => {
            emit = onEvent;
            resolveStream = resolve;
          }),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      expect(result.current.isWaitingForResponse).toBe(true);

      act(() => emit({ type: 'delta', text: 'Đang phân tích' }));
      expect(result.current.isWaitingForResponse).toBe(false);

      await act(async () => {
        resolveStream();
        await sendPromise;
      });
    });

    it('stops waiting on an error event even while the stream is open', async () => {
      let emit: (event: unknown) => void = () => {};
      let resolveStream: () => void = () => {};
      streamCopilotMessage.mockImplementation(
        (_id: string, _content: string, onEvent: (event: unknown) => void) =>
          new Promise<void>((resolve) => {
            emit = onEvent;
            resolveStream = resolve;
          }),
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() =>
        emit({
          type: 'error',
          errorCode: 'INTERNAL_SERVER_ERROR',
          message: 'Copilot tạm thời không phản hồi.',
        }),
      );

      // The reader is still open, but the reply already failed: announcing the
      // wait again would contradict the error.
      expect(result.current.isWaitingForResponse).toBe(false);
      expect(result.current.isSending).toBe(true);

      await act(async () => {
        resolveStream();
        await sendPromise;
      });
      expect(result.current.isWaitingForResponse).toBe(false);
    });
  });

  describe('switching conversations mid-stream', () => {
    it('aborts the old stream and never writes into the new conversation', async () => {
      const captured: {
        onEvent: ((event: unknown) => void) | null;
        signal: AbortSignal | null;
        reject: (reason: unknown) => void;
      } = { onEvent: null, signal: null, reject: () => {} };
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          return new Promise((_resolve, reject) => {
            captured.onEvent = onEvent;
            captured.signal = signal;
            captured.reject = reject;
          });
        },
      );
      const onTurnComplete = vi.fn();
      const { result, rerender } = renderHook(
        ({ conversationId }) =>
          useCopilotChat(true, conversationId, { onTurnComplete }),
        { initialProps: { conversationId: 'conversation-a' } },
      );

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi cho A');
      });
      act(() => {
        captured.onEvent?.({ type: 'delta', text: 'Trả lời cho A' });
      });

      getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
      rerender({ conversationId: 'conversation-b' });

      // The old stream must be aborted, not left running into B.
      expect(captured.signal?.aborted).toBe(true);
      expect(result.current.isSending).toBe(false);
      expect(result.current.streamingContent).toBe('');

      await act(async () => {
        captured.reject(new DOMException('aborted', 'AbortError'));
        await sendPromise;
      });

      expect(result.current.messages).toEqual([]);
      expect(result.current.streamingContent).toBe('');
      expect(result.current.pendingAction).toBeNull();
      // The turn did reach the server, so usage/list still refresh.
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
    });

    it('refreshes usage when the switch aborts before the first byte', async () => {
      const captured: {
        reject: (reason: unknown) => void;
        signal?: AbortSignal;
      } = { reject: () => {} };
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          signal: AbortSignal,
        ) => {
          captured.signal = signal;
          return new Promise((_resolve, reject) => {
            captured.reject = reject;
          });
        },
      );
      const onTurnComplete = vi.fn();
      const { result, rerender } = renderHook(
        ({ conversationId }) =>
          useCopilotChat(true, conversationId, { onTurnComplete }),
        { initialProps: { conversationId: 'conversation-a' } },
      );

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi cho A');
      });

      getCopilotConversationMessages.mockResolvedValueOnce({
        items: [
          {
            id: 'b1',
            role: 'USER',
            content: 'Câu hỏi của B',
            createdAt: '2026-08-09T00:00:00Z',
          },
        ],
      });
      rerender({ conversationId: 'conversation-b' });
      expect(captured.signal?.aborted).toBe(true);

      await act(async () => {
        captured.reject(new DOMException('aborted', 'AbortError'));
        await sendPromise;
      });

      // The backend bills the turn before the first byte, so usage must refresh
      // even though this client never saw the 2xx.
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(result.current.messages.map((message) => message.id)).toEqual([
        'b1',
      ]);
      expect(result.current.streamingContent).toBe('');
      expect(result.current.pendingAction).toBeNull();
      expect(result.current.isSending).toBe(false);
    });

    it('leaves the new request abortable when switching back to the same conversation', async () => {
      const first: { reject: (reason: unknown) => void; signal?: AbortSignal } =
        { reject: () => {} };
      const second: { resolve: () => void; signal?: AbortSignal } = {
        resolve: () => {},
      };
      let call = 0;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          _onEvent: (event: unknown) => void,
          signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          call += 1;
          if (call === 1) {
            first.signal = signal;
            return new Promise((_resolve, reject) => {
              first.reject = reject;
            });
          }
          second.signal = signal;
          return new Promise<void>((resolve) => {
            second.resolve = resolve;
          });
        },
      );
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-a' } },
      );

      let firstSend: Promise<boolean>;
      act(() => {
        firstSend = result.current.send('Câu hỏi đầu');
      });

      getCopilotConversationMessages.mockResolvedValue({ items: [] });
      rerender({ conversationId: 'conversation-b' });
      rerender({ conversationId: 'conversation-a' });

      let secondSend: Promise<boolean>;
      act(() => {
        secondSend = result.current.send('Câu hỏi sau');
      });

      await act(async () => {
        first.reject(new DOMException('aborted', 'AbortError'));
        await firstSend;
      });

      // A finished request must not null the controller the new one owns.
      act(() => result.current.stop());
      expect(second.signal?.aborted).toBe(true);

      await act(async () => {
        second.resolve();
        await secondSend;
      });
    });

    it('ignores done and error events that arrive after the switch', async () => {
      const captured: {
        onEvent: ((event: unknown) => void) | null;
        resolve: () => void;
      } = { onEvent: null, resolve: () => {} };
      streamCopilotMessage.mockImplementation(
        async (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          captured.onEvent = onEvent;
          await new Promise<void>((resolve) => {
            captured.resolve = resolve;
          });
        },
      );
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-a' } },
      );

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi cho A');
      });

      getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
      rerender({ conversationId: 'conversation-b' });

      captured.onEvent?.({
        type: 'done',
        data: {
          message: {
            id: 'm-old',
            role: 'ASSISTANT',
            content: 'Trả lời cho A',
            createdAt: '2026-08-09T00:00:00Z',
          },
          pendingAction: {
            id: 'pa-old',
            actionType: 'SEND_REMINDER_EMAIL',
            status: 'PENDING',
            payload: { draftId: 'd1', receivableId: 'r1' },
            receivableLabel: null,
            createdAt: new Date().toISOString(),
            resolvedAt: null,
          },
        },
      });

      await act(async () => {
        captured.resolve();
        await sendPromise;
      });

      expect(result.current.messages).toEqual([]);
      expect(result.current.pendingAction).toBeNull();
    });
  });

  describe('stop turn endpoint (#551 part 3)', () => {
    it('Stop calls the endpoint once with the SAME key the stream used', async () => {
      let capturedTurnKey: string | undefined;
      streamCopilotMessage.mockImplementation(
        (
          _convId: string,
          _content: string,
          _onEvent: unknown,
          _signal: AbortSignal,
          _onAccepted?: unknown,
          _draftChoice?: unknown,
          turnKey?: string,
        ) => {
          capturedTurnKey = turnKey;
          return new Promise(() => {}); // hang forever
        },
      );

      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalled(),
      );

      act(() => {
        result.current.send('Xin chào');
      });
      // Wait for the send to start
      await waitFor(() => expect(streamCopilotMessage).toHaveBeenCalled());

      act(() => {
        result.current.stop();
      });

      expect(stopCopilotTurn).toHaveBeenCalledTimes(1);
      expect(stopCopilotTurn).toHaveBeenCalledWith(
        'conversation-1',
        capturedTurnKey,
      );
    });

    it('two Stop clicks call the endpoint only once', async () => {
      streamCopilotMessage.mockImplementation(() => new Promise(() => {}));

      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalled(),
      );

      act(() => {
        result.current.send('Xin chào');
      });
      await waitFor(() => expect(streamCopilotMessage).toHaveBeenCalled());

      act(() => {
        result.current.stop();
        result.current.stop();
      });

      expect(stopCopilotTurn).toHaveBeenCalledTimes(1);
    });

    it('switching conversation does not call the stop endpoint', async () => {
      streamCopilotMessage.mockImplementation(() => new Promise(() => {}));

      const { result, rerender } = renderHook(
        ({ convId }) => useCopilotChat(true, convId),
        { initialProps: { convId: 'conversation-1' } },
      );
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalled(),
      );

      act(() => {
        result.current.send('Xin chào');
      });
      await waitFor(() => expect(streamCopilotMessage).toHaveBeenCalled());

      // Switch conversation
      rerender({ convId: 'conversation-2' });
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalledWith(
          'conversation-2',
        ),
      );

      expect(stopCopilotTurn).not.toHaveBeenCalled();
    });

    it('unmounting does not call the stop endpoint', async () => {
      streamCopilotMessage.mockImplementation(() => new Promise(() => {}));

      const { result, unmount } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalled(),
      );

      act(() => {
        result.current.send('Xin chào');
      });
      await waitFor(() => expect(streamCopilotMessage).toHaveBeenCalled());

      unmount();

      expect(stopCopilotTurn).not.toHaveBeenCalled();
    });

    it('Stop when nothing is running does not call the endpoint', async () => {
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalled(),
      );

      act(() => {
        result.current.stop();
      });

      expect(stopCopilotTurn).not.toHaveBeenCalled();
    });

    it('a rejected stop request shows the toast', async () => {
      streamCopilotMessage.mockImplementation(() => new Promise(() => {}));
      stopCopilotTurn.mockRejectedValue(new Error('network error'));

      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalled(),
      );

      act(() => {
        result.current.send('Xin chào');
      });
      await waitFor(() => expect(streamCopilotMessage).toHaveBeenCalled());

      act(() => {
        result.current.stop();
      });

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          'Chưa dừng được Copilot. Câu trả lời đầy đủ có thể vẫn xuất hiện trong lịch sử.',
        ),
      );
    });

    it('stopped: false shows no toast', async () => {
      streamCopilotMessage.mockImplementation(() => new Promise(() => {}));
      stopCopilotTurn.mockResolvedValue({ stopped: false });

      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() =>
        expect(getCopilotConversationMessages).toHaveBeenCalled(),
      );

      act(() => {
        result.current.send('Xin chào');
      });
      await waitFor(() => expect(streamCopilotMessage).toHaveBeenCalled());

      act(() => {
        result.current.stop();
      });

      // Wait a bit for any potential toast
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(toast.error).not.toHaveBeenCalled();
    });
  });

  describe('turn failure tracking (#554)', () => {
    it('error before the first token: turnFailure set, no assistant message, usage refreshed once', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const onTurnComplete = vi.fn();
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1', { onTurnComplete }),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'SOME_ERROR',
          message: 'Lỗi từ server',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });

      expect(result.current.turnFailure).toEqual({
        reason: 'error',
        message: 'Lỗi từ server',
      });
      expect(
        result.current.messages.filter((m) => m.role === 'ASSISTANT'),
      ).toHaveLength(0);
      expect(onTurnComplete).toHaveBeenCalledTimes(1);
      expect(toast.error).toHaveBeenCalledWith('Lỗi từ server');
    });

    it('error in the middle: one partial with partialReason failed, full streamed text, turnFailure set, streamingContent empty', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({ type: 'delta', text: 'Đang trả lời' });
        capturedOnEvent?.({ type: 'delta', text: ' dở dang' });
      });
      expect(result.current.streamingContent).toBe('Đang trả lời dở dang');
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'SOME_ERROR',
          message: 'Lỗi giữa chừng',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });

      const assistantMessages = result.current.messages.filter(
        (m) => m.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        content: 'Đang trả lời dở dang',
        isPartial: true,
        partialReason: 'failed',
      });
      expect(result.current.turnFailure).toEqual({
        reason: 'error',
        message: 'Lỗi giữa chừng',
      });
      expect(result.current.streamingContent).toBe('');
      expect(toast.error).toHaveBeenCalledWith('Lỗi giữa chừng');
    });

    it('error after done: one complete message, no partial, no toast, turnFailure null', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({
          type: 'done',
          data: {
            message: {
              id: 'm1',
              role: 'ASSISTANT',
              content: 'Câu trả lời đầy đủ',
              createdAt: '2026-08-09T00:00:00Z',
            },
            pendingAction: null,
          },
        });
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'LATE_ERROR',
          message: 'Lỗi sau khi xong',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });

      const assistantMessages = result.current.messages.filter(
        (m) => m.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        id: 'm1',
        content: 'Câu trả lời đầy đủ',
      });
      expect(assistantMessages[0].isPartial).toBeUndefined();
      expect(result.current.turnFailure).toBeNull();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('COPILOT_TIMEOUT gives reason timeout and our text; another code with "timeout" in message gives reason error and server text', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'COPILOT_TIMEOUT',
          message: 'Server timeout message',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });

      expect(result.current.turnFailure).toEqual({
        reason: 'timeout',
        message: 'Copilot phản hồi quá lâu nên câu trả lời chưa hoàn tất.',
      });
      expect(toast.error).toHaveBeenCalledWith(
        'Copilot phản hồi quá lâu nên câu trả lời chưa hoàn tất.',
      );

      // Second send: error code that is NOT COPILOT_TIMEOUT but message contains "timeout"
      vi.mocked(toast.error).mockClear();
      let resolveStream2: () => void = () => {};
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream2 = resolve;
          });
        },
      );
      let sendPromise2: Promise<boolean>;
      act(() => {
        sendPromise2 = result.current.send('Câu hỏi 2');
      });
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'SOME_OTHER_ERROR',
          message: 'This is a timeout error from server',
        });
        resolveStream2();
      });
      await act(async () => {
        await sendPromise2;
      });

      expect(result.current.turnFailure).toEqual({
        reason: 'error',
        message: 'This is a timeout error from server',
      });
      expect(toast.error).toHaveBeenCalledWith(
        'This is a timeout error from server',
      );
    });

    it('two error events: one partial, one toast, first message wins', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({ type: 'delta', text: 'Một phần' });
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'FIRST_ERROR',
          message: 'Lỗi đầu tiên',
        });
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'SECOND_ERROR',
          message: 'Lỗi thứ hai',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });

      const assistantMessages = result.current.messages.filter(
        (m) => m.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        content: 'Một phần',
        isPartial: true,
        partialReason: 'failed',
      });
      expect(result.current.turnFailure).toEqual({
        reason: 'error',
        message: 'Lỗi đầu tiên',
      });
      expect(vi.mocked(toast.error).mock.calls).toHaveLength(1);
      expect(toast.error).toHaveBeenCalledWith('Lỗi đầu tiên');
    });

    it('clean close without a terminal event: interrupted', async () => {
      streamCopilotMessage.mockImplementation(
        async (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          onEvent({ type: 'delta', text: 'Một phần trả lời' });
          // Clean close: resolve without any terminal event
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      await act(async () => {
        await result.current.send('Câu hỏi');
      });

      const assistantMessages = result.current.messages.filter(
        (m) => m.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        content: 'Một phần trả lời',
        isPartial: true,
        partialReason: 'failed',
      });
      expect(result.current.turnFailure).toEqual({
        reason: 'interrupted',
        message:
          'Kết nối với Copilot bị gián đoạn. Câu trả lời đầy đủ có thể vẫn xuất hiện khi bạn mở lại cuộc trò chuyện.',
      });
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('connection dropped after acceptance: interrupted', async () => {
      let rejectStream: (reason: unknown) => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise((_resolve, reject) => {
            rejectStream = reject;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({ type: 'delta', text: 'Đang trả lời' });
      });
      act(() => {
        rejectStream(new TypeError('Failed to fetch'));
      });
      await act(async () => {
        await sendPromise;
      });

      const assistantMessages = result.current.messages.filter(
        (m) => m.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        content: 'Đang trả lời',
        isPartial: true,
        partialReason: 'failed',
      });
      expect(result.current.turnFailure).toEqual({
        reason: 'interrupted',
        message:
          'Kết nối với Copilot bị gián đoạn. Câu trả lời đầy đủ có thể vẫn xuất hiện khi bạn mở lại cuộc trò chuyện.',
      });
    });

    it('stopped event: partialReason stopped, turnFailure null', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({ type: 'delta', text: 'Đang trả lời' });
        capturedOnEvent?.({ type: 'stopped' });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });

      const assistantMessages = result.current.messages.filter(
        (m) => m.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        content: 'Đang trả lời',
        isPartial: true,
        partialReason: 'stopped',
      });
      expect(result.current.turnFailure).toBeNull();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("user's Stop: partialReason stopped, turnFailure null", async () => {
      let rejectStream: (reason: unknown) => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise((_resolve, reject) => {
            rejectStream = reject;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi');
      });
      act(() => {
        capturedOnEvent?.({ type: 'delta', text: 'Đang trả lời' });
      });
      act(() => {
        result.current.stop();
        rejectStream(new DOMException('aborted', 'AbortError'));
      });
      await act(async () => {
        await sendPromise;
      });

      const assistantMessages = result.current.messages.filter(
        (m) => m.role === 'ASSISTANT',
      );
      expect(assistantMessages).toHaveLength(1);
      expect(assistantMessages[0]).toMatchObject({
        content: 'Đang trả lời',
        isPartial: true,
        partialReason: 'stopped',
      });
      expect(result.current.turnFailure).toBeNull();
    });

    it('next send clears turnFailure', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result } = renderHook(() =>
        useCopilotChat(true, 'conversation-1'),
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      // First send: error sets turnFailure
      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi 1');
      });
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'ERR1',
          message: 'Lỗi đầu',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });
      expect(result.current.turnFailure).not.toBeNull();

      // Next send clears turnFailure
      let resolveStream2: () => void = () => {};
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream2 = resolve;
          });
        },
      );
      let sendPromise2: Promise<boolean>;
      act(() => {
        sendPromise2 = result.current.send('Câu hỏi 2');
      });
      expect(result.current.turnFailure).toBeNull();
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'ERR2',
          message: 'Lỗi thứ hai',
        });
        resolveStream2();
      });
      await act(async () => {
        await sendPromise2;
      });
      expect(result.current.turnFailure).not.toBeNull();
    });

    it('switching conversation clears turnFailure', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-1' } },
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      // First send: error sets turnFailure
      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi 1');
      });
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'ERR1',
          message: 'Lỗi đầu',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });
      expect(result.current.turnFailure).not.toBeNull();

      // Switch conversation clears turnFailure
      getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
      rerender({ conversationId: 'conversation-2' });
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      expect(result.current.turnFailure).toBeNull();
    });

    it('a new send that is still running, then a switch, then its first error: turnFailure stays null and no toast', async () => {
      let resolveStream: () => void = () => {};
      let capturedOnEvent: ((event: unknown) => void) | null = null;
      streamCopilotMessage.mockImplementation(
        (
          _id: string,
          _content: string,
          onEvent: (event: unknown) => void,
          _signal: AbortSignal,
          onAccepted?: () => void,
        ) => {
          onAccepted?.();
          capturedOnEvent = onEvent;
          return new Promise<void>((resolve) => {
            resolveStream = resolve;
          });
        },
      );
      const { result, rerender } = renderHook(
        ({ conversationId }) => useCopilotChat(true, conversationId),
        { initialProps: { conversationId: 'conversation-1' } },
      );
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));

      // Start a send that stays open (no terminal event yet)
      let sendPromise: Promise<boolean>;
      act(() => {
        sendPromise = result.current.send('Câu hỏi đang chạy');
      });

      // Switch conversation while the send is still running
      getCopilotConversationMessages.mockResolvedValueOnce({ items: [] });
      rerender({ conversationId: 'conversation-2' });
      await waitFor(() => expect(result.current.isLoadingHistory).toBe(false));
      expect(result.current.turnFailure).toBeNull();

      // The first error event from the old conversation's stream arrives
      const toastCalls = vi.mocked(toast.error).mock.calls.length;
      act(() => {
        capturedOnEvent?.({
          type: 'error',
          errorCode: 'ERR_AFTER_SWITCH',
          message: 'Lỗi sau switch',
        });
        resolveStream();
      });
      await act(async () => {
        await sendPromise;
      });

      // The old conversation's error must not surface in the new one
      expect(result.current.turnFailure).toBeNull();
      expect(vi.mocked(toast.error).mock.calls.length).toBe(toastCalls);
    });
  });
});
