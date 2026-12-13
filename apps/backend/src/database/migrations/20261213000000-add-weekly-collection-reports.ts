import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWeeklyCollectionReports20261213000000
  implements MigrationInterface
{
  name = 'AddWeeklyCollectionReports20261213000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "weekly_collection_reports" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" uuid NOT NULL,
        "weekStart" date NOT NULL,
        "weekEnd" date NOT NULL,
        "periodFrom" TIMESTAMP WITH TIME ZONE NOT NULL,
        "periodToExclusive" TIMESTAMP WITH TIME ZONE NOT NULL,
        "copilotTurnCount" integer NOT NULL,
        "draftsCreated" integer NOT NULL,
        "draftsSent" integer NOT NULL,
        "collectedAmount" bigint NOT NULL,
        "outstandingAmount" bigint NOT NULL,
        "topOverdue" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "exceptionQueueCount" integer NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_weekly_collection_reports" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_weekly_collection_reports_organization_week" ON "weekly_collection_reports" ("organizationId", "weekStart")',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_weekly_collection_reports_organization_created" ON "weekly_collection_reports" ("organizationId", "createdAt")',
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "weekly_collection_report_settings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" uuid NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "inAppEnabled" boolean NOT NULL DEFAULT true,
        "emailEnabled" boolean NOT NULL DEFAULT false,
        "version" integer NOT NULL DEFAULT 1,
        CONSTRAINT "PK_weekly_collection_report_settings" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_weekly_collection_report_settings_organization" ON "weekly_collection_report_settings" ("organizationId")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP TABLE IF EXISTS "weekly_collection_report_settings"',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "weekly_collection_reports"');
  }
}
