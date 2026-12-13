import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { Role } from '../../organizations/domain/membership';
import { WeeklyCollectionReportScheduler } from '../infrastructure/weekly-collection-report-scheduler';
import { GenerateWeeklyCollectionReportUseCase } from './generate-weekly-collection-report.usecase';

describe('WeeklyCollectionReportScheduler', () => {
  it('runs each organization in a system tenant context', async () => {
    const generator = { generate: jest.fn().mockResolvedValue(null) };
    const organizationRepo = {
      findAllIds: jest.fn().mockResolvedValue(['org-1', 'org-2']),
    };
    const tenantContext = {
      run: jest.fn((_context: unknown, callback: () => Promise<unknown>) =>
        callback(),
      ),
    };
    const scheduler = new WeeklyCollectionReportScheduler(
      generator as unknown as GenerateWeeklyCollectionReportUseCase,
      organizationRepo as never,
      tenantContext as unknown as TenantContextService,
    );

    const now = new Date('2026-12-14T01:00:00.000Z');
    await scheduler.scan(now);

    expect(generator.generate).toHaveBeenCalledTimes(2);
    expect(generator.generate).toHaveBeenNthCalledWith(1, now);
    expect(tenantContext.run).toHaveBeenCalledWith(
      { userId: 'system', organizationId: 'org-1', role: Role.OWNER },
      expect.any(Function),
    );
  });

  it('continues with later organizations when one report fails', async () => {
    const generator = {
      generate: jest
        .fn()
        .mockRejectedValueOnce(new Error('org-1 down'))
        .mockResolvedValueOnce(null),
    };
    const organizationRepo = {
      findAllIds: jest.fn().mockResolvedValue(['org-1', 'org-2']),
    };
    const tenantContext = {
      run: jest.fn((_context: unknown, callback: () => Promise<unknown>) =>
        callback(),
      ),
    };
    const scheduler = new WeeklyCollectionReportScheduler(
      generator as unknown as GenerateWeeklyCollectionReportUseCase,
      organizationRepo as never,
      tenantContext as unknown as TenantContextService,
    );

    await expect(scheduler.scan()).resolves.toBeUndefined();
    expect(generator.generate).toHaveBeenCalledTimes(2);
  });

  it('runs at 08:00 every Monday in Asia/Ho_Chi_Minh', () => {
    const cronOptions = Reflect.getMetadata(
      'SCHEDULE_CRON_OPTIONS',
      WeeklyCollectionReportScheduler.prototype.scan,
    );

    expect(cronOptions).toMatchObject({
      cronTime: '0 8 * * 1',
      timeZone: 'Asia/Ho_Chi_Minh',
    });
  });
});
