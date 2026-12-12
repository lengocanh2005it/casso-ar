import { AddCopilotGuidedEvents20261212000000 } from './20261212000000-add-copilot-guided-events';

describe('AddCopilotGuidedEvents20261212000000', () => {
  it('adds and removes the nullable guided event payload', async () => {
    const queryRunner = { query: jest.fn().mockResolvedValue(undefined) };
    const migration = new AddCopilotGuidedEvents20261212000000();

    await migration.up(queryRunner as never);
    await migration.down(queryRunner as never);

    expect(queryRunner.query).toHaveBeenNthCalledWith(
      1,
      'ALTER TABLE "copilot_messages" ADD COLUMN IF NOT EXISTS "guidedEvent" jsonb',
    );
    expect(queryRunner.query).toHaveBeenNthCalledWith(
      2,
      'ALTER TABLE "copilot_messages" DROP COLUMN IF EXISTS "guidedEvent"',
    );
  });
});
