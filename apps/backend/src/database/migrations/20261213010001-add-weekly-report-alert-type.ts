import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWeeklyReportAlertType20261213010001
  implements MigrationInterface
{
  name = 'AddWeeklyReportAlertType20261213010001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TYPE "alerts_type_enum" ADD VALUE IF NOT EXISTS \'WEEKLY_COLLECTION_REPORT\'',
    );
  }

  async down(_queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL enum values cannot be removed safely without recreating the
    // type; the alert table may already contain this value after deployment.
  }
}
