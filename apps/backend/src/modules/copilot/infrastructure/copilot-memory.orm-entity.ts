import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';

@Entity({ name: 'copilot_memories' })
@Index('IDX_copilot_memories_organization_user', ['organizationId', 'userId'])
@Index('IDX_copilot_memories_expires_at', ['expiresAt'])
@Index('IDX_copilot_memories_replaced_by', ['replacedById'])
export class CopilotMemoryOrmEntity {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_copilot_memories',
  })
  id: string;

  @Column()
  organizationId: string;

  @Column()
  userId: string;

  @Column({ type: 'uuid', nullable: true })
  customerId: string | null;

  @Column({ type: 'varchar', length: 200 })
  content: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  // Mục đã bị thay được giữ lại để hoàn tác; xoá mục thay thì xoá luôn nó.
  @Column({ type: 'uuid', nullable: true })
  replacedById: string | null;

  @ManyToOne(() => CopilotMemoryOrmEntity, {
    nullable: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'replacedById',
    foreignKeyConstraintName: 'FK_copilot_memories_replaced_by',
  })
  replacedBy?: Relation<CopilotMemoryOrmEntity> | null;
}
