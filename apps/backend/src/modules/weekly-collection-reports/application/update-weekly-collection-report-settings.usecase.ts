import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import {
  type IWeeklyCollectionReportRepository,
  WEEKLY_COLLECTION_REPORT_REPOSITORY,
} from './weekly-collection-report-repository.port';

export interface UpdateWeeklyCollectionReportSettingsInput {
  enabled: boolean;
  inAppEnabled: boolean;
  emailEnabled: boolean;
}

@Injectable()
export class UpdateWeeklyCollectionReportSettingsUseCase {
  constructor(
    @Inject(WEEKLY_COLLECTION_REPORT_REPOSITORY)
    private readonly reportRepo: IWeeklyCollectionReportRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(
    input: UpdateWeeklyCollectionReportSettingsInput,
  ): Promise<WeeklyCollectionReportSettings> {
    const settings = new WeeklyCollectionReportSettings({
      organizationId: this.tenantContext.getOrganizationId(),
      ...input,
    });
    await this.reportRepo.saveSettings(settings);
    return settings;
  }
}
