import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getApiErrorCode, getApiErrorDetails } from '@/lib/api-client';
import type {
  CopilotDraftChoiceInput,
  CopilotMessage,
  CopilotPendingAction,
  CopilotTurnState,
} from '../types';
import type {
  CopilotStreamEvent,
  CopilotTurnContinuation,
  CopilotTurnResult,
} from './copilot-api';
import {
  CopilotStreamRequestError,
  cancelCopilotAction,
  confirmCopilotAction,
  confirmCopilotActionsBatch,
  getCopilotConversationMessages,
  getCopilotTurn,
  stopCopilotTurn,
  streamCopilotMessage,
  streamCopilotTurn,
} from './copilot-api';
import {
  type FollowOptions,
  useCopilotTurnFollower,
} from './use-copilot-turn-follower';

// Mirrors PENDING_ACTION_EXPIRY_MINUTES on the backend: a pending action that
// outlives this is refused server-side, so the UI must stop blocking the
// composer on it.
export const PENDING_ACTION_TTL_MS = 10 * 60 * 1000;
// Only the local TTL timer can claim expiry; a server CONFLICT also covers
// draft mismatch and already-resolved actions, so it gets the neutral wording.
const PENDING_ACTION_EXPIRED_MESSAGE =
  'Email nhắc thanh toán đã hết thời gian chờ xác nhận.';
const PENDING_ACTION_STALE_MESSAGE =
  'Email nhắc thanh toán không còn hiệu lực. Vui lòng kiểm tra lại.';
// Persistent in-chat line replacing the card: the toast is transient, and the
// user needs to know why the confirm/cancel buttons vanished.
export const PENDING_ACTION_EXPIRED_NOTICE =
  'Email chờ đã hết hạn. Hãy yêu cầu Copilot soạn lại.';

export type CopilotTurnFailure = {
  reason: 'timeout' | 'error' | 'interrupted' | 'expired' | 'role_changed';
  message: string;
};

const TURN_FAILURE_TIMEOUT_MESSAGE =
  'Copilot phản hồi quá lâu nên câu trả lời chưa hoàn tất.';
const TURN_FAILURE_INTERRUPTED_MESSAGE =
  'Kết nối với Copilot bị gián đoạn. Câu trả lời đầy đủ có thể vẫn xuất hiện khi bạn mở lại cuộc trò chuyện.';
const TURN_ROLE_CHANGED_MESSAGE =
  'Quyền của bạn đã thay đổi. Vui lòng gửi lại câu hỏi.';

// The line for an unfinished turn that no stream of this page has described.
function failureFor(turn: CopilotTurnState): CopilotTurnFailure {
  if (turn.status === 'EXPIRED') {
    return {
      reason: 'expired',
      message: 'Đã quá thời gian tiếp tục câu trả lời này.',
    };
  }
  if (turn.errorCode === 'COPILOT_TIMEOUT') {
    return { reason: 'timeout', message: TURN_FAILURE_TIMEOUT_MESSAGE };
  }
  return turn.status === 'CRASHED'
    ? {
        reason: 'interrupted',
        message: 'Câu trả lời bị gián đoạn trước khi hoàn tất.',
      }
    : {
        reason: 'error',
        message: 'Copilot gặp lỗi nên câu trả lời chưa hoàn tất.',
      };
}

