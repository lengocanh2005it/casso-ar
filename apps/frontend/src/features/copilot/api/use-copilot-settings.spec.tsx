import { describe, expect, it } from 'vitest';
import { copilotSettingsKey, pinnedPromptsKey } from './use-copilot-settings';

describe('Copilot settings query keys', () => {
  it('separates cached pins and settings by user within one organization', () => {
    // The query client is a singleton across logout/login: two users of the
    // same organization must never share a cache entry.
    expect(pinnedPromptsKey('org-1', 'user-a')).not.toEqual(
      pinnedPromptsKey('org-1', 'user-b'),
    );
    expect(copilotSettingsKey('org-1', 'user-a')).not.toEqual(
      copilotSettingsKey('org-1', 'user-b'),
    );
  });

  it('still separates organizations', () => {
    expect(pinnedPromptsKey('org-1', 'user-a')).not.toEqual(
      pinnedPromptsKey('org-2', 'user-a'),
    );
  });
});
