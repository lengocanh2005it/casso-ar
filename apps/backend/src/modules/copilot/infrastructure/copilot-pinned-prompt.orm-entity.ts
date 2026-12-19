import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ name: 'copilot_pinned_prompts' })
@Index(
  'UQ_copilot_pinned_prompts_organization_user_content',
  ['organizationId', 'userId', 'content'],
  { unique: true },
)
@Index(['organizationId', 'userId', 'createdAt'])
export class CopilotPinnedPromptOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  organizationId: string;

  @Column()
  userId: string;

  @Column({ type: 'varchar', length: 500 })
  content: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;
}
