import type { EntityManager } from 'typeorm';
import type { RunWrite } from '../run-write';
import type { DraftReminderEmailResult } from './draft-reminder-email.tool';
import { PrepareBatchReminderDraftsTool } from './prepare-batch-reminder-drafts.tool';

const IDS = Array.from({ length: 10 }, (_, index) => `r${index}`);

function setup(livePending: number) {
  const draft = {
    execute: jest.fn(
      async (
        _input: unknown,
        _organizationId: string,
        _userId: string,
        runWrite?: RunWrite,
        afterWrite?: (
          result: DraftReminderEmailResult,
          manager: EntityManager,
        ) => Promise<void>,
      ) => {
        const result: DraftReminderEmailResult = {
          draftId: 'd',
          receivableId: 'r4',
          recipientEmail: 'a@example.com',
          subject: 'subject',
          bodyHtml: '<p>body</p>',
          tone: null,
          language: null,
        };
        if (!runWrite) return result;
        return runWrite(async (manager) => {
          await afterWrite?.(result, manager);
          return result;
        });
      },
    ),
  };
  const tool = new PrepareBatchReminderDraftsTool(
    {
      findById: async (id: string) =>
        id === 'r9'
          ? null
          : {
              id,
              organizationId: 'org-1',
              customerId: 'c1',
              invoiceId: null,
              remainingAmount: 1000,
              dueDate: new Date('2026-08-01T00:00:00.000Z'),
              status: 'OPEN',
            },
    } as never,
    {
      findById: async () => ({
        id: 'c1',
        organizationId: 'org-1',
        name: 'Công ty A',
        email: 'a@example.com',
      }),
    } as never,
    {
      findCurrentPendings: async () =>
        Array.from({ length: livePending }, () => ({ createdAt: new Date() })),
      create: async () => ({ id: 'action' }),
    } as never,
    draft as never,
    { transaction: (work: (m: object) => unknown) => work({ tx: 1 }) } as never,
  );
  return { tool, draft };
}

describe('PrepareBatchReminderDraftsTool with progress (#582)', () => {
  const done = Object.fromEntries(
    IDS.slice(0, 4).map((id) => [
      id,
      { status: 'created', receivableId: id, pendingActionId: `old-${id}` },
    ]),
  );

  it('keeps finished items in place and only counts the others against the limit', async () => {
    const { tool, draft } = setup(4);
    const save = jest.fn();

    const result = await tool.execute(
      { receivableIds: IDS },
      'org-1',
      'user-1',
      'conversation-1',
      undefined,
      { done, save },
    );

    expect(result.items.map((item) => item.receivableId)).toEqual(IDS);
    expect(result.items[0]).toEqual(done.r0);
    expect(draft.execute).toHaveBeenCalledTimes(5);
    expect(result).toMatchObject({ created: 9, failed: 1 });
    // A created item is saved in its transaction, a failed one without it.
    expect(save).toHaveBeenCalledTimes(6);
    expect(save).toHaveBeenCalledWith(
      'r4',
      expect.objectContaining({ status: 'created' }),
      { tx: 1 },
    );
    expect(save.mock.calls.at(-1)).toEqual([
      'r9',
      expect.objectContaining({ status: 'failed' }),
    ]);
  });

  it('still refuses a batch that does not fit', async () => {
    const { tool } = setup(5);

    await expect(
      tool.execute(
        { receivableIds: IDS },
        'org-1',
        'user-1',
        'conversation-1',
        undefined,
        { done, save: jest.fn() },
      ),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  });
});
