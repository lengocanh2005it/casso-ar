import type { Role } from '@casso-ar/shared-types';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import type { TenantContextService } from '../../../common/tenancy/tenant-context';
import type { CopilotTurnOwner } from './copilot-turn-repository.port';

/** Chủ của turn luôn lấy từ phiên đăng nhập, không bao giờ từ tham số. */
export function currentCopilotTurnOwner(
  tenantContext: TenantContextService,
  conversationId: string,
): { owner: CopilotTurnOwner; role: Role } {
  const user = tenantContext.getCurrentUser();
  if (!user) {
    throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
  }
  return {
    owner: {
      organizationId: user.organizationId,
      userId: user.userId,
      conversationId,
    },
    role: user.role,
  };
}

const REFUSALS = {
  TURN_RUNNING: 'Copilot vẫn đang trả lời câu hỏi này. Vui lòng đợi một chút.',
  TURN_EXPIRED: 'Lượt trả lời đã hết hạn. Vui lòng chạy lại.',
  TURN_NOT_EXPIRED:
    'Lượt trả lời chưa hết hạn. Hãy chọn tiếp tục thay vì chạy lại.',
  TURN_ROLE_CHANGED: 'Quyền của bạn đã thay đổi. Vui lòng gửi lại câu hỏi.',
  TURN_NEEDS_USER: 'Lượt trả lời bị gián đoạn. Hãy chọn "Tiếp tục".',
  TURN_CANCELLED: 'Lượt trả lời này đã bị huỷ.',
} as const;

export type CopilotTurnRefusal = keyof typeof REFUSALS;

export function copilotTurnConflict(reason: CopilotTurnRefusal): AppError {
  return new AppError(ErrorCode.CONFLICT, REFUSALS[reason], { reason });
}

export function copilotTurnNotFound(): AppError {
  return new AppError(ErrorCode.NOT_FOUND, 'Không tìm thấy lượt trả lời.');
}
