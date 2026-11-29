import type { DataSource } from 'typeorm';
import type {
  ReceiptComparisonPeriods,
  ReceiptComparisonRow
} from '../application/cash-flow-comparison.repository.port';
import { TypeOrmCashFlowComparisonRepository } from './typeorm-cash-flow-comparison.repository';

describe('TypeOrmCashFlowComparisonRepository', () => {
  const periods: ReceiptComparisonPeriods = {
    current: {
      from: new Date('2026-10-31T17:00:00.000Z'),
      toExclusive: new Date('2026-11-15T05:30:00.000Z')
    },
    previous: {
      from: new Date('2026-09-30T17:00:00.000Z'),
      toExclusive: new Date('2026-10-15T05:30:00.000Z')
    }
  };

  function buildRepository(rows: ReceiptComparisonRow[] = []) {
    const query = jest.fn().mockResolvedValue(rows);
    const repository = new TypeOrmCashFlowComparisonRepository({
      query
    } as never as DataSource);
    return { repository, query };
  }

  it('binds the tenant and exact half-open periods in one bounded receipt-only query', async () => {
    const { repository, query } = buildRepository();
    const organizationId = "org-1' OR TRUE --";

    await repository.compare(organizationId, periods);

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, parameters] = query.mock.calls[0] as [string, unknown[]];
    expect(parameters).toEqual([
      organizationId,
      periods.current.from,
      periods.current.toExclusive,
      periods.previous.from,
      periods.previous.toExclusive
    ]);
    expect(sql).not.toContain(organizationId);
    expect(sql).toMatch(/p\."organizationId" = \$1/);
    expect(sql).toMatch(/c\.id::text AS "customerId"/);
    expect(sql).toMatch(
      /LEFT JOIN customers c\s+ON c\.id::text = p\."customerId"\s+AND c\."organizationId" = \$1/
    );
    expect(sql).toContain('p."receivedAt" >= $2 AND p."receivedAt" < $3');
    expect(sql).toContain('p."receivedAt" >= $4 AND p."receivedAt" < $5');
    expect(sql).toContain('SUM(p."totalAmount")');
    expect(sql).toMatch(/ROW_NUMBER\(\) OVER/);
    expect(sql).toMatch(/PARTITION BY \(delta > 0\)/);
    expect(sql).toMatch(/ORDER BY ABS\(delta\) DESC, "customerId" ASC/);
    expect(sql).toMatch(/"customerId" IS NOT NULL AND delta <> 0/);
    expect(sql).toMatch(/rank <= 3/);
    expect(sql).toMatch(/rank > 3 AND delta > 0/);
    expect(sql).toMatch(/rank > 3 AND delta < 0/);
    for (const kind of [
      'total',
      'unknown',
      'other_increases',
      'other_decreases'
    ]) {
      expect(sql).toContain(`'${kind}'`);
    }
    expect(sql).toMatch(/"previousAmount"::text/);
    expect(sql).toMatch(/"currentAmount"::text/);
    expect(sql).not.toMatch(/SELECT\s+(?:\w+\.)?\*/i);
    expect(sql).not.toMatch(/allocation|receivable|allocatedAmount/i);
  });

  it('preserves exact PostgreSQL amount strings without converting to Number', async () => {
    const rows: ReceiptComparisonRow[] = [
      {
        kind: 'total',
        customerId: null,
        customerName: null,
        previousAmount: '9007199254740993',
        currentAmount: '18014398509481987'
      }
    ];
    const { repository } = buildRepository(rows);

    await expect(repository.compare('org-1', periods)).resolves.toEqual(rows);
  });

  it('propagates query failures rather than inventing zero totals', async () => {
    const { repository, query } = buildRepository();
    const failure = new Error('database unavailable');
    query.mockRejectedValue(failure);

    await expect(repository.compare('org-1', periods)).rejects.toBe(failure);
  });
});
