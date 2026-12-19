import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { ErrorCode } from '../../../common/errors/error-code';
import { CopilotOrganizationSettings } from '../domain/copilot-organization-settings';
import { CopilotPinnedPrompt } from '../domain/copilot-pinned-prompt';
import { GetCopilotSettingsUseCase } from './get-copilot-settings.usecase';
import { ListPinnedPromptsUseCase } from './list-pinned-prompts.usecase';
import { PinCopilotPromptUseCase } from './pin-copilot-prompt.usecase';
import { UnpinCopilotPromptUseCase } from './unpin-copilot-prompt.usecase';
import { UpdateCopilotSettingsUseCase } from './update-copilot-settings.usecase';

function buildTenant(role = 'ACCOUNTANT') {
  return {
    getOrganizationId: () => 'org-1',
    getCurrentUser: () => ({ userId: 'user-1', organizationId: 'org-1', role }),
  };
}

function buildRepo() {
  return {
    findSettings: jest.fn(),
    saveSettings: jest.fn(),
    listPinned: jest.fn(),
    countPinned: jest.fn(),
    insertPinned: jest.fn(),
    deletePinned: jest.fn(),
  };
}

describe('GetCopilotSettingsUseCase', () => {
  it('returns defaults when the organization has no row', async () => {
    const repo = buildRepo();
    repo.findSettings.mockResolvedValue(null);
    const useCase = new GetCopilotSettingsUseCase(
      repo as never,
      buildTenant() as never,
    );

    await expect(useCase.execute()).resolves.toEqual(
      CopilotOrganizationSettings.defaults('org-1'),
    );
    expect(repo.findSettings).toHaveBeenCalledWith('org-1');
  });

  it('returns the persisted row when it exists', async () => {
    const repo = buildRepo();
    const saved = new CopilotOrganizationSettings({
      organizationId: 'org-1',
      defaultTone: DraftTone.POLITE,
      defaultLanguage: DraftLanguage.VI,
    });
    repo.findSettings.mockResolvedValue(saved);
    const useCase = new GetCopilotSettingsUseCase(
      repo as never,
      buildTenant() as never,
    );

    await expect(useCase.execute()).resolves.toBe(saved);
  });
});

describe('UpdateCopilotSettingsUseCase', () => {
  it('saves the patch on top of the current settings', async () => {
    const repo = buildRepo();
    repo.findSettings.mockResolvedValue(
      new CopilotOrganizationSettings({
        organizationId: 'org-1',
        defaultTone: DraftTone.POLITE,
        defaultLanguage: null,
        version: 2,
      }),
    );
    const useCase = new UpdateCopilotSettingsUseCase(
      repo as never,
      buildTenant('FINANCE_MANAGER') as never,
    );

    const result = await useCase.execute({ defaultLanguage: DraftLanguage.EN });

    expect(result).toEqual(
      new CopilotOrganizationSettings({
        organizationId: 'org-1',
        defaultTone: DraftTone.POLITE,
        defaultLanguage: DraftLanguage.EN,
        version: 2,
      }),
    );
    expect(repo.saveSettings).toHaveBeenCalledWith(result);
  });

  it('clears a default when the patch sends null', async () => {
    const repo = buildRepo();
    repo.findSettings.mockResolvedValue(
      new CopilotOrganizationSettings({
        organizationId: 'org-1',
        defaultTone: DraftTone.FIRM,
        defaultLanguage: DraftLanguage.VI,
      }),
    );
    const useCase = new UpdateCopilotSettingsUseCase(
      repo as never,
      buildTenant('OWNER') as never,
    );

    const result = await useCase.execute({ defaultTone: null });

    expect(result.defaultTone).toBeNull();
    expect(result.defaultLanguage).toBe(DraftLanguage.VI);
  });
});

describe('ListPinnedPromptsUseCase', () => {
  it('lists only the current user pins', async () => {
    const repo = buildRepo();
    const pins = [
      CopilotPinnedPrompt.create({
        organizationId: 'org-1',
        userId: 'user-1',
        content: 'Công nợ quá hạn tháng này?',
      }),
    ];
    repo.listPinned.mockResolvedValue(pins);
    const useCase = new ListPinnedPromptsUseCase(
      repo as never,
      buildTenant() as never,
    );

    await expect(useCase.execute()).resolves.toBe(pins);
    expect(repo.listPinned).toHaveBeenCalledWith('org-1', 'user-1');
  });
});

describe('PinCopilotPromptUseCase', () => {
  it('inserts a trimmed pin for the current user', async () => {
    const repo = buildRepo();
    repo.countPinned.mockResolvedValue(2);
    repo.insertPinned.mockResolvedValue(true);
    const useCase = new PinCopilotPromptUseCase(
      repo as never,
      buildTenant() as never,
    );

    const result = await useCase.execute({
      content: '  Soạn nhắc cho khách VIP ',
    });

    expect(result.content).toBe('Soạn nhắc cho khách VIP');
    expect(repo.insertPinned).toHaveBeenCalledWith(result);
  });

  it('rejects an empty prompt', async () => {
    const useCase = new PinCopilotPromptUseCase(
      buildRepo() as never,
      buildTenant() as never,
    );

    await expect(useCase.execute({ content: '   ' })).rejects.toMatchObject({
      errorCode: ErrorCode.VALIDATION_ERROR,
    });
  });

  it('rejects a prompt over the stored limit', async () => {
    const useCase = new PinCopilotPromptUseCase(
      buildRepo() as never,
      buildTenant() as never,
    );

    await expect(
      useCase.execute({ content: 'a'.repeat(501) }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.VALIDATION_ERROR });
  });

  it('rejects a duplicate pin as a conflict', async () => {
    const repo = buildRepo();
    repo.countPinned.mockResolvedValue(0);
    repo.insertPinned.mockResolvedValue(false);
    const useCase = new PinCopilotPromptUseCase(
      repo as never,
      buildTenant() as never,
    );

    await expect(
      useCase.execute({ content: 'Công nợ quá hạn tháng này?' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.CONFLICT });
  });

  it('rejects the pin once the per-user cap is reached', async () => {
    const repo = buildRepo();
    repo.countPinned.mockResolvedValue(20);
    const useCase = new PinCopilotPromptUseCase(
      repo as never,
      buildTenant() as never,
    );

    await expect(
      useCase.execute({ content: 'Công nợ quá hạn tháng này?' }),
    ).rejects.toMatchObject({ errorCode: ErrorCode.VALIDATION_ERROR });
    expect(repo.insertPinned).not.toHaveBeenCalled();
  });
});

describe('UnpinCopilotPromptUseCase', () => {
  it("deletes only the current user's pin", async () => {
    const repo = buildRepo();
    repo.deletePinned.mockResolvedValue(true);
    const useCase = new UnpinCopilotPromptUseCase(
      repo as never,
      buildTenant() as never,
    );

    await useCase.execute('pin-1');

    expect(repo.deletePinned).toHaveBeenCalledWith('org-1', 'user-1', 'pin-1');
  });

  it('answers NOT_FOUND for a pin that does not exist in this scope', async () => {
    const repo = buildRepo();
    repo.deletePinned.mockResolvedValue(false);
    const useCase = new UnpinCopilotPromptUseCase(
      repo as never,
      buildTenant() as never,
    );

    await expect(useCase.execute('pin-x')).rejects.toMatchObject({
      errorCode: ErrorCode.NOT_FOUND,
    });
  });
});
