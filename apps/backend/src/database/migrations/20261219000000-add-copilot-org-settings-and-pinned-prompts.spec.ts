import type { QueryRunner } from 'typeorm';
import { AddCopilotOrgSettingsAndPinnedPrompts20261219000000 } from './20261219000000-add-copilot-org-settings-and-pinned-prompts';

function normalize(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

describe('AddCopilotOrgSettingsAndPinnedPrompts20261219000000', () => {
  it('creates the organization settings table and its unique organization index', async () => {
    const migration = new AddCopilotOrgSettingsAndPinnedPrompts20261219000000();
    const query = jest.fn().mockResolvedValue([]);
    const queryRunner = { query } as unknown as QueryRunner;

    await migration.up(queryRunner);

    const statements = query.mock.calls.map(([sql]: [string]) =>
      normalize(sql),
    );
    expect(
      statements.some((sql: string) =>
        sql.startsWith(
          'CREATE TABLE IF NOT EXISTS "copilot_organization_settings"',
        ),
      ),
    ).toBe(true);
    expect(statements).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_copilot_organization_settings_organization" ON "copilot_organization_settings" ("organizationId")',
    );
    expect(
      statements.some(
        (sql: string) =>
          sql.startsWith(
            'CREATE TABLE IF NOT EXISTS "copilot_pinned_prompts"',
          ) && sql.includes('"content" character varying(500) NOT NULL'),
      ),
    ).toBe(true);
    expect(statements).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_copilot_pinned_prompts_organization_user_content" ON "copilot_pinned_prompts" ("organizationId", "userId", "content")',
    );
    expect(statements).toContain(
      'CREATE INDEX IF NOT EXISTS "IDX_copilot_pinned_prompts_organization_user_created" ON "copilot_pinned_prompts" ("organizationId", "userId", "createdAt")',
    );
  });

  it('drops both tables and their indexes', async () => {
    const migration = new AddCopilotOrgSettingsAndPinnedPrompts20261219000000();
    const query = jest.fn().mockResolvedValue([]);
    const queryRunner = { query } as unknown as QueryRunner;

    await migration.down(queryRunner);

    const statements = query.mock.calls.map(([sql]: [string]) =>
      normalize(sql),
    );
    expect(statements).toEqual([
      'DROP INDEX IF EXISTS "IDX_copilot_pinned_prompts_organization_user_created"',
      'DROP INDEX IF EXISTS "UQ_copilot_pinned_prompts_organization_user_content"',
      'DROP TABLE IF EXISTS "copilot_pinned_prompts"',
      'DROP INDEX IF EXISTS "UQ_copilot_organization_settings_organization"',
      'DROP TABLE IF EXISTS "copilot_organization_settings"',
    ]);
  });
});
