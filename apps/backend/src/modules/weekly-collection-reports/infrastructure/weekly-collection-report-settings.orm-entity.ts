import {
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  VersionColumn,
} from 'typeorm';

@Entity({ name: 'weekly_collection_report_settings' })
@Index(
  'UQ_weekly_collection_report_settings_organization',
  ['organizationId'],
  {
    unique: true,
  },
)
export class WeeklyCollectionReportSettingsOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column('boolean', { default: false })
  enabled: boolean;

  @Column('boolean', { default: true })
  inAppEnabled: boolean;

  @Column('boolean', { default: false })
  emailEnabled: boolean;

  @VersionColumn()
  version: number;
}
