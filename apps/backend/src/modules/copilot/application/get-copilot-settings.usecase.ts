import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { CopilotOrganizationSettings } from '../domain/copilot-organization-settings';
import {
  COPILOT_SETTINGS_REPOSITORY,
  type ICopilotSettingsRepository,
} from './copilot-settings-repository.port';

@Injectable()
export class GetCopilotSettingsUseCase {
  constructor(
    @Inject(COPILOT_SETTINGS_REPOSITORY)
    private readonly settingsRepo: ICopilotSettingsRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(): Promise<CopilotOrganizationSettings> {
    const organizationId = this.tenantContext.getOrganizationId();
    return (
      (await this.settingsRepo.findSettings(organizationId)) ??
      CopilotOrganizationSettings.defaults(organizationId)
    );
  }
}
