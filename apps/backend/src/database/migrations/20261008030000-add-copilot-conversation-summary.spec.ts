import type { QueryRunner } from 'typeorm';
import { AddCopilotConversationSummary20261008030000 } from './20261008030000-add-copilot-conversation-summary';

describe('AddCopilotConversationSummary20261008030000', () => {
  function makeRunner() {
    const query = jest.fn().mockResolvedValue([]);
    return { query, runner: { query } as unknown as QueryRunner };
  }

  it('adds the conversation summary columns with a version default of 0', async () => {
    const { query, runner } = makeRunner();
    const migration = new AddCopilotConversationSummary20261008030000();

    await migration.up(runner);

    expect(migration.transaction).toBe(true);
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "conversationSummary" jsonb',
    );
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryCoveredThroughMessageId" varchar',
    );
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryCoveredThroughCreatedAt" timestamptz',
    );
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryUpdatedAt" timestamptz',
    );
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_conversations" ADD COLUMN IF NOT EXISTS "summaryVersion" integer NOT NULL DEFAULT 0',
    );
  });

  it('drops the conversation summary columns on rollback', async () => {
    const { query, runner } = makeRunner();

    await new AddCopilotConversationSummary20261008030000().down(runner);

    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_conversations" DROP COLUMN IF EXISTS "conversationSummary"',
    );
    expect(query).toHaveBeenCalledWith(
      'ALTER TABLE "copilot_conversations" DROP COLUMN IF EXISTS "summaryVersion"',
    );
  });
});
