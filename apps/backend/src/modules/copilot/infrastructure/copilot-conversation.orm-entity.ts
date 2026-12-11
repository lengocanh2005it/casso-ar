import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import type { ConversationSummaryData } from '../application/conversation-repository.port';

@Entity({ name: 'copilot_conversations' })
@Index(['organizationId', 'userId'])
export class CopilotConversationOrmEntity {
  @PrimaryColumn('uuid')
  id: string;

  @Column()
  organizationId: string;

  @Column()
  userId: string;

  @Column({ type: 'uuid', nullable: true })
  customerId: string | null;

  @Column({ type: 'varchar', nullable: true })
  title: string | null;

  @Column({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'jsonb', nullable: true })
  conversationSummary: ConversationSummaryData | null;

  @Column({ type: 'varchar', nullable: true })
  summaryCoveredThroughMessageId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  summaryCoveredThroughCreatedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  summaryUpdatedAt: Date | null;

  @Column({ type: 'int', default: 0 })
  summaryVersion: number;
}
