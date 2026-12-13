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
    pendingActions: CopilotPendingAction[];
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
    const pendings =
      await this.pendingActionRepo.findCurrentPendings(conversationId);
    const now = Date.now();
    const live: CopilotPendingAction[] = [];
    let expiredAny = false;
    for (const pending of pendings) {
      if (
        now - pending.createdAt.getTime() >
        PENDING_ACTION_EXPIRY_MINUTES * 60 * 1000
      ) {
        await this.pendingActionRepo.markExpired(pending.id);
        expiredAny = true;
      } else {
        live.push(pending);
      }
    }
    const messages = await this.conversationRepo.listMessages(conversationId);
    if (live.length > 0) {
      return { messages, pendingAction: live[0], pendingActions: live };
    }
    return {
      messages,
      pendingAction: expiredAny
        ? await this.pendingActionRepo.findLatestResolved(conversationId)
        : null,
      pendingActions: [],
    };
  }
}
