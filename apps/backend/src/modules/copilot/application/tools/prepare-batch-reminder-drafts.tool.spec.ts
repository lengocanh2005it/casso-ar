import { ReceivableStatus } from '@casso-ar/shared-types';
import { ErrorCode } from '../../../../common/errors/error-code';
import { CustomerGroup } from '../../../customers/domain/customer-group';
import { Receivable } from '../../../receivables/domain/receivable';
import { DraftReminderEmailTool } from './draft-reminder-email.tool';
import { PrepareBatchReminderDraftsTool } from './prepare-batch-reminder-drafts.tool';

function buildReceivable(
  overrides: Partial<ConstructorParameters<typeof Receivable>[0]> = {},
): Receivable {
  return new Receivable({
    id: 'rec-1',
    organizationId: 'org-1',
    customerId: 'cust-1',
    invoiceId: 'inv-1',
    originalAmount: 50_000_000,
    paidAmount: 20_000_000,
    dueDate: new Date('2026-07-20T00:00:00Z'),
    status: ReceivableStatus.PARTIALLY_PAID,
    salesRepresentativeId: null,
    createdAt: new Date('2026-06-20T00:00:00Z'),
    closedAt: null,
    version: 1,
    ...overrides,
  });
}

function buildCustomer(
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id: 'cust-1',
    organizationId: 'org-1',
    name: 'ABC Company',
    taxCode: '0101234567',
    email: 'ap@abc.vn',
    phone: '0900000000',
    defaultPaymentTermDays: 30,
    creditLimit: 100_000_000,
    priority: 1,
    customerGroup: CustomerGroup.REGULAR,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function buildTool(
  options: {
    receivables?: Map<string, Receivable | null>;
    customers?: Map<string, Record<string, unknown> | null>;
    disputedIds?: Set<string>;
    events?: string[];
  } = {},
) {
  const events = options.events;
  const receivables =
    options.receivables ??
    new Map([
      ['rec-1', buildReceivable()],
      [
        'rec-2',
        buildReceivable({
          id: 'rec-2',
          customerId: 'cust-2',
          invoiceId: 'inv-2',
        }),
      ],
    ]);
  const customers =
    options.customers ??
    new Map([
      ['cust-1', buildCustomer()],
      [
        'cust-2',
        buildCustomer({ id: 'cust-2', name: 'Beta Ltd', email: 'ap@beta.vn' }),
      ],
    ]);
  const disputedIds = options.disputedIds ?? new Set<string>();

  const receivableRepo = {
    findById: jest.fn(async (id: string) => {
      events?.push('read:receivable');
      return receivables.get(id) ?? null;
    }),
  };
  const customerRepo = {
    findById: jest.fn(async (id: string) => {
      events?.push('read:customer');
      return customers.get(id) ?? null;
    }),
  };
  const invoiceRepo = {
    findById: jest.fn(async (id: string) => {
      events?.push('read:invoice');
      return id === 'inv-2'
        ? { id: 'inv-2', organizationId: 'org-1', invoiceNumber: 'HD-002' }
        : { id: 'inv-1', organizationId: 'org-1', invoiceNumber: 'HD-001' };
    }),
  };
  const disputeRepo = {
    findOpenDispute: jest.fn(async (id: string) => {
      events?.push('read:dispute');
      return disputedIds.has(id) ? { id: 'dispute-1' } : null;
    }),
  };
  const savedDrafts: Record<string, unknown>[] = [];
  const draftRepo = {
    save: jest.fn(async (record: Record<string, unknown>) => {
      events?.push('write:draft');
      savedDrafts.push(record);
      return record;
    }),
  };
  const pendingActionRepo = {
    create: jest.fn(
      async (conversationId: string, payload: Record<string, unknown>) => {
        events?.push('write:pending-action');
        return {
          id: `action-${String(payload.draftId)}`,
          conversationId,
          payload,
          status: 'PENDING',
        };
      },
    ),
    findCurrentPendings: jest.fn(async () => {
      events?.push('read:current-pendings');
      return [];
    }),
  };
  const dataSource = {
    transaction: jest.fn(
      async (callback: (manager: object) => Promise<unknown>) => callback({}),
    ),
  };
  dataSource.transaction.mockImplementation(
    async (callback: (manager: object) => Promise<unknown>) => {
      events?.push('transaction-open');
      return callback({});
    },
  );
  const draftTool = new DraftReminderEmailTool(
    receivableRepo as never,
    customerRepo as never,
    draftRepo as never,
    invoiceRepo as never,
    disputeRepo as never,
  );
  const tool = new PrepareBatchReminderDraftsTool(
    receivableRepo as never,
    customerRepo as never,
    pendingActionRepo as never,
    draftTool,
    dataSource as never,
    invoiceRepo as never,
    disputeRepo as never,
  );
  return {
    tool,
    draftRepo,
    pendingActionRepo,
    savedDrafts,
    receivableRepo,
  };
}

describe('PrepareBatchReminderDraftsTool', () => {
  it('opens the item transaction only after every external read has finished', async () => {
    const events: string[] = [];
    const { tool } = buildTool({ events });

    const result = await tool.execute(
      { receivableIds: ['rec-1'] },
      'org-1',
      'user-1',
      'conversation-1',
      undefined,
      {
        done: {},
        save: async () => {
          events.push('write:checkpoint');
        },
      },
    );

    const transactionIndex = events.indexOf('transaction-open');
    expect(transactionIndex).toBeGreaterThan(0);
    expect(
      events
        .slice(0, transactionIndex)
        .every((event) => event.startsWith('read:')),
    ).toBe(true);
    expect(events.slice(transactionIndex + 1)).toEqual([
      'write:draft',
      'write:pending-action',
      'write:checkpoint',
    ]);
    expect(result.items).toHaveLength(1);
  });

  it('creates a draft and an independent pending action per eligible receivable', async () => {
    const { tool, pendingActionRepo, savedDrafts } = buildTool();

    const result = await tool.execute(
      { receivableIds: ['rec-1', 'rec-2'] },
      'org-1',
      'user-1',
      'conversation-1',
    );

    expect(result.created).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.items[0]).toMatchObject({
      status: 'created',
      receivableId: 'rec-1',
      recipientEmail: 'ap@abc.vn',
      subject: 'Nhắc thanh toán hóa đơn HD-001',
    });
    const first = result.items[0];
    if (first.status !== 'created') throw new Error('expected created item');
    expect(first.bodyHtml).toContain('ABC Company');
    expect(first.bodyHtml).toContain('HD-001');
    expect(first.bodyHtml).toContain('30.000.000');
    expect(savedDrafts).toHaveLength(2);
    expect(pendingActionRepo.create).toHaveBeenCalledTimes(2);
    expect(pendingActionRepo.create).toHaveBeenCalledWith(
      'conversation-1',
      expect.objectContaining({
        receivableId: 'rec-1',
        customerName: 'ABC Company',
        invoiceNumber: 'HD-001',
        remainingAmount: 30_000_000,
        dueDate: '2026-07-20T00:00:00.000Z',
        snapshot: expect.objectContaining({
          organizationId: 'org-1',
          receivableId: 'rec-1',
          customerEmail: 'ap@abc.vn',
          invoiceNumber: 'HD-001',
          remainingAmount: 30_000_000,
          hasOpenDispute: false,
        }),
      }),
      {},
    );
    const pendingIds = result.items.map(
      (item) => (item as { pendingActionId?: string }).pendingActionId,
    );
    expect(new Set(pendingIds).size).toBe(2);
  });

  it('rejects more than 10 receivable ids instead of silently truncating', async () => {
    const { tool, draftRepo } = buildTool();
    const ids = Array.from({ length: 11 }, (_, index) => `rec-${index + 1}`);

    await expect(
      tool.execute({ receivableIds: ids }, 'org-1', 'user-1', 'conversation-1'),
    ).rejects.toMatchObject({ errorCode: ErrorCode.VALIDATION_ERROR });
    expect(draftRepo.save).not.toHaveBeenCalled();
  });

  it('reports ineligible items as failed and still prepares the eligible ones', async () => {
    const receivables = new Map<string, Receivable | null>([
      ['rec-ok', buildReceivable({ id: 'rec-ok' })],
      ['rec-disputed', buildReceivable({ id: 'rec-disputed' })],
      [
        'rec-no-email',
        buildReceivable({ id: 'rec-no-email', customerId: 'cust-2' }),
      ],
      [
        'rec-other-org',
        buildReceivable({ id: 'rec-other-org', organizationId: 'org-2' }),
      ],
      [
        'rec-closed',
        buildReceivable({
          id: 'rec-closed',
          status: ReceivableStatus.PAID,
          paidAmount: 50_000_000,
        }),
      ],
    ]);
    const customers = new Map([
      ['cust-1', buildCustomer()],
      ['cust-2', buildCustomer({ id: 'cust-2', email: '  ' })],
    ]);
    const { tool } = buildTool({
      receivables,
      customers: customers as never,
      disputedIds: new Set(['rec-disputed']),
    });

    const result = await tool.execute(
      {
        receivableIds: [
          'rec-ok',
          'rec-disputed',
          'rec-no-email',
          'rec-other-org',
          'rec-closed',
          'rec-missing',
        ],
      },
      'org-1',
      'user-1',
      'conversation-1',
    );

    expect(result.created).toBe(1);
    expect(result.failed).toBe(5);
    const byId = new Map(result.items.map((item) => [item.receivableId, item]));
    expect(byId.get('rec-ok')?.status).toBe('created');
    expect(byId.get('rec-disputed')).toMatchObject({
      status: 'failed',
      errorCode: ErrorCode.CONFLICT,
    });
    expect(byId.get('rec-no-email')).toMatchObject({
      status: 'failed',
      errorCode: ErrorCode.CONFLICT,
    });
    expect(byId.get('rec-other-org')).toMatchObject({
      status: 'failed',
      errorCode: ErrorCode.TENANT_MISMATCH,
    });
    expect(byId.get('rec-closed')).toMatchObject({
      status: 'failed',
      errorCode: ErrorCode.CONFLICT,
    });
    expect(byId.get('rec-missing')).toMatchObject({
      status: 'failed',
      errorCode: ErrorCode.RECEIVABLE_NOT_FOUND,
    });
  });

  it('counts live pendings already waiting in the conversation against the per-turn cap', async () => {
    const { tool, draftRepo, pendingActionRepo } = buildTool();
    pendingActionRepo.findCurrentPendings.mockResolvedValue(
      Array.from({ length: 9 }, (_, index) => ({
        id: `existing-${index + 1}`,
        createdAt: new Date(),
      })) as never,
    );

    await expect(
      tool.execute(
        { receivableIds: ['rec-1', 'rec-2', 'rec-1'] },
        'org-1',
        'user-1',
        'conversation-1',
      ),
    ).rejects.toMatchObject({ errorCode: ErrorCode.VALIDATION_ERROR });
    expect(draftRepo.save).not.toHaveBeenCalled();
  });

  it('dedupes repeated receivable ids', async () => {
    const { tool, pendingActionRepo } = buildTool();

    const result = await tool.execute(
      { receivableIds: ['rec-1', 'rec-1'] },
      'org-1',
      'user-1',
      'conversation-1',
    );

    expect(result.created).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(pendingActionRepo.create).toHaveBeenCalledTimes(1);
  });
});
