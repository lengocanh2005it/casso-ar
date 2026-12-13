import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { JsonLogger } from '../../../common/observability/json-logger.service';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { CreateAlertUseCase } from '../../alerts/application/create-alert.usecase';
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
    private readonly logger: JsonLogger,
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

    if (!(await this.reportRepo.insertIfAbsent(report))) return null;
    if (
      !settings.enabled ||
      (!settings.inAppEnabled && !settings.emailEnabled)
    ) {
      return report;
    }

    const recipients = await this.reportRepo.findRecipients(organizationId);
    if (settings.inAppEnabled) {
      const results = await Promise.allSettled(
        recipients.map((recipient) =>
          this.createAlert.execute({
            organizationId,
            userId: recipient.userId,
            type: AlertType.WEEKLY_COLLECTION_REPORT,
            entityType: 'weekly_collection_report',
            entityId: report.id,
          }),
        ),
      );
      for (const [index, result] of results.entries()) {
        if (result.status === 'rejected') {
          this.logDeliveryFailure(
            'alert',
            report,
            recipients[index]?.userId,
            result.reason,
          );
        }
      }
    }

    if (settings.emailEnabled) {
      const [smtpConfig, organization] = await Promise.all([
        this.smtpConfigRepo.findByOrganizationId(organizationId),
        this.organizationRepo.findById(organizationId),
      ]);
      if (smtpConfig?.isConnected()) {
        const content = renderWeeklyCollectionReportEmail(
          report,
          organization?.name ?? 'Tổ chức',
        );
        const results = await Promise.allSettled(
          recipients.map((recipient) =>
            this.emailQueue.add(
              'send-weekly-collection-report',
              {
                organizationId: report.organizationId,
                reportId: report.id,
                to: recipient.email,
                subject: content.subject,
                html: content.html,
                text: content.text,
              },
              {
                jobId: `weekly-collection-report-${report.id}-${recipient.email}-${randomUUID()}`,
                attempts: EMAIL_ATTEMPTS,
                backoff: {
                  type: 'exponential',
                  delay: EMAIL_BACKOFF_DELAY_MS,
                },
              },
            ),
          ),
        );
        for (const [index, result] of results.entries()) {
          if (result.status === 'rejected') {
            this.logDeliveryFailure(
              'email',
              report,
              recipients[index]?.userId,
              result.reason,
            );
          }
        }
      }
    }

    return report;
  }

  private logDeliveryFailure(
    channel: 'alert' | 'email',
    report: WeeklyCollectionReport,
    userId: string | undefined,
    error: unknown,
  ): void {
    this.logger.error({
      message: `Weekly collection report ${channel} delivery failed`,
      organizationId: report.organizationId,
      userId: userId ?? 'system',
      requestId: `weekly-collection-report:${report.id}`,
      reportId: report.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
