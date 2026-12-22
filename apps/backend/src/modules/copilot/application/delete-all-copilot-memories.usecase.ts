import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { currentMemoryOwner } from './copilot-memory-owner';
import {
  COPILOT_MEMORY_REPOSITORY,
  type ICopilotMemoryRepository,
} from './copilot-memory-repository.port';

@Injectable()
export class DeleteAllCopilotMemoriesUseCase {
  constructor(
    @Inject(COPILOT_MEMORY_REPOSITORY)
    private readonly memoryRepo: ICopilotMemoryRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(): Promise<void> {
    await this.memoryRepo.deleteAll(
      currentMemoryOwner(this.tenantContext).owner,
    );
  }
}
