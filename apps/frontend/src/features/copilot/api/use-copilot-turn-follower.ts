import { useCallback, useEffect, useRef, useState } from 'react';
import type { CopilotTurnState } from '../types';
import { getCopilotTurn } from './copilot-api';

export const TURN_POLL_MS = 2_000;

export interface FollowOptions {
  /** false once the server has said that only the user may continue. */
  autoResume?: boolean;
  /** The history was read just before this first look. */
  atOpen?: boolean;
}

export interface TurnFollowerHandlers {
  /** An unfinished turn, to show the matching line. */
  onUnfinished: (turn: CopilotTurnState) => void;
  /** COMPLETED, STOPPED or CANCELLED. false = try again at the next poll. */
  onFinished: (atOpen: boolean) => Promise<boolean>;
  /** A crashed turn the client may continue by itself. */
  onAutoResume: (turnKey: string) => void;
}

const FINISHED = ['COMPLETED', 'STOPPED', 'CANCELLED'];

// A request that never got an answer, or a server fault: worth asking again. A
// 4xx will not change by asking.
function isTransient(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | null)?.response
    ?.status;
  return status === undefined || status >= 500;
}

/**
 * Follows the latest turn of a conversation on the server (#582): at most one
 * poll timer, and an answer that arrives after `reset` changes nothing.
 */
export function useCopilotTurnFollower(
  conversationId: string,
  handlers: TurnFollowerHandlers,
) {
  const [turn, setTurn] = useState<CopilotTurnState | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const epochRef = useRef(0);

  const stopAsking = useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    epochRef.current += 1;
    return epochRef.current;
  }, []);

  const reset = useCallback(() => {
    stopAsking();
    setTurn(null);
  }, [stopAsking]);

  // Stops asking but keeps the turn: it is offered again if continuing fails.
  const pause = useCallback(() => {
    stopAsking();
  }, [stopAsking]);

  const follow = useCallback(
    async function ask(id: string, options: FollowOptions = {}): Promise<void> {
      const epoch = stopAsking();
      const later = (next: FollowOptions) => {
        timerRef.current = setTimeout(() => void ask(id, next), TURN_POLL_MS);
      };

      let state: CopilotTurnState | null;
      try {
        state = await getCopilotTurn(id);
      } catch (error) {
        if (epoch === epochRef.current && isTransient(error)) later(options);
        return;
      }
      if (epoch !== epochRef.current) return;

      if (state && FINISHED.includes(state.status)) {
        const settled = await handlersRef.current.onFinished(
          options.atOpen ?? false,
        );
        if (epoch !== epochRef.current) return;
        if (settled) setTurn(null);
        else later(options);
        return;
      }

      setTurn(state);
      if (!state) return;
      handlersRef.current.onUnfinished(state);
      if (state.status === 'RUNNING') {
        later({ autoResume: options.autoResume });
      } else if (
        state.status === 'CRASHED' &&
        state.canAutoResume &&
        options.autoResume !== false
      ) {
        handlersRef.current.onAutoResume(state.turnKey);
      }
    },
    [stopAsking],
  );

  const followLater = useCallback(
    (id: string, options: FollowOptions = {}) => {
      stopAsking();
      timerRef.current = setTimeout(
        () => void follow(id, options),
        TURN_POLL_MS,
      );
    },
    [stopAsking, follow],
  );

  // A switch or leaving the page stops asking. It never cancels the turn.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the conversation change is what has to stop the polling
  useEffect(() => reset, [conversationId, reset]);

  return { turn, follow, followLater, pause, reset };
}
