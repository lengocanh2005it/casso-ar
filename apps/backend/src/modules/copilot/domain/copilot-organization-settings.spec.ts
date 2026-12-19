import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { CopilotOrganizationSettings } from './copilot-organization-settings';

describe('CopilotOrganizationSettings', () => {
  it('defaults to no tone and no language override', () => {
    const settings = CopilotOrganizationSettings.defaults('org-1');

    expect(settings).toEqual({
      organizationId: 'org-1',
      defaultTone: null,
      defaultLanguage: null,
      version: 1,
    });
  });

  it('keeps the persisted tone, language and version', () => {
    const settings = new CopilotOrganizationSettings({
      organizationId: 'org-1',
      defaultTone: DraftTone.FIRM,
      defaultLanguage: DraftLanguage.EN,
      version: 3,
    });

    expect(settings.defaultTone).toBe(DraftTone.FIRM);
    expect(settings.defaultLanguage).toBe(DraftLanguage.EN);
    expect(settings.version).toBe(3);
  });
});
