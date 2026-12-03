import { Inject, Injectable } from '@nestjs/common';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { AppError } from '../../../../common/errors/app-error';
import { ErrorCode } from '../../../../common/errors/error-code';
import { TenantContextService } from '../../../../common/tenancy/tenant-context';
import {
  maskAccountNumber,
  safeNormalizeAccountNumber,
} from '../../../bank-accounts/application/account-number-normalizer';
import {
  CUSTOMER_REPOSITORY,
  type ICustomerRepository,
} from '../../../customers/application/customer-repository.port';
import {
  type IInvoiceRepository,
  INVOICE_REPOSITORY,
} from '../../../invoices/application/invoice-repository.port';
import { Role } from '../../../organizations/domain/membership';
import {
  type IPaymentAllocationRepository,
  PAYMENT_ALLOCATION_REPOSITORY,
} from '../../../payments/application/payment-allocation-repository.port';
import {
  type IPaymentRepository,
  PAYMENT_REPOSITORY,
} from '../../../payments/application/payment-repository.port';
import type { Payment } from '../../../payments/domain/payment';
import type { PaymentAllocation } from '../../../payments/domain/payment-allocation';
import {
  type IReceivableRepository,
  RECEIVABLE_REPOSITORY,
} from '../../../receivables/application/receivable-repository.port';
import type { Receivable } from '../../../receivables/domain/receivable';
import {
  BANK_TRANSACTION_REPOSITORY,
  type IBankTransactionRepository,
} from '../../../webhooks/application/bank-transaction-repository.port';
import type { BankTransaction } from '../../../webhooks/domain/bank-transaction';
import type { CopilotJsonSchema } from '../copilot-tool-registry';

const REPORTING_TIMEZONE = 'Asia/Ho_Chi_Minh';
const LOOKBACK_DAYS = 90;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 10;
const HISTORY_LIMIT = 50;
const MIN_HISTORY_PAYMENTS = 3;
const MIN_SHORTFALL_AMOUNT = 1_000_000;
const MIN_SHORTFALL_RATIO = 0.1;
const MIN_LATE_DAYS = 3;
const MIN_LATE_RATIO = 1.3;
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;
const MS_PER_DAY = 86_400_000;

export const FLAG_UNUSUAL_PAYMENT_PATTERNS_SCHEMA: CopilotJsonSchema = {
  type: 'object',
  properties: {
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_LIMIT,
      default: DEFAULT_LIMIT,
      description: 'Maximum number of unusual payment findings to return.',
    },
  },
  required: [],
};

export type UnusualPaymentFindingKind =
  | 'SHORTFALL'
  | 'NEAR_DUPLICATE'
  | 'HISTORICAL_LATE';

export type UnusualPaymentDataWarning =
  | 'PAYMENT_DATA_UNAVAILABLE'
  | 'ALLOCATION_DATA_UNAVAILABLE'
  | 'BANK_TRANSACTION_DATA_UNAVAILABLE'
  | 'HISTORY_DATA_UNAVAILABLE'
  | 'RECEIVABLE_DATA_UNAVAILABLE'
  | 'CUSTOMER_DATA_UNAVAILABLE'
  | 'INVOICE_DATA_UNAVAILABLE';

interface FindingBase {
  kind: UnusualPaymentFindingKind;
  customerName: string | null;
  invoiceNumber: string | null;
}

export interface PaymentShortfallFinding extends FindingBase {
  kind: 'SHORTFALL';
  paymentAmount: number;
  expectedAmount: number;
  shortfallAmount: number;
  shortfallRatio: number;
  paymentDate: string;
  dueDate: string;
}

export interface NearDuplicateTransactionSummary {
  amount: number;
  date: string;
  accountNumberMasked: string;
  transferContent: string;
  payerName: string;
  customerName: string | null;
  invoiceNumber: string | null;
}

export interface NearDuplicateFinding extends FindingBase {
  kind: 'NEAR_DUPLICATE';
  first: NearDuplicateTransactionSummary;
  second: NearDuplicateTransactionSummary;
}

