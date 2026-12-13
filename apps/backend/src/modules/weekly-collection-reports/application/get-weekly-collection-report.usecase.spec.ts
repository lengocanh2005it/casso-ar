import { ErrorCode } from '../../../common/errors/error-code';
import { GetWeeklyCollectionReportUseCase } from './get-weekly-collection-report.usecase';

describe('GetWeeklyCollectionReportUseCase', () => {
  it('reads a report through the current tenant', async () => {
    const report = { id: 'report-1', organizationId: 'org-1' };
    const repo = { findById: jest.fn().mockResolvedValue(report) };
    const useCase = new GetWeeklyCollectionReportUseCase(
      repo as never,
      { getOrganizationId: () => 'org-1' } as never,
    );

    await expect(useCase.execute('report-1')).resolves.toBe(report);
    expect(repo.findById).toHaveBeenCalledWith('report-1', 'org-1');
  });

  it('returns NOT_FOUND when a report is absent in the tenant', async () => {
    const useCase = new GetWeeklyCollectionReportUseCase(
      { findById: jest.fn().mockResolvedValue(null) } as never,
      { getOrganizationId: () => 'org-1' } as never,
    );

    await expect(useCase.execute('missing')).rejects.toMatchObject({
      errorCode: ErrorCode.NOT_FOUND,
    });
  });
});
