import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCopilotConversationSummary20261008030000
  implements MigrationInterface
{
  name = 'AddCopilotConversationSummary20261008030000';
  transaction = true;

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "conversationSummary" jsonb',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryCoveredThroughMessageId" varchar',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryCoveredThroughCreatedAt" timestamptz',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryUpdatedAt" timestamptz',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryVersion" integer NOT NULL DEFAULT 0',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" DROP COLUMN IF EXISTS "summaryVersion"',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" DROP COLUMN IF EXISTS "summaryUpdatedAt"',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" DROP COLUMN IF EXISTS "summaryCoveredThroughCreatedAt"',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" DROP COLUMN IF EXISTS "summaryCoveredThroughMessageId"',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_conversations" DROP COLUMN IF EXISTS "conversationSummary"',
    );
  }
}
