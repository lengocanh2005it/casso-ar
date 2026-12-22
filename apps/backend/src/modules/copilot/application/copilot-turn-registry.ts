import { Injectable } from '@nestjs/common';

export interface CopilotTurnIdentity {
  organizationId: string;
  userId: string;
  conversationId: string;
  turnKey: string;
}

// How long an early Stop (arrived before the turn registered) is remembered.
// The browser may send Stop before the stream request has registered, so the
// registry must not forget the intent immediately.
export const EARLY_STOP_TTL_MS = 60_000;

@Injectable()
export class CopilotTurnRegistry {
  // ponytail: in-process only, valid while one backend instance runs (see ADR-0014); #582 moves cancellation to the turn row.
  private readonly turns = new Map<string, AbortController>();
  // Keys for which an early Stop was received but no turn is running yet.
  // The timer deletes the entry after EARLY_STOP_TTL_MS and is unref()ed so
  // it cannot keep the process alive.
  private readonly earlyStops = new Map<string, NodeJS.Timeout>();

  private keyOf(turn: CopilotTurnIdentity): string {
    return JSON.stringify([
      turn.organizationId,
      turn.userId,
      turn.conversationId,
      turn.turnKey,
    ]);
  }

  register(turn: CopilotTurnIdentity): {
    signal: AbortSignal;
    release: () => void;
  } {
    const key = this.keyOf(turn);
    const existing = this.turns.get(key);
    if (existing) {
      // Duplicate registration: the running turn keeps its controller.
      // This request is answered by idempotency, so give it a fresh,
      // unregistered signal and a no-op release.
      const controller = new AbortController();
      return { signal: controller.signal, release: () => {} };
    }

    // If an early Stop was remembered for this key, consume it: the new
    // turn must start already aborted. Still register the controller so
    // release() works the same.
    const earlyTimer = this.earlyStops.get(key);
    const wasEarlyStopped = earlyTimer !== undefined;
    if (earlyTimer) {
      clearTimeout(earlyTimer);
      this.earlyStops.delete(key);
    }

    const controller = new AbortController();
    if (wasEarlyStopped) controller.abort();
    this.turns.set(key, controller);
    return {
      signal: controller.signal,
      release: () => {
        // Only delete if the entry still holds THIS controller — a newer
        // registration for the same key may have replaced it.
        if (this.turns.get(key) === controller) {
          this.turns.delete(key);
        }
      },
    };
  }

  stop(turn: CopilotTurnIdentity): boolean {
    const key = this.keyOf(turn);
    const controller = this.turns.get(key);
    if (controller) {
      controller.abort();
      return true;
    }

    // No running turn: remember this early Stop for a short TTL so a turn
    // that registers within the window starts already aborted. A repeated
    // early Stop replaces the timer.
    const existingTimer = this.earlyStops.get(key);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      this.earlyStops.delete(key);
    }, EARLY_STOP_TTL_MS);
    timer.unref();
    this.earlyStops.set(key, timer);
    return false;
  }
}
