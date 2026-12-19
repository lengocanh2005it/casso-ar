import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { CopilotPinnedPrompt } from '../domain/copilot-pinned-prompt';
import {
  COPILOT_SETTINGS_REPOSITORY,
  type ICopilotSettingsRepository,
} from './copilot-settings-repository.port';

@Injectable()
export class ListPinnedPromptsUseCase {
  constructor(
    @Inject(COPILOT_SETTINGS_REPOSITORY)
    private readonly settingsRepo: ICopilotSettingsRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  execute(): Promise<CopilotPinnedPrompt[]> {
    const user = this.tenantContext.getCurrentUser();
    return this.settingsRepo.listPinned(
      this.tenantContext.getOrganizationId(),
      user?.userId ?? '',
    );
  }
}
