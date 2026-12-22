import type { EntityManager } from 'typeorm';
import type { CopilotMemory } from '../domain/copilot-memory';

export const COPILOT_MEMORY_REPOSITORY = Symbol('COPILOT_MEMORY_REPOSITORY');

/** Ghi nhớ thuộc về đúng một người trong một tổ chức. */
export interface CopilotMemoryOwner {
  organizationId: string;
  userId: string;
}

export interface CopilotMemoryView extends CopilotMemory {
  /** null khi là ghi nhớ chung hoặc khách hàng không còn trong phạm vi được xem. */
  customerName: string | null;
  /** false khi gắn với khách hàng mà người dùng hiện không được xem. */
  customerAccessible: boolean;
}

export interface ICopilotMemoryRepository {
  /** Khoá tới hết giao dịch để giới hạn số mục đúng khi ghi đồng thời. */
  lockOwner(owner: CopilotMemoryOwner, manager: EntityManager): Promise<void>;
  /**
   * Mọi ghi nhớ còn hiệu lực, mới nhất trước. Truyền salesRepresentativeId để
   * chỉ coi khách hàng có khoản phải thu được giao cho người đó là xem được.
   */
  listActive(
    owner: CopilotMemoryOwner,
    salesRepresentativeId: string | null,
    now: Date,
    manager?: EntityManager,
  ): Promise<CopilotMemoryView[]>;
  /** false khi người dùng không còn là thành viên của tổ chức. */
  insert(memory: CopilotMemory, manager: EntityManager): Promise<boolean>;
  renew(
    owner: CopilotMemoryOwner,
    id: string,
    expiresAt: Date,
    manager: EntityManager,
  ): Promise<void>;
  /** Mục bị thay được giữ lại (không còn hiệu lực) để có thể hoàn tác. */
  markReplaced(
    owner: CopilotMemoryOwner,
    ids: string[],
    replacedById: string,
    manager: EntityManager,
  ): Promise<void>;
  findReplacedBy(
    owner: CopilotMemoryOwner,
    id: string,
    now: Date,
    manager: EntityManager,
  ): Promise<CopilotMemory[]>;
  restore(
    owner: CopilotMemoryOwner,
    ids: string[],
    manager: EntityManager,
  ): Promise<void>;
  /** Xoá cả các mục mà nó đã thay. false khi không có mục còn hiệu lực đó. */
  delete(
    owner: CopilotMemoryOwner,
    id: string,
    manager?: EntityManager,
  ): Promise<boolean>;
  deleteAll(owner: CopilotMemoryOwner, manager?: EntityManager): Promise<void>;
  /** Tác vụ hệ thống, chạy trên mọi tổ chức. */
  deleteExpired(now: Date): Promise<number>;
}
