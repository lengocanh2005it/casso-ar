import { Permission } from '@casso-ar/shared-types';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { PermissionGuard } from '../../../common/rbac/permission.guard';
import { WeeklyCollectionReport } from '../domain/weekly-collection-report';
import { WeeklyCollectionReportsController } from './weekly-collection-reports.controller';

describe('WeeklyCollectionReportsController', () => {
  it('exposes the protected settings and report read routes', async () => {
    const settingsUseCase = {
      execute: jest.fn().mockResolvedValue({
        enabled: false,
        inAppEnabled: true,
        emailEnabled: false,
      }),
    };
    const updateUseCase = {
      execute: jest.fn().mockResolvedValue({
        enabled: true,
        inAppEnabled: true,
        emailEnabled: false,
      }),
    };
    const reportUseCase = {
      execute: jest.fn().mockResolvedValue(
        new WeeklyCollectionReport({
          id: 'report-1',
          organizationId: 'org-1',
          weekStart: '2026-12-07',
          weekEnd: '2026-12-14',
          periodFrom: new Date('2026-12-06T17:00:00Z'),
          periodToExclusive: new Date('2026-12-13T17:00:00Z'),
          copilotTurnCount: 0,
          draftsCreated: 0,
          draftsSent: 0,
          collectedAmount: '0',
          outstandingAmount: '0',
          topOverdue: [],
          exceptionQueueCount: 0,
          createdAt: new Date('2026-12-14T01:00:00Z'),
        }),
      ),
    };
    const idempotency = {
      execute: jest.fn(
        async (
          _endpoint: string,
          _key: string | undefined,
          _input: unknown,
          operation: () => Promise<unknown>,
        ) => operation(),
      ),
    };
    const controller = new WeeklyCollectionReportsController(
      settingsUseCase as never,
      updateUseCase as never,
      reportUseCase as never,
      idempotency as never,
    );

    await expect(controller.getSettings()).resolves.toEqual({
      enabled: false,
      inAppEnabled: true,
      emailEnabled: false,
    });
    await expect(
      controller.updateSettings('idempotency-key-1', {
        enabled: true,
        inAppEnabled: true,
        emailEnabled: false,
      }),
    ).resolves.toEqual({
      enabled: true,
      inAppEnabled: true,
      emailEnabled: false,
    });
    await expect(controller.getReport('report-1')).resolves.toMatchObject({
      id: 'report-1',
      collectedAmount: '0',
    });
    expect(updateUseCase.execute).toHaveBeenCalledWith({
      enabled: true,
      inAppEnabled: true,
      emailEnabled: false,
    });
    expect(idempotency.execute).toHaveBeenCalledWith(
      'PATCH /weekly-collection-reports/settings',
      'idempotency-key-1',
      expect.objectContaining({ enabled: true }),
      expect.any(Function),
    );
  });

  it('declares JWT and permission guards and permission metadata', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, WeeklyCollectionReportsController),
    ).toEqual(expect.arrayContaining([JwtAuthGuard, PermissionGuard]));
    expect(
      Reflect.getMetadata(
        'requiredPermission',
        WeeklyCollectionReportsController.prototype.updateSettings,
      ),
    ).toBe(Permission.COLLECTION_REPORT_MANAGE);
    expect(
      Reflect.getMetadata(
        'requiredPermission',
        WeeklyCollectionReportsController.prototype.getReport,
      ),
    ).toBe(Permission.REPORT_READ);
  });
});
