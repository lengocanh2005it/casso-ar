import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { BatchConfirmPendingActionsUseCase } from './batch-confirm-pending-actions.usecase';

function buildUseCase() {
  const confirmPendingActionUseCase = { execute: jest.fn() };
  const useCase = new BatchConfirmPendingActionsUseCase(
    confirmPendingActionUseCase as never,
  );
  return { useCase, confirmPendingActionUseCase };
}

describe('BatchConfirmPendingActionsUseCase', () => {
  it('confirms every item independently and reports all successes', async () => {
    const { useCase, confirmPendingActionUseCase } = buildUseCase();
    confirmPendingActionUseCase.execute
      .mockResolvedValueOnce({ reminderExecutionId: 'execution-1' })
      .mockResolvedValueOnce({ reminderExecutionId: 'execution-2' });

    const result = await useCase.execute(['action-1', 'action-2'], 'user-1');

    expect(confirmPendingActionUseCase.execute).toHaveBeenCalledTimes(2);
    expect(confirmPendingActionUseCase.execute).toHaveBeenCalledWith(
      'action-1',
      'user-1',
    );
    expect(result).toEqual({
      results: [
        {
          actionId: 'action-1',
          status: 'CONFIRMED',
          reminderExecutionId: 'execution-1',
          errorCode: null,
          message: null,
        },
        {
          actionId: 'action-2',
          status: 'CONFIRMED',
          reminderExecutionId: 'execution-2',
          errorCode: null,
          message: null,
        },
      ],
      succeeded: 2,
      failed: 0,
    });
  });

  it('continues past an expired item and reports its failure reason', async () => {
    const { useCase, confirmPendingActionUseCase } = buildUseCase();
    confirmPendingActionUseCase.execute
      .mockResolvedValueOnce({ reminderExecutionId: 'execution-1' })
      .mockRejectedValueOnce(
        new AppError(
          ErrorCode.CONFLICT,
          'Đề xuất gửi email đã hết hạn — vui lòng yêu cầu Copilot soạn lại.',
          { reason: 'ACTION_EXPIRED' },
        ),
      )
      .mockResolvedValueOnce({ reminderExecutionId: 'execution-3' });

    const result = await useCase.execute(
      ['action-1', 'action-2', 'action-3'],
      'user-1',
    );

    expect(confirmPendingActionUseCase.execute).toHaveBeenCalledTimes(3);
    expect(result.succeeded).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.results[1]).toEqual({
      actionId: 'action-2',
      status: 'FAILED',
      reminderExecutionId: null,
      errorCode: ErrorCode.CONFLICT,
      message:
        'Đề xuất gửi email đã hết hạn — vui lòng yêu cầu Copilot soạn lại.',
    });
    expect(result.results[2].status).toBe('CONFIRMED');
  });

  it('dedupes repeated action ids so a retry cannot confirm the same item twice', async () => {
    const { useCase, confirmPendingActionUseCase } = buildUseCase();
    confirmPendingActionUseCase.execute.mockResolvedValue({
      reminderExecutionId: 'execution-1',
    });

    const result = await useCase.execute(
      ['action-1', 'action-1', 'action-2'],
      'user-1',
    );

    expect(confirmPendingActionUseCase.execute).toHaveBeenCalledTimes(2);
    expect(result.results.map((item) => item.actionId)).toEqual([
      'action-1',
      'action-2',
    ]);
  });
});
