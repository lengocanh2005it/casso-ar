import { Role } from '../../organizations/domain/membership';
import type { ReceiptComparisonRow } from './cash-flow-comparison.repository.port';
import { CashFlowComparisonQueryService } from './cash-flow-comparison-query.service';

const total: ReceiptComparisonRow = {
  kind: 'total',
  customerId: null,
  customerName: null,
  previousAmount: '100',
  currentAmount: '150'
};

function setup(
  rows: ReceiptComparisonRow[] = [
    total,
    {
      ...total,
      kind: 'increase',
      customerId: 'customer-1',
      customerName: 'Alpha'
    }
  ]
) {
  const completeRows = [...rows];
  for (const kind of [
    'unknown',
    'other_increases',
    'other_decreases'
  ] as const) {
    if (!rows.some((row) => row.kind === kind)) {
      completeRows.push({
        kind,
        customerId: null,
        customerName: null,
        previousAmount: '0',
        currentAmount: '0'
      });
    }
  }
  const repository = { compare: jest.fn().mockResolvedValue(completeRows) };
  const tenant = {
    getOrganizationId: jest.fn().mockReturnValue('org-1'),
    getCurrentUser: jest
      .fn()
      .mockReturnValue({ role: Role.OWNER, userId: 'user-1' })
  };
  return {
    repository,
    tenant,
    service: new CashFlowComparisonQueryService(
      repository as any,
      tenant as any
    )
  };
}

