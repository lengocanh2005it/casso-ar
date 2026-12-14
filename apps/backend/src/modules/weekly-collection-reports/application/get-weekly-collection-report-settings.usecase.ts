import { Inject, Injectable } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import {
  type IWeeklyCollectionReportRepository,
  WEEKLY_COLLECTION_REPORT_REPOSITORY,
} from './weekly-collection-report-repository.port';

@Injectable()
export class GetWeeklyCollectionReportSettingsUseCase {
  constructor(
    @Inject(WEEKLY_COLLECTION_REPORT_REPOSITORY)
    private readonly reportRepo: IWeeklyCollectionReportRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(): Promise<WeeklyCollectionReportSettings> {
    const organizationId = this.tenantContext.getOrganizationId();
    return (
      (await this.reportRepo.findSettings(organizationId)) ??
      WeeklyCollectionReportSettings.defaults(organizationId)
    );
  }
}
