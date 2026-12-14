import { GetCopilotAttentionCardsUseCase } from './get-copilot-attention-cards.usecase';

const OVERDUE_ITEM = {
  receivableId: 'r-overdue',
  customerId: 'c1',
  customerName: 'An Phát',
  invoiceNumber: 'HD-001',
  remainingAmount: 5000000,
  dueDate: '2026-12-01T00:00:00.000Z',
};

const RISK_ITEM = {
  receivableId: 'r-risk',
  customerId: 'c2',
  customerName: 'Bình Minh',
  invoiceNumber: 'HD-002',
  remainingAmount: 3000000,
  dueDate: '2026-12-05T00:00:00.000Z',
  riskScore: 75,
  riskBand: 'HIGH' as const,
  reasons: [{ code: 'OVERDUE_DEPTH' as const, message: 'Quá hạn 10 ngày' }],
};

function makeUseCase({
  role = 'OWNER',
  count = 3,
  overdueItems = [OVERDUE_ITEM],
  riskItems = [RISK_ITEM],
  countError,
  overdueError,
  riskError,
}: {
  role?: string;
  count?: number;
  overdueItems?: unknown[];
  riskItems?: unknown[];
  countError?: Error;
  overdueError?: Error;
  riskError?: Error;
} = {}) {
  const exceptionCount = countError
    ? jest.fn().mockRejectedValue(countError)
    : jest.fn().mockResolvedValue(count);
  const findOverdue = {
    execute: overdueError
      ? jest.fn().mockRejectedValue(overdueError)
      : jest.fn().mockResolvedValue({ items: overdueItems }),
  };
  const rankRisk = {
    execute: riskError
      ? jest.fn().mockRejectedValue(riskError)
      : jest.fn().mockResolvedValue({ items: riskItems }),
  };
  const tenantContext = {
    getOrganizationId: jest.fn().mockReturnValue('org-1'),
    getCurrentUser: jest.fn().mockReturnValue({
      userId: 'u1',
      organizationId: 'org-1',
      role,
    }),
  };
  const useCase = new GetCopilotAttentionCardsUseCase(
    { countQueue: exceptionCount } as never,
    findOverdue as never,
    rankRisk as never,
    tenantContext as never,
  );
  return { useCase, exceptionCount, findOverdue, rankRisk };
}

describe('GetCopilotAttentionCardsUseCase', () => {
  it('returns a ready exception card with a grounded prompt', async () => {
    const { useCase } = makeUseCase();

    const card = await useCase.getExceptionQueueCard();

    expect(card).toMatchObject({
      kind: 'EXCEPTION_QUEUE',
      status: 'ready',
      count: 3,
    });
    expect(card?.prompt).toContain('Exception Queue');
  });

  it('returns null for roles without PAYMENT_ALLOCATE and never queries the count', async () => {
    const { useCase, exceptionCount } = makeUseCase({ role: 'SALES_REP' });

    await expect(useCase.getExceptionQueueCard()).resolves.toBeNull();
    expect(exceptionCount).not.toHaveBeenCalled();
  });

  it('marks the exception card empty when the queue is clear and error when the count fails', async () => {
    await expect(
      makeUseCase({ count: 0 }).useCase.getExceptionQueueCard(),
    ).resolves.toMatchObject({ status: 'empty', count: 0 });
    await expect(
      makeUseCase({
        countError: new Error('db down'),
      }).useCase.getExceptionQueueCard(),
    ).resolves.toMatchObject({ kind: 'EXCEPTION_QUEUE', status: 'error' });
  });

  it('returns the largest overdue receivable as a ready card', async () => {
    const { useCase, findOverdue } = makeUseCase();

    const card = await useCase.getLargestOverdueCard();

    expect(findOverdue.execute).toHaveBeenCalledWith({
      limit: 1,
      sortBy: 'amount_desc',
    });
    expect(card).toMatchObject({
      kind: 'LARGEST_OVERDUE',
      status: 'ready',
      customerName: 'An Phát',
      invoiceNumber: 'HD-001',
      remainingAmount: 5000000,
    });
    expect(card.prompt).toContain('An Phát');
    expect(card.prompt).toContain('HD-001');
  });

  it('marks the overdue card empty with no data and error when its source fails', async () => {
    await expect(
      makeUseCase({ overdueItems: [] }).useCase.getLargestOverdueCard(),
    ).resolves.toMatchObject({ status: 'empty' });
    await expect(
      makeUseCase({
        overdueError: new Error('db down'),
      }).useCase.getLargestOverdueCard(),
    ).resolves.toMatchObject({ kind: 'LARGEST_OVERDUE', status: 'error' });
  });

  it('returns the top-risk receivable as a ready card', async () => {
    const { useCase, rankRisk } = makeUseCase();

    const card = await useCase.getTopRiskCard();

    expect(rankRisk.execute).toHaveBeenCalledWith({ limit: 1 });
    expect(card).toMatchObject({
      kind: 'TOP_RISK',
      status: 'ready',
      customerName: 'Bình Minh',
      riskScore: 75,
      riskBand: 'HIGH',
    });
    expect(card.prompt).toContain('Bình Minh');
  });

  it('marks the risk card empty when there is no candidate or no risk signal', async () => {
    await expect(
      makeUseCase({ riskItems: [] }).useCase.getTopRiskCard(),
    ).resolves.toMatchObject({ status: 'empty' });
    await expect(
      makeUseCase({
        riskItems: [{ ...RISK_ITEM, riskScore: 0, riskBand: 'LOW' }],
      }).useCase.getTopRiskCard(),
    ).resolves.toMatchObject({ status: 'empty' });
  });

  it('marks the risk card error when its source fails', async () => {
    await expect(
      makeUseCase({ riskError: new Error('db down') }).useCase.getTopRiskCard(),
    ).resolves.toMatchObject({ kind: 'TOP_RISK', status: 'error' });
  });
});
