import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import { ListGuidedCustomersUseCase } from './list-guided-customers.usecase';

describe('ListGuidedCustomersUseCase', () => {
  function buildUseCase(
    user: Record<string, string> | null = {
      userId: 'user-1',
      organizationId: 'org-1',
      role: Role.FINANCE_MANAGER,
    },
  ) {
    const guidedReminderRepo = {
      listCustomers: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 2,
        limit: 20,
      }),
    };
    const tenantContext = { getCurrentUser: jest.fn().mockReturnValue(user) };
    return {
      useCase: new ListGuidedCustomersUseCase(
        guidedReminderRepo as never,
        tenantContext as never,
      ),
      guidedReminderRepo,
    };
  }

  it('passes the organization and query to the guided repository', async () => {
    const { useCase, guidedReminderRepo } = buildUseCase();

    await useCase.execute({ search: 'alpha', page: 2, limit: 20 });

    expect(guidedReminderRepo.listCustomers).toHaveBeenCalledWith({
      organizationId: 'org-1',
      salesRepresentativeId: undefined,
      search: 'alpha',
      page: 2,
      limit: 20,
    });
  });

  it('scopes a sales representative to assigned receivables', async () => {
    const { useCase, guidedReminderRepo } = buildUseCase({
      userId: 'sales-1',
      organizationId: 'org-1',
      role: Role.SALES_REP,
    });

    await useCase.execute({ page: 1, limit: 20 });

    expect(guidedReminderRepo.listCustomers).toHaveBeenCalledWith(
      expect.objectContaining({ salesRepresentativeId: 'sales-1' }),
    );
  });

  it('requires an authenticated user', async () => {
    const { useCase } = buildUseCase(null);

    await expect(useCase.execute({ page: 1, limit: 20 })).rejects.toMatchObject(
      { errorCode: ErrorCode.UNAUTHORIZED },
    );
  });
});
