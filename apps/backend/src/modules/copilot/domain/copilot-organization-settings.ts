import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';

export interface CopilotOrganizationSettingsProps {
  organizationId: string;
  defaultTone: DraftTone | null;
  defaultLanguage: DraftLanguage | null;
  version?: number;
}

// The organization-wide defaults the composer starts with. A user can still
// override tone/language for a single turn from the composer popover; these
// only seed it, so both fields are nullable ("no default").
export class CopilotOrganizationSettings {
  readonly organizationId: string;
  readonly defaultTone: DraftTone | null;
  readonly defaultLanguage: DraftLanguage | null;
  readonly version: number;

  constructor(props: CopilotOrganizationSettingsProps) {
    this.organizationId = props.organizationId;
    this.defaultTone = props.defaultTone;
    this.defaultLanguage = props.defaultLanguage;
    this.version = props.version ?? 1;
  }

  static defaults(organizationId: string): CopilotOrganizationSettings {
    return new CopilotOrganizationSettings({
      organizationId,
      defaultTone: null,
      defaultLanguage: null,
      version: 1,
    });
  }
}