export function useCopilotChat(
  canResolvePendingAction: boolean,
  conversationId: string,
  options: { onTurnComplete?: () => void } = {},
) {
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [pendingAction, setPendingAction] =
    useState<CopilotPendingAction | null>(null);
  const [pendingActionNotice, setPendingActionNotice] = useState<string | null>(
    null,
  );
  const [batchPendingActions, setBatchPendingActions] = useState<
    CopilotPendingAction[]
  >([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchItemErrors, setBatchItemErrors] = useState<
    Record<string, string>
  >({});
  const [isSending, setIsSending] = useState(false);
  // True from the send until the first delta or any terminal event. The log is
  // aria-busy while sending, so the wait must be announced from outside it.
  const [isWaitingForResponse, setIsWaitingForResponse] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  // Scoped to a proposal: a confirm still running for a proposal that has
  // since been replaced must not label or block the new one.
  const [busyState, setBusyState] = useState<{
    actionId: string;
    kind: 'confirm' | 'cancel';
  } | null>(null);
  const busyAction =
    busyState && busyState.actionId === pendingAction?.id
      ? busyState.kind
      : null;
  const busy = busyAction !== null;
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [quotaExceededMessage, setQuotaExceededMessage] = useState<
    string | null
  >(null);
  const [turnFailure, setTurnFailure] = useState<CopilotTurnFailure | null>(
    null,
  );
  const abortControllerRef = useRef<AbortController | null>(null);
  // The running turn's identity: { conversationId, turnKey }. Used by stop()
  // to call the stop endpoint with the same key the stream used. Cleared in
  // send's finally only when this send still owns it.
  const turnRef = useRef<{ conversationId: string; turnKey: string } | null>(
    null,
  );
  // The history read needs a live signal even when the send was stopped: the
  // POST's controller is already aborted by then.
  const reconcileControllerRef = useRef<AbortController | null>(null);
  const activeConversationIdRef = useRef(conversationId);
  // A send can outrun the mount load, and the load then drops its page. The
  // reconcile must know whether the local list really is the history, or an
  // older copy of the question would confirm a send that never landed.
  const historyBaselineAppliedRef = useRef(false);
  // The load decides from the real list, and a state updater must stay pure,
  // so the list is mirrored here.
  const messagesRef = useRef<CopilotMessage[]>([]);
  messagesRef.current = messages;
  // Bumped whenever the conversation changes so a confirm/cancel started for
  // the previous one cannot clear the new one's busy state.
  const pendingActionRequestRef = useRef(0);
  // Reused across retries of the same batch selection: if the first response
  // was lost after the server sent some emails, the same key returns the
  // cached per-item results instead of reporting those items as failures.
  const batchConfirmKeyRef = useRef<{ signature: string; key: string } | null>(
    null,
  );
  // The partial answer this page added itself: a continued turn replaces it.
  const partialIdRef = useRef<string | null>(null);
  // The followed turn a Stop has already been sent for.
  const stoppingRef = useRef<string | null>(null);
  const blockedByPendingAction =
    (pendingAction !== null || batchPendingActions.length > 0) &&
    canResolvePendingAction;

  // A batch turn carries several independent pending actions; a single-item
  // turn carries one. Route both shapes onto the matching state so the page
  // renders either the single card or the batch card, never both. A resolved
  // proposal (e.g. EXPIRED restored from history) is not confirmable, so it
  // becomes the in-chat notice instead of a card.
  const applyPendingState = useCallback(
    (
      single: CopilotPendingAction | null | undefined,
      list?: CopilotPendingAction[] | null,
    ) => {
      const rawActions = list ?? [];
      const actions = rawActions.filter(
        (action) => action.status === 'PENDING',
      );
      const liveSingle = single?.status === 'PENDING' ? single : null;
      if (actions.length > 1 || (actions.length === 1 && !liveSingle)) {
        setBatchPendingActions(actions);
        setPendingAction(null);
      } else if (actions.length === 1) {
        setPendingAction(actions[0]);
        setBatchPendingActions([]);
      } else {
        setPendingAction(liveSingle);
        setBatchPendingActions([]);
      }
      const expiredSeen =
        single?.status === 'EXPIRED' ||
        rawActions.some((action) => action.status === 'EXPIRED');
      if (liveSingle || actions.length > 0) {
        setPendingActionNotice(null);
      } else if (expiredSeen) {
        setPendingActionNotice(PENDING_ACTION_EXPIRED_NOTICE);
      }
      setBatchItemErrors({});
    },
    [],
  );

  const follower = useCopilotTurnFollower(conversationId, {
    onUnfinished: showUnfinishedTurn,
    onFinished: reloadFinishedTurn,
    onAutoResume: (turnKey) =>
      void continueStream(turnKey, { kind: 'resume', manual: false }),
  });
  const { follow } = follower;
  const isTurnRunning = follower.turn?.status === 'RUNNING';

  useEffect(() => {
    let cancelled = false;
    activeConversationIdRef.current = conversationId;
    // A stream started for the previous conversation must stop writing into
    // this one, and the composer must not stay locked on its behalf.
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    turnRef.current = null;
    reconcileControllerRef.current?.abort();
    reconcileControllerRef.current = null;
    pendingActionRequestRef.current += 1;
    batchConfirmKeyRef.current = null;
    historyBaselineAppliedRef.current = false;
    partialIdRef.current = null;
    stoppingRef.current = null;
    setMessages([]);
    setPendingAction(null);
    setPendingActionNotice(null);
    setBatchPendingActions([]);
    setBatchBusy(false);
    setBatchItemErrors({});
    setBusyState(null);
    setIsSending(false);
    setIsWaitingForResponse(false);
    setStreamingContent('');
    setIsLoadingHistory(true);
    setQuotaExceededMessage(null);
    setTurnFailure(null);

    getCopilotConversationMessages(conversationId)
      .then((page) => {
        if (cancelled) return;
        // A live send owns the list (its bubble may still be queued, not
        // committed): its page is stale, so drop it and leave the baseline
        // unset. An empty list — including one a rejected send just cleared —
        // takes the page.
        if (messagesRef.current.length > 0 || abortControllerRef.current) {
          return;
        }
        // The flag and the ref describe the same transcript: a send that starts
        // before React commits this update must still count these messages.
        historyBaselineAppliedRef.current = true;
        messagesRef.current = page.items;
        setMessages(page.items);
        applyPendingState(page.pendingAction, page.pendingActions);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // No history at all is a baseline: there is nothing older to confuse
        // the reconcile with.
        if (getApiErrorCode(error) === 'NOT_FOUND') {
          historyBaselineAppliedRef.current = true;
          return;
        }
        toast.error('Không thể tải lịch sử cuộc trò chuyện.');
      })
      .finally(() => {
        if (cancelled) return;
        setIsLoadingHistory(false);
        // Asked after the history, so a turn that finished in between is seen.
        // A send that is already running owns the conversation's turn.
        if (!abortControllerRef.current) {
          void follow(conversationId, { atOpen: true });
        }
      });

    return () => {
      cancelled = true;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      turnRef.current = null;
      reconcileControllerRef.current?.abort();
      reconcileControllerRef.current = null;
    };
  }, [conversationId, applyPendingState, follow]);

  // An expired proposal is refused by the backend, so blocking the composer on
  // it would trap the input: drop it at the same moment the server would.
  useEffect(() => {
    if (!pendingAction) return;

    const expiresAt =
      new Date(pendingAction.createdAt).getTime() + PENDING_ACTION_TTL_MS;
    // An unparseable timestamp proves nothing about expiry; the server's
    // CONFLICT path still clears it when the proposal is actually dead.
    if (Number.isNaN(expiresAt)) return;

    const expiresIn = expiresAt - Date.now();
    if (expiresIn <= 0) {
      setPendingAction(null);
      setPendingActionNotice(PENDING_ACTION_EXPIRED_NOTICE);
      toast.info(PENDING_ACTION_EXPIRED_MESSAGE);
      return;
    }

    const timer = setTimeout(() => {
      setPendingAction(null);
      setPendingActionNotice(PENDING_ACTION_EXPIRED_NOTICE);
      toast.info(PENDING_ACTION_EXPIRED_MESSAGE);
    }, expiresIn);
    return () => clearTimeout(timer);
  }, [pendingAction]);

  // Each batch item expires on its own 10-minute clock; prune only the items
  // whose window has closed and keep younger ones confirmable.
  useEffect(() => {
    if (batchPendingActions.length === 0) return;

    const createdTimes = batchPendingActions
      .map((action) => new Date(action.createdAt).getTime())
      .filter((time) => !Number.isNaN(time));
    if (createdTimes.length === 0) return;

    const expiresAt = Math.min(...createdTimes) + PENDING_ACTION_TTL_MS;
    const expiresIn = expiresAt - Date.now();
    const dropExpired = () => {
      const now = Date.now();
      const remaining = batchPendingActions.filter((action) => {
        const createdAt = new Date(action.createdAt).getTime();
        return (
          Number.isNaN(createdAt) || now - createdAt <= PENDING_ACTION_TTL_MS
        );
      });
      setBatchPendingActions(remaining);
      setBatchItemErrors((current) => {
        const next = { ...current };
        for (const action of batchPendingActions) {
          if (!remaining.includes(action)) delete next[action.id];
        }
        return next;
      });
      if (remaining.length === 0) {
        setPendingActionNotice(PENDING_ACTION_EXPIRED_NOTICE);
        toast.info(PENDING_ACTION_EXPIRED_MESSAGE);
      }
    };
    if (expiresIn <= 0) {
      dropExpired();
      return;
    }

    const timer = setTimeout(dropExpired, expiresIn);
    return () => clearTimeout(timer);
  }, [batchPendingActions]);

  function showUnfinishedTurn(turn: CopilotTurnState) {
    // The answer is being written: a failure line would be wrong.
    if (turn.status === 'RUNNING') {
      setTurnFailure(null);
      return;
    }
    // What the stream itself reported says more than the state does.
    setTurnFailure((current) =>
      turn.status !== 'EXPIRED' &&
      (current?.reason === 'error' || current?.reason === 'timeout')
        ? current
        : failureFor(turn),
    );
  }

  // The followed turn is over: the history has its answer, drafts and pending
  // actions, so it replaces the local list.
  async function reloadFinishedTurn(atOpen: boolean): Promise<boolean> {
    // At open the history was just read: only a missing answer needs another.
    if (atOpen && messagesRef.current.at(-1)?.role !== 'USER') return true;
    const reloadConversationId = activeConversationIdRef.current;
    try {
      const page = await getCopilotConversationMessages(reloadConversationId);
      // A switch or a new send owns the list now.
      if (
        activeConversationIdRef.current !== reloadConversationId ||
        abortControllerRef.current
      ) {
        return true;
      }
      messagesRef.current = page.items;
      historyBaselineAppliedRef.current = true;
      partialIdRef.current = null;
      setMessages(page.items);
      applyPendingState(page.pendingAction, page.pendingActions);
      setTurnFailure((current) =>
        current?.reason === 'role_changed' ? current : null,
      );
      return true;
    } catch {
      return false;
    }
  }

  // Writes one stream into the visible conversation, for a new question and for
  // a continued turn alike.
  function openAnswer(isCurrentConversation: () => boolean) {
    let streamedText = '';
    // Once a done message (or a partial stand-in) is committed, a later error
    // event must not append the same answer a second time.
    let answerCommitted = false;
    // The FIRST terminal event (done, error, stopped) wins. Anything after it
    // is ignored: no toast, no state change.
    let terminalEventSeen = false;
    let needsState = false;

    const appendPartial = (partialReason: 'stopped' | 'failed') => {
      if (!streamedText || answerCommitted) return;
      answerCommitted = true;
      const id = crypto.randomUUID();
      partialIdRef.current = id;
      setMessages((current) => [
        ...current,
        {
          id,
          role: 'ASSISTANT',
          content: streamedText,
          createdAt: new Date().toISOString(),
          isPartial: true,
          partialReason,
        },
      ]);
      // The message now carries the text; the streaming bubble would render
      // the same answer twice until the stream closes.
      setStreamingContent('');
    };

    return {
      hasText: () => streamedText !== '',
      ended: () => terminalEventSeen,
      // true after an error event: only the server knows what can be done now.
      needsState: () => needsState,
      onEvent: (event: CopilotStreamEvent) => {
        // Everything the old conversation's stream still emits after the
        // switch belongs to that conversation, not the visible one.
        if (!isCurrentConversation()) return;

        // The FIRST terminal event wins; anything after it is ignored.
        if (terminalEventSeen) return;

        if (event.type === 'delta') {
          setIsWaitingForResponse(false);
          streamedText += event.text;
          setStreamingContent((current) => current + event.text);
        } else if (event.type === 'done') {
          terminalEventSeen = true;
          setIsWaitingForResponse(false);
          answerCommitted = true;
          // A stored result can carry an answer the history already showed.
          setMessages((current) => [
            ...current.filter(
              (message) => message.id !== event.data.message.id,
            ),
            event.data.message,
          ]);
          applyPendingState(
            event.data.pendingAction,
            event.data.pendingActions,
          );
          // The committed message now carries the text. Leave the streaming
          // bubble up and the same answer renders twice until the stream
          // closes (and Playwright's strict locator sees two elements).
          setStreamingContent('');
        } else if (event.type === 'error') {
          terminalEventSeen = true;
          needsState = true;
          setIsWaitingForResponse(false);
          // Another process took the turn over: it is still being answered.
          if (event.errorCode === 'CONFLICT') {
            setStreamingContent('');
            return;
          }
          const reason =
            event.errorCode === 'COPILOT_TIMEOUT' ? 'timeout' : 'error';
          const message =
            reason === 'timeout' ? TURN_FAILURE_TIMEOUT_MESSAGE : event.message;
          appendPartial('failed');
          setTurnFailure({ reason, message });
          toast.error(message);
        } else if (event.type === 'stopped') {
          terminalEventSeen = true;
          setIsWaitingForResponse(false);
          appendPartial('stopped');
        }
      },
      // The user pressed Stop: a deliberate partial, not a failure.
      stop: () => {
        if (terminalEventSeen) return;
        terminalEventSeen = true;
        appendPartial('stopped');
      },
      // The stream ended or dropped without done, error or stopped.
      interrupt: () => {
        terminalEventSeen = true;
        appendPartial('failed');
        setTurnFailure({
          reason: 'interrupted',
          message: TURN_FAILURE_INTERRUPTED_MESSAGE,
        });
      },
    };
  }

  // The stream that owned the composer is over. Comparing the controller (not
  // the conversation) survives A -> B -> A: the new conversation already reset
  // this state, and writing it again would clear a stream started there.
  function releaseStream(controller: AbortController, turnKey: string) {
    if (abortControllerRef.current !== controller) return;
    setStreamingContent('');
    setIsWaitingForResponse(false);
    setIsSending(false);
    abortControllerRef.current = null;
    // Clear the turn ref only if this stream still owns it.
    if (turnRef.current?.turnKey === turnKey) turnRef.current = null;
  }

  // "Tiếp tục" or "Chạy lại". The question is already stored, so neither the
  // message list nor the quota is involved.
  async function continueStream(
    turnKey: string,
    action: CopilotTurnContinuation,
  ) {
    if (abortControllerRef.current) return;
    const streamConversationId = activeConversationIdRef.current;
    const isCurrentConversation = () =>
      activeConversationIdRef.current === streamConversationId;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    turnRef.current = { conversationId: streamConversationId, turnKey };
    const isAutomatic = action.kind === 'resume' && !action.manual;
    setIsSending(true);
    setIsWaitingForResponse(true);
    setStreamingContent('');

    const answer = openAnswer(isCurrentConversation);
    let accepted = false;
    // Set when only the server can say what happens next.
    let next: { options: FollowOptions; later?: boolean } | null = null;
    const onAccepted = () => {
      accepted = true;
      if (!isCurrentConversation()) return;
      follower.reset();
      setTurnFailure(null);
      // The new version replaces the partial one; it is never added to it.
      const partialId = partialIdRef.current;
      partialIdRef.current = null;
      if (partialId) {
        setMessages((current) =>
          current.filter((message) => message.id !== partialId),
        );
      }
    };
    follower.pause();

    try {
      await streamCopilotTurn(
        streamConversationId,
        turnKey,
        action,
        answer.onEvent,
        controller.signal,
        onAccepted,
      );
      if (isCurrentConversation() && !answer.ended()) {
        answer.interrupt();
        next = { options: {} };
      } else if (answer.needsState()) {
        next = { options: {} };
      }
    } catch (error) {
      if (!isCurrentConversation()) return;
      if (error instanceof DOMException && error.name === 'AbortError') {
        if (accepted) answer.stop();
        else next = { options: {}, later: true };
      } else if (
        error instanceof CopilotStreamRequestError &&
        error.status < 500
      ) {
        // A turn refusal: the state says what to offer instead.
        const { reason } = error;
        if (reason === 'TURN_ROLE_CHANGED') {
          follower.reset();
          setTurnFailure({
            reason: 'role_changed',
            message: TURN_ROLE_CHANGED_MESSAGE,
          });
        } else if (!reason) {
          toast.error(error.message);
        }
        next = {
          options: {
            autoResume: reason !== undefined && reason !== 'TURN_NEEDS_USER',
          },
        };
      } else if (accepted) {
        if (!answer.ended()) {
          answer.interrupt();
          toast.error('Kết nối với Copilot bị gián đoạn.');
        }
        next = { options: {} };
      } else {
        // The request never got through: ask again at the next poll, which
        // also keeps an automatic resume from spinning while offline.
        if (!isAutomatic) toast.error('Không thể kết nối với Copilot.');
        next = { options: {}, later: true };
      }
    } finally {
      releaseStream(controller, turnKey);
      if (accepted) options.onTurnComplete?.();
      if (next && isCurrentConversation()) {
        if (next.later) {
          follower.followLater(streamConversationId, next.options);
        } else {
          void follow(streamConversationId, next.options);
        }
      }
    }
  }

  // Resolves true once the server accepted the turn (2xx stream, even if it is
  // aborted later) and false when the request never reached the write.
  async function send(
    content: string,
    draftChoice?: CopilotDraftChoiceInput,
  ): Promise<boolean> {
    const trimmed = content.trim();
    if (
      !trimmed ||
      isSending ||
      isTurnRunning ||
      blockedByPendingAction ||
      quotaExceededMessage !== null
    ) {
      return false;
    }

    const sendConversationId = conversationId;
    const isCurrentConversation = () =>
      activeConversationIdRef.current === sendConversationId;
    // Local ids do not survive a round trip: a persisted question comes back
    // under the server's id. Counting the copies of this exact text does, and
    // it is read before the optimistic bubble exists. The ref, not the render
    // closure, so it always matches what the history baseline flag describes.
    const knownMatching = messagesRef.current.filter(
      (message) =>
        message.role === 'USER' && message.content.trim() === trimmed,
    ).length;
    const historyWasLoaded = historyBaselineAppliedRef.current;

    // A new question replaces whatever turn was being offered.
    follower.reset();
    partialIdRef.current = null;
    setIsSending(true);
    setIsWaitingForResponse(true);
    setStreamingContent('');
    setTurnFailure(null);
    const optimisticMessageId = crypto.randomUUID();
    setMessages((current) => [
      ...current,
      {
        id: optimisticMessageId,
        role: 'USER',
        content: trimmed,
        createdAt: new Date().toISOString(),
      },
    ]);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const turnKey = crypto.randomUUID();
    turnRef.current = { conversationId: sendConversationId, turnKey };
    const answer = openAnswer(isCurrentConversation);
    // Only the API layer knows whether the 2xx response ever arrived; a fetch
    // that rejects and a stream that dies mid-read look the same from here.
    let accepted = false;
    const onAccepted = () => {
      accepted = true;
    };
    // A failure before the response headers leaves the outcome unknown: the
    // turn may have been billed even though this client cannot tell.
    let turnMayBeCounted = false;
    let askServer = false;

    // The page restores the question into the composer on a `false` result,
    // so the optimistic bubble must go or the question would show twice.
    const dropOptimisticMessage = () => {
      if (!isCurrentConversation()) return;
      setMessages((current) =>
        current.filter((message) => message.id !== optimisticMessageId),
      );
    };

    // The backend persists the question before it flushes the SSE headers and
    // does not cancel that write when the browser hangs up, so the POST can
    // still commit after this read. Only presence in the history proves
    // anything: absence is always "unknown", never "lost". Copies are counted
    // by exact text because client ids do not survive the round trip, the
    // clocks can disagree, and the user may repeat an earlier question word
    // for word.
    const reconcileOutcome = async (): Promise<{
      outcome: 'persisted' | 'unknown';
      items: CopilotMessage[] | null;
    }> => {
      // Its own controller: this read also runs after a Stop, when the POST's
      // signal is already aborted and would reject before dispatch.
      const reconcileController = new AbortController();
      reconcileControllerRef.current?.abort();
      reconcileControllerRef.current = reconcileController;
      try {
        const page = await getCopilotConversationMessages(
          sendConversationId,
          reconcileController.signal,
        );
        const fetchedMatching = page.items.filter(
          (message) =>
            message.role === 'USER' && message.content.trim() === trimmed,
        ).length;
        // Only an extra copy of this exact text proves this send landed. A
        // capped page can hide older ones, a repeat adds nothing new, and the
        // local list may still be loading, so every other case is unknown.
        if (historyWasLoaded && fetchedMatching > knownMatching) {
          return { outcome: 'persisted', items: page.items };
        }
        // The server knowing this very turn proves the question is stored.
        const turn = await getCopilotTurn(sendConversationId);
        return {
          outcome: turn?.turnKey === turnKey ? 'persisted' : 'unknown',
          items: null,
        };
      } catch {
        return { outcome: 'unknown', items: null };
      } finally {
        if (reconcileControllerRef.current === reconcileController) {
          reconcileControllerRef.current = null;
        }
      }
    };

    // Shared by every failure that cannot prove the write never happened: a
    // transport drop, a 5xx that may follow a committed write, a Stop before
    // the response headers.
    const handleUnconfirmedSend = async () => {
      const { outcome, items } = await reconcileOutcome();
      // The read can outlive the conversation it was started for: a switch
      // aborts it, and every write and every toast below belongs to the old one.
      const owns =
        abortControllerRef.current === controller && isCurrentConversation();
      if (outcome === 'persisted') {
        // The turn was taken: the fetched page replaces the optimistic bubble
        // with the real message, so nothing is duplicated.
        accepted = true;
        if (owns && items) setMessages(items);
        if (owns) {
          toast.error(
            'Mất kết nối khi gửi. Câu hỏi đã được ghi nhận, hãy mở lại cuộc trò chuyện để xem phản hồi.',
          );
        }
      } else {
        // Unknown: the page hands the question back, but the write may still
        // commit, so usage and the list must still refresh.
        if (owns) dropOptimisticMessage();
        turnMayBeCounted = true;
        if (owns) {
          toast.error(
            'Không thể xác nhận câu hỏi đã gửi chưa. Kiểm tra lại lịch sử trước khi gửi lại.',
          );
        }
      }
    };

    try {
      await streamCopilotMessage(
        conversationId,
        trimmed,
        answer.onEvent,
        controller.signal,
        onAccepted,
        draftChoice,
        turnKey,
      );
      // A clean close with no terminal event: keep the text as a failed
      // partial and record the interruption. A clean close shows no toast.
      if (isCurrentConversation() && !answer.ended()) {
        answer.interrupt();
        askServer = true;
      } else {
        askServer = answer.needsState();
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        if (!isCurrentConversation()) {
          // A switch aborts the same way, and the server may have counted the
          // turn before the first byte: refresh usage without touching B.
          accepted = true;
        } else if (accepted) {
          // A Stop after the response headers: the turn was counted.
          answer.stop();
        } else if (abortControllerRef.current === controller) {
          // A Stop can land while the token lookup is still running, before
          // the POST is even dispatched: the write is not proven, so ask the
          // history instead of assuming the server took it. No ownership means
          // the hook unmounted, so no read may outlive it.
          await handleUnconfirmedSend();
        } else {
          // Unmounted mid-send: the turn may still have been counted.
          accepted = true;
        }
      } else if (accepted) {
        // The 2xx response arrived, so the server already persisted and counted
        // the turn: it resolves true and the question stays sent. The
        // connection dropped mid-stream: record an interrupted failure.
        if (isCurrentConversation() && !answer.ended()) {
          const hadText = answer.hasText();
          answer.interrupt();
          askServer = true;
          toast.error(
            hadText
              ? 'Kết nối với Copilot bị gián đoạn.'
              : 'Không thể gửi câu hỏi cho Copilot.',
          );
        }
      } else if (
        error instanceof CopilotStreamRequestError &&
        error.status < 500
      ) {
        // A 4xx proves the write never reached the database. A 5xx does not:
        // the row can be committed before a later step fails.
        dropOptimisticMessage();
        // The rejection belongs to a conversation the user may have left.
        if (isCurrentConversation()) {
          // The turn offered before this question is still there.
          askServer = true;
          if (error.errorCode === 'PLAN_LIMIT_EXCEEDED') {
            setQuotaExceededMessage(error.message);
            toast.error(error.message);
          } else if (error.reason === 'TURN_RUNNING') {
            toast.info(error.message);
          } else {
            toast.error('Không thể gửi câu hỏi cho Copilot.');
          }
        }
      } else {
        await handleUnconfirmedSend();
        askServer = true;
      }
    } finally {
      if (accepted || turnMayBeCounted) options.onTurnComplete?.();
      const owned = abortControllerRef.current === controller;
      releaseStream(controller, turnKey);
      if (askServer && owned && isCurrentConversation()) {
        void follow(sendConversationId);
      }
    }
    return accepted;
  }

  function stop() {
    const turn = turnRef.current;
    // Clear the ref first so a second click does not send the stop request
    // twice.
    turnRef.current = null;
    if (turn) {
      requestStop(turn.conversationId, turn.turnKey);
    } else if (isTurnRunning && follower.turn) {
      // Followed, not streamed: the key comes from the server, and the next
      // poll shows the turn as stopped.
      const { turnKey } = follower.turn;
      if (stoppingRef.current === turnKey) return;
      stoppingRef.current = turnKey;
      requestStop(conversationId, turnKey);
    }
    abortControllerRef.current?.abort();
    // A second Stop must also cut a history read that is still running.
    reconcileControllerRef.current?.abort();
  }

  // Fire-and-forget: do not wait for the stop response. On failure, show a
  // toast only if the user is still in that conversation.
  function requestStop(stopConversationId: string, turnKey: string) {
    stopCopilotTurn(stopConversationId, turnKey).catch(() => {
      if (stoppingRef.current === turnKey) stoppingRef.current = null;
      if (activeConversationIdRef.current === stopConversationId) {
        toast.error(
          'Chưa dừng được Copilot. Câu trả lời đầy đủ có thể vẫn xuất hiện trong lịch sử.',
        );
      }
    });
  }

  const status = follower.turn?.status;
  const turnAction: 'resume' | 'rerun' | null = isSending
    ? null
    : status === 'FAILED' || status === 'CRASHED'
      ? 'resume'
      : status === 'EXPIRED'
        ? 'rerun'
        : null;

  function continueTurn() {
    if (!follower.turn || !turnAction) return;
    void continueStream(
      follower.turn.turnKey,
      turnAction === 'rerun'
        ? { kind: 'rerun' }
        : { kind: 'resume', manual: true },
    );
  }

  // The page restores a rejected question only into the conversation it was
  // typed in, never into whichever one the user switched to meanwhile.
  function isActiveConversation(id: string) {
    return activeConversationIdRef.current === id;
  }

  // A confirm/cancel can outlive a conversation switch; only clear the action
  // it was actually started for, never whatever the new conversation holds.
  function clearPendingAction(actionId: string) {
    setPendingAction((current) => (current?.id === actionId ? null : current));
  }

  // The backend answers CONFLICT for an action that is expired, already
  // confirmed, already cancelled, or bound to another draft; none of those can
  // be resolved from this UI anymore, so stop blocking the composer on it.
  // Only a stable `reason` detail may claim expiry: the message text is
  // display-only and must never drive logic. The notice is persistent, so it
  // may only land in the conversation the request was started in.
  function dropIfResolvedElsewhere(
    error: unknown,
    actionId: string,
    requestConversationId: string,
  ): boolean {
    if (getApiErrorCode(error) !== 'CONFLICT') return false;
    clearPendingAction(actionId);
    if (
      getApiErrorDetails(error)?.reason === 'EXPIRED' &&
      activeConversationIdRef.current === requestConversationId
    ) {
      setPendingActionNotice(PENDING_ACTION_EXPIRED_NOTICE);
    }
    toast.info(PENDING_ACTION_STALE_MESSAGE);
    return true;
  }

  async function resolvePendingAction(kind: 'confirm' | 'cancel') {
    if (!pendingAction || busyAction !== null) return;
    const actionId = pendingAction.id;
    const requestConversationId = activeConversationIdRef.current;
    const requestId = ++pendingActionRequestRef.current;
    setBusyState({ actionId, kind });
    try {
      if (kind === 'confirm') {
        await confirmCopilotAction(actionId);
        clearPendingAction(actionId);
        toast.success('Đã gửi email nhắc thanh toán.');
      } else {
        await cancelCopilotAction(actionId);
        clearPendingAction(actionId);
      }
    } catch (error) {
      if (!dropIfResolvedElsewhere(error, actionId, requestConversationId)) {
        toast.error(
          kind === 'confirm'
            ? 'Không thể gửi email nhắc thanh toán.'
            : 'Không thể hủy email đang chờ.',
        );
      }
    } finally {
      if (pendingActionRequestRef.current === requestId) setBusyState(null);
    }
  }

  async function confirm() {
    await resolvePendingAction('confirm');
  }

  async function cancel() {
    await resolvePendingAction('cancel');
  }

  async function confirmBatchPendingActions(actionIds: string[]) {
    if (batchBusy || actionIds.length === 0) return;
    const requestId = ++pendingActionRequestRef.current;
    setBatchBusy(true);
    try {
      const signature = [...actionIds].sort().join(',');
      if (batchConfirmKeyRef.current?.signature !== signature) {
        batchConfirmKeyRef.current = {
          signature,
          key: crypto.randomUUID(),
        };
      }
      const result = await confirmCopilotActionsBatch(
        actionIds,
        batchConfirmKeyRef.current.key,
      );
      const confirmedIds = new Set<string>();
      const failedErrors: Record<string, string> = {};
      for (const item of result.results) {
        if (item.status === 'CONFIRMED') {
          confirmedIds.add(item.actionId);
        } else {
          failedErrors[item.actionId] =
            item.message ?? 'Không gửi được email này.';
        }
      }
      setBatchPendingActions((current) =>
        current.filter((action) => !confirmedIds.has(action.id)),
      );
      setBatchItemErrors((current) => {
        const next = { ...current };
        for (const id of confirmedIds) delete next[id];
        return { ...next, ...failedErrors };
      });
      if (result.failed === 0) {
        toast.success(`Đã gửi ${result.succeeded} email nhắc thanh toán.`);
      } else {
        toast.error(
          `Đã gửi ${result.succeeded}/${result.results.length} email. Các mục còn lại cần kiểm tra.`,
        );
      }
    } catch {
      // A whole-request failure sent nothing we know of; keep every item
      // pending so the user can retry the selection.
      toast.error('Không thể gửi các email nhắc thanh toán đã chọn.');
    } finally {
      if (pendingActionRequestRef.current === requestId) setBatchBusy(false);
    }
  }

  async function cancelBatchPendingActions(actionIds?: string[]) {
    const ids = actionIds ?? batchPendingActions.map((action) => action.id);
    if (batchBusy || ids.length === 0) return;
    const requestId = ++pendingActionRequestRef.current;
    setBatchBusy(true);
    try {
      const settled = await Promise.allSettled(
        ids.map((id) => cancelCopilotAction(id)),
      );
      const resolved = new Set<string>();
      settled.forEach((outcome, index) => {
        if (
          outcome.status === 'fulfilled' ||
          getApiErrorCode(outcome.reason) === 'CONFLICT'
        ) {
          resolved.add(ids[index]);
        }
      });
      setBatchPendingActions((current) =>
        current.filter((action) => !resolved.has(action.id)),
      );
      setBatchItemErrors((current) => {
        const next = { ...current };
        for (const id of resolved) delete next[id];
        return next;
      });
      if (resolved.size === ids.length) {
        toast.success(`Đã hủy ${resolved.size} email đang chờ.`);
      } else {
        toast.error('Không hủy được tất cả email đang chờ.');
      }
    } finally {
      if (pendingActionRequestRef.current === requestId) setBatchBusy(false);
    }
  }

  function applyTurnResult(result: CopilotTurnResult) {
    setMessages((current) => [...current, result.message]);
    applyPendingState(result.pendingAction, result.pendingActions);
  }

  return {
    messages,
    pendingAction,
    pendingActionNotice,
    batchPendingActions,
    batchBusy,
    batchItemErrors,
    confirmBatchPendingActions,
    cancelBatchPendingActions,
    send,
    stop,
    // A turn followed on the server blocks the composer like a stream does.
    isSending: isSending || isTurnRunning,
    isTurnRunning,
    turnAction,
    continueTurn,
    isWaitingForResponse,
    streamingContent,
    confirm,
    cancel,
    applyTurnResult,
    isActiveConversation,
    busy,
    busyAction,
    blockedByPendingAction,
    isLoadingHistory,
    quotaExceededMessage,
    turnFailure,
  };
}
