import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type CopilotMessageRecord,
  type ICopilotConversationRepository,
} from './conversation-repository.port';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type CopilotPendingAction,
  type ICopilotPendingActionRepository,
  PENDING_ACTION_EXPIRY_MINUTES,
} from './pending-action-repository.port';

@Injectable()
export class GetCopilotConversationMessagesUseCase {
  constructor(
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversationRepo: ICopilotConversationRepository,
    private readonly tenantContext: TenantContextService,
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActionRepo: ICopilotPendingActionRepository,
  ) {}

  async execute(conversationId: string): Promise<{
    messages: CopilotMessageRecord[];
    pendingAction: CopilotPendingAction | null;
  }> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const conversation = await this.conversationRepo.findById(conversationId);
    if (!conversation) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'Không tìm thấy cuộc trò chuyện.',
      );
    }
    if (conversation.userId !== user.userId) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Bạn không có quyền truy cập cuộc hội thoại này.',
      );
    }
    const pendingAction =
      await this.pendingActionRepo.findCurrentPending(conversationId);
    if (
      pendingAction &&
      Date.now() - pendingAction.createdAt.getTime() >
        PENDING_ACTION_EXPIRY_MINUTES * 60 * 1000
    ) {
      await this.pendingActionRepo.markExpired(pendingAction.id);
      return {
        messages: await this.conversationRepo.listMessages(conversationId),
        pendingAction:
          await this.pendingActionRepo.findLatestResolved(conversationId),
      };
    }
    return {
      messages: await this.conversationRepo.listMessages(conversationId),
      pendingAction,
    };
  }
}
