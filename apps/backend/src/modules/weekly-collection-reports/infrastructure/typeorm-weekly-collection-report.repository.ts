import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { formatInTimeZone } from 'date-fns-tz';
import type { FindOptionsSelect, FindOptionsWhere, Repository } from 'typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { BaseRepository } from '../../../common/tenancy/base.repository';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { WeeklyCollectionPeriod } from '../application/weekly-collection-report-period';
import type {
  IWeeklyCollectionReportRepository,
  WeeklyCollectionReportMetrics,
  WeeklyReportRecipient,
} from '../application/weekly-collection-report-repository.port';
import {
  type TopOverdueReportItem,
  WeeklyCollectionReport,
} from '../domain/weekly-collection-report';
import { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import { WeeklyCollectionReportOrmEntity } from './weekly-collection-report.orm-entity';
import { WeeklyCollectionReportSettingsOrmEntity } from './weekly-collection-report-settings.orm-entity';

interface MetricsRow {
  copilotTurnCount: string;
  draftsCreated: string;
  draftsSent: string;
  collectedAmount: string | null;
  outstandingAmount: string | null;
  exceptionQueueCount: string;
}

interface TopOverdueRow {
  receivableId: string;
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: string;
  dueDate: string;
}

interface ReportRow {
  id: string;
  organizationId: string;
  weekStart: string;
  weekEnd: string;
  periodFrom: Date;
  periodToExclusive: Date;
  copilotTurnCount: number | string;
  draftsCreated: number | string;
  draftsSent: number | string;
  collectedAmount: string;
  outstandingAmount: string;
  topOverdue: TopOverdueReportItem[];
  exceptionQueueCount: number | string;
  createdAt: Date;
}

const METRICS_SQL = `
  SELECT
    (SELECT COUNT(*)::int
       FROM copilot_messages
      WHERE "organizationId" = $1
        AND role = 'USER'
        AND "createdAt" >= $2
        AND "createdAt" < $3) AS "copilotTurnCount",
    (SELECT COUNT(*)::int
       FROM copilot_drafts
      WHERE "organizationId" = $1
        AND "createdAt" >= $2
        AND "createdAt" < $3) AS "draftsCreated",
    (SELECT COUNT(DISTINCT re.id)::int
       FROM reminder_executions re
      WHERE re."organizationId" = $1
        AND re.status = 'SENT'
        AND re."reminderRuleId" IS NULL
        AND re."sentAt" >= $2
        AND re."sentAt" < $3
        AND EXISTS (
          SELECT 1
            FROM copilot_pending_actions pa
            JOIN copilot_drafts d
              ON d.id::text = pa.payload ->> 'draftId'
             AND d."organizationId" = pa."organizationId"
           WHERE pa."organizationId" = $1
             AND pa."actionType" = 'SEND_REMINDER_EMAIL'
             AND pa.status = 'CONFIRMED'
             AND pa."resolvedAt" IS NOT NULL
             AND pa."resolvedAt" <= re."sentAt"
             AND pa.payload ->> 'receivableId' = re."receivableId"::text
        )) AS "draftsSent",
    (SELECT COALESCE(SUM("totalAmount"), 0)::text
       FROM payments
      WHERE "organizationId" = $1
        AND "receivedAt" >= $2
        AND "receivedAt" < $3) AS "collectedAmount",
    (SELECT COALESCE(SUM("originalAmount" - "paidAmount"), 0)::text
       FROM receivables
      WHERE "organizationId" = $1
        AND status IN ('OPEN', 'PARTIALLY_PAID')) AS "outstandingAmount",
    (SELECT COUNT(*)::int
       FROM bank_transactions
      WHERE "organizationId" = $1
        AND status IN ('PENDING_REVIEW', 'UNMATCHED')) AS "exceptionQueueCount"
`;

const TOP_OVERDUE_SQL = `
  SELECT
    r.id::text AS "receivableId",
    c.name AS "customerName",
    i."invoiceNumber" AS "invoiceNumber",
    (r."originalAmount" - r."paidAmount")::text AS "remainingAmount",
    r."dueDate"::text AS "dueDate"
  FROM receivables r
  JOIN customers c
    ON c.id::text = r."customerId"
   AND c."organizationId" = $1
  LEFT JOIN invoices i
    ON i.id::text = r."invoiceId"
   AND i."organizationId" = $1
  WHERE r."organizationId" = $1
    AND r.status IN ('OPEN', 'PARTIALLY_PAID')
    AND r."dueDate" < $2::date
    AND r."originalAmount" > r."paidAmount"
  ORDER BY (r."originalAmount" - r."paidAmount") DESC,
    r."dueDate" ASC,
    r.id ASC
  LIMIT 5
`;

function toDomain(row: ReportRow): WeeklyCollectionReport {
  return new WeeklyCollectionReport({
    id: row.id,
    organizationId: row.organizationId,
    weekStart: row.weekStart,
    weekEnd: row.weekEnd,
    periodFrom: row.periodFrom,
    periodToExclusive: row.periodToExclusive,
    copilotTurnCount: Number(row.copilotTurnCount),
    draftsCreated: Number(row.draftsCreated),
    draftsSent: Number(row.draftsSent),
    collectedAmount: row.collectedAmount,
    outstandingAmount: row.outstandingAmount,
    topOverdue: row.topOverdue,
    exceptionQueueCount: Number(row.exceptionQueueCount),
    createdAt: row.createdAt,
  });
}

const REPORT_SELECT = {
  id: true,
  organizationId: true,
  weekStart: true,
  weekEnd: true,
  periodFrom: true,
  periodToExclusive: true,
  copilotTurnCount: true,
  draftsCreated: true,
  draftsSent: true,
  collectedAmount: true,
  outstandingAmount: true,
  topOverdue: true,
  exceptionQueueCount: true,
  createdAt: true,
} satisfies FindOptionsSelect<WeeklyCollectionReportOrmEntity>;

@Injectable()
export class TypeOrmWeeklyCollectionReportRepository
  extends BaseRepository<WeeklyCollectionReportOrmEntity>
  implements IWeeklyCollectionReportRepository
{
  constructor(
    @InjectRepository(WeeklyCollectionReportOrmEntity)
    reportRepo: Repository<WeeklyCollectionReportOrmEntity>,
    @InjectRepository(WeeklyCollectionReportSettingsOrmEntity)
    private readonly settingsRepo: Repository<WeeklyCollectionReportSettingsOrmEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    tenantContext: TenantContextService,
  ) {
    super(reportRepo, tenantContext);
  }

  async collectMetrics(
    organizationId: string,
    period: WeeklyCollectionPeriod,
    asOf = new Date(),
  ): Promise<WeeklyCollectionReportMetrics> {
    this.assertTenant(organizationId);
    const [metricsRow] = await this.dataSource.query<MetricsRow[]>(
      METRICS_SQL,
      [organizationId, period.from, period.toExclusive],
    );
    const topOverdue = await this.dataSource.query<TopOverdueRow[]>(
      TOP_OVERDUE_SQL,
      [
        organizationId,
        formatInTimeZone(asOf, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd'),
      ],
    );

    return {
      copilotTurnCount: Number(metricsRow?.copilotTurnCount ?? 0),
      draftsCreated: Number(metricsRow?.draftsCreated ?? 0),
      draftsSent: Number(metricsRow?.draftsSent ?? 0),
      collectedAmount: metricsRow?.collectedAmount ?? '0',
      outstandingAmount: metricsRow?.outstandingAmount ?? '0',
      exceptionQueueCount: Number(metricsRow?.exceptionQueueCount ?? 0),
      topOverdue,
    };
  }

  async findRecipients(
    organizationId: string,
  ): Promise<WeeklyReportRecipient[]> {
    this.assertTenant(organizationId);
    return this.dataSource.query<WeeklyReportRecipient[]>(
      `
        SELECT m."userId" AS "userId", u.email AS email
        FROM memberships m
        JOIN users u ON u.id = m."userId"
        WHERE m."organizationId" = $1
          AND m."joinedAt" IS NOT NULL
          AND m.status = 'ACTIVE'
          AND m.role IN ('OWNER', 'FINANCE_MANAGER')
        ORDER BY m.role ASC, m."createdAt" ASC, m."userId" ASC
      `,
      [organizationId],
    );
  }

  async findSettings(
    organizationId: string,
  ): Promise<WeeklyCollectionReportSettings | null> {
    this.assertTenant(organizationId);
    const row = await this.settingsRepo.findOne({
      select: {
        organizationId: true,
        enabled: true,
        inAppEnabled: true,
        emailEnabled: true,
        version: true,
      },
      where: { organizationId },
    });
    return row ? new WeeklyCollectionReportSettings(row) : null;
  }

  async saveSettings(settings: WeeklyCollectionReportSettings): Promise<void> {
    this.assertTenant(settings.organizationId);
    await this.dataSource.transaction(async (manager) => {
      const updatedRows: Array<{ version: number }> = await manager.query(
        `
          UPDATE weekly_collection_report_settings
          SET enabled = $2,
            "inAppEnabled" = $3,
            "emailEnabled" = $4,
            version = version + 1
          WHERE "organizationId" = $1 AND version = $5
          RETURNING version
        `,
        [
          settings.organizationId,
          settings.enabled,
          settings.inAppEnabled,
          settings.emailEnabled,
          settings.version,
        ],
      );
      if (updatedRows.length > 0) return;

      const insertedRows: Array<{ version: number }> = await manager.query(
        `
          INSERT INTO weekly_collection_report_settings
            ("organizationId", enabled, "inAppEnabled", "emailEnabled", version)
          VALUES ($1, $2, $3, $4, 1)
          ON CONFLICT ("organizationId") DO NOTHING
          RETURNING version
        `,
        [
          settings.organizationId,
          settings.enabled,
          settings.inAppEnabled,
          settings.emailEnabled,
        ],
      );
      if (insertedRows.length === 0) {
        throw new AppError(
          ErrorCode.OPTIMISTIC_LOCK_CONFLICT,
          'Cài đặt báo cáo đã thay đổi, vui lòng tải lại.',
        );
      }
    });
  }

  async insertIfAbsent(report: WeeklyCollectionReport): Promise<boolean> {
    this.assertTenant(report.organizationId);
    const rows = await this.dataSource.transaction(async (manager) =>
      manager.query(
        `
          INSERT INTO weekly_collection_reports (
            id, "organizationId", "weekStart", "weekEnd", "periodFrom",
            "periodToExclusive", "copilotTurnCount", "draftsCreated",
            "draftsSent", "collectedAmount", "outstandingAmount",
            "topOverdue", "exceptionQueueCount", "createdAt"
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          ON CONFLICT ("organizationId", "weekStart") DO NOTHING
          RETURNING id
        `,
        [
          report.id,
          report.organizationId,
          report.weekStart,
          report.weekEnd,
          report.periodFrom,
          report.periodToExclusive,
          report.copilotTurnCount,
          report.draftsCreated,
          report.draftsSent,
          report.collectedAmount,
          report.outstandingAmount,
          JSON.stringify(report.topOverdue),
          report.exceptionQueueCount,
          report.createdAt,
        ],
      ),
    );
    return rows.length === 1;
  }

  async findById(
    id: string,
    organizationId: string,
  ): Promise<WeeklyCollectionReport | null> {
    this.assertTenant(organizationId);
    const row = await this.scopedFindOne(
      { id } as FindOptionsWhere<WeeklyCollectionReportOrmEntity>,
      REPORT_SELECT,
    );
    return row
      ? toDomain({
          ...row,
          copilotTurnCount: row.copilotTurnCount,
          draftsCreated: row.draftsCreated,
          draftsSent: row.draftsSent,
          collectedAmount: String(row.collectedAmount),
          outstandingAmount: String(row.outstandingAmount),
          exceptionQueueCount: row.exceptionQueueCount,
        })
      : null;
  }

  async findByWeekStart(
    organizationId: string,
    weekStart: string,
  ): Promise<WeeklyCollectionReport | null> {
    this.assertTenant(organizationId);
    const row = await this.scopedFindOne(
      { weekStart } as FindOptionsWhere<WeeklyCollectionReportOrmEntity>,
      REPORT_SELECT,
    );
    return row
      ? toDomain({
          ...row,
          copilotTurnCount: row.copilotTurnCount,
          draftsCreated: row.draftsCreated,
          draftsSent: row.draftsSent,
          collectedAmount: String(row.collectedAmount),
          outstandingAmount: String(row.outstandingAmount),
          exceptionQueueCount: row.exceptionQueueCount,
        })
      : null;
  }

  private assertTenant(organizationId: string): void {
    if (this.tenantContext.getOrganizationId() !== organizationId) {
      throw new AppError(
        ErrorCode.TENANT_MISMATCH,
        'Tổ chức không khớp với ngữ cảnh hiện tại.',
      );
    }
  }
}
