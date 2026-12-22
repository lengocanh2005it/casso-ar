import type { QueryRunner } from 'typeorm';
import { AddCopilotTurns20261222000001 } from './20261222000001-add-copilot-turns';

function normalize(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

async function run(direction: 'up' | 'down'): Promise<string[]> {
  const query = jest.fn().mockResolvedValue([]);
  await new AddCopilotTurns20261222000001()[direction]({
    query,
  } as unknown as QueryRunner);
  return query.mock.calls.map(([sql]: [string]) => normalize(sql));
}

describe('AddCopilotTurns20261222000001', () => {
  it('creates the table with all columns, FK, and unique constraint', async () => {
    const [table] = await run('up');

    expect(table).toContain('CREATE TABLE IF NOT EXISTS "copilot_turns"');
    expect(table).toContain('"id" uuid NOT NULL DEFAULT gen_random_uuid()');
    expect(table).toContain('"organizationId" character varying NOT NULL');
    expect(table).toContain('"userId" character varying NOT NULL');
    expect(table).toContain('"conversationId" uuid NOT NULL');
    expect(table).toContain('"turnKey" character varying NOT NULL');
    expect(table).toContain('"userMessageId" uuid NOT NULL');
    expect(table).toContain('"role" character varying NOT NULL');
    expect(table).toContain('"draftChoice" jsonb');
    expect(table).toContain('"status" character varying NOT NULL');
    expect(table).toContain('"attempt" integer NOT NULL DEFAULT 1');
    expect(table).toContain('"autoResumeCount" integer NOT NULL DEFAULT 0');
    expect(table).toContain('"leaseExpiresAt" TIMESTAMP WITH TIME ZONE');
    expect(table).toContain('"stopRequested" boolean NOT NULL DEFAULT false');
    expect(table).toContain('"checkpoint" jsonb');
    expect(table).toContain('"checkpointExpiresAt" TIMESTAMP WITH TIME ZONE');
    expect(table).toContain('"errorCode" character varying');
    expect(table).toContain('"assistantMessageId" uuid');
    expect(table).toContain(
      '"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()',
    );
    expect(table).toContain(
      '"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()',
    );
    expect(table).toContain(
      'FOREIGN KEY ("conversationId") REFERENCES "copilot_conversations" ("id") ON DELETE CASCADE',
    );
    expect(table).toContain(
      'UNIQUE ("organizationId", "conversationId", "turnKey")',
    );
  });

  it('creates the partial unique index for one unfinished turn per conversation', async () => {
    const [, ...indexes] = await run('up');
    const partialIndex = indexes.find((sql) =>
      sql.includes('IDX_copilot_turns_one_unfinished'),
    );
    expect(partialIndex).toBeDefined();
    expect(partialIndex).toContain('CREATE UNIQUE INDEX');
    expect(partialIndex).toContain('ON "copilot_turns" ("conversationId")');
    expect(partialIndex).toContain(
      "WHERE status IN ('RUNNING', 'INTERRUPTED')",
    );
  });

  it('creates the retention index', async () => {
    const [, ...indexes] = await run('up');
    const retentionIndex = indexes.find((sql) =>
      sql.includes('IDX_copilot_turns_retention'),
    );
    expect(retentionIndex).toBeDefined();
    expect(retentionIndex).toContain(
      'ON "copilot_turns" ("status", "checkpointExpiresAt", "leaseExpiresAt")',
    );
  });

  it('creates the org/user index', async () => {
    const [, ...indexes] = await run('up');
    const orgUserIndex = indexes.find((sql) =>
      sql.includes('IDX_copilot_turns_org_user'),
    );
    expect(orgUserIndex).toBeDefined();
    expect(orgUserIndex).toContain(
      'ON "copilot_turns" ("organizationId", "userId")',
    );
  });

  it('drops the table and its indexes', async () => {
    await expect(run('down')).resolves.toEqual([
      'DROP TABLE IF EXISTS "copilot_turns"',
    ]);
  });
});
