import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { WeeklyCollectionReport } from '../domain/weekly-collection-report';
import { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import { TypeOrmWeeklyCollectionReportRepository } from './typeorm-weekly-collection-report.repository';

describe('TypeOrmWeeklyCollectionReportRepository', () => {
  const period = {
    weekStart: '2026-12-07',
    weekEnd: '2026-12-14',
    from: new Date('2026-12-06T17:00:00.000Z'),
    toExclusive: new Date('2026-12-13T17:00:00.000Z'),
  };

  function buildRepository(queryResults: unknown[][] = []) {
    const query = jest
      .fn()
      .mockImplementation(async () => queryResults.shift() ?? []);
    const transaction = jest.fn(
      async (callback: (manager: { query: typeof query }) => unknown) =>
        callback({ query }),
    );
    const tenantContext = {
      getOrganizationId: jest.fn(() => 'org-1'),
    } as unknown as TenantContextService;
    const reportOrmRepo = { findOne: jest.fn() };
    const settingsOrmRepo = { findOne: jest.fn().mockResolvedValue(null) };
    const repository = new TypeOrmWeeklyCollectionReportRepository(
      reportOrmRepo as never,
      settingsOrmRepo as never,
      { query, transaction } as never,
      tenantContext,
    );
    return { repository, query, transaction };
  }

  it('collects all metrics with a tenant-scoped, parameterized query', async () => {
    const { repository, query } = buildRepository([
      [
        {
          copilotTurnCount: '3',
          draftsCreated: '2',
          draftsSent: '1',
          collectedAmount: '9007199254740993',
          outstandingAmount: '7000000',
          exceptionQueueCount: '4',
        },
      ],
      [
        {
          receivableId: 'rec-1',
          customerName: 'ACME',
          invoiceNumber: 'INV-1',
          remainingAmount: '5000000',
          dueDate: '2026-12-01',
        },
      ],
    ]);

    await expect(
      repository.collectMetrics(
        'org-1',
        period,
        new Date('2026-12-14T01:00:00.000Z'),
      ),
    ).resolves.toEqual({
      copilotTurnCount: 3,
      draftsCreated: 2,
      draftsSent: 1,
      collectedAmount: '9007199254740993',
      outstandingAmount: '7000000',
      exceptionQueueCount: 4,
      topOverdue: [
        {
          receivableId: 'rec-1',
          customerName: 'ACME',
          invoiceNumber: 'INV-1',
          remainingAmount: '5000000',
          dueDate: '2026-12-01',
        },
      ],
    });
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[1]).toEqual([
      'org-1',
      period.from,
      period.toExclusive,
    ]);
    expect(query.mock.calls[1]?.[1]).toEqual(['org-1', '2026-12-14']);
    expect(query.mock.calls[0]?.[0]).not.toMatch(/SELECT\s+\*/i);
    expect(query.mock.calls[0]?.[0]).toContain('"organizationId" = $1');
  });

  it('returns null for missing settings and writes settings in a transaction', async () => {
    const { repository, query, transaction } = buildRepository([
      [],
      [{ version: 1 }],
    ]);

    await expect(repository.findSettings('org-1')).resolves.toBeNull();
    await repository.saveSettings(
      new WeeklyCollectionReportSettings({
        organizationId: 'org-1',
        enabled: true,
        inAppEnabled: true,
        emailEnabled: false,
      }),
    );

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[1]?.[1]).toEqual(['org-1', true, true, false]);
  });

  it('uses the unique report key as the idempotency boundary', async () => {
    const { repository, transaction, query } = buildRepository([
      [{ id: 'report-1' }],
      [],
    ]);
    const report = new WeeklyCollectionReport({
      id: 'report-1',
      organizationId: 'org-1',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-14',
      periodFrom: period.from,
      periodToExclusive: period.toExclusive,
      copilotTurnCount: 0,
      draftsCreated: 0,
      draftsSent: 0,
      collectedAmount: '0',
      outstandingAmount: '0',
      topOverdue: [],
      exceptionQueueCount: 0,
      createdAt: new Date('2026-12-14T01:00:00.000Z'),
    });

    await expect(repository.insertIfAbsent(report)).resolves.toBe(true);
    await expect(repository.insertIfAbsent(report)).resolves.toBe(false);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[1]?.slice(0, 3)).toEqual([
      'report-1',
      'org-1',
      '2026-12-07',
    ]);
  });

  it('rejects a cross-tenant repository call', async () => {
    const { repository } = buildRepository();

    await expect(repository.findSettings('org-2')).rejects.toMatchObject({
      errorCode: ErrorCode.TENANT_MISMATCH,
    } satisfies Partial<AppError>);
  });
});
