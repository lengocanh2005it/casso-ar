import { Injectable } from '@nestjs/common';

export interface CopilotTurnIdentity {
  organizationId: string;
  userId: string;
  conversationId: string;
  turnKey: string;
}

@Injectable()
export class CopilotTurnRegistry {
  // ponytail: in-process only, valid while one backend instance runs (see ADR-0014); #582 moves cancellation to the turn row.
  private readonly turns = new Map<string, AbortController>();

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
    const controller = new AbortController();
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
    if (!controller) return false;
    controller.abort();
    return true;
  }
}
