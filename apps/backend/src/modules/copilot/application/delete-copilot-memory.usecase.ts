import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { currentMemoryOwner } from './copilot-memory-owner';
import {
  COPILOT_MEMORY_REPOSITORY,
  type ICopilotMemoryRepository,
} from './copilot-memory-repository.port';

@Injectable()
export class DeleteCopilotMemoryUseCase {
  constructor(
    @Inject(COPILOT_MEMORY_REPOSITORY)
    private readonly memoryRepo: ICopilotMemoryRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(id: string): Promise<void> {
    const { owner } = currentMemoryOwner(this.tenantContext);
    if (!(await this.memoryRepo.delete(owner, id))) {
      throw new AppError(ErrorCode.NOT_FOUND, 'Ghi nhớ này không còn tồn tại.');
    }
  }
}
