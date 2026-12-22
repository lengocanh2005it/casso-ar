import type { Role } from '@casso-ar/shared-types';
import type { EntityManager } from 'typeorm';
import type { CopilotTurn, CopilotTurnToolCall } from '../domain/copilot-turn';

export const COPILOT_TURN_REPOSITORY = Symbol('COPILOT_TURN_REPOSITORY');

export interface CopilotTurnOwner {
  organizationId: string;
  userId: string;
  conversationId: string;
}

/** Định danh một attempt cụ thể của turn, dùng cho mọi lần ghi. */
export interface CopilotTurnRef {
  id: string;
  organizationId: string;
  attempt: number;
}

export type CopilotTurnClaimResult =
  | { kind: 'CLAIMED'; turn: CopilotTurn }
  | { kind: 'RUNNING' }
  | { kind: 'FINISHED'; status: 'COMPLETED' | 'STOPPED' | 'CANCELLED' }
  | { kind: 'EXPIRED' }
  | { kind: 'NOT_EXPIRED' }
  | { kind: 'ROLE_CHANGED' }
  | { kind: 'NEEDS_USER' }
  | { kind: 'NOT_FOUND' };

export interface BeginTurnInput {
  organizationId: string;
  userId: string;
  conversationId: string;
  turnKey: string;
  userMessageId: string;
  role: Role;
  draftChoice: CopilotTurn['draftChoice'];
}

export interface BeginTurnResult {
  turn: CopilotTurn;
  /** true khi turn đã tồn tại từ trước (idempotent retry). */
  existing: boolean;
}

/** Turn kèm now() của database: mọi so sánh lease/TTL dùng cùng một đồng hồ. */
export interface CopilotTurnReading {
  turn: CopilotTurn;
  now: Date;
}

export interface ICopilotTurnRepository {
  /**
   * Bắt đầu một turn mới. manager là BẮT BUỘC vì part 3 chạy trong transaction
   * lưu câu hỏi. Turn cùng key đã tồn tại → trả về kèm existing=true, không đổi gì.
   * Nếu turn cùng key thuộc về user khác → ném AppError(FORBIDDEN).
   * Một turn chưa xong khác trong cùng hội thoại: lease còn sống → ném
   * AppError(CONFLICT) với details.reason='TURN_RUNNING'; ngược lại huỷ turn cũ
   * và xoá checkpoint của nó.
   */
  begin(
    input: BeginTurnInput,
    manager: EntityManager,
  ): Promise<BeginTurnResult>;

  /**
   * Chiếm một turn không có ai chạy. Trả về result, không ném exception.
   * Chỉ claim tự động (manual=false) mới tăng autoResumeCount.
   */
  claim(
    owner: CopilotTurnOwner,
    turnKey: string,
    options: { manual: boolean; role: Role },
  ): Promise<CopilotTurnClaimResult>;

  /** "Chạy lại": chỉ dành cho turn EXPIRED. Reset attempt, checkpoint, autoResumeCount. */
  restart(
    owner: CopilotTurnOwner,
    turnKey: string,
    options: { role: Role },
  ): Promise<CopilotTurnClaimResult>;

  /**
   * Gia hạn lease. Được phép sau khi lease hết hạn, miễn là attempt còn khớp
   * và status vẫn là RUNNING. Trả về { owned, stopRequested }.
   */
  renew(ref: CopilotTurnRef): Promise<{
    owned: boolean;
    stopRequested: boolean;
  }>;

  /**
   * Thêm một round mới vào checkpoint. index phải bằng số round hiện có,
   * ngược lại ném Error. Zero rows → CopilotTurnLeaseLostError.
   */
  saveRound(
    ref: CopilotTurnRef,
    index: number,
    data: { content: string; toolCalls: CopilotTurnToolCall[] },
    manager?: EntityManager,
  ): Promise<void>;

  /** Ghi kết quả tool call vào round đã tồn tại. Round không tồn tại → Error. */
  saveToolResult(
    ref: CopilotTurnRef,
    index: number,
    callId: string,
    result: unknown,
    manager?: EntityManager,
  ): Promise<void>;

  /** Ghi item batch vào round đã tồn tại. Round không tồn tại → Error. */
  saveBatchItem(
    ref: CopilotTurnRef,
    index: number,
    callId: string,
    receivableId: string,
    item: unknown,
    manager?: EntityManager,
  ): Promise<void>;

  /** Kết thúc turn: xoá checkpoint và lease. */
  finish(
    ref: CopilotTurnRef,
    input: {
      status: 'COMPLETED' | 'STOPPED';
      assistantMessageId: string | null;
    },
    manager?: EntityManager,
  ): Promise<void>;

  /** Gián đoạn turn: giữ checkpoint, xoá lease. */
  interrupt(ref: CopilotTurnRef, errorCode: string): Promise<void>;

  /**
   * Yêu cầu dừng. Lease còn sống → set stopRequested=true.
   * Chưa xong nhưng không ai chạy → STOPPED và xoá checkpoint.
   * Trả về true nếu có thay đổi.
   */
  requestStop(owner: CopilotTurnOwner, turnKey: string): Promise<boolean>;

  /** Tìm theo turnKey trong hội thoại, không bao gồm nội dung checkpoint. */
  findByKey(
    owner: CopilotTurnOwner,
    turnKey: string,
  ): Promise<CopilotTurnReading | null>;

  /** Turn mới nhất trong hội thoại, không bao gồm nội dung checkpoint. */
  findLatest(owner: CopilotTurnOwner): Promise<CopilotTurnReading | null>;

  /**
   * Tác vụ hệ thống, chạy trên mọi tổ chức (không có tenant context).
   * Xoá checkpoint của turn chưa xong mà TTL đã quá và lease không còn sống.
   */
  clearExpiredCheckpoints(): Promise<number>;

  /** Xoá turn đã xong hoặc hết hạn trước mốc thời gian. */
  deleteOldFinished(before: Date): Promise<number>;
}
