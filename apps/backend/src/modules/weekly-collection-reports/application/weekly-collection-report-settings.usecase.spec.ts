import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { WeeklyCollectionReportSettings } from '../domain/weekly-collection-report-settings';
import { GetWeeklyCollectionReportSettingsUseCase } from './get-weekly-collection-report-settings.usecase';
import { UpdateWeeklyCollectionReportSettingsUseCase } from './update-weekly-collection-report-settings.usecase';

describe('Weekly collection report settings use cases', () => {
  it('returns disabled defaults when an organization has no settings row', async () => {
    const repo = { findSettings: jest.fn().mockResolvedValue(null) };
    const useCase = new GetWeeklyCollectionReportSettingsUseCase(
      repo as never,
      { getOrganizationId: () => 'org-1' } as never,
    );

    await expect(useCase.execute()).resolves.toEqual(
      WeeklyCollectionReportSettings.defaults('org-1'),
    );
  });

  it('allows OWNER and FINANCE_MANAGER to update settings', async () => {
    const repo = { saveSettings: jest.fn().mockResolvedValue(undefined) };
    const tenantContext = {
      getOrganizationId: () => 'org-1',
      getCurrentUser: () => ({ role: 'FINANCE_MANAGER', userId: 'u-1' }),
    };
    const useCase = new UpdateWeeklyCollectionReportSettingsUseCase(
      repo as never,
      tenantContext as never,
    );

    await useCase.execute({
      enabled: true,
      inAppEnabled: true,
      emailEnabled: true,
    });

    expect(repo.saveSettings).toHaveBeenCalledWith(
      new WeeklyCollectionReportSettings({
        organizationId: 'org-1',
        enabled: true,
        inAppEnabled: true,
        emailEnabled: true,
      }),
    );
  });

  it('rejects settings updates from other roles', async () => {
    const useCase = new UpdateWeeklyCollectionReportSettingsUseCase(
      { saveSettings: jest.fn() } as never,
      {
        getOrganizationId: () => 'org-1',
        getCurrentUser: () => ({ role: 'ACCOUNTANT', userId: 'u-1' }),
      } as never,
    );

    await expect(
      useCase.execute({
        enabled: true,
        inAppEnabled: true,
        emailEnabled: false,
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.FORBIDDEN,
    } satisfies Partial<AppError>);
  });
});
