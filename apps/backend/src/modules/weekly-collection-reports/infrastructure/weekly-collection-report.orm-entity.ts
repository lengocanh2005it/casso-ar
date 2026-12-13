import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { TopOverdueReportItem } from '../domain/weekly-collection-report';

@Entity({ name: 'weekly_collection_reports' })
@Index(
  'UQ_weekly_collection_reports_organization_week',
  ['organizationId', 'weekStart'],
  { unique: true },
)
@Index(['organizationId', 'createdAt'])
export class WeeklyCollectionReportOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  organizationId: string;

  @Column({ type: 'date' })
  weekStart: string;

  @Column({ type: 'date' })
  weekEnd: string;

  @Column({ type: 'timestamptz' })
  periodFrom: Date;

  @Column({ type: 'timestamptz' })
  periodToExclusive: Date;

  @Column('integer')
  copilotTurnCount: number;

  @Column('integer')
  draftsCreated: number;

  @Column('integer')
  draftsSent: number;

  @Column('bigint')
  collectedAmount: number;

  @Column('bigint')
  outstandingAmount: number;

  @Column({ type: 'jsonb' })
  topOverdue: TopOverdueReportItem[];

  @Column('integer')
  exceptionQueueCount: number;

  @Column({ type: 'timestamptz' })
  createdAt: Date;
}
