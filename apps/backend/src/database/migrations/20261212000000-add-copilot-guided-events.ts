import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCopilotGuidedEvents20261212000000
  implements MigrationInterface
{
  name = 'AddCopilotGuidedEvents20261212000000';
  transaction = true;

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "copilot_messages" ADD COLUMN IF NOT EXISTS "guidedEvent" jsonb',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "copilot_messages" DROP COLUMN IF EXISTS "guidedEvent"',
    );
  }
}
