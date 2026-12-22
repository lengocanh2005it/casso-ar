import { Permission } from '@casso-ar/shared-types';
import { CopilotMemoryController } from './copilot-memory.controller';

function setup() {
  const list = { execute: jest.fn().mockResolvedValue([]) };
  const remove = { execute: jest.fn() };
  const removeAll = { execute: jest.fn() };
  const undo = { execute: jest.fn() };
  const idempotency = {
    execute: jest.fn((_endpoint, _key, _input, run: () => unknown) => run()),
  };
  const controller = new CopilotMemoryController(
    list as never,
    remove as never,
    removeAll as never,
    undo as never,
    idempotency as never,
  );
  return { controller, list, remove, removeAll, undo, idempotency };
}

describe('CopilotMemoryController', () => {
  it('lists the caller memories without internal fields or hidden customers', async () => {
    const t = setup();
    const row = {
      id: 'm-1',
      organizationId: 'org-1',
      userId: 'user-1',
      customerId: 'c-1',
      content: 'Gọi là Tâm An',
      createdAt: new Date('2026-12-22T00:00:00Z'),
      expiresAt: new Date('2027-06-20T00:00:00Z'),
      customerName: null,
      customerAccessible: false,
    };
    t.list.execute.mockResolvedValue([row]);

    await expect(t.controller.list()).resolves.toEqual({
      items: [
        {
          id: 'm-1',
          content: 'Gọi là Tâm An',
          appliesToCustomer: true,
          customerName: null,
          createdAt: '2026-12-22T00:00:00.000Z',
          expiresAt: '2027-06-20T00:00:00.000Z',
        },
      ],
      limit: 30,
    });
  });

  it('runs delete, delete all and undo through idempotency', async () => {
    const t = setup();
    await t.controller.remove('m-1', 'k1');
    await t.controller.removeAll('k2');
    await t.controller.undo('m-2', 'k3');

    expect(t.remove.execute).toHaveBeenCalledWith('m-1');
    expect(t.removeAll.execute).toHaveBeenCalledWith();
    expect(t.undo.execute).toHaveBeenCalledWith('m-2');
    expect(
      t.idempotency.execute.mock.calls.map(([endpoint, key, input]) => [
        endpoint,
        key,
        input,
      ]),
    ).toEqual([
      ['DELETE /copilot/memories/:id', 'k1', { id: 'm-1' }],
      ['DELETE /copilot/memories', 'k2', {}],
      ['POST /copilot/memories/:id/undo', 'k3', { id: 'm-2' }],
    ]);
  });

  it('is open to every role that can use Copilot', () => {
    for (const method of ['list', 'remove', 'removeAll', 'undo'] as const) {
      const metadata = Reflect.getMetadataKeys(
        CopilotMemoryController.prototype[method],
      ).map((key) =>
        Reflect.getMetadata(key, CopilotMemoryController.prototype[method]),
      );
      expect(metadata.flat()).toContain(Permission.RECEIVABLE_READ);
    }
  });
});
