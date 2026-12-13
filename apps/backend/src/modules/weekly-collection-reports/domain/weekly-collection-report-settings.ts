export interface WeeklyCollectionReportSettingsProps {
  organizationId: string;
  enabled: boolean;
  inAppEnabled: boolean;
  emailEnabled: boolean;
}

export class WeeklyCollectionReportSettings {
  readonly organizationId: string;
  readonly enabled: boolean;
  readonly inAppEnabled: boolean;
  readonly emailEnabled: boolean;

  constructor(props: WeeklyCollectionReportSettingsProps) {
    this.organizationId = props.organizationId;
    this.enabled = props.enabled;
    this.inAppEnabled = props.inAppEnabled;
    this.emailEnabled = props.emailEnabled;
  }

  static defaults(organizationId: string): WeeklyCollectionReportSettings {
    return new WeeklyCollectionReportSettings({
      organizationId,
      enabled: false,
      inAppEnabled: true,
      emailEnabled: false,
    });
  }
}
