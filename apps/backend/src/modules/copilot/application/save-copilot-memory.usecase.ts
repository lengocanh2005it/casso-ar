import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  CUSTOMER_REPOSITORY,
  type ICustomerRepository,
} from '../../customers/application/customer-repository.port';
import {
  type CopilotMemory,
  createCopilotMemory,
  isQuotedFromMessage,
  isSameMemory,
  MAX_COPILOT_MEMORIES,
} from '../domain/copilot-memory';
import { currentMemoryOwner } from './copilot-memory-owner';
import {
  COPILOT_MEMORY_REPOSITORY,
  type CopilotMemoryOwner,
  type ICopilotMemoryRepository,
} from './copilot-memory-repository.port';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface SaveCopilotMemoryInput {
  // unknown vì các giá trị này do mô hình điền vào tham số tool.
  content: unknown;
  quote: unknown;
  customerId?: unknown;
  replacesMemoryId?: unknown;
  /** Tin nhắn hiện tại của người dùng, do server cung cấp. */
  userMessage: string;
}

export interface SavedCopilotMemory {
  memoryId: string;
  outcome: 'CREATED' | 'RENEWED' | 'REPLACED';
  content: string;
  previousContent: string | null;
  customerName: string | null;
  expiresAt: Date;
}

@Injectable()
export class SaveCopilotMemoryUseCase {
  constructor(
    @Inject(COPILOT_MEMORY_REPOSITORY)
    private readonly memoryRepo: ICopilotMemoryRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo: ICustomerRepository,
    private readonly dataSource: DataSource,
    private readonly tenantContext: TenantContextService,
  ) {}

  /** Ghi lại cùng nội dung chỉ gia hạn, nên gọi lặp lại không tạo mục trùng. */
  async execute(
    input: SaveCopilotMemoryInput,
    manager?: EntityManager,
  ): Promise<SavedCopilotMemory> {
    const { owner, salesRepresentativeId } = currentMemoryOwner(
      this.tenantContext,
    );
    const { content, quote } = input;
    if (typeof content !== 'string' || typeof quote !== 'string') {
      throw invalid('Thiếu nội dung ghi nhớ hoặc câu trích dẫn.');
    }
    const customerId = optionalId(input.customerId, 'customerId');
    const replacesMemoryId = optionalId(
      input.replacesMemoryId,
      'replacesMemoryId',
    );
    if (!isQuotedFromMessage(quote, input.userMessage)) {
      throw invalid(
        'Chỉ ghi nhớ khi chính người dùng yêu cầu trong tin nhắn hiện tại.',
      );
    }
    const now = new Date();
    const draft = this.createMemory(owner, customerId, content, now);
    const customerName = customerId
      ? await this.findVisibleCustomerName(customerId, salesRepresentativeId)
      : null;

    const write = async (
      tx: EntityManager,
    ): Promise<Omit<SavedCopilotMemory, 'customerName'>> => {
      await this.memoryRepo.lockOwner(owner, tx);
      const active = await this.memoryRepo.listActive(
        owner,
        salesRepresentativeId,
        now,
        tx,
      );
      const duplicate = active.find((memory) => isSameMemory(memory, draft));
      const target = active.find((memory) => memory.id === replacesMemoryId);

      if (duplicate && (!target || target.id === duplicate.id)) {
        await this.memoryRepo.renew(owner, duplicate.id, draft.expiresAt, tx);
        return {
          memoryId: duplicate.id,
          outcome: 'RENEWED',
          content: duplicate.content,
          previousContent: null,
          expiresAt: draft.expiresAt,
        };
      }
      if (replacesMemoryId && !target) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          'Không tìm thấy ghi nhớ cần thay.',
        );
      }
      if (target && target.customerId !== draft.customerId) {
        throw invalid(
          'Ghi nhớ mới phải cùng khách hàng với ghi nhớ mà nó thay.',
        );
      }
      if (!target && active.length >= MAX_COPILOT_MEMORIES) {
        throw invalid(
          `Đã đạt tối đa ${MAX_COPILOT_MEMORIES} ghi nhớ. Hãy xoá bớt tại Cài đặt → Copilot → Copilot ghi nhớ rồi thử lại.`,
        );
      }

      const memory: CopilotMemory = { id: randomUUID(), ...draft };
      if (!(await this.memoryRepo.insert(memory, tx))) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'Bạn không còn là thành viên của tổ chức này.',
        );
      }
      if (target) {
        const replaced = duplicate ? [target.id, duplicate.id] : [target.id];
        await this.memoryRepo.markReplaced(owner, replaced, memory.id, tx);
      }
      return {
        memoryId: memory.id,
        outcome: target ? 'REPLACED' : 'CREATED',
        content: memory.content,
        previousContent: target?.content ?? null,
        expiresAt: memory.expiresAt,
      };
    };

    const saved = manager
      ? await write(manager)
      : await this.dataSource.transaction(write);
    return { ...saved, customerName };
  }

  private createMemory(
    owner: CopilotMemoryOwner,
    customerId: string | null,
    content: string,
    now: Date,
  ): Omit<CopilotMemory, 'id'> {
    try {
      return createCopilotMemory({ ...owner, customerId, content, now });
    } catch (error) {
      throw invalid(
        error instanceof Error ? error.message : 'Ghi nhớ không hợp lệ.',
      );
    }
  }

  private async findVisibleCustomerName(
    customerId: string,
    salesRepresentativeId: string | null,
  ): Promise<string> {
    // Mô hình có thể điền tên thay cho id; đừng để Postgres báo lỗi kiểu uuid.
    const customer = !UUID.test(customerId)
      ? null
      : salesRepresentativeId
        ? await this.customerRepo.findByIdForSalesRep(
            customerId,
            salesRepresentativeId,
          )
        : await this.customerRepo.findById(customerId);
    if (!customer) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'Không tìm thấy khách hàng này trong phạm vi bạn được xem.',
      );
    }
    return customer.name;
  }
}

function invalid(message: string): AppError {
  return new AppError(ErrorCode.VALIDATION_ERROR, message);
}

function optionalId(value: unknown, name: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw invalid(`Tham số ${name} phải là chuỗi ký tự.`);
  }
  return value.toLowerCase();
}
