import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  type IOrganizationRepository,
  ORGANIZATION_REPOSITORY,
} from '../../organizations/application/organization-repository.port';
import { Role } from '../../organizations/domain/membership';
import { GenerateWeeklyCollectionReportUseCase } from './generate-weekly-collection-report.usecase';
import { WEEKLY_COLLECTION_REPORT_TIMEZONE } from './weekly-collection-report-period';

@Injectable()
export class WeeklyCollectionReportScheduler {
  private readonly logger = new Logger(WeeklyCollectionReportScheduler.name);

  constructor(
    private readonly generateReport: GenerateWeeklyCollectionReportUseCase,
    @Inject(ORGANIZATION_REPOSITORY)
    private readonly organizationRepo: IOrganizationRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  @Cron('0 8 * * 1', { timeZone: WEEKLY_COLLECTION_REPORT_TIMEZONE })
  async scan(now = new Date()): Promise<void> {
    const organizationIds = await this.organizationRepo.findAllIds();
    for (const organizationId of organizationIds) {
      try {
        await this.tenantContext.run(
          { userId: 'system', organizationId, role: Role.OWNER },
          () => this.generateReport.generate(now),
        );
      } catch (error) {
        this.logger.error({
          message: 'Failed to generate weekly collection report',
          organizationId,
          userId: 'system',
          requestId: `weekly-collection-report-scan:${now.toISOString()}`,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
}
