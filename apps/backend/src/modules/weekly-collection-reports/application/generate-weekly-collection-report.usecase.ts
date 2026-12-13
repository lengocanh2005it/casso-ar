import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  type CreateAlertInput,
  CreateAlertUseCase,
} from '../../alerts/application/create-alert.usecase';
import { AlertType } from '../../alerts/domain/alert';
import {
  EMAIL_QUEUE_PORT,
  type IEmailQueue,
} from '../../notifications/application/email-queue.port';
import {
  type IOrganizationRepository,
  ORGANIZATION_REPOSITORY,
} from '../../organizations/application/organization-repository.port';
import {
  type ISmtpConfigRepository,
  SMTP_CONFIG_REPOSITORY,
} from '../../smtp-config/application/smtp-config-repository.port';
import { WeeklyCollectionReport } from '../domain/weekly-collection-report';
import { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import { renderWeeklyCollectionReportEmail } from './weekly-collection-report-email';
import { buildPreviousWeekPeriod } from './weekly-collection-report-period';
import {
  type IWeeklyCollectionReportRepository,
  WEEKLY_COLLECTION_REPORT_REPOSITORY,
} from './weekly-collection-report-repository.port';

const EMAIL_ATTEMPTS = 3;
const EMAIL_BACKOFF_DELAY_MS = 5000;

@Injectable()
export class GenerateWeeklyCollectionReportUseCase {
  private readonly logger = new Logger(
    GenerateWeeklyCollectionReportUseCase.name,
  );

  constructor(
    @Inject(WEEKLY_COLLECTION_REPORT_REPOSITORY)
    private readonly reportRepo: IWeeklyCollectionReportRepository,
    private readonly createAlert: CreateAlertUseCase,
    @Inject(EMAIL_QUEUE_PORT) private readonly emailQueue: IEmailQueue,
    @Inject(SMTP_CONFIG_REPOSITORY)
    private readonly smtpConfigRepo: ISmtpConfigRepository,
    @Inject(ORGANIZATION_REPOSITORY)
    private readonly organizationRepo: IOrganizationRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async generate(now = new Date()): Promise<WeeklyCollectionReport | null> {
    const organizationId = this.tenantContext.getOrganizationId();
    const settings =
      (await this.reportRepo.findSettings(organizationId)) ??
      WeeklyCollectionReportSettings.defaults(organizationId);
    const period = buildPreviousWeekPeriod(now);
    const metrics = await this.reportRepo.collectMetrics(
      organizationId,
      period,
      now,
    );
    const report = new WeeklyCollectionReport({
      id: randomUUID(),
      organizationId,
      weekStart: period.weekStart,
      weekEnd: period.weekEnd,
      periodFrom: period.from,
      periodToExclusive: period.toExclusive,
      ...metrics,
      createdAt: now,
    });

    const inserted = await this.reportRepo.insertIfAbsent(report);
    const effectiveReport = inserted
      ? report
      : await this.reportRepo.findByWeekStart(organizationId, period.weekStart);
    if (!effectiveReport) return null;
    if (
      !settings.enabled ||
      (!settings.inAppEnabled && !settings.emailEnabled)
    ) {
      return effectiveReport;
    }

    const recipients = await this.reportRepo.findRecipients(organizationId);
    if (settings.inAppEnabled) {
      for (const recipient of recipients) {
        await this.createAlertSafely({
          organizationId,
          userId: recipient.userId,
          type: AlertType.WEEKLY_COLLECTION_REPORT,
          entityType: 'weekly_collection_report',
          entityId: effectiveReport.id,
        });
      }
    }

    if (settings.emailEnabled) {
      const [smtpConfig, organization] = await Promise.all([
        this.smtpConfigRepo.findByOrganizationId(organizationId),
        this.organizationRepo.findById(organizationId),
      ]);
      if (smtpConfig?.isConnected()) {
        const content = renderWeeklyCollectionReportEmail(
          effectiveReport,
          organization?.name ?? 'Tổ chức',
        );
        for (const recipient of recipients) {
          await this.enqueueEmailSafely(
            effectiveReport,
            recipient.email,
            content,
          );
        }
      }
    }

    return effectiveReport;
  }

  private async createAlertSafely(input: CreateAlertInput): Promise<void> {
    try {
      await this.createAlert.execute(input);
    } catch (error) {
      this.logger.error({
        message: 'Weekly collection report alert delivery failed',
        organizationId: input.organizationId,
        userId: input.userId,
        requestId: `weekly-collection-report:${input.entityId}`,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async enqueueEmailSafely(
    report: WeeklyCollectionReport,
    to: string,
    content: ReturnType<typeof renderWeeklyCollectionReportEmail>,
  ): Promise<void> {
    try {
      await this.emailQueue.add(
        'send-weekly-collection-report',
        {
          organizationId: report.organizationId,
          reportId: report.id,
          to,
          subject: content.subject,
          html: content.html,
          text: content.text,
        },
        {
          jobId: `weekly-collection-report-${report.id}-${to}`,
          attempts: EMAIL_ATTEMPTS,
          backoff: { type: 'exponential', delay: EMAIL_BACKOFF_DELAY_MS },
        },
      );
    } catch (error) {
      this.logger.error({
        message: 'Weekly collection report email enqueue failed',
        organizationId: report.organizationId,
        userId: 'system',
        requestId: `weekly-collection-report:${report.id}`,
        reportId: report.id,
        to,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
