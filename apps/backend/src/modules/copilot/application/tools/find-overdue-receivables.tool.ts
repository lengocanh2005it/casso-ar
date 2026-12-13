import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../../common/errors/app-error';
import { ErrorCode } from '../../../../common/errors/error-code';
import { TenantContextService } from '../../../../common/tenancy/tenant-context';
import type { ICustomerRepository } from '../../../customers/application/customer-repository.port';
import { CUSTOMER_REPOSITORY } from '../../../customers/application/customer-repository.port';
import type { IInvoiceRepository } from '../../../invoices/application/invoice-repository.port';
import { INVOICE_REPOSITORY } from '../../../invoices/application/invoice-repository.port';
import { Role } from '../../../organizations/domain/membership';
import type { IReceivableRepository } from '../../../receivables/application/receivable-repository.port';
import {
  type OverdueReceivableSort,
  RECEIVABLE_REPOSITORY,
} from '../../../receivables/application/receivable-repository.port';
import type { CopilotJsonSchema } from '../copilot-tool-registry';
import { validateSearchAndLimit } from './copilot-tool-input';

export const FIND_OVERDUE_RECEIVABLES_SCHEMA: CopilotJsonSchema = {
  type: 'object',
  properties: {
    search: {
      type: 'string',
      description:
        'Optional case-insensitive search term matching customer name or invoice number.',
    },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: 10,
      description:
        'Maximum number of overdue receivables to return (default 10, max 10).',
    },
    cursor: {
      type: 'object',
      properties: {
        dueDate: {
          type: 'string',
          description: 'ISO-8601 due date from the previous page.',
        },
        receivableId: {
          type: 'string',
          description: 'Internal continuation key.',
        },
      },
      required: ['dueDate', 'receivableId'],
    },
    sortBy: {
      type: 'string',
      enum: ['due_date_asc', 'amount_desc'],
      description:
        'Ordering for the page. Use amount_desc for ranking questions such as "khách hàng nào nợ nhiều nhất"; leave unset (due_date_asc) for lists and for continuing a previous page.',
    },
    minDaysOverdue: {
      type: 'integer',
      minimum: 0,
      maximum: 365,
      description:
        'Only return receivables overdue by more than this many days (for example 30 for "quá hạn trên 30 ngày"). Leave unset for every overdue receivable.',
    },
  },
  required: [],
};

export interface FindOverdueReceivablesInput {
  search?: string;
  limit?: number;
  cursor?: { dueDate: string; receivableId: string };
  sortBy?: OverdueReceivableSort;
  minDaysOverdue?: number;
}

export interface OverdueReceivableCandidate {
  receivableId: string;
  customerId: string;
  customerName: string;
  invoiceNumber: string | null;
  remainingAmount: number;
  dueDate: string;
}

export interface FindOverdueReceivablesResult {
  items: OverdueReceivableCandidate[];
  hasMore: boolean;
  nextCursor: { dueDate: string; receivableId: string } | null;
}

@Injectable()
export class FindOverdueReceivablesTool {
  static readonly NAME = 'findOverdueReceivables';

  constructor(
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo: ICustomerRepository,
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo: IInvoiceRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(
    input: FindOverdueReceivablesInput,
    now = new Date(),
  ): Promise<FindOverdueReceivablesResult> {
    const { limit: validatedLimit } = validateSearchAndLimit(input);
    if (
      input.minDaysOverdue !== undefined &&
      (!Number.isInteger(input.minDaysOverdue) ||
        input.minDaysOverdue < 0 ||
        input.minDaysOverdue > 365)
    ) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        'minDaysOverdue phải là số nguyên từ 0 đến 365.',
      );
    }

    const organizationId = this.tenantContext.getOrganizationId();
    const currentUser = this.tenantContext.getCurrentUser();
    const salesRepresentativeId =
      currentUser?.role === Role.SALES_REP ? currentUser.userId : undefined;

