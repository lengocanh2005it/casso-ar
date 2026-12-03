import { ErrorCode } from '../../../../common/errors/error-code';
import { TenantContextService } from '../../../../common/tenancy/tenant-context';
import { Role } from '../../../organizations/domain/membership';
import { Payment } from '../../../payments/domain/payment';
import { PaymentAllocation } from '../../../payments/domain/payment-allocation';
import { Receivable } from '../../../receivables/domain/receivable';
import { BankTransaction } from '../../../webhooks/domain/bank-transaction';
import { FlagUnusualPaymentPatternsTool } from './flag-unusual-payment-patterns.tool';

function buildTool(overrides: Record<string, unknown> = {}) {
  const paymentRepository = {
    findReceivedBetween: jest.fn().mockResolvedValue([]),
    findByIds: jest.fn().mockResolvedValue(new Map()),
  };
  const allocationRepository = {
    findActiveByPaymentIds: jest.fn().mockResolvedValue([]),
    findActiveByReceivableIds: jest.fn().mockResolvedValue(new Map()),
    findByCustomerIds: jest.fn().mockResolvedValue(new Map()),
  };
  const bankTransactionRepository = {
    findManyForPatternDetection: jest.fn().mockResolvedValue([]),
  };
  const receivableRepository = {
    findByIds: jest.fn().mockResolvedValue(new Map()),
  };
  const customerRepository = {
    findByIds: jest.fn().mockResolvedValue(new Map()),
  };
  const invoiceRepository = {
    findByIds: jest.fn().mockResolvedValue(new Map()),
  };
  const tenantContext = new TenantContextService();
  const tool = new FlagUnusualPaymentPatternsTool(
    paymentRepository as any,
    allocationRepository as any,
    bankTransactionRepository as any,
    receivableRepository as any,
    customerRepository as any,
    invoiceRepository as any,
    tenantContext,
  );
  return {
    tool,
    paymentRepository,
    allocationRepository,
    bankTransactionRepository,
    receivableRepository,
    customerRepository,
    invoiceRepository,
    tenantContext,
    ...overrides,
  };
}

function payment(overrides: Record<string, unknown> = {}) {
  return new Payment({
    id: 'payment-1',
    organizationId: 'org-1',
    customerId: 'customer-1',
    bankTransactionId: 'transaction-1',
    totalAmount: 8_000_000,
    allocatedAmount: 8_000_000,
    payerName: 'Công ty Alpha',
    receivedAt: new Date('2026-11-20T02:00:00.000Z'),
    createdAt: new Date('2026-11-20T02:00:00.000Z'),
    ...overrides,
  });
}

function allocation(overrides: Record<string, unknown> = {}) {
  return new PaymentAllocation({
    id: 'allocation-1',
    organizationId: 'org-1',
    paymentId: 'payment-1',
    receivableId: 'receivable-1',
    allocatedAmount: 8_000_000,
    allocatedAt: new Date('2026-11-20T02:01:00.000Z'),
    allocatedByUserId: null,
    deletedAt: null,
    deletedByUserId: null,
    undoReason: null,
    createdAt: new Date('2026-11-20T02:01:00.000Z'),
    ...overrides,
  });
}

function receivable(overrides: Record<string, unknown> = {}) {
  return new Receivable({
    id: 'receivable-1',
    organizationId: 'org-1',
    customerId: 'customer-1',
    invoiceId: 'invoice-1',
    originalAmount: 10_000_000,
    paidAmount: 8_000_000,
    dueDate: new Date('2026-11-15T00:00:00.000Z'),
    status: 'PARTIALLY_PAID' as any,
    salesRepresentativeId: null,
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
    closedAt: null,
    version: 1,
    ...overrides,
  });
}

function bankTransaction(overrides: Record<string, unknown> = {}) {
  return new BankTransaction({
    id: 'transaction-1',
    organizationId: 'org-1',
    bankConnectionId: 'connection-1',
    webhookInboxId: 'inbox-1',
    providerTransactionId: 'provider-1',
    amount: 4_000_000,
    transactionDateTime: new Date('2026-11-24T02:00:00.000Z'),
    counterpartyAccountNumber: '0123456789',
    counterpartyName: 'NGUYEN VAN A',
    transferContent: 'HD-001 thanh toan',
    status: 'MATCHED',
    version: 1,
    createdAt: new Date('2026-11-24T02:00:00.000Z'),
    ...overrides,
  });
}

