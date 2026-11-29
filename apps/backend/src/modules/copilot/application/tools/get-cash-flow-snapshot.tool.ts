import { Injectable } from '@nestjs/common';
import { AppError } from '../../../../common/errors/app-error';
import { ErrorCode } from '../../../../common/errors/error-code';
import { TenantContextService } from '../../../../common/tenancy/tenant-context';
import { Role } from '../../../organizations/domain/membership';
import type { AgingBucketCount } from '../../../reporting/application/aging-report.repository.port';
import { AgingReportQueryService } from '../../../reporting/application/aging-report-query.service';
import { CashFlowComparisonQueryService } from '../../../reporting/application/cash-flow-comparison-query.service';
import type { DashboardSummary } from '../../../reporting/application/dashboard-summary.repository.port';
import { DashboardSummaryQueryService } from '../../../reporting/application/dashboard-summary-query.service';
import type {
  ReportsTrendPoint,
  TrendMonths
} from '../../../reporting/application/trend-report.repository.port';
import { TrendReportQueryService } from '../../../reporting/application/trend-report-query.service';
import type { CopilotJsonSchema } from '../copilot-tool-registry';

export const CASH_FLOW_SNAPSHOT_SCHEMA: CopilotJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    comparison: {
      type: 'object',
      description:
        'Set to {} to explain this month versus the same elapsed period last month. Optional custom dates are inclusive local YYYY-MM-DD in Asia/Ho_Chi_Minh, inside the current calendar month plus the previous five months; no future dates. Custom periods must be disjoint with equal day counts. When compareFrom/compareTo are omitted, use the immediately preceding equal-length period. SALES_REP comparison is not supported.',
      additionalProperties: false,
      properties: {
        from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        compareFrom: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        compareTo: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
      },
      required: []
    }
  },
  required: []
};

export interface CashFlowSnapshot {
  scope?: 'assigned_receivables';
  dashboard: DashboardSummary | Pick<DashboardSummary, 'topOverdueCustomers'>;
  aging: AgingBucketCount[];
  trend?: { months: TrendMonths; items: ReportsTrendPoint[] };
}

interface CashFlowComparisonResult {
  comparison: Awaited<ReturnType<CashFlowComparisonQueryService['compare']>>;
}

@Injectable()
export class GetCashFlowSnapshotTool {
  static readonly NAME = 'getCashFlowSnapshot';

  constructor(
    private readonly dashboard: DashboardSummaryQueryService,
    private readonly aging: AgingReportQueryService,
    private readonly trend: TrendReportQueryService,
    private readonly tenantContext: TenantContextService,
    private readonly comparison: CashFlowComparisonQueryService
  ) {}

  execute(): Promise<CashFlowSnapshot>;
  execute(
    comparison: unknown
  ): Promise<CashFlowSnapshot | CashFlowComparisonResult>;
  async execute(
    comparison?: unknown
  ): Promise<CashFlowSnapshot | CashFlowComparisonResult> {
    const user = this.tenantContext.getCurrentUser();
    if (!user)
      throw new AppError(
        ErrorCode.UNAUTHORIZED,
        'Không xác định được người dùng.'
      );
    if (comparison !== undefined) {
      if (user.role === Role.SALES_REP) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          'Tính năng so sánh tiền thu chưa hỗ trợ vai trò nhân viên kinh doanh.'
        );
      }
      return { comparison: await this.comparison.compare(comparison) };
    }
    if (user.role === Role.SALES_REP) {
      const [topOverdueCustomers, aging] = await Promise.all([
        this.dashboard.getTopOverdueCustomers(),
        this.aging.getAgingBuckets(user.userId)
      ]);
      return {
        scope: 'assigned_receivables',
        dashboard: { topOverdueCustomers },
        aging
      };
    }
    // ponytail: fixed 6-month snapshot window; narrower queries if prompt cost requires it.
    const [dashboard, aging, trend] = await Promise.all([
      this.dashboard.getSummary(),
      this.aging.getAgingBuckets(),
      this.trend.getTrend(6)
    ]);
    return {
      dashboard,
      aging,
      trend: { months: trend.months, items: trend.items }
    };
  }
}
