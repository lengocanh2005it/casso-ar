import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReminderCopilotDraft20261213020000
  implements MigrationInterface
{
  name = 'AddReminderCopilotDraft20261213020000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "reminder_executions" ADD COLUMN IF NOT EXISTS "copilotDraftId" uuid',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_reminder_executions_copilot_draft" ON "reminder_executions" ("organizationId", "copilotDraftId") WHERE "copilotDraftId" IS NOT NULL',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS "IDX_reminder_executions_copilot_draft"',
    );
    await queryRunner.query(
      'ALTER TABLE "reminder_executions" DROP COLUMN IF EXISTS "copilotDraftId"',
    );
  }
}
