import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { WeeklyCollectionReport } from '../domain/weekly-collection-report';
import {
  type IWeeklyCollectionReportRepository,
  WEEKLY_COLLECTION_REPORT_REPOSITORY,
} from './weekly-collection-report-repository.port';

@Injectable()
export class GetWeeklyCollectionReportUseCase {
  constructor(
    @Inject(WEEKLY_COLLECTION_REPORT_REPOSITORY)
    private readonly reportRepo: IWeeklyCollectionReportRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(id: string): Promise<WeeklyCollectionReport> {
    const report = await this.reportRepo.findById(
      id,
      this.tenantContext.getOrganizationId(),
    );
    if (!report) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'Không tìm thấy báo cáo thu hồi hàng tuần.',
      );
    }
    return report;
  }
}
