import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCopilotMemories20261222000000 implements MigrationInterface {
  name = 'AddCopilotMemories20261222000000';
  transaction = true;

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "copilot_memories" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" character varying NOT NULL,
        "userId" character varying NOT NULL,
        "customerId" uuid,
        "content" character varying(200) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "replacedById" uuid,
        CONSTRAINT "PK_copilot_memories" PRIMARY KEY ("id"),
        CONSTRAINT "FK_copilot_memories_replaced_by" FOREIGN KEY ("replacedById")
          REFERENCES "copilot_memories" ("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_memories_organization_user" ON "copilot_memories" ("organizationId", "userId")',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_memories_expires_at" ON "copilot_memories" ("expiresAt")',
    );
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_memories_replaced_by" ON "copilot_memories" ("replacedById")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "copilot_memories"');
  }
}
