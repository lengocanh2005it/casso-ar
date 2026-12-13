export interface WeeklyCollectionReportSettingsProps {
  organizationId: string;
  enabled: boolean;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  version?: number;
}

export class WeeklyCollectionReportSettings {
  readonly organizationId: string;
  readonly enabled: boolean;
  readonly inAppEnabled: boolean;
  readonly emailEnabled: boolean;
  readonly version: number;

  constructor(props: WeeklyCollectionReportSettingsProps) {
    this.organizationId = props.organizationId;
    this.enabled = props.enabled;
    this.inAppEnabled = props.inAppEnabled;
    this.emailEnabled = props.emailEnabled;
    this.version = props.version ?? 1;
  }

  static defaults(organizationId: string): WeeklyCollectionReportSettings {
    return new WeeklyCollectionReportSettings({
      organizationId,
      enabled: false,
      inAppEnabled: true,
      emailEnabled: false,
      version: 1,
    });
  }
}