describe('CashFlowComparisonQueryService', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-29T05:30:00.000Z'));
  });
  afterEach(() => jest.useRealTimers());

  it('compares MTD recorded receipts in local time and returns exact reporting values', async () => {
    const { service, repository } = setup();
    const result = await service.compare({});
    expect(repository.compare).toHaveBeenCalledWith('org-1', {
      current: {
        from: new Date('2026-10-31T17:00:00.000Z'),
        toExclusive: new Date('2026-11-29T05:30:00.000Z')
      },
      previous: {
        from: new Date('2026-09-30T17:00:00.000Z'),
        toExclusive: new Date('2026-10-29T05:30:00.000Z')
      }
    });
    expect(result).toMatchObject({
      metric: 'tiền thu đã ghi nhận',
      timezone: 'Asia/Ho_Chi_Minh',
      total: { previousAmount: '100', currentAmount: '150', delta: '50' },
      percentageChange: '50.0',
      unknownCustomer: { previousAmount: '0', currentAmount: '0', delta: '0' }
    });
  });
  it.each([
    ['2026-03-31T05:30:00.000Z', '2026-02-28T05:30:00.000Z'],
    ['2028-03-31T05:30:00.000Z', '2028-02-29T05:30:00.000Z'],
    ['2026-01-10T05:30:00.000Z', '2025-12-10T05:30:00.000Z']
  ])(
    'clamps the prior month using the local calendar at %s',
    async (now, end) => {
      jest.setSystemTime(new Date(now));
      const { service, repository } = setup();
      await service.compare({});
      expect(
        repository.compare.mock.calls[0][1].previous.toExclusive.toISOString()
      ).toBe(end);
    }
  );

  it('uses inclusive custom local dates and the immediately preceding equal-length interval', async () => {
    const { service, repository } = setup();
    await service.compare({ from: '2026-11-05', to: '2026-11-07' });
    expect(repository.compare).toHaveBeenCalledWith('org-1', {
      current: {
        from: new Date('2026-11-04T17:00:00Z'),
        toExclusive: new Date('2026-11-07T17:00:00Z')
      },
      previous: {
        from: new Date('2026-11-01T17:00:00Z'),
        toExclusive: new Date('2026-11-04T17:00:00Z')
      }
    });
  });

  it('aligns a custom period ending today to the same clock time of the comparison final day', async () => {
    const { service, repository } = setup();
    await service.compare({
      from: '2026-11-27',
      to: '2026-11-29',
      compareFrom: '2026-10-01',
      compareTo: '2026-10-03'
    });
    expect(repository.compare.mock.calls[0][1]).toEqual({
      current: {
        from: new Date('2026-11-26T17:00:00Z'),
        toExclusive: new Date('2026-11-29T05:30:00Z')
      },
      previous: {
        from: new Date('2026-09-30T17:00:00Z'),
        toExclusive: new Date('2026-10-03T05:30:00Z')
      }
    });
  });

  it.each([
    null,
    [],
    true,
    'month',
    { extra: true },
    { from: '2026-11-01' },
    { from: '2026-02-30', to: '2026-03-01' },
    { from: '2026-11-01T00:00:00Z', to: '2026-11-02' },
    { from: '2026-11-04', to: '2026-11-03' },
    { from: '2026-11-29', to: '2026-11-30' },
    { from: '2026-06-01', to: '2026-06-01' },
    { from: '2026-11-01', to: '2026-11-03', compareFrom: '2026-10-01' },
    {
      from: '2026-11-01',
      to: '2026-11-03',
      compareFrom: '2026-10-01',
      compareTo: '2026-10-02'
    },
    {
      from: '2026-11-01',
      to: '2026-11-03',
      compareFrom: '2026-11-03',
      compareTo: '2026-11-05'
    },
    { compareFrom: '2026-10-01', compareTo: '2026-10-02' }
  ])(
    'rejects invalid or unsupported comparison input %j before querying',
    async (input) => {
      const { service, repository } = setup();
      await expect(service.compare(input)).rejects.toHaveProperty(
        'errorCode',
        'VALIDATION_ERROR'
      );
      expect(repository.compare).not.toHaveBeenCalled();
    }
  );
  it.each([Role.SALES_REP, null])(
    'denies role %s before any payment query',
    async (role) => {
      const { service, repository, tenant } = setup();
      tenant.getCurrentUser.mockReturnValue(
        role ? { role, userId: 'sales-1' } : (null as any)
      );
      await expect(service.compare({})).rejects.toHaveProperty(
        'errorCode',
        role ? 'FORBIDDEN' : 'UNAUTHORIZED'
      );
      expect(repository.compare).not.toHaveBeenCalled();
    }
  );

  it('relays signed customer contributions, separate residuals and unknown customers', async () => {
    const row = (
      kind: ReceiptComparisonRow['kind'],
      previousAmount: string,
      currentAmount: string,
      customerId: string | null = null
    ) => ({
      kind,
      previousAmount,
      currentAmount,
      customerId,
      customerName: customerId
    });
    const { service } = setup([
      row('total', '1000', '1200'),
      row('increase', '100', '400', 'Alpha'),
      row('decrease', '500', '300', 'Beta'),
      row('other_increases', '100', '150'),
      row('other_decreases', '200', '175'),
      row('unknown', '100', '175')
    ]);
    const result = await service.compare({});
    expect(result.increases).toEqual([
      {
        customerId: 'Alpha',
        customerName: 'Alpha',
        previousAmount: '100',
        currentAmount: '400',
        delta: '300'
      }
    ]);
    expect(result.decreases[0].delta).toBe('-200');
    expect(result.otherIncreases.delta).toBe('50');
    expect(result.otherDecreases.delta).toBe('-25');
    expect(result.unknownCustomer).toEqual({
      previousAmount: '100',
      currentAmount: '175',
      delta: '75'
    });
    expect(result.attribution).toBe('partial');
    expect(result.percentageChange).toBe('20.0');
  });

  it.each([
    ['0', '0', '0', null],
    ['0', '100', '100', null],
    ['3', '2', '-1', '-33.3'],
    ['10000', '9999', '-1', '0.0'],
    ['9007199254740993', '9007199254740994', '1', '0.0']
  ])(
    'calculates exact amounts %s to %s without floating money',
    async (previousAmount, currentAmount, delta, percentage) => {
      const { service } = setup([
        { ...total, previousAmount, currentAmount },
        { ...total, kind: 'unknown', previousAmount, currentAmount }
      ]);
      const result = await service.compare({});
      expect(result.total.delta).toBe(delta);
      expect(result.percentageChange).toBe(percentage);
    }
  );

  it('does not turn missing or inconsistent reporting data into a zero result', async () => {
    const { service, repository } = setup([]);
    await expect(service.compare({})).rejects.toHaveProperty(
      'errorCode',
      'INTERNAL_SERVER_ERROR'
    );
    repository.compare.mockResolvedValue([total]);
    await expect(service.compare({})).rejects.toHaveProperty(
      'errorCode',
      'INTERNAL_SERVER_ERROR'
    );
  });

  it('rejects missing summary groups even when the reported total delta is zero', async () => {
    const { service, repository } = setup();
    repository.compare.mockResolvedValue([{ ...total, currentAmount: '100' }]);
    await expect(service.compare({})).rejects.toHaveProperty(
      'errorCode',
      'INTERNAL_SERVER_ERROR'
    );
  });

  it('propagates database failure without returning a partial financial result', async () => {
    const { service, repository } = setup();
    repository.compare.mockRejectedValue(new Error('database unavailable'));
    await expect(service.compare({})).rejects.toThrow('database unavailable');
  });
});
