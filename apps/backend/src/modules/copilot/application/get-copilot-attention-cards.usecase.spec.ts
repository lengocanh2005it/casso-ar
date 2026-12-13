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
  it('returns ready exception, largest overdue and top risk cards with grounded prompts', async () => {
    const { useCase, findOverdue, rankRisk } = makeUseCase();

    const cards = await useCase.execute();

    expect(findOverdue.execute).toHaveBeenCalledWith({
      limit: 1,
      sortBy: 'amount_desc',
    });
    expect(rankRisk.execute).toHaveBeenCalledWith({ limit: 1 });
    expect(cards).toHaveLength(3);
    expect(cards[0]).toMatchObject({
      kind: 'EXCEPTION_QUEUE',
      status: 'ready',
      count: 3,
    });
    expect(cards[0].prompt).toContain('Exception Queue');
    expect(cards[1]).toMatchObject({
      kind: 'LARGEST_OVERDUE',
      status: 'ready',
      customerName: 'An Phát',
      invoiceNumber: 'HD-001',
      remainingAmount: 5000000,
    });
    expect(cards[1].prompt).toContain('An Phát');
    expect(cards[1].prompt).toContain('HD-001');
    expect(cards[2]).toMatchObject({
      kind: 'TOP_RISK',
      status: 'ready',
      customerName: 'Bình Minh',
      riskScore: 75,
      riskBand: 'HIGH',
    });
    expect(cards[2].prompt).toContain('Bình Minh');
  });

  it('marks a card empty when its source has no data', async () => {
    const { useCase } = makeUseCase({
      count: 0,
      overdueItems: [],
      riskItems: [],
    });

    const cards = await useCase.execute();

    expect(cards.map((card) => card.status)).toEqual([
      'empty',
      'empty',
      'empty',
    ]);
  });

  it('isolates a failing source to an error card without breaking the others', async () => {
    const { useCase } = makeUseCase({
      overdueError: new Error('db down'),
    });

    const cards = await useCase.execute();

    expect(cards[0]).toMatchObject({ status: 'ready' });
    expect(cards[1]).toMatchObject({
      kind: 'LARGEST_OVERDUE',
      status: 'error',
    });
    expect(cards[2]).toMatchObject({ status: 'ready' });
  });

  it('marks the risk card empty when the top candidate carries no risk signal', async () => {
    const { useCase } = makeUseCase({
      riskItems: [{ ...RISK_ITEM, riskScore: 0, riskBand: 'LOW' }],
    });

    const cards = await useCase.execute();

    expect(cards[2]).toMatchObject({ kind: 'TOP_RISK', status: 'empty' });
  });

  it('omits the exception card for roles without PAYMENT_ALLOCATE and never queries it', async () => {
    const { useCase, exceptionCount } = makeUseCase({ role: 'SALES_REP' });

    const cards = await useCase.execute();

    expect(exceptionCount).not.toHaveBeenCalled();
    expect(cards.map((card) => card.kind)).toEqual([
      'LARGEST_OVERDUE',
      'TOP_RISK',
    ]);
  });
});
