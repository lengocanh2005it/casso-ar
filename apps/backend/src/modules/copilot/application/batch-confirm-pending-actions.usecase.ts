import { Injectable } from '@nestjs/common';
import { runBatch } from '../../../common/batch/run-batch';
import { ErrorCode } from '../../../common/errors/error-code';
import { ConfirmPendingActionUseCase } from './confirm-pending-action.usecase';

export interface BatchConfirmItemResult {
  actionId: string;
  status: 'CONFIRMED' | 'FAILED';
  reminderExecutionId: string | null;
  errorCode: string | null;
  message: string | null;
}

export interface BatchConfirmPendingActionsResult {
  results: BatchConfirmItemResult[];
  succeeded: number;
  failed: number;
}

@Injectable()
export class BatchConfirmPendingActionsUseCase {
  constructor(
    private readonly confirmPendingActionUseCase: ConfirmPendingActionUseCase,
  ) {}

  async execute(
    actionIds: string[],
    userId: string,
  ): Promise<BatchConfirmPendingActionsResult> {
    // Dedupe so a repeated id can never be confirmed (and emailed) twice;
    // each remaining item still goes through the single-confirm path on its
    // own, so one expired or stale item never blocks the others.
    const uniqueIds = [...new Set(actionIds)];
    const batchResults = await runBatch(
      uniqueIds,
      (id) => id,
      (id) => this.confirmPendingActionUseCase.execute(id, userId),
    );
    const results: BatchConfirmItemResult[] = batchResults.map((item) =>
      item.status === 'success'
        ? {
            actionId: item.id,
            status: 'CONFIRMED' as const,
            reminderExecutionId: item.data?.reminderExecutionId ?? null,
            errorCode: null,
            message: null,
          }
        : {
            actionId: item.id,
            status: 'FAILED' as const,
            reminderExecutionId: null,
            errorCode: item.errorCode ?? ErrorCode.INTERNAL_SERVER_ERROR,
            message: item.message ?? 'Đã xảy ra lỗi không xác định.',
          },
    );
    const succeeded = results.filter(
      (item) => item.status === 'CONFIRMED',
    ).length;
    return { results, succeeded, failed: results.length - succeeded };
  }
}
