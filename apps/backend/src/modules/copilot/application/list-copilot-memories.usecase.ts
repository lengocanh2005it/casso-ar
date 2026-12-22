import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { currentMemoryOwner } from './copilot-memory-owner';
import {
  COPILOT_MEMORY_REPOSITORY,
  type CopilotMemoryView,
  type ICopilotMemoryRepository,
} from './copilot-memory-repository.port';

@Injectable()
export class ListCopilotMemoriesUseCase {
  constructor(
    @Inject(COPILOT_MEMORY_REPOSITORY)
    private readonly memoryRepo: ICopilotMemoryRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(): Promise<CopilotMemoryView[]> {
    const { owner, salesRepresentativeId } = currentMemoryOwner(
      this.tenantContext,
    );
    return this.memoryRepo.listActive(owner, salesRepresentativeId, new Date());
  }
}
