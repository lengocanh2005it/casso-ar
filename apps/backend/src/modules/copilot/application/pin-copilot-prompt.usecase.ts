import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { CopilotPinnedPrompt } from '../domain/copilot-pinned-prompt';
import {
  COPILOT_SETTINGS_REPOSITORY,
  type ICopilotSettingsRepository,
} from './copilot-settings-repository.port';

// Per user, not per organization: pins are a personal shortcut list shown at
// the top of that user's history sidebar.
export const MAX_PINNED_PROMPTS = 20;

@Injectable()
export class PinCopilotPromptUseCase {
  constructor(
    @Inject(COPILOT_SETTINGS_REPOSITORY)
    private readonly settingsRepo: ICopilotSettingsRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(input: { content: string }): Promise<CopilotPinnedPrompt> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }
    const organizationId = this.tenantContext.getOrganizationId();

    let prompt: CopilotPinnedPrompt;
    try {
      prompt = CopilotPinnedPrompt.create({
        organizationId,
        userId: user.userId,
        content: input.content,
      });
    } catch (error) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        error instanceof Error ? error.message : 'Câu hỏi ghim không hợp lệ.',
      );
    }

    const count = await this.settingsRepo.countPinned(
      organizationId,
      user.userId,
    );
    if (count >= MAX_PINNED_PROMPTS) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        `Chỉ được ghim tối đa ${MAX_PINNED_PROMPTS} câu hỏi.`,
      );
    }

    const inserted = await this.settingsRepo.insertPinned(prompt);
    if (!inserted) {
      throw new AppError(ErrorCode.CONFLICT, 'Câu hỏi này đã được ghim.');
    }
    return prompt;
  }
}
