import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import type { TenantContextService } from '../../../common/tenancy/tenant-context';
import { Role } from '../../organizations/domain/membership';
import type { CopilotMemoryOwner } from './copilot-memory-repository.port';

/** Chủ ghi nhớ luôn lấy từ phiên đăng nhập, không bao giờ từ tham số. */
export function currentMemoryOwner(tenantContext: TenantContextService): {
  owner: CopilotMemoryOwner;
  /** Khác null khi người dùng chỉ được xem khách hàng được giao cho mình. */
  salesRepresentativeId: string | null;
} {
  const user = tenantContext.getCurrentUser();
  if (!user) {
    throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
  }
  return {
    owner: { organizationId: user.organizationId, userId: user.userId },
    salesRepresentativeId: user.role === Role.SALES_REP ? user.userId : null,
  };
}
