import { GetAiUsageTrendUseCase } from './get-ai-usage-trend.usecase';

describe('GetAiUsageTrendUseCase', () => {
  it('fills days without usage with zero so the chart has a real shape', async () => {
    const aiUsageRepo = {
      aggregateDailyTrend: jest
        .fn()
        .mockResolvedValue([
          { date: '2026-08-03', requestCount: 5, totalTokens: 500 },
        ]),
    };
    const useCase = new GetAiUsageTrendUseCase(aiUsageRepo as any);

    const result = await useCase.execute({
      from: new Date('2026-08-01T00:00:00.000Z'),
      to: new Date('2026-08-04T00:00:00.000Z'),
    });

    // The endpoint only returns days that had traffic; a 7-day range with one
    // busy day drew a single point and read as a broken chart.
    expect(result).toEqual([
      { date: '2026-08-01', requestCount: 0, totalTokens: 0 },
      { date: '2026-08-02', requestCount: 0, totalTokens: 0 },
      { date: '2026-08-03', requestCount: 5, totalTokens: 500 },
      { date: '2026-08-04', requestCount: 0, totalTokens: 0 },
    ]);
  });

  it('fills days in UTC to match the UTC range the controller builds', async () => {
    const aiUsageRepo = {
      aggregateDailyTrend: jest.fn().mockResolvedValue([]),
    };
    const useCase = new GetAiUsageTrendUseCase(aiUsageRepo as any);

    // The controller turns "2026-08-17" into 23:59:59.999 UTC. Stepping by
    // local calendar days (UTC+7 here) turned that into an extra "18-08" tick.
    const result = await useCase.execute({
      from: new Date('2026-08-17T00:00:00.000Z'),
      to: new Date('2026-08-17T23:59:59.999Z'),
    });

    expect(result.map((point) => point.date)).toEqual(['2026-08-17']);
  });

  it('keeps the repository order and values for days that have usage', async () => {
    const aiUsageRepo = {
      aggregateDailyTrend: jest.fn().mockResolvedValue([
        { date: '2026-08-01', requestCount: 2, totalTokens: 20 },
        { date: '2026-08-02', requestCount: 7, totalTokens: 70 },
      ]),
    };
    const useCase = new GetAiUsageTrendUseCase(aiUsageRepo as any);

    const result = await useCase.execute({
      from: new Date('2026-08-01T00:00:00.000Z'),
      to: new Date('2026-08-02T00:00:00.000Z'),
    });

    expect(result).toEqual([
      { date: '2026-08-01', requestCount: 2, totalTokens: 20 },
      { date: '2026-08-02', requestCount: 7, totalTokens: 70 },
    ]);
  });
});
