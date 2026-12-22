import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { isSameMemory, MAX_COPILOT_MEMORIES } from '../domain/copilot-memory';
import { currentMemoryOwner } from './copilot-memory-owner';
import {
  COPILOT_MEMORY_REPOSITORY,
  type ICopilotMemoryRepository,
} from './copilot-memory-repository.port';

/** Hoàn tác một lần ghi nhớ: bỏ mục mới và khôi phục mục nó đã thay (nếu có). */
@Injectable()
export class UndoCopilotMemoryUseCase {
  constructor(
    @Inject(COPILOT_MEMORY_REPOSITORY)
    private readonly memoryRepo: ICopilotMemoryRepository,
    private readonly dataSource: DataSource,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(id: string): Promise<void> {
    const { owner, salesRepresentativeId } = currentMemoryOwner(
      this.tenantContext,
    );
    const now = new Date();
    await this.dataSource.transaction(async (manager) => {
      await this.memoryRepo.lockOwner(owner, manager);
      const active = await this.memoryRepo.listActive(
        owner,
        salesRepresentativeId,
        now,
        manager,
      );
      if (!active.some((memory) => memory.id === id)) {
        throw new AppError(
          ErrorCode.NOT_FOUND,
          'Ghi nhớ này đã được xoá hoặc thay bằng nội dung khác.',
        );
      }
      const others = active.filter((memory) => memory.id !== id);
      const restored = (
        await this.memoryRepo.findReplacedBy(owner, id, now, manager)
      ).filter(
        (replaced) => !others.some((memory) => isSameMemory(memory, replaced)),
      );
      if (others.length + restored.length > MAX_COPILOT_MEMORIES) {
        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          `Chỉ được lưu tối đa ${MAX_COPILOT_MEMORIES} ghi nhớ. Hãy xoá bớt trước khi hoàn tác.`,
        );
      }
      // Khôi phục trước khi xoá: xoá mục mới sẽ xoá luôn mục còn bị nó thay.
      if (restored.length > 0) {
        await this.memoryRepo.restore(
          owner,
          restored.map((memory) => memory.id),
          manager,
        );
      }
      await this.memoryRepo.delete(owner, id, manager);
    });
  }
}
