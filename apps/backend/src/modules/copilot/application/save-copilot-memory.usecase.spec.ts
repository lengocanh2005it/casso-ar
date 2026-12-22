import { SaveCopilotMemoryUseCase } from './save-copilot-memory.usecase';

describe('SaveCopilotMemoryUseCase write runner', () => {
  it('loads customer details before the write transaction and returns the complete result', async () => {
    const events: string[] = [];
    const manager = { transactionMarker: true };
    const memoryRepo = {
      lockOwner: jest.fn(async (_owner: unknown, tx: unknown) => {
        expect(tx).toBe(manager);
        events.push('lock-owner');
      }),
      listActive: jest.fn(async () => {
        events.push('read-active-memory-on-transaction-manager');
        return [];
      }),
      insert: jest.fn(async () => true),
    };
    const customerRepo = {
      findById: jest.fn(async () => {
        events.push('read-customer');
        return { id: '11111111-1111-4111-8111-111111111111', name: 'Tâm An' };
      }),
    };
    const runWrite = jest.fn(
      async (write: (tx: never) => Promise<unknown>): Promise<unknown> => {
        events.push('transaction-open');
        return write(manager as never);
      },
    );
    const useCase = new SaveCopilotMemoryUseCase(
      memoryRepo as never,
      customerRepo as never,
      { transaction: jest.fn() } as never,
      {
        getCurrentUser: () => ({
          userId: 'user-1',
          organizationId: 'org-1',
          role: 'FINANCE_MANAGER',
        }),
      } as never,
    );

    const result = await useCase.execute(
      {
        content: 'Prefer concise emails',
        quote: 'remember concise',
        customerId: '11111111-1111-4111-8111-111111111111',
        userMessage: 'Please remember concise',
      },
      runWrite as never,
    );

    expect(events).toEqual([
      'read-customer',
      'transaction-open',
      'lock-owner',
      'read-active-memory-on-transaction-manager',
    ]);
    expect(runWrite).toHaveBeenCalledTimes(1);
    expect(result.customerName).toBe('Tâm An');
    expect(result.memoryId).toBeDefined();
  });
});
