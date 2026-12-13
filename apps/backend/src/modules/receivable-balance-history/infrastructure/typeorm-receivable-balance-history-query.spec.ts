import type { DataSource } from 'typeorm';
import { ErrorCode } from '../../../common/errors/error-code';
import type { TenantContextService } from '../../../common/tenancy/tenant-context';
import { TypeOrmReceivableBalanceHistoryQuery } from './typeorm-receivable-balance-history-query';

describe('TypeOrmReceivableBalanceHistoryQuery', () => {
  function buildQuery(rows: unknown[] = [], tenantId = 'org-1') {
    const queryMock = jest.fn().mockResolvedValue(rows);
    const dataSource = { query: queryMock } as never as DataSource;
    const tenantContext = {
      getOrganizationId: jest.fn().mockReturnValue(tenantId),
    } as never as TenantContextService;
    const queryService = new TypeOrmReceivableBalanceHistoryQuery(
      dataSource,
      tenantContext,
    );
    return { queryService, queryMock };
  }

  it('rejects a cross-tenant query before touching the database', async () => {
    const { queryService, queryMock } = buildQuery([], 'org-2');

    await expect(
      queryService.findOutstandingByMonthEnds('org-1', []),
    ).rejects.toMatchObject({ errorCode: ErrorCode.TENANT_MISMATCH });

    expect(queryMock).not.toHaveBeenCalled();
  });

  it('passes the organization and month-end instants as parameters', async () => {
    const { queryService, queryMock } = buildQuery();
    const firstMonthEnd = new Date('2026-07-31T17:00:00.000Z');
    const secondMonthEnd = new Date('2026-08-31T17:00:00.000Z');

    await queryService.findOutstandingByMonthEnds('org-1', [
      firstMonthEnd,
      secondMonthEnd,
    ]);

    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = queryMock.mock.calls[0] as unknown as [
      string,
      unknown[],
    ];
    expect(params).toEqual([
      'org-1',
      ['2026-07-31T17:00:00.000Z', '2026-08-31T17:00:00.000Z'],
    ]);
    expect(sql).toContain('Asia/Ho_Chi_Minh');
    expect(sql).toContain(
      '"effectiveAt" < m.month_end + INTERVAL \'1 millisecond\'',
    );
    expect(sql).not.toContain('payment_allocations');
  });

  it('only considers history at or after the organization coverage epoch', async () => {
    const { queryService, queryMock } = buildQuery();

    await queryService.findOutstandingByMonthEnds('org-1', [
      new Date('2026-07-31T17:00:00.000Z'),
    ]);

    const [sql] = queryMock.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('receivable_balance_history_coverage');
    expect(sql).toContain('coveredFrom');
    expect(sql).toContain('h."effectiveAt" >= c.covered_from');
    expect(sql).toContain('END::text AS outstanding');
  });

  it('uses an exclusive upper bound for date filters', async () => {
    const { queryService, queryMock } = buildQuery();

    await queryService.list(
      'org-1',
      {
        from: new Date('2026-08-01T17:00:00.000Z'),
        to: new Date('2026-09-01T17:00:00.000Z'),
      },
      1,
      20,
    );

    const [sql] = queryMock.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain('h."effectiveAt" < $4');
    expect(sql).not.toContain('h."effectiveAt" <= $4');
  });

  it('matches a business search term against invoice number and customer name', async () => {
    const { queryService, queryMock } = buildQuery();

    await queryService.list('org-1', { search: 'INV_1%' }, 2, 20);

    const [sql, params] = queryMock.mock.calls[0] as unknown as [
      string,
      unknown[],
    ];
    // $7 is the escaped LIKE pattern; pagination shifted to $8/$9.
    expect(params[6]).toBe('%INV\\_1\\%%');
    expect(params[7]).toBe(20);
    expect(params[8]).toBe(20);
    expect(sql).toContain('i."invoiceNumber" ILIKE $7');
    expect(sql).toContain('c.name ILIKE $7');
    expect(sql).toContain('LIMIT $8 OFFSET $9');
  });

  it('preserves an exact large list snapshot', async () => {
    const { queryService, queryMock } = buildQuery();
    queryMock
      .mockResolvedValueOnce([
        {
          id: 'h-1',
          sequence: '1',
          receivableId: 'rec-1',
          invoiceNumber: null,
          customerId: 'cust-1',
          customerName: null,
          status: 'OPEN',
          remainingAmount: '9007199254740993',
          effectiveAt: new Date('2026-08-14T10:00:00Z'),
          changeSource: 'CREATE',
          reasonCode: null,
          actorType: null,
          actorUserId: null,
          actorDisplayName: null,
          transitionReferenceId: null,
          note: null,
        },
      ])
      .mockResolvedValueOnce([{ total: '1' }]);

    const result = await queryService.list('org-1', {}, 1, 20);

    expect(result.items[0]?.remainingAmount).toBe('9007199254740993');
  });

  it('preserves an exact large summary aggregate', async () => {
    const { queryService, queryMock } = buildQuery();
    queryMock
      .mockResolvedValueOnce([
        {
          totalTransitions: '2',
          affectedReceivables: '2',
          latestRemainingAmount: '9007199254740993',
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const result = await queryService.summarize('org-1', {});

    expect(result.latestRemainingAmount).toBe('9007199254740993');
  });

  it('preserves exact outstanding strings and null for uncovered months', async () => {
    const { queryService } = buildQuery([
      { month: '2026-06', outstanding: null },
      { month: '2026-07', outstanding: '123000' },
      { month: '2026-08', outstanding: '9007199254740993' },
    ]);

    await expect(
      queryService.findOutstandingByMonthEnds('org-1', [
        new Date('2026-06-30T17:00:00.000Z'),
        new Date('2026-07-31T17:00:00.000Z'),
        new Date('2026-08-31T17:00:00.000Z'),
      ]),
    ).resolves.toEqual([
      { month: '2026-06', outstanding: null },
      { month: '2026-07', outstanding: '123000' },
      { month: '2026-08', outstanding: '9007199254740993' },
    ]);
  });

  it('returns every requested month in the order the rows were returned', async () => {
    const { queryService } = buildQuery([
      { month: '2026-09', outstanding: '0' },
      { month: '2026-08', outstanding: '500' },
      { month: '2026-07', outstanding: '1000' },
    ]);

    const result = await queryService.findOutstandingByMonthEnds('org-1', [
      new Date('2026-07-31T17:00:00.000Z'),
      new Date('2026-08-31T17:00:00.000Z'),
      new Date('2026-09-30T17:00:00.000Z'),
    ]);

    expect(result.map((point) => point.month)).toEqual([
      '2026-09',
      '2026-08',
      '2026-07',
    ]);
  });
});
