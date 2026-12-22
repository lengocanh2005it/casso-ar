import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCopilotTurns20261222000001 implements MigrationInterface {
  name = 'AddCopilotTurns20261222000001';
  transaction = true;

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "copilot_turns" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" character varying NOT NULL,
        "userId" character varying NOT NULL,
        "conversationId" uuid NOT NULL,
        "turnKey" character varying NOT NULL,
        "userMessageId" uuid NOT NULL,
        "role" character varying NOT NULL,
        "draftChoice" jsonb,
        "status" character varying NOT NULL,
        "attempt" integer NOT NULL DEFAULT 1,
        "autoResumeCount" integer NOT NULL DEFAULT 0,
        "leaseExpiresAt" TIMESTAMP WITH TIME ZONE,
        "stopRequested" boolean NOT NULL DEFAULT false,
        "checkpoint" jsonb,
        "checkpointExpiresAt" TIMESTAMP WITH TIME ZONE,
        "errorCode" character varying,
        "assistantMessageId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_copilot_turns" PRIMARY KEY ("id"),
        CONSTRAINT "FK_copilot_turns_conversation" FOREIGN KEY ("conversationId")
          REFERENCES "copilot_conversations" ("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_copilot_turns_org_conversation_key" UNIQUE ("organizationId", "conversationId", "turnKey")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_copilot_turns_one_unfinished"
       ON "copilot_turns" ("conversationId")
       WHERE status IN ('RUNNING', 'INTERRUPTED')`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_copilot_turns_retention"
       ON "copilot_turns" ("status", "checkpointExpiresAt", "leaseExpiresAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_copilot_turns_org_user"
       ON "copilot_turns" ("organizationId", "userId")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "copilot_turns"');
  }
}
