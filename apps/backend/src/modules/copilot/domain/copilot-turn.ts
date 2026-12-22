/** Một lượt Copilot (turn) sống sót qua kết nối bị mất và resume từ checkpoint (#582). */
import type { DraftLanguage, DraftTone, Role } from '@casso-ar/shared-types';

export const COPILOT_TURN_LEASE_SECONDS = 30;
export const COPILOT_TURN_RENEW_SECONDS = 10;
export const COPILOT_TURN_CHECKPOINT_TTL_MINUTES = 10;
export const MAX_COPILOT_TURN_AUTO_RESUMES = 2;

export type CopilotTurnStatus =
  | 'RUNNING'
  | 'INTERRUPTED'
  | 'COMPLETED'
  | 'STOPPED'
  | 'CANCELLED';

export type CopilotTurnViewStatus =
  | 'RUNNING'
  | 'CRASHED'
  | 'FAILED'
  | 'EXPIRED'
  | 'COMPLETED'
  | 'STOPPED'
  | 'CANCELLED';

export interface CopilotTurnToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface CopilotTurnRound {
  content: string;
  toolCalls: CopilotTurnToolCall[];
  /** callId → result */
  results: Record<string, unknown>;
  /** callId → receivableId → item */
  batchItems: Record<string, Record<string, unknown>>;
}

export interface CopilotTurnCheckpoint {
  rounds: CopilotTurnRound[];
}

export interface CopilotTurnDraftChoice {
  tone: DraftTone | null;
  language: DraftLanguage | null;
  organizationDefaultFields: Array<'tone' | 'language'>;
}

export interface CopilotTurn {
  id: string;
  organizationId: string;
  userId: string;
  conversationId: string;
  /** Idempotency-Key của câu hỏi. */
  turnKey: string;
  userMessageId: string;
  /** Vai trò của người dùng khi turn bắt đầu. */
  role: Role;
  draftChoice: CopilotTurnDraftChoice | null;
  status: CopilotTurnStatus;
  attempt: number;
  autoResumeCount: number;
  /** null khi không ai đang chạy turn. */
  leaseExpiresAt: Date | null;
  stopRequested: boolean;
  checkpoint: CopilotTurnCheckpoint | null;
  checkpointExpiresAt: Date | null;
  errorCode: string | null;
  /** null khi turn bị dừng trước khi có text nào. */
  assistantMessageId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Trạng thái mà client được phép thấy. Lease còn sống thì không bao giờ EXPIRED.
 * So sánh thời gian phải dùng clock của database (now()), không dùng new Date().
 */
export function copilotTurnView(
  turn: CopilotTurn,
  now: Date,
): CopilotTurnViewStatus {
  switch (turn.status) {
    case 'COMPLETED':
    case 'STOPPED':
    case 'CANCELLED':
      return turn.status;
    case 'RUNNING': {
      const leaseAlive =
        turn.leaseExpiresAt !== null && turn.leaseExpiresAt > now;
      if (leaseAlive) return 'RUNNING';
      const ttlOver =
        turn.checkpointExpiresAt === null || turn.checkpointExpiresAt <= now;
      return ttlOver ? 'EXPIRED' : 'CRASHED';
    }
    case 'INTERRUPTED': {
      const ttlOver =
        turn.checkpointExpiresAt === null || turn.checkpointExpiresAt <= now;
      return ttlOver ? 'EXPIRED' : 'FAILED';
    }
  }
}

/** Ném khi attempt không còn khớp — chủ lease cũ không được ghi nữa. */
export class CopilotTurnLeaseLostError extends Error {
  constructor() {
    super('Copilot turn lease lost: attempt does not match');
    this.name = 'CopilotTurnLeaseLostError';
  }
}
