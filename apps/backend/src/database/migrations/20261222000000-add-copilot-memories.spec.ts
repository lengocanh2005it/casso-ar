import type { QueryRunner } from 'typeorm';
import { AddCopilotMemories20261222000000 } from './20261222000000-add-copilot-memories';

function normalize(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

async function run(direction: 'up' | 'down'): Promise<string[]> {
  const query = jest.fn().mockResolvedValue([]);
  await new AddCopilotMemories20261222000000()[direction]({
    query,
  } as unknown as QueryRunner);
  return query.mock.calls.map(([sql]: [string]) => normalize(sql));
}

describe('AddCopilotMemories20261222000000', () => {
  it('creates the table with the length limit and cascading self reference', async () => {
    const [table, ...indexes] = await run('up');

    expect(table).toContain('CREATE TABLE IF NOT EXISTS "copilot_memories"');
    expect(table).toContain('"content" character varying(200) NOT NULL');
    expect(table).toContain(
      'FOREIGN KEY ("replacedById") REFERENCES "copilot_memories" ("id") ON DELETE CASCADE',
    );
    expect(indexes).toEqual([
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_memories_organization_user" ON "copilot_memories" ("organizationId", "userId")',
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_memories_expires_at" ON "copilot_memories" ("expiresAt")',
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_memories_replaced_by" ON "copilot_memories" ("replacedById")',
    ]);
  });

  it('drops the table and its indexes', async () => {
    await expect(run('down')).resolves.toEqual([
      'DROP TABLE IF EXISTS "copilot_memories"',
    ]);
  });
});
