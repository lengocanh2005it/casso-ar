import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { Role } from '../../organizations/domain/membership';
import { TypeOrmBankTransactionRepository } from './typeorm-bank-transaction.repository';

describe('TypeOrmBankTransactionRepository.findManyForPatternDetection', () => {
  it('reads positive non-ignored transactions inside tenant-scoped time bounds', async () => {
    const ormRepo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'transaction-1',
          organizationId: 'org-1',
          bankConnectionId: 'connection-1',
          webhookInboxId: 'inbox-1',
          providerTransactionId: 'provider-1',
          amount: '4000000',
          transactionDateTime: new Date('2026-11-24T02:00:00.000Z'),
          counterpartyAccountNumber: '0123456789',
          counterpartyName: 'NGUYEN VAN A',
          transferContent: 'HD-001',
          status: 'MATCHED',
          version: 1,
          createdAt: new Date('2026-11-24T02:00:00.000Z'),
          aiRecommendation: null,
        },
      ]),
    };
    const tenantContext = new TenantContextService();
    const repository = new TypeOrmBankTransactionRepository(
      ormRepo as any,
      tenantContext,
    );

    const rows = await tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.OWNER },
      () =>
        repository.findManyForPatternDetection(
          new Date('2026-11-01T00:00:00.000Z'),
          new Date('2026-11-25T00:00:00.000Z'),
        ),
    );

    expect(rows).toHaveLength(1);
    expect(rows[0].amount).toBe(4_000_000);
    expect(ormRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          amount: expect.anything(),
          status: expect.anything(),
          transactionDateTime: expect.anything(),
        }),
      }),
    );
  });
});
