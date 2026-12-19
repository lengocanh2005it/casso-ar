import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { CopilotOrganizationSettings } from '../domain/copilot-organization-settings';
import {
  COPILOT_SETTINGS_REPOSITORY,
  type ICopilotSettingsRepository,
} from './copilot-settings-repository.port';
import { GetCopilotSettingsUseCase } from './get-copilot-settings.usecase';

export interface UpdateCopilotSettingsInput {
  defaultTone?: DraftTone | null;
  defaultLanguage?: DraftLanguage | null;
}

export interface UpdateCopilotSettingsDeps {
  settingsRepo: ICopilotSettingsRepository;
  tenantContext: TenantContextService;
}

@Injectable()
export class UpdateCopilotSettingsUseCase {
  constructor(
    @Inject(COPILOT_SETTINGS_REPOSITORY)
    private readonly settingsRepo: ICopilotSettingsRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(
    input: UpdateCopilotSettingsInput,
  ): Promise<CopilotOrganizationSettings> {
    const current = await new GetCopilotSettingsUseCase(
      this.settingsRepo,
      this.tenantContext,
    ).execute();
    const next = new CopilotOrganizationSettings({
      organizationId: current.organizationId,
      defaultTone:
        input.defaultTone !== undefined
          ? input.defaultTone
          : current.defaultTone,
      defaultLanguage:
        input.defaultLanguage !== undefined
          ? input.defaultLanguage
          : current.defaultLanguage,
      version: current.version,
    });
    await this.settingsRepo.saveSettings(next);
    return next;
  }
}
