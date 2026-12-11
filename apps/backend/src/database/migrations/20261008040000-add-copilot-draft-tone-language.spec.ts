import type { QueryRunner } from 'typeorm';
import { AddCopilotDraftToneLanguage20261008040000 } from './20261008040000-add-copilot-draft-tone-language';

describe('AddCopilotDraftToneLanguage20261008040000', () => {
  function makeRunner() {
    const query = jest.fn().mockResolvedValue([]);
    return { query, runner: { query } as unknown as QueryRunner };
  }

  it('adds nullable tone and language columns to copilot_drafts', async () => {
    const { query, runner } = makeRunner();
    const migration = new AddCopilotDraftToneLanguage20261008040000();

    await migration.up(runner);

    expect(migration.transaction).toBe(true);
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_drafts" ADD COLUMN IF NOT EXISTS "tone" varchar',
    );
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_drafts" ADD COLUMN IF NOT EXISTS "language" varchar',
    );
  });

  it('drops the tone and language columns on rollback', async () => {
    const { query, runner } = makeRunner();

    await new AddCopilotDraftToneLanguage20261008040000().down(runner);

    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_drafts" DROP COLUMN IF EXISTS "language"',
    );
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_drafts" DROP COLUMN IF EXISTS "tone"',
    );
  });
});
