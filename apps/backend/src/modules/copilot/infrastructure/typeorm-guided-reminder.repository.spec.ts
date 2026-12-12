import { TypeOrmGuidedReminderRepository } from './typeorm-guided-reminder.repository';

describe('TypeOrmGuidedReminderRepository', () => {
  function buildRepository(queryResults: unknown[][]) {
    const dataSource = {
      query: jest.fn(),
    };
    for (const result of queryResults) {
      dataSource.query.mockResolvedValueOnce(result);
    }
    return {
      repository: new TypeOrmGuidedReminderRepository(dataSource as never),
      dataSource,
    };
  }

  it('returns eligible customers with a stable query and pagination', async () => {
    const { repository, dataSource } = buildRepository([
      [
        {
          id: 'customer-1',
          name: 'Alpha',
          email: 'alpha@example.com',
          eligibleReceivableCount: 2,
        },
      ],
      [{ count: 1 }],
    ]);

    const result = await repository.listCustomers({
      organizationId: 'org-1',
      salesRepresentativeId: 'sales-1',
      search: 'alpha',
      page: 2,
      limit: 20,
    });

    expect(result).toEqual({
      items: [
        {
          id: 'customer-1',
          name: 'Alpha',
          email: 'alpha@example.com',
          eligibleReceivableCount: 2,
        },
      ],
      total: 1,
      page: 2,
      limit: 20,
    });
    expect(dataSource.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('ORDER BY c."name" ASC, c."id" ASC'),
      ['org-1', 'sales-1', '%alpha%', 20, 20],
    );
    expect(dataSource.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('COUNT(DISTINCT c."id")'),
      ['org-1', 'sales-1', '%alpha%'],
    );
  });

  it('returns eligible receivables filtered by customer and invoice search', async () => {
    const { repository, dataSource } = buildRepository([
      [
        {
          id: 'receivable-1',
          customerId: 'customer-1',
          invoiceNumber: 'HD-9',
          remainingAmount: 7000000,
          dueDate: new Date('2026-12-20T00:00:00.000Z'),
          status: 'OPEN',
          isDisputed: false,
        },
      ],
      [{ count: 1 }],
    ]);

    const result = await repository.listReceivables({
      organizationId: 'org-1',
      customerId: 'customer-1',
      search: 'HD-9',
      page: 1,
      limit: 20,
    });

    expect(result.items[0]).toMatchObject({
      id: 'receivable-1',
      remainingAmount: 7000000,
      status: 'OPEN',
      isDisputed: false,
    });
    expect(dataSource.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('ORDER BY r."dueDate" ASC, r."id" ASC'),
      ['org-1', 'customer-1', null, '%HD-9%', 20, 0],
    );
    expect(dataSource.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('COUNT(*)::int AS "count"'),
      ['org-1', 'customer-1', null, '%HD-9%'],
    );
  });
});
