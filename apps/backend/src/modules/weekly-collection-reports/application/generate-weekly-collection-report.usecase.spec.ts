import { AlertType } from '../../alerts/domain/alert';
import { WeeklyCollectionReport } from '../domain/weekly-collection-report';
import { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import { GenerateWeeklyCollectionReportUseCase } from './generate-weekly-collection-report.usecase';
import type {
  IWeeklyCollectionReportRepository,
  WeeklyCollectionReportMetrics,
} from './weekly-collection-report-repository.port';

function buildMetrics(): WeeklyCollectionReportMetrics {
  return {
    copilotTurnCount: 3,
    draftsCreated: 2,
    draftsSent: 1,
    collectedAmount: '9000000',
    outstandingAmount: '7000000',
    topOverdue: [],
    exceptionQueueCount: 4,
  };
}

function buildDeps() {
  const reportRepo: jest.Mocked<IWeeklyCollectionReportRepository> = {
    collectMetrics: jest.fn().mockResolvedValue(buildMetrics()),
    findRecipients: jest.fn().mockResolvedValue([
      { userId: 'owner-1', email: 'owner@example.com' },
      { userId: 'finance-1', email: 'finance@example.com' },
    ]),
    findSettings: jest.fn().mockResolvedValue(null),
    saveSettings: jest.fn(),
    insertIfAbsent: jest.fn().mockResolvedValue(true),
    findById: jest.fn(),
  };
  const createAlert = { execute: jest.fn().mockResolvedValue(undefined) };
  const emailQueue = { add: jest.fn().mockResolvedValue(undefined) };
  const smtpConfigRepo = {
    findByOrganizationId: jest.fn().mockResolvedValue({
      isConnected: () => true,
    }),
  };
  const organizationRepo = {
    findById: jest.fn().mockResolvedValue({ name: 'ACME' }),
  };
  const tenantContext = { getOrganizationId: jest.fn(() => 'org-1') };
  const useCase = new GenerateWeeklyCollectionReportUseCase(
    reportRepo,
    createAlert as never,
    emailQueue as never,
    smtpConfigRepo as never,
    organizationRepo as never,
    tenantContext as never,
    { error: jest.fn(), warn: jest.fn(), log: jest.fn() } as never,
  );
  return {
    useCase,
    reportRepo,
    createAlert,
    emailQueue,
    smtpConfigRepo,
  };
}

describe('GenerateWeeklyCollectionReportUseCase', () => {
  it('creates one snapshot for a disabled organization without deliveries', async () => {
    const { useCase, reportRepo, createAlert, emailQueue } = buildDeps();
    const report = await useCase.generate(new Date('2026-12-14T01:00:00.000Z'));

    expect(report).toBeInstanceOf(WeeklyCollectionReport);
    expect(reportRepo.insertIfAbsent).toHaveBeenCalledTimes(1);
    expect(createAlert.execute).not.toHaveBeenCalled();
    expect(emailQueue.add).not.toHaveBeenCalled();
  });

  it('preserves a week with no data as zero metrics and an empty overdue list', async () => {
    const { useCase, reportRepo } = buildDeps();
    reportRepo.collectMetrics.mockResolvedValue({
      copilotTurnCount: 0,
      draftsCreated: 0,
      draftsSent: 0,
      collectedAmount: '0',
      outstandingAmount: '0',
      topOverdue: [],
      exceptionQueueCount: 0,
    });

    const report = await useCase.generate(new Date('2026-12-14T01:00:00.000Z'));

    expect(report).toMatchObject({
      copilotTurnCount: 0,
      draftsCreated: 0,
      draftsSent: 0,
      collectedAmount: '0',
      outstandingAmount: '0',
      topOverdue: [],
      exceptionQueueCount: 0,
    });
  });

  it('delivers an enabled report to active recipients through both channels', async () => {
    const { useCase, reportRepo, createAlert, emailQueue } = buildDeps();
    reportRepo.findSettings.mockResolvedValue(
      new WeeklyCollectionReportSettings({
        organizationId: 'org-1',
        enabled: true,
        inAppEnabled: true,
        emailEnabled: true,
      }),
    );

    await useCase.generate(new Date('2026-12-14T01:00:00.000Z'));

    expect(createAlert.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        userId: 'owner-1',
        type: AlertType.WEEKLY_COLLECTION_REPORT,
        entityType: 'weekly_collection_report',
      }),
    );
    expect(createAlert.execute).toHaveBeenCalledTimes(2);
    expect(emailQueue.add).toHaveBeenCalledTimes(2);
    expect(emailQueue.add.mock.calls[0]?.[0]).toBe(
      'send-weekly-collection-report',
    );
    expect(emailQueue.add.mock.calls[0]?.[2]).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
    });
  });

  it('does not deliver again when the weekly report already exists', async () => {
    const { useCase, reportRepo, createAlert, emailQueue } = buildDeps();
    reportRepo.findSettings.mockResolvedValue(
      new WeeklyCollectionReportSettings({
        organizationId: 'org-1',
        enabled: true,
        inAppEnabled: true,
        emailEnabled: true,
      }),
    );
    reportRepo.insertIfAbsent.mockResolvedValue(false);
    await expect(
      useCase.generate(new Date('2026-12-14T01:00:00.000Z')),
    ).resolves.toBeNull();
    expect(createAlert.execute).not.toHaveBeenCalled();
    expect(emailQueue.add).not.toHaveBeenCalled();
  });

  it('keeps the alert when email enqueue fails', async () => {
    const { useCase, reportRepo, createAlert, emailQueue } = buildDeps();
    reportRepo.findSettings.mockResolvedValue(
      new WeeklyCollectionReportSettings({
        organizationId: 'org-1',
        enabled: true,
        inAppEnabled: true,
        emailEnabled: true,
      }),
    );
    emailQueue.add.mockRejectedValue(new Error('queue unavailable'));

    await expect(
      useCase.generate(new Date('2026-12-14T01:00:00.000Z')),
    ).resolves.toBeInstanceOf(WeeklyCollectionReport);
    expect(createAlert.execute).toHaveBeenCalledTimes(2);
  });

  it('does not send email without a connected SMTP configuration', async () => {
    const { useCase, reportRepo, emailQueue, smtpConfigRepo } = buildDeps();
    reportRepo.findSettings.mockResolvedValue(
      new WeeklyCollectionReportSettings({
        organizationId: 'org-1',
        enabled: true,
        inAppEnabled: true,
        emailEnabled: true,
      }),
    );
    smtpConfigRepo.findByOrganizationId.mockResolvedValue(null);

    await useCase.generate(new Date('2026-12-14T01:00:00.000Z'));

    expect(emailQueue.add).not.toHaveBeenCalled();
  });
});
