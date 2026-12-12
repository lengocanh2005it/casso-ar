import { Permission, ROLE_PERMISSIONS } from '@casso-ar/shared-types';
import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  COPILOT_CONVERSATION_REPOSITORY,
  type CopilotGuidedEventRecord,
  type CopilotMessageRecord,
  type ICopilotConversationRepository,
} from './conversation-repository.port';

@Injectable()
export class RecordGuidedEventUseCase {
  constructor(
    @Inject(COPILOT_CONVERSATION_REPOSITORY)
    private readonly conversationRepo: ICopilotConversationRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(
    conversationId: string,
    event: CopilotGuidedEventRecord,
  ): Promise<CopilotMessageRecord> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    if (
      !(ROLE_PERMISSIONS[user.role] ?? []).includes(
        Permission.REMINDER_SEND_MANUAL,
      )
    ) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Bạn không có quyền gửi nhắc thanh toán.',
      );
    }
    const conversation = await this.conversationRepo.findById(conversationId);
    if (!conversation || conversation.userId !== user.userId) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        'Bạn không có quyền truy cập cuộc hội thoại này.',
      );
    }
    if (
      event.step === 'STARTED' &&
      (await this.conversationRepo.listMessages(conversationId)).some(
        (message) =>
          message.guidedEvent?.step === 'STARTED' &&
          message.guidedEvent.flowId === event.flowId,
      )
    ) {
      throw new AppError(ErrorCode.CONFLICT, 'Guided flow đã được khởi động.');
    }
    return this.conversationRepo.appendGuidedEvent({
      conversationId,
      role: 'GUIDED',
      content: '',
      toolCalls: null,
      guidedEvent: event,
      createdAt: new Date(),
    });
  }
}
