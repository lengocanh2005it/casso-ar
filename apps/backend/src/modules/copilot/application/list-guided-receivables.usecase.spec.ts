import { ErrorCode } from '../../../common/errors/error-code';
import { Role } from '../../organizations/domain/membership';
import { ListGuidedReceivablesUseCase } from './list-guided-receivables.usecase';

describe('ListGuidedReceivablesUseCase', () => {
  function buildUseCase(
    user: Record<string, string> | null = {
      userId: 'user-1',
      organizationId: 'org-1',
      role: Role.ACCOUNTANT,
    },
  ) {
    const guidedReminderRepo = {
      listReceivables: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        limit: 20,
      }),
    };
    const tenantContext = { getCurrentUser: jest.fn().mockReturnValue(user) };
    return {
      useCase: new ListGuidedReceivablesUseCase(
        guidedReminderRepo as never,
        tenantContext as never,
      ),
      guidedReminderRepo,
    };
  }

  it('passes the selected customer and search to the repository', async () => {
    const { useCase, guidedReminderRepo } = buildUseCase();

    await useCase.execute({
      customerId: 'customer-1',
      search: 'HD-9',
      page: 1,
      limit: 20,
    });

    expect(guidedReminderRepo.listReceivables).toHaveBeenCalledWith({
      organizationId: 'org-1',
      customerId: 'customer-1',
      salesRepresentativeId: undefined,
      search: 'HD-9',
      page: 1,
      limit: 20,
    });
  });

  it('passes sales representative scope to the repository', async () => {
    const { useCase, guidedReminderRepo } = buildUseCase({
      userId: 'sales-1',
      organizationId: 'org-1',
      role: Role.SALES_REP,
    });

    await useCase.execute({ customerId: 'customer-1', page: 1, limit: 20 });

    expect(guidedReminderRepo.listReceivables).toHaveBeenCalledWith(
      expect.objectContaining({ salesRepresentativeId: 'sales-1' }),
    );
  });

  it('requires an authenticated user', async () => {
    const { useCase } = buildUseCase(null);

    await expect(
      useCase.execute({ customerId: 'customer-1', page: 1, limit: 20 }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.UNAUTHORIZED });
  });
});
