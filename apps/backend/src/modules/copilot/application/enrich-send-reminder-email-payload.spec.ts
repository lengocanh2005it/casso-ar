import { enrichSendReminderEmailPayload } from './pending-action-repository.port';

function buildRepos(
  overrides: {
    receivable?: Record<string, unknown> | null;
    customer?: Record<string, unknown> | null;
    invoice?: Record<string, unknown> | null;
  } = {},
) {
  const receivable =
    overrides.receivable === undefined
      ? {
          id: 'rec-1',
          organizationId: 'org-1',
          customerId: 'cust-1',
          invoiceId: 'inv-1',
          remainingAmount: 30_000_000,
          dueDate: new Date('2026-07-20T00:00:00Z'),
        }
      : overrides.receivable;
  const customer =
    overrides.customer === undefined
      ? { id: 'cust-1', organizationId: 'org-1', name: 'ABC Company' }
      : overrides.customer;
  const invoice =
    overrides.invoice === undefined
      ? { id: 'inv-1', organizationId: 'org-1', invoiceNumber: 'HD-001' }
      : overrides.invoice;
  return {
    receivableRepo: { findById: jest.fn().mockResolvedValue(receivable) },
    customerRepo: { findById: jest.fn().mockResolvedValue(customer) },
    invoiceRepo: { findById: jest.fn().mockResolvedValue(invoice) },
  };
}

describe('enrichSendReminderEmailPayload', () => {
  it('adds customer, invoice, remaining amount and due date for the confirmation screen (#548)', async () => {
    const repos = buildRepos();

    const payload = await enrichSendReminderEmailPayload(
      { draftId: 'draft-1', receivableId: 'rec-1' },
      'org-1',
      repos.receivableRepo as never,
      repos.customerRepo as never,
      repos.invoiceRepo as never,
    );

    expect(payload).toEqual({
      draftId: 'draft-1',
      receivableId: 'rec-1',
      customerName: 'ABC Company',
      invoiceNumber: 'HD-001',
      remainingAmount: 30_000_000,
      dueDate: '2026-07-20T00:00:00.000Z',
    });
  });

  it('leaves the payload unchanged when the receivable belongs to another organization', async () => {
    const repos = buildRepos({
      receivable: {
        id: 'rec-1',
        organizationId: 'org-2',
        customerId: 'cust-1',
        invoiceId: 'inv-1',
        remainingAmount: 30_000_000,
        dueDate: new Date('2026-07-20T00:00:00Z'),
      },
    });

    const payload = await enrichSendReminderEmailPayload(
      { draftId: 'draft-1', receivableId: 'rec-1' },
      'org-1',
      repos.receivableRepo as never,
      repos.customerRepo as never,
      repos.invoiceRepo as never,
    );

    expect(payload).toEqual({ draftId: 'draft-1', receivableId: 'rec-1' });
  });
});
