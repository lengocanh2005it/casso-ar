import { Inject, Injectable } from '@nestjs/common';
import {
  AI_USAGE_LOG_REPOSITORY,
  type AIUsageDailyTrendPoint,
  type IAIUsageLogRepository,
} from '../../copilot/application/ai-usage-log-repository.port';

export interface GetAiUsageTrendInput {
  from: Date;
  to: Date;
}

@Injectable()
export class GetAiUsageTrendUseCase {
  constructor(
    @Inject(AI_USAGE_LOG_REPOSITORY)
    private readonly aiUsageRepo: IAIUsageLogRepository,
  ) {}

  async execute(
    input: GetAiUsageTrendInput,
  ): Promise<AIUsageDailyTrendPoint[]> {
    const points = await this.aiUsageRepo.aggregateDailyTrend(
      input.from,
      input.to,
    );
    // The aggregate only returns days that had traffic, so a week with one
    // busy day collapsed to a single point on the chart. Fill the gaps with
    // zeroes so the line shows the actual shape of the week. Days are UTC
    // calendar days because the controller builds the range in UTC.
    const byDate = new Map(points.map((point) => [point.date, point]));
    const filled: AIUsageDailyTrendPoint[] = [];
    const cursor = new Date(input.from);
    const last = new Date(input.to);
    while (cursor <= last) {
      const date = cursor.toISOString().slice(0, 10);
      filled.push(
        byDate.get(date) ?? { date, requestCount: 0, totalTokens: 0 },
      );
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return filled;
  }
}
