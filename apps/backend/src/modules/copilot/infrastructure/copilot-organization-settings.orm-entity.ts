import type { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import {
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  VersionColumn,
} from 'typeorm';

@Entity({ name: 'copilot_organization_settings' })
@Index('UQ_copilot_organization_settings_organization', ['organizationId'], {
  unique: true,
})
export class CopilotOrganizationSettingsOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  organizationId: string;

  @Column({ type: 'varchar', nullable: true })
  defaultTone: DraftTone | null;

  @Column({ type: 'varchar', nullable: true })
  defaultLanguage: DraftLanguage | null;

  @VersionColumn()
  version: number;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
