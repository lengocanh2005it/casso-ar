import { MigrationInterface, QueryRunner } from 'typeorm';
export class AddCopilotDraftSnapshot20261212010000
  implements MigrationInterface
{
  name = 'AddCopilotDraftSnapshot20261212010000';
  async up(q: QueryRunner) {
    await q.query(
      'ALTER TABLE "copilot_drafts" ADD COLUMN "snapshot" jsonb NULL',
    );
  }
  async down(q: QueryRunner) {
    await q.query('ALTER TABLE "copilot_drafts" DROP COLUMN "snapshot"');
  }
}