export interface HistoricalLatePaymentFinding extends FindingBase {
  kind: 'HISTORICAL_LATE';
  latestPaymentDate: string;
  dueDate: string;
  latestDelayDays: number;
  historicalMedianDelayDays: number;
  excessDelayDays: number;
}

export type UnusualPaymentFinding =
  | PaymentShortfallFinding
  | NearDuplicateFinding
  | HistoricalLatePaymentFinding;

export interface FlagUnusualPaymentPatternsResult {
  items: UnusualPaymentFinding[];
  dataWarnings: UnusualPaymentDataWarning[];
}

interface RelatedRecord {
  customerName: string | null;
  invoiceNumber: string | null;
  receivable: Receivable | null;
}

function validateLimit(value: unknown): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_LIMIT
  ) {
    throw new AppError(
      ErrorCode.VALIDATION_ERROR,
      'Tham số limit phải là số nguyên từ 1 đến 10.',
    );
  }
  return value;
}

function startOfLookback(now: Date): Date {
  const localDate = formatInTimeZone(now, REPORTING_TIMEZONE, 'yyyy-MM-dd');
  const localMidnight = fromZonedTime(
    `${localDate}T00:00:00`,
    REPORTING_TIMEZONE,
  );
  return new Date(localMidnight.getTime() - LOOKBACK_DAYS * MS_PER_DAY);
}

function groupBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T[]> {
  const result = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const bucket = result.get(key) ?? [];
    bucket.push(item);
    result.set(key, bucket);
  }
  return result;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function daysLate(receivedAt: Date, dueDate: Date): number {
  return Math.max(
    0,
    Math.floor((receivedAt.getTime() - dueDate.getTime()) / MS_PER_DAY),
  );
}

