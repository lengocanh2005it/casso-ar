import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { Role } from '../../organizations/domain/membership';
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
    const user = this.tenantContext.getCurrentUser();
    if (user?.role !== Role.OWNER && user?.role !== Role.FINANCE_MANAGER) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Chỉ OWNER hoặc FINANCE_MANAGER có thể thay đổi cài đặt báo cáo.',
      );
    }
    const settings = new WeeklyCollectionReportSettings({
      organizationId: this.tenantContext.getOrganizationId(),
      ...input,
    });
    await this.reportRepo.saveSettings(settings);
    return settings;
  }
}