describe('FlagUnusualPaymentPatternsTool', () => {
  it('reports a material shortfall with concrete customer and receivable figures', async () => {
    const deps = buildTool();
    deps.paymentRepository.findReceivedBetween.mockResolvedValue([payment()]);
    deps.allocationRepository.findActiveByPaymentIds.mockResolvedValue([
      allocation(),
    ]);
    deps.allocationRepository.findActiveByReceivableIds.mockResolvedValue(
      new Map([['receivable-1', [allocation()]]]),
    );
    deps.receivableRepository.findByIds.mockResolvedValue(
      new Map([['receivable-1', receivable()]]),
    );
    deps.customerRepository.findByIds.mockResolvedValue(
      new Map([['customer-1', { name: 'Công ty Alpha' }]]),
    );
    deps.invoiceRepository.findByIds.mockResolvedValue(
      new Map([['invoice-1', { invoiceNumber: 'HD-001' }]]),
    );

    const result = await deps.tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result.items).toContainEqual(
      expect.objectContaining({
        kind: 'SHORTFALL',
        customerName: 'Công ty Alpha',
        invoiceNumber: 'HD-001',
        paymentAmount: 8_000_000,
        expectedAmount: 10_000_000,
        shortfallAmount: 2_000_000,
        shortfallRatio: 0.2,
      }),
    );
    expect(result.dataWarnings).toEqual([]);
  });

  it('reports a near-duplicate pair from positive bank transactions', async () => {
    const deps = buildTool();
    deps.bankTransactionRepository.findManyForPatternDetection.mockResolvedValue(
      [
        bankTransaction(),
        bankTransaction({
          id: 'transaction-2',
          providerTransactionId: 'provider-2',
          transactionDateTime: new Date('2026-11-24T10:00:00.000Z'),
        }),
      ],
    );
    const firstAllocation = allocation({
      allocatedAmount: 4_000_000,
      receivableId: 'receivable-1',
    });
    const secondAllocation = allocation({
      id: 'allocation-2',
      paymentId: 'payment-2',
      allocatedAmount: 4_000_000,
      receivableId: 'receivable-2',
    });
    deps.paymentRepository.findReceivedBetween.mockResolvedValue([
      payment({ totalAmount: 4_000_000, allocatedAmount: 4_000_000 }),
      payment({
        id: 'payment-2',
        bankTransactionId: 'transaction-2',
        totalAmount: 4_000_000,
        allocatedAmount: 4_000_000,
      }),
    ]);
    deps.allocationRepository.findActiveByPaymentIds.mockResolvedValue([
      firstAllocation,
      secondAllocation,
    ]);
    deps.allocationRepository.findActiveByReceivableIds.mockResolvedValue(
      new Map([
        ['receivable-1', [firstAllocation]],
        ['receivable-2', [secondAllocation]],
      ]),
    );
    deps.receivableRepository.findByIds.mockResolvedValue(
      new Map([
        [
          'receivable-1',
          receivable({ originalAmount: 4_000_000, paidAmount: 4_000_000 }),
        ],
        [
          'receivable-2',
          receivable({
            id: 'receivable-2',
            originalAmount: 4_000_000,
            paidAmount: 4_000_000,
          }),
        ],
      ]),
    );
    deps.customerRepository.findByIds.mockResolvedValue(
      new Map([['customer-1', { name: 'Công ty Alpha' }]]),
    );

    const result = await deps.tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result.items).toContainEqual(
      expect.objectContaining({
        kind: 'NEAR_DUPLICATE',
        customerName: 'Công ty Alpha',
        first: expect.objectContaining({ amount: 4_000_000 }),
        second: expect.objectContaining({ amount: 4_000_000 }),
      }),
    );
  });

  it('warns and drops a near-duplicate pair without customer or receivable identity', async () => {
    const deps = buildTool();
    deps.bankTransactionRepository.findManyForPatternDetection.mockResolvedValue(
      [
        bankTransaction(),
        bankTransaction({
          id: 'transaction-2',
          providerTransactionId: 'provider-2',
          transactionDateTime: new Date('2026-11-24T10:00:00.000Z'),
        }),
      ],
    );

    const result = await deps.tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result.items).toEqual([]);
    expect(result.dataWarnings).toContain('CUSTOMER_DATA_UNAVAILABLE');
  });

  it('reports a latest payment that is materially later than the customer history', async () => {
    const deps = buildTool();
    const payments = [
      payment({
        id: 'payment-1',
        bankTransactionId: 'transaction-1',
        totalAmount: 10_000_000,
        allocatedAmount: 10_000_000,
        receivedAt: new Date('2026-11-24T02:00:00.000Z'),
      }),
      payment({
        id: 'payment-2',
        bankTransactionId: 'transaction-2',
        totalAmount: 10_000_000,
        allocatedAmount: 10_000_000,
        receivedAt: new Date('2026-11-10T02:00:00.000Z'),
      }),
      payment({
        id: 'payment-3',
        bankTransactionId: 'transaction-3',
        totalAmount: 10_000_000,
        allocatedAmount: 10_000_000,
        receivedAt: new Date('2026-10-20T02:00:00.000Z'),
      }),
      payment({
        id: 'payment-4',
        bankTransactionId: 'transaction-4',
        totalAmount: 10_000_000,
        allocatedAmount: 10_000_000,
        receivedAt: new Date('2026-09-20T02:00:00.000Z'),
      }),
    ];
    const allocations = payments.map((item, index) =>
      allocation({
        id: `allocation-${index + 1}`,
        paymentId: item.id,
        receivableId: `receivable-${index + 1}`,
      }),
    );
    const receivables = allocations.map((item, index) =>
      receivable({
        id: item.receivableId,
        originalAmount: 10_000_000,
        paidAmount: 10_000_000,
        status: 'PAID' as any,
        dueDate: new Date(
          ['2026-11-09', '2026-11-08', '2026-10-16', '2026-09-16'][index] +
            'T00:00:00.000Z',
        ),
      }),
    );
    deps.paymentRepository.findReceivedBetween.mockResolvedValue(payments);
    deps.allocationRepository.findActiveByPaymentIds.mockResolvedValue(
      allocations,
    );
    deps.allocationRepository.findByCustomerIds.mockResolvedValue(
      new Map([['customer-1', allocations]]),
    );
    deps.allocationRepository.findActiveByReceivableIds.mockResolvedValue(
      new Map(
        receivables.map((item, index) => [item.id, [allocations[index]]]),
      ),
    );
    deps.receivableRepository.findByIds.mockResolvedValue(
      new Map(receivables.map((item) => [item.id, item])),
    );
    deps.paymentRepository.findByIds.mockResolvedValue(
      new Map(payments.map((item) => [item.id, item])),
    );
    deps.customerRepository.findByIds.mockResolvedValue(
      new Map([['customer-1', { name: 'Công ty Alpha' }]]),
    );

    const result = await deps.tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result.items).toContainEqual(
      expect.objectContaining({
        kind: 'HISTORICAL_LATE',
        customerName: 'Công ty Alpha',
        latestDelayDays: 15,
        historicalMedianDelayDays: 4,
        excessDelayDays: 11,
      }),
    );
  });

  it('returns no findings when all pattern sources are empty', async () => {
    const deps = buildTool();

    const result = await deps.tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result).toEqual({ items: [], dataWarnings: [] });
  });

  it('reports unavailable payment data without inventing findings', async () => {
    const deps = buildTool();
    deps.paymentRepository.findReceivedBetween.mockRejectedValue(
      new Error('database unavailable'),
    );

    const result = await deps.tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result.items).toEqual([]);
    expect(result.dataWarnings).toContain('PAYMENT_DATA_UNAVAILABLE');
  });

  it('turns a later tenant read failure into a data warning', async () => {
    const deps = buildTool();
    deps.paymentRepository.findReceivedBetween.mockResolvedValue([payment()]);
    deps.receivableRepository.findByIds.mockRejectedValue(
      new Error('receivable read unavailable'),
    );

    const result = await deps.tenantContext.run(
      { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result.items).toEqual([]);
    expect(result.dataWarnings).toContain('RECEIVABLE_DATA_UNAVAILABLE');
  });

  it('fails before reading when no tenant context exists', async () => {
    const deps = buildTool();

    await expect(deps.tool.execute({})).rejects.toThrow(
      'TenantContextService accessed outside of an authenticated request',
    );
    expect(deps.paymentRepository.findReceivedBetween).not.toHaveBeenCalled();
  });

  it('rejects a limit outside the bounded tool contract', async () => {
    const deps = buildTool();

    await expect(
      deps.tenantContext.run(
        { userId: 'user-1', organizationId: 'org-1', role: Role.ACCOUNTANT },
        () => deps.tool.execute({ limit: 11 }),
      ),
    ).rejects.toMatchObject({ errorCode: ErrorCode.VALIDATION_ERROR });
  });

  it('keeps receivable findings inside a SALES_REP assignment scope', async () => {
    const deps = buildTool();
    deps.paymentRepository.findReceivedBetween.mockResolvedValue([payment()]);
    deps.allocationRepository.findActiveByPaymentIds.mockResolvedValue([
      allocation(),
    ]);
    deps.allocationRepository.findActiveByReceivableIds.mockResolvedValue(
      new Map([['receivable-1', [allocation()]]]),
    );
    deps.receivableRepository.findByIds.mockResolvedValue(
      new Map([
        ['receivable-1', receivable({ salesRepresentativeId: 'rep-other' })],
      ]),
    );

    const result = await deps.tenantContext.run(
      { userId: 'rep-one', organizationId: 'org-1', role: Role.SALES_REP },
      () => deps.tool.execute({}, new Date('2026-11-25T00:00:00.000Z')),
    );

    expect(result.items).toEqual([]);
  });
});