    const limit = validatedLimit ?? 10;
    const sortBy = input.cursor
      ? 'due_date_asc'
      : (input.sortBy ?? 'due_date_asc');

    let customerIdIn: string[] | undefined;
    let invoiceIdIn: string[] | undefined;

    const normalizedSearch = input.search?.trim();
    if (normalizedSearch && normalizedSearch.length > 0) {
      const [matchedCustomerIds, matchedInvoiceIds] = await Promise.all([
        this.customerRepo.findIdsBySearch(organizationId, normalizedSearch),
        this.invoiceRepo.findIdsByInvoiceNumberSearch(
          organizationId,
          normalizedSearch,
        ),
      ]);

      if (matchedCustomerIds.length === 0 && matchedInvoiceIds.length === 0) {
        return { items: [], hasMore: false, nextCursor: null };
      }

      customerIdIn = matchedCustomerIds;
      invoiceIdIn = matchedInvoiceIds;
    }

    const receivables = await this.receivableRepo.findOverdueCandidates({
      organizationId,
      // dueDate < referenceDate in the repository, so shifting the reference
      // back yields strictly more than minDaysOverdue days overdue.
      referenceDate:
        input.minDaysOverdue !== undefined
          ? new Date(now.getTime() - input.minDaysOverdue * 86_400_000)
          : now,
      salesRepresentativeId,
      customerIdIn,
      invoiceIdIn,
      after: input.cursor
        ? {
            dueDate: new Date(input.cursor.dueDate),
            id: input.cursor.receivableId,
          }
        : undefined,
      // ponytail: the cursor is a keyset on (dueDate, id), so it only
      // paginates the due-date ordering. Ranking pages are single-shot —
      // upgrade to a (remainingAmount, id) cursor if ranking ever needs to
      // page too.
      sortBy,
      limit: limit + 1,
    });

    if (receivables.length === 0) {
      return { items: [], hasMore: false, nextCursor: null };
    }

    // A ranking page has no valid next cursor, so it must not advertise one:
    // saying "xem tiếp" there would drop the user into a due-date page.
    const hasMore = sortBy === 'due_date_asc' && receivables.length > limit;
    const page = receivables.slice(0, limit);
    const last = page.at(-1);
    const nextCursor =
      hasMore && last
        ? {
            dueDate: last.dueDate.toISOString(),
            receivableId: last.id,
          }
        : null;

    const uniqueCustomerIds = [...new Set(page.map((r) => r.customerId))];
    const uniqueInvoiceIds = [
      ...new Set(
        page.map((r) => r.invoiceId).filter((id): id is string => id !== null),
      ),
    ];

    const [customersMap, invoicesMap] = await Promise.all([
      uniqueCustomerIds.length > 0
        ? this.customerRepo.findByIds(uniqueCustomerIds)
        : Promise.resolve(new Map()),
      uniqueInvoiceIds.length > 0
        ? this.invoiceRepo.findByIds(uniqueInvoiceIds)
        : Promise.resolve(new Map()),
    ]);

    const items: OverdueReceivableCandidate[] = page.map((receivable) => {
      const customer = customersMap.get(receivable.customerId);
      const customerName = customer?.name || 'Khách hàng không xác định';
      const invoice = receivable.invoiceId
        ? invoicesMap.get(receivable.invoiceId)
        : undefined;
      const invoiceNumber = invoice?.invoiceNumber ?? null;

      return {
        receivableId: receivable.id,
        // getReceivableSummary, getPaymentHistory and
        // getCollectionActivityTimeline all key on customerId. Without it
        // here the model had no way to reach those three tools, since the
        // prompt forbids showing UUIDs to the user.
        customerId: receivable.customerId,
        customerName,
        invoiceNumber,
        remainingAmount: receivable.remainingAmount,
        dueDate: receivable.dueDate.toISOString(),
      };
    });

    return { items, hasMore, nextCursor };
  }
}
