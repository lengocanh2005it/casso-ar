import { Role } from '../../../organizations/domain/membership';
import { GetCashFlowSnapshotTool } from './get-cash-flow-snapshot.tool';

const dashboardSummary = {
  totalOutstanding: '1000000',
  totalOverdue: '200000',
  overdueRate: 0.2,
  cashForecast: {
    forecast7d: '10',
    forecast14d: '20',
    forecast30d: '30'
  },
  autoMatchRate: 0.8,
  manualHandlingRate: 0.2,
  reminderEffectiveness: 0.5,
  topOverdueCustomers: [
    {
      customerId: 'cust-1',
      customerName: 'Alpha',
      totalOverdue: '200000'
    }
  ]
};

const agingBuckets = [
  { bucket: 'OVERDUE_8_30', count: 2, totalRemaining: '9' }
];

const trendReport = {
  months: 6,
  items: [{ month: '2026-11', outstanding: '5', collected: '7' }]
};

function buildServices(overrides: Record<string, unknown> = {}) {
  return {
    dashboard: {
      getSummary: jest.fn().mockResolvedValue(dashboardSummary),
      getTopOverdueCustomers: jest
        .fn()
        .mockResolvedValue(dashboardSummary.topOverdueCustomers)
    },
    aging: {
      getAgingBuckets: jest.fn().mockResolvedValue(agingBuckets)
    },
    trend: {
      getTrend: jest.fn().mockResolvedValue(trendReport)
    },
    tenantContext: {
      getCurrentUser: jest
        .fn()
        .mockReturnValue({ role: Role.FINANCE_MANAGER, userId: 'user-1' })
    },
    comparison: {
      compare: jest.fn().mockResolvedValue({ total: { delta: '50' } })
    },
    ...overrides
  };
}

describe('GetCashFlowSnapshotTool', () => {
  it('calls each reporting query service once and returns the assembled snapshot', async () => {
    const services = buildServices();
    const tool = new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    );

    const result = await tool.execute();

    expect(services.dashboard.getSummary).toHaveBeenCalledTimes(1);
    expect(services.aging.getAgingBuckets).toHaveBeenCalledTimes(1);
    expect(services.trend.getTrend).toHaveBeenCalledWith(6);
    expect(result).toEqual({
      dashboard: dashboardSummary,
      aging: agingBuckets,
      trend: trendReport
    });
    // The reported month count is the service's own, not a second claim.
    expect(result.trend?.months).toBe(trendReport.months);
  });

  it('passes the user id to aging only for SALES_REP', async () => {
    const services = buildServices({
      tenantContext: {
        getCurrentUser: jest
          .fn()
          .mockReturnValue({ role: Role.SALES_REP, userId: 'sales-1' })
      }
    });
    const tool = new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    );

    await tool.execute();

    expect(services.aging.getAgingBuckets).toHaveBeenCalledWith('sales-1');
  });

  it('calls aging with no argument for non-SALES_REP roles', async () => {
    const services = buildServices();
    const tool = new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    );

    await tool.execute();

    expect(services.aging.getAgingBuckets).toHaveBeenCalledWith();
  });

  it('does not mutate the objects returned by the query services', async () => {
    const services = buildServices();
    const dashboardBefore = structuredClone(dashboardSummary);
    const agingBefore = structuredClone(agingBuckets);
    const trendBefore = structuredClone(trendReport);

    const snapshot = await new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    ).execute();

    expect(dashboardSummary).toEqual(dashboardBefore);
    expect(agingBuckets).toEqual(agingBefore);
    expect(trendReport).toEqual(trendBefore);
    expect(snapshot.dashboard).toEqual(dashboardBefore);
    expect(snapshot.aging).toEqual(agingBefore);
    expect(snapshot.trend?.items).toEqual(trendBefore.items);
  });

  it('rejects when a query service fails, without a partial snapshot', async () => {
    const services = buildServices({
      dashboard: {
        getSummary: jest.fn().mockRejectedValue(new Error('db down'))
      }
    });
    const tool = new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    );

    let snapshot: unknown;
    let caught: unknown;
    try {
      snapshot = await tool.execute();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught).toHaveProperty('message', 'db down');
    expect(snapshot).toBeUndefined();
    // Promise.all still issued the whole fan-out; nothing was returned.
    expect(services.aging.getAgingBuckets).toHaveBeenCalledTimes(1);
    expect(services.trend.getTrend).toHaveBeenCalledTimes(1);
  });

  it('relays the trend month count returned by the service', async () => {
    // The tool asks for 6 months; it must report what the service returned
    // rather than restating its own request as a second source of truth.
    const services = buildServices({
      trend: {
        getTrend: jest.fn().mockResolvedValue({ months: 3, items: [] })
      }
    });
    const tool = new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    );

    const result = await tool.execute();

    expect(services.trend.getTrend).toHaveBeenCalledWith(6);
    expect(result.trend?.months).toBe(3);
  });
  it('returns only assigned receivable data to SALES_REP and never loads organization aggregates', async () => {
    const services = buildServices();
    services.tenantContext.getCurrentUser.mockReturnValue({
      role: Role.SALES_REP,
      userId: 'sales-1'
    });
    const result = await new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    ).execute();
    expect(result).toEqual({
      scope: 'assigned_receivables',
      dashboard: { topOverdueCustomers: dashboardSummary.topOverdueCustomers },
      aging: agingBuckets
    });
    expect(services.dashboard.getSummary).not.toHaveBeenCalled();
    expect(services.trend.getTrend).not.toHaveBeenCalled();
    expect(services.dashboard.getTopOverdueCustomers).toHaveBeenCalledTimes(1);
    expect(services.aging.getAgingBuckets).toHaveBeenCalledWith('sales-1');
  });

  it('relays comparison without running the unrelated snapshot queries', async () => {
    const services = buildServices();
    const input = { from: '2026-11-01', to: '2026-11-03' };
    const result = await new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    ).execute(input);
    expect(result).toEqual({ comparison: { total: { delta: '50' } } });
    expect(services.comparison.compare).toHaveBeenCalledWith(input);
    expect(services.dashboard.getSummary).not.toHaveBeenCalled();
    expect(services.trend.getTrend).not.toHaveBeenCalled();
    expect(services.aging.getAgingBuckets).not.toHaveBeenCalled();
  });

  it('blocks SALES_REP comparison before reading reporting data', async () => {
    const services = buildServices();
    services.tenantContext.getCurrentUser.mockReturnValue({
      role: Role.SALES_REP,
      userId: 'sales-1'
    });
    const tool = new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    );
    await expect(tool.execute({})).rejects.toHaveProperty(
      'errorCode',
      'FORBIDDEN'
    );
    expect(services.comparison.compare).not.toHaveBeenCalled();
    expect(services.dashboard.getSummary).not.toHaveBeenCalled();
  });

  it('fails closed when user identity is missing', async () => {
    const services = buildServices();
    services.tenantContext.getCurrentUser.mockReturnValue(undefined as any);
    const tool = new GetCashFlowSnapshotTool(
      services.dashboard as any,
      services.aging as any,
      services.trend as any,
      services.tenantContext as any,
      services.comparison as any
    );
    await expect(tool.execute()).rejects.toHaveProperty(
      'errorCode',
      'UNAUTHORIZED'
    );
    expect(services.dashboard.getSummary).not.toHaveBeenCalled();
    expect(services.trend.getTrend).not.toHaveBeenCalled();
  });
});
