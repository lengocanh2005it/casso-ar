import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type ICopilotConversationRepository,
} from './conversation-repository.port';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type CopilotPendingAction,
  type ICopilotPendingActionRepository,
  PENDING_ACTION_EXPIRY_MINUTES,
} from './pending-action-repository.port';

@Injectable()
export class CancelPendingActionUseCase {
  constructor(
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActionRepo: ICopilotPendingActionRepository,
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversationRepo: ICopilotConversationRepository,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async execute(
    pendingActionId: string,
    resolvedByUserId: string,
  ): Promise<CopilotPendingAction> {
    const pending = this.pendingActionRepo.findById
      ? await this.pendingActionRepo.findById(pendingActionId)
      : null;
    if (
      pending &&
      Date.now() - pending.createdAt.getTime() >
        PENDING_ACTION_EXPIRY_MINUTES * 60 * 1000
    ) {
      await this.pendingActionRepo.markExpired(pendingActionId);
      throw new AppError(ErrorCode.CONFLICT, 'Đề xuất gửi email đã hết hạn.', {
        reason: 'EXPIRED',
      });
    }
    const cancelled = await this.dataSource.transaction(async (manager) => {
      const action = await this.pendingActionRepo.cancelIfPending(
        pendingActionId,
        resolvedByUserId,
        manager,
      );
      if (action) {
        await this.conversationRepo.appendGuidedEvent(
          {
            conversationId: action.conversationId,
            role: 'GUIDED',
            content: '',
            toolCalls: null,
            guidedEvent: {
              flowId: action.payload.flowId ?? action.id,
              step: 'CANCELLED',
              status: 'CANCELLED',
              receivableId: action.payload.receivableId,
              customerName: action.payload.customerName ?? null,
              invoiceNumber: action.payload.invoiceNumber ?? null,
              reason: 'Người dùng đã hủy đề xuất gửi.',
            },
            createdAt: new Date(),
          },
          manager,
        );
      }
      return action;
    });
    if (!cancelled) {
      throw new AppError(
        ErrorCode.CONFLICT,
        'Đề xuất gửi email đã được xử lý hoặc không còn hiệu lực.',
        { reason: 'ACTION_NOT_PENDING' },
      );
    }
    if (
      Date.now() - cancelled.createdAt.getTime() >
      PENDING_ACTION_EXPIRY_MINUTES * 60 * 1000
    ) {
      await this.pendingActionRepo.markExpired(pendingActionId);
      throw new AppError(ErrorCode.CONFLICT, 'Đề xuất gửi email đã hết hạn.');
    }
    return cancelled;
  }
}