function normalizeTransferContent(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function hasRelatedIdentity(record: RelatedRecord): boolean {
  return record.customerName !== null || record.invoiceNumber !== null;
}

async function readWithWarning<T>(
  operation: Promise<T>,
  fallback: T,
  warning: UnusualPaymentDataWarning,
  warnings: UnusualPaymentDataWarning[],
): Promise<T> {
  try {
    return await operation;
  } catch {
    warnings.push(warning);
    return fallback;
  }
}

@Injectable()
export class FlagUnusualPaymentPatternsTool {
  static readonly NAME = 'flagUnusualPaymentPatterns';

  constructor(
    @Inject(PAYMENT_REPOSITORY)
    private readonly paymentRepo: IPaymentRepository,
    @Inject(PAYMENT_ALLOCATION_REPOSITORY)
    private readonly allocationRepo: IPaymentAllocationRepository,
    @Inject(BANK_TRANSACTION_REPOSITORY)
    private readonly bankTransactionRepo: IBankTransactionRepository,
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo: ICustomerRepository,
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo: IInvoiceRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(
    input: { limit?: unknown } = {},
    now = new Date(),
  ): Promise<FlagUnusualPaymentPatternsResult> {
    const limit = validateLimit(input.limit);
    this.tenantContext.getOrganizationId();
    const currentUser = this.tenantContext.getCurrentUser();
    const salesRepresentativeId =
      currentUser?.role === Role.SALES_REP ? currentUser.userId : undefined;
    const start = startOfLookback(now);
    const warnings: UnusualPaymentDataWarning[] = [];

    const [paymentsResult, transactionsResult] = await Promise.allSettled([
      this.paymentRepo.findReceivedBetween(start, now),
      this.bankTransactionRepo.findManyForPatternDetection(start, now),
    ]);
    let payments: Payment[];
    if (paymentsResult.status === 'fulfilled') {
      payments = paymentsResult.value;
    } else {
      warnings.push('PAYMENT_DATA_UNAVAILABLE');
      payments = [];
    }
    let transactions: BankTransaction[];
    if (transactionsResult.status === 'fulfilled') {
      transactions = transactionsResult.value;
    } else {
      warnings.push('BANK_TRANSACTION_DATA_UNAVAILABLE');
      transactions = [];
    }

    const paymentIds = payments.map((payment) => payment.id);
    const candidateAllocationsResult = await Promise.allSettled([
      this.allocationRepo.findActiveByPaymentIds(paymentIds),
    ]);
    let candidateAllocations: PaymentAllocation[];
    if (candidateAllocationsResult[0].status === 'fulfilled') {
      candidateAllocations = candidateAllocationsResult[0].value;
    } else {
      warnings.push('ALLOCATION_DATA_UNAVAILABLE');
      candidateAllocations = [];
    }

    const candidateReceivableIds = [
      ...new Set(
        candidateAllocations.map((allocation) => allocation.receivableId),
      ),
    ];
    const candidateReceivables = await readWithWarning(
      this.receivableRepo.findByIds(candidateReceivableIds),
      new Map<string, Receivable>(),
      'RECEIVABLE_DATA_UNAVAILABLE',
      warnings,
    );
    const candidateCustomerIds = [
      ...new Set([
        ...payments
          .map((payment) => payment.customerId)
          .filter((id): id is string => id !== null),
        ...[...candidateReceivables.values()].map(
          (receivable) => receivable.customerId,
        ),
      ]),
    ];

    const historicalAllocationsResult = await Promise.allSettled(
      candidateCustomerIds.length > 0
        ? [
            this.allocationRepo.findByCustomerIds(
              candidateCustomerIds,
              HISTORY_LIMIT,
            ),
          ]
        : [Promise.resolve(new Map<string, PaymentAllocation[]>())],
    );
    let historicalAllocations: Map<string, PaymentAllocation[]>;
    if (historicalAllocationsResult[0].status === 'fulfilled') {
      historicalAllocations = historicalAllocationsResult[0].value;
    } else {
      warnings.push('HISTORY_DATA_UNAVAILABLE');
      historicalAllocations = new Map();
    }

    const historicalReceivableIds = [
      ...new Set(
        [...historicalAllocations.values()]
          .flat()
          .map((allocation) => allocation.receivableId),
      ),
    ];
    const historicalReceivables = await readWithWarning(
      this.receivableRepo.findByIds(historicalReceivableIds),
      new Map<string, Receivable>(),
      'RECEIVABLE_DATA_UNAVAILABLE',
      warnings,
    );
    const receivables = new Map<string, Receivable>([
      ...candidateReceivables,
      ...historicalReceivables,
    ]);
    const eligibleReceivables = new Map(
      [...receivables].filter(
        ([, receivable]) =>
          salesRepresentativeId === undefined ||
          receivable.salesRepresentativeId === salesRepresentativeId,
      ),
    );

    const historicalPaymentIds = [
      ...new Set(
        [...historicalAllocations.values()]
          .flat()
          .map((allocation) => allocation.paymentId),
      ),
    ];
    const historicalPayments = await readWithWarning(
      this.paymentRepo.findByIds(historicalPaymentIds),
      new Map<string, Payment>(),
      'HISTORY_DATA_UNAVAILABLE',
      warnings,
    );
    const allPayments = new Map<string, Payment>([
      ...payments.map((payment) => [payment.id, payment] as const),
      ...historicalPayments,
    ]);

    const customerIds = [
      ...new Set([
        ...candidateCustomerIds,
        ...[...eligibleReceivables.values()].map(
          (receivable) => receivable.customerId,
        ),
      ]),
    ];
    const customers = await readWithWarning(
      this.customerRepo.findByIds(customerIds),
      new Map(),
      'CUSTOMER_DATA_UNAVAILABLE',
      warnings,
    );
    const invoiceIds = [
      ...new Set(
        [...eligibleReceivables.values()]
          .map((receivable) => receivable.invoiceId)
          .filter((id): id is string => id !== null),
      ),
    ];
    const invoices = await readWithWarning(
      this.invoiceRepo.findByIds(invoiceIds),
      new Map(),
      'INVOICE_DATA_UNAVAILABLE',
      warnings,
    );

    const allocationsByPayment = groupBy(
      candidateAllocations,
      (item) => item.paymentId,
    );
    const allocationsByReceivable = await readWithWarning(
      this.allocationRepo.findActiveByReceivableIds(candidateReceivableIds),
      new Map<string, PaymentAllocation[]>(),
      'ALLOCATION_DATA_UNAVAILABLE',
      warnings,
    );
    const findings: UnusualPaymentFinding[] = [
      ...this.findShortfalls(
        payments,
        allocationsByPayment,
        allocationsByReceivable,
        eligibleReceivables,
        customers,
        invoices,
        warnings,
      ),
      ...this.findHistoricalLatePayments(
        payments,
        allocationsByPayment,
        historicalAllocations,
        allPayments,
        eligibleReceivables,
        customers,
        invoices,
        warnings,
      ),
      ...this.findNearDuplicates(
        transactions,
        payments,
        allocationsByPayment,
        eligibleReceivables,
        customers,
        invoices,
        salesRepresentativeId !== undefined,
        warnings,
      ),
    ];

    findings.sort((left, right) => this.compareFindings(left, right));
    return {
      items: findings.slice(0, limit),
      dataWarnings: [...new Set(warnings)],
    };
  }

  private findShortfalls(
    payments: Payment[],
    allocationsByPayment: Map<string, PaymentAllocation[]>,
    allocationsByReceivable: Map<string, PaymentAllocation[]>,
    receivables: Map<string, Receivable>,
    customers: ReadonlyMap<string, { name: string }>,
    invoices: ReadonlyMap<string, { invoiceNumber: string }>,
    warnings: UnusualPaymentDataWarning[],
  ): PaymentShortfallFinding[] {
    const findings: PaymentShortfallFinding[] = [];
    for (const payment of payments) {
      const allocations = allocationsByPayment.get(payment.id) ?? [];
      const receivableIds = [
        ...new Set(allocations.map((item) => item.receivableId)),
      ];
      if (allocations.length !== 1 || receivableIds.length !== 1) continue;
      const receivable = receivables.get(receivableIds[0]);
      if (!receivable) continue;
      const receivableAllocations =
        allocationsByReceivable.get(receivable.id) ?? [];
      const paymentIds = [
        ...new Set(receivableAllocations.map((item) => item.paymentId)),
      ];
      if (paymentIds.length !== 1 || paymentIds[0] !== payment.id) continue;
      const shortfallAmount = receivable.originalAmount - payment.totalAmount;
      const shortfallRatio = shortfallAmount / receivable.originalAmount;
      if (
        shortfallAmount < MIN_SHORTFALL_AMOUNT ||
        shortfallRatio < MIN_SHORTFALL_RATIO
      ) {
        continue;
      }
      const customerName = customers.get(receivable.customerId)?.name ?? null;
      const invoiceNumber = receivable.invoiceId
        ? (invoices.get(receivable.invoiceId)?.invoiceNumber ?? null)
        : null;
      if (customerName === null && invoiceNumber === null) {
        warnings.push('CUSTOMER_DATA_UNAVAILABLE');
        continue;
      }
      findings.push({
        kind: 'SHORTFALL',
        customerName,
        invoiceNumber,
        paymentAmount: payment.totalAmount,
        expectedAmount: receivable.originalAmount,
        shortfallAmount,
        shortfallRatio,
        paymentDate: payment.receivedAt.toISOString(),
        dueDate: receivable.dueDate.toISOString(),
      });
    }
    return findings;
  }

  private findHistoricalLatePayments(
    payments: Payment[],
    allocationsByPayment: Map<string, PaymentAllocation[]>,
    historicalAllocations: Map<string, PaymentAllocation[]>,
    allPayments: ReadonlyMap<string, Payment>,
    receivables: Map<string, Receivable>,
    customers: ReadonlyMap<string, { name: string }>,
    invoices: ReadonlyMap<string, { invoiceNumber: string }>,
    warnings: UnusualPaymentDataWarning[],
  ): HistoricalLatePaymentFinding[] {
    const latestByCustomer = new Map<
      string,
      {
        payment: Payment;
        allocation: PaymentAllocation;
        receivable: Receivable;
      }
    >();
    for (const payment of payments) {
      const allocations = (allocationsByPayment.get(payment.id) ?? []).filter(
        (allocation) => receivables.has(allocation.receivableId),
      );
      if (allocations.length !== 1) continue;
      const receivable = receivables.get(allocations[0].receivableId);
      if (!receivable) continue;
      const existing = latestByCustomer.get(receivable.customerId);
      if (!existing || payment.receivedAt > existing.payment.receivedAt) {
        latestByCustomer.set(receivable.customerId, {
          payment,
          allocation: allocations[0],
          receivable,
        });
      }
    }

    const findings: HistoricalLatePaymentFinding[] = [];
    for (const [customerId, latest] of latestByCustomer) {
      const historyByPayment = groupBy(
        (historicalAllocations.get(customerId) ?? []).filter((allocation) =>
          receivables.has(allocation.receivableId),
        ),
        (allocation) => allocation.paymentId,
      );
      const history = [...historyByPayment.entries()]
        .filter(([, allocations]) => allocations.length === 1)
        .map(([paymentId, allocations]) => {
          const payment = allPayments.get(paymentId);
          const receivable = receivables.get(allocations[0].receivableId);
          return payment && receivable ? { payment, receivable } : null;
        })
        .filter(
          (item): item is { payment: Payment; receivable: Receivable } =>
            item !== null &&
            item.payment.receivedAt < latest.payment.receivedAt,
        );
      if (history.length < MIN_HISTORY_PAYMENTS) continue;
      const historicalMedianDelayDays = median(
        history.map((item) =>
          daysLate(item.payment.receivedAt, item.receivable.dueDate),
        ),
      );
      const latestDelayDays = daysLate(
        latest.payment.receivedAt,
        latest.receivable.dueDate,
      );
      if (
        latestDelayDays < MIN_LATE_DAYS ||
        (historicalMedianDelayDays > 0 &&
          latestDelayDays < historicalMedianDelayDays * MIN_LATE_RATIO)
      ) {
        continue;
      }
      const customerName = customers.get(customerId)?.name ?? null;
      const invoiceNumber = latest.receivable.invoiceId
        ? (invoices.get(latest.receivable.invoiceId)?.invoiceNumber ?? null)
        : null;
      if (customerName === null && invoiceNumber === null) {
        warnings.push('CUSTOMER_DATA_UNAVAILABLE');
        continue;
      }
      findings.push({
        kind: 'HISTORICAL_LATE',
        customerName,
        invoiceNumber,
        latestPaymentDate: latest.payment.receivedAt.toISOString(),
        dueDate: latest.receivable.dueDate.toISOString(),
        latestDelayDays,
        historicalMedianDelayDays,
        excessDelayDays: latestDelayDays - historicalMedianDelayDays,
      });
    }
    return findings;
  }

  private findNearDuplicates(
    transactions: BankTransaction[],
    payments: Payment[],
    allocationsByPayment: Map<string, PaymentAllocation[]>,
    receivables: Map<string, Receivable>,
    customers: ReadonlyMap<string, { name: string }>,
    invoices: ReadonlyMap<string, { invoiceNumber: string }>,
    restrictToAssigned: boolean,
    warnings: UnusualPaymentDataWarning[],
  ): NearDuplicateFinding[] {
    const paymentsByTransaction = new Map(
      payments
        .filter((payment) => payment.bankTransactionId !== null)
        .map((payment) => [payment.bankTransactionId as string, payment]),
    );
    const groups = groupBy(transactions, (transaction) => {
      const account = safeNormalizeAccountNumber(
        transaction.counterpartyAccountNumber,
      );
      const content = normalizeTransferContent(transaction.transferContent);
      return account && content
        ? `${account}|${transaction.amount}|${content}`
        : null;
    });
    const findings: NearDuplicateFinding[] = [];
    for (const [key, group] of groups) {
      if (key === null || group.length < 2) continue;
      for (let leftIndex = 0; leftIndex < group.length - 1; leftIndex += 1) {
        for (
          let rightIndex = leftIndex + 1;
          rightIndex < group.length;
          rightIndex += 1
        ) {
          const left = group[leftIndex];
          const right = group[rightIndex];
          if (
            Math.abs(
              left.transactionDateTime.getTime() -
                right.transactionDateTime.getTime(),
            ) > DUPLICATE_WINDOW_MS
          ) {
            continue;
          }
          const leftRecord = this.relatedRecord(
            left,
            paymentsByTransaction,
            allocationsByPayment,
            receivables,
            customers,
            invoices,
          );
          const rightRecord = this.relatedRecord(
            right,
            paymentsByTransaction,
            allocationsByPayment,
            receivables,
            customers,
            invoices,
          );
          if (
            restrictToAssigned &&
            (leftRecord.receivable === null || rightRecord.receivable === null)
          ) {
            continue;
          }
          if (
            !hasRelatedIdentity(leftRecord) &&
            !hasRelatedIdentity(rightRecord)
          ) {
            warnings.push('CUSTOMER_DATA_UNAVAILABLE');
            continue;
          }
          findings.push({
            kind: 'NEAR_DUPLICATE',
            customerName: leftRecord.customerName ?? rightRecord.customerName,
            invoiceNumber:
              leftRecord.invoiceNumber ?? rightRecord.invoiceNumber,
            first: this.toTransactionSummary(left, leftRecord),
            second: this.toTransactionSummary(right, rightRecord),
          });
        }
      }
    }
    return findings;
  }

  private relatedRecord(
    transaction: BankTransaction,
    paymentsByTransaction: ReadonlyMap<string, Payment>,
    allocationsByPayment: Map<string, PaymentAllocation[]>,
    receivables: Map<string, Receivable>,
    customers: ReadonlyMap<string, { name: string }>,
    invoices: ReadonlyMap<string, { invoiceNumber: string }>,
  ): RelatedRecord {
    const payment = paymentsByTransaction.get(transaction.id);
    const allocations = payment
      ? (allocationsByPayment.get(payment.id) ?? []).filter((allocation) =>
          receivables.has(allocation.receivableId),
        )
      : [];
    const receivable =
      allocations.length === 1
        ? (receivables.get(allocations[0].receivableId) ?? null)
        : null;
    const customerId = receivable?.customerId ?? payment?.customerId ?? null;
    return {
      customerName: customerId
        ? (customers.get(customerId)?.name ?? null)
        : null,
      invoiceNumber: receivable?.invoiceId
        ? (invoices.get(receivable.invoiceId)?.invoiceNumber ?? null)
        : null,
      receivable,
    };
  }

  private toTransactionSummary(
    transaction: BankTransaction,
    record: RelatedRecord,
  ): NearDuplicateTransactionSummary {
    const account = safeNormalizeAccountNumber(
      transaction.counterpartyAccountNumber,
    );
    return {
      amount: transaction.amount,
      date: transaction.transactionDateTime.toISOString(),
      accountNumberMasked: account ? maskAccountNumber(account) : '',
      transferContent: transaction.transferContent,
      payerName: transaction.counterpartyName,
      customerName: record.customerName,
      invoiceNumber: record.invoiceNumber,
    };
  }

  private compareFindings(
    left: UnusualPaymentFinding,
    right: UnusualPaymentFinding,
  ): number {
    const kindOrder: Record<UnusualPaymentFindingKind, number> = {
      SHORTFALL: 0,
      NEAR_DUPLICATE: 1,
      HISTORICAL_LATE: 2,
    };
    const byKind = kindOrder[left.kind] - kindOrder[right.kind];
    if (byKind !== 0) return byKind;
    if (left.kind === 'SHORTFALL' && right.kind === 'SHORTFALL') {
      return right.shortfallRatio - left.shortfallRatio;
    }
    if (left.kind === 'HISTORICAL_LATE' && right.kind === 'HISTORICAL_LATE') {
      return right.excessDelayDays - left.excessDelayDays;
    }
    if (left.kind === 'NEAR_DUPLICATE' && right.kind === 'NEAR_DUPLICATE') {
      return right.second.date.localeCompare(left.second.date);
    }
    return 0;
  }
}
