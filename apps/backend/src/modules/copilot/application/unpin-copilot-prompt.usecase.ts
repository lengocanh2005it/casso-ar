import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  COPILOT_SETTINGS_REPOSITORY,
  type ICopilotSettingsRepository,
} from './copilot-settings-repository.port';

@Injectable()
export class UnpinCopilotPromptUseCase {
  constructor(
    @Inject(COPILOT_SETTINGS_REPOSITORY)
    private readonly settingsRepo: ICopilotSettingsRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(id: string): Promise<void> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const deleted = await this.settingsRepo.deletePinned(
      this.tenantContext.getOrganizationId(),
      user.userId,
      id,
    );
    if (!deleted) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        'Không tìm thấy câu hỏi đã ghim.',
      );
    }
  }
}
