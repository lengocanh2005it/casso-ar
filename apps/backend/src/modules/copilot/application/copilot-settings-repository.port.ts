import type { CopilotOrganizationSettings } from '../domain/copilot-organization-settings';
import type { CopilotPinnedPrompt } from '../domain/copilot-pinned-prompt';

export interface ICopilotSettingsRepository {
  findSettings(
    organizationId: string,
  ): Promise<CopilotOrganizationSettings | null>;
  saveSettings(settings: CopilotOrganizationSettings): Promise<void>;
  listPinned(
    organizationId: string,
    userId: string,
  ): Promise<CopilotPinnedPrompt[]>;
  countPinned(organizationId: string, userId: string): Promise<number>;
  /** Returns false when the same user already pinned the same content. */
  insertPinned(prompt: CopilotPinnedPrompt): Promise<boolean>;
  /** Returns false when no pin with that id belongs to this organization/user. */
  deletePinned(
    organizationId: string,
    userId: string,
    id: string,
  ): Promise<boolean>;
}

export const COPILOT_SETTINGS_REPOSITORY = Symbol(
  'COPILOT_SETTINGS_REPOSITORY',
);
