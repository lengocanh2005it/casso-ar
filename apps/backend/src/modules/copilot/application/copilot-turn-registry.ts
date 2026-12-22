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

interface TurnEntry {
  controller: AbortController;
  holders: number;
}

@Injectable()
export class CopilotTurnRegistry {
  // In-process only: aborts a turn running here at once. A turn running in
  // another process is stopped through its turn row, which the heartbeat reads.
  // ponytail: an early Stop (before the turn row exists) is remembered in this
  // process only; with more than one instance (ADR-0014) it can be missed.
  private readonly turns = new Map<string, TurnEntry>();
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
      // Duplicate registration: share the SAME controller and signal with
      // the running turn. Increment the holder count so release() from
      // either request decrements correctly.
      existing.holders += 1;
      let released = false;
      return {
        signal: existing.controller.signal,
        release: () => {
          // Calling the same release twice must count once.
          if (released) return;
          released = true;
          this.releaseEntry(key);
        },
      };
    }

    // If an early Stop was remembered for this key, consume it: the new
    // turn must start already aborted.
    const earlyTimer = this.earlyStops.get(key);
    const wasEarlyStopped = earlyTimer !== undefined;
    if (earlyTimer) {
      clearTimeout(earlyTimer);
      this.earlyStops.delete(key);
    }

    const controller = new AbortController();
    if (wasEarlyStopped) controller.abort();
    const entry: TurnEntry = { controller, holders: 1 };
    this.turns.set(key, entry);

    let released = false;
    return {
      signal: controller.signal,
      release: () => {
        // Calling the same release twice must count once.
        if (released) return;
        released = true;
        this.releaseEntry(key);
      },
    };
  }

  private releaseEntry(key: string): void {
    const entry = this.turns.get(key);
    if (!entry) return;
    entry.holders -= 1;
    if (entry.holders <= 0) {
      this.turns.delete(key);
    }
  }

  stop(turn: CopilotTurnIdentity): boolean {
    const key = this.keyOf(turn);
    const entry = this.turns.get(key);
    if (entry) {
      entry.controller.abort();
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
