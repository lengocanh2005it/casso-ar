import type { Role } from '@casso-ar/shared-types';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import type {
  CopilotTurnCheckpoint,
  CopilotTurnDraftChoice,
  CopilotTurnStatus,
} from '../domain/copilot-turn';
import { CopilotConversationOrmEntity } from './copilot-conversation.orm-entity';

@Entity({ name: 'copilot_turns' })
@Unique('UQ_copilot_turns_org_conversation_key', [
  'organizationId',
  'conversationId',
  'turnKey',
])
@Index('IDX_copilot_turns_one_unfinished', ['conversationId'], {
  unique: true,
  where: "status IN ('RUNNING', 'INTERRUPTED')",
})
@Index('IDX_copilot_turns_retention', [
  'status',
  'checkpointExpiresAt',
  'leaseExpiresAt',
])
@Index('IDX_copilot_turns_org_user', ['organizationId', 'userId'])
export class CopilotTurnOrmEntity {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_copilot_turns',
  })
  id: string;

  @Column()
  organizationId: string;

  @Column()
  userId: string;

  @Column({ type: 'uuid' })
  conversationId: string;

  @Column({ type: 'varchar' })
  turnKey: string;

  @Column({ type: 'uuid' })
  userMessageId: string;

  @Column({ type: 'varchar' })
  role: Role;

  @Column({ type: 'jsonb', nullable: true })
  draftChoice: CopilotTurnDraftChoice | null;

  @Column({ type: 'varchar' })
  status: CopilotTurnStatus;

  @Column({ type: 'integer', default: 1 })
  attempt: number;

  @Column({ type: 'integer', default: 0 })
  autoResumeCount: number;

  @Column({ type: 'timestamptz', nullable: true })
  leaseExpiresAt: Date | null;

  @Column({ type: 'boolean', default: false })
  stopRequested: boolean;

  @Column({ type: 'jsonb', nullable: true })
  checkpoint: CopilotTurnCheckpoint | null;

  @Column({ type: 'timestamptz', nullable: true })
  checkpointExpiresAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  errorCode: string | null;

  @Column({ type: 'uuid', nullable: true })
  assistantMessageId: string | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;

  @ManyToOne(() => CopilotConversationOrmEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'conversationId',
    foreignKeyConstraintName: 'FK_copilot_turns_conversation',
  })
  conversation?: Relation<CopilotConversationOrmEntity>;
}
