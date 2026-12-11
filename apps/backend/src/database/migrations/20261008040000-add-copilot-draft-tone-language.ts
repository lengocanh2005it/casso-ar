import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCopilotDraftToneLanguage20261008040000
  implements MigrationInterface
{
  name = 'AddCopilotDraftToneLanguage20261008040000';
  transaction = true;

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "copilot_drafts" ADD COLUMN IF NOT EXISTS "tone" varchar',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_drafts" ADD COLUMN IF NOT EXISTS "language" varchar',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "copilot_drafts" DROP COLUMN IF EXISTS "language"',
    );
    await queryRunner.query(
      'ALTER TABLE "copilot_drafts" DROP COLUMN IF EXISTS "tone"',
    );
  }
}
