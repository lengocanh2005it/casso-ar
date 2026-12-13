import { AddReminderCopilotDraft20261213020000 } from './20261213020000-add-reminder-copilot-draft';

describe('AddReminderCopilotDraft20261213020000', () => {
  it('adds the draft link and its tenant-scoped partial index', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    const migration = new AddReminderCopilotDraft20261213020000();

    await migration.up({ query } as never);

    const sql = query.mock.calls
      .map(([statement]) => statement as string)
      .join('\n');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "copilotDraftId" uuid');
    expect(sql).toContain(
      '("organizationId", "copilotDraftId") WHERE "copilotDraftId" IS NOT NULL',
    );
  });
});
