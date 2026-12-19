import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCopilotOrgSettingsAndPinnedPrompts20261219000000
  implements MigrationInterface
{
  name = 'AddCopilotOrgSettingsAndPinnedPrompts20261219000000';
  transaction = true;

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "copilot_organization_settings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" character varying NOT NULL,
        "defaultTone" character varying,
        "defaultLanguage" character varying,
        "version" integer NOT NULL DEFAULT 1,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_copilot_organization_settings" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_copilot_organization_settings_organization" ON "copilot_organization_settings" ("organizationId")',
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "copilot_pinned_prompts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" character varying NOT NULL,
        "userId" character varying NOT NULL,
        "content" character varying(500) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_copilot_pinned_prompts" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_copilot_pinned_prompts_organization_user_content" ON "copilot_pinned_prompts" ("organizationId", "userId", "content")',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_pinned_prompts_organization_user_created" ON "copilot_pinned_prompts" ("organizationId", "userId", "createdAt")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS "IDX_copilot_pinned_prompts_organization_user_created"',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS "UQ_copilot_pinned_prompts_organization_user_content"',
    );
    await queryRunner.query('DROP TABLE IF EXISTS "copilot_pinned_prompts"');
    await queryRunner.query(
      'DROP INDEX IF EXISTS "UQ_copilot_organization_settings_organization"',
    );
    await queryRunner.query(
      'DROP TABLE IF EXISTS "copilot_organization_settings"',
    );
  }
}
