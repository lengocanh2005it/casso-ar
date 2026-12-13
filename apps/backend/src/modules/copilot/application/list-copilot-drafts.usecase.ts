import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import {
  CUSTOMER_REPOSITORY,
  type ICustomerRepository,
} from '../../customers/application/customer-repository.port';
import {
  type IInvoiceRepository,
  INVOICE_REPOSITORY,
} from '../../invoices/application/invoice-repository.port';
import {
  type IReceivableRepository,
  RECEIVABLE_REPOSITORY,
} from '../../receivables/application/receivable-repository.port';
import {
  type CopilotDraftStatus,
  deriveCopilotDraftStatus,
} from './derive-draft-status';
import {
  COPILOT_DRAFT_REPOSITORY,
  type CopilotDraft,
  type ICopilotDraftRepository,
} from './draft-repository.port';
import {
  COPILOT_PENDING_ACTION_REPOSITORY,
  type ICopilotPendingActionRepository,
} from './pending-action-repository.port';

export interface CopilotDraftListItem extends CopilotDraft {
  status: CopilotDraftStatus;
  pendingActionId: string | null;
}

@Injectable()
export class ListCopilotDraftsUseCase {
  constructor(
    @Inject(COPILOT_DRAFT_REPOSITORY)
    private readonly draftRepo: ICopilotDraftRepository,
    @Inject(COPILOT_PENDING_ACTION_REPOSITORY)
    private readonly pendingActionRepo: ICopilotPendingActionRepository,
    private readonly tenantContext: TenantContextService,
    @Inject(RECEIVABLE_REPOSITORY)
    private readonly receivableRepo?: IReceivableRepository,
    @Inject(CUSTOMER_REPOSITORY)
    private readonly customerRepo?: ICustomerRepository,
    @Inject(INVOICE_REPOSITORY)
    private readonly invoiceRepo?: IInvoiceRepository,
  ) {}

  async execute(
    page: number,
    limit: number,
    status?: CopilotDraftStatus,
    search?: string,
  ): Promise<{ items: CopilotDraftListItem[]; total: number }> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }

    const drafts = await this.draftRepo.findAllForUser(user.userId);
    const latestActions = await this.pendingActionRepo.findLatestForDraftIds(
      drafts.map((draft) => draft.id),
    );
    const now = new Date();
    const withStatus: CopilotDraftListItem[] = drafts.map((draft) => {
      const action = latestActions.get(draft.id) ?? null;
      return {
        ...draft,
        status: deriveCopilotDraftStatus(action, now),
        pendingActionId: action?.id ?? null,
      };
    });

    // ponytail: filters/paginates in memory after fetching every draft for
    // the user — swap to SQL-side filtering+pagination if a single user
    // accumulates thousands of drafts (bounded today by the monthly copilot
    // chat limit in PlanLimitService).
    const filtered = status
      ? withStatus.filter((item) => item.status === status)
      : withStatus;
    const searched = search
      ? await this.filterBySearch(filtered, search.trim().toLowerCase())
      : filtered;
    const start = (page - 1) * limit;
    return {
      items: searched.slice(start, start + limit),
      total: searched.length,
    };
  }

  // Matches the subject directly and the customer name / invoice number via
  // each draft's receivable. The related lookups are skipped when their
  // repositories are absent (unit test wiring), leaving a subject-only search.
  private async filterBySearch(
    items: CopilotDraftListItem[],
    term: string,
  ): Promise<CopilotDraftListItem[]> {
    const matches = (text: string | null | undefined) =>
      text?.toLowerCase().includes(term) ?? false;
    if (!this.receivableRepo || !this.customerRepo || !this.invoiceRepo) {
      return items.filter((item) => matches(item.subject));
    }

    const receivables = await this.receivableRepo.findByIds([
      ...new Set(items.map((item) => item.receivableId)),
    ]);
    const customerIds = [
      ...new Set(
        [...receivables.values()].map((receivable) => receivable.customerId),
      ),
    ];
    const invoiceIds = [
      ...new Set(
        [...receivables.values()]
          .map((receivable) => receivable.invoiceId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const [customers, invoices] = await Promise.all([
      this.customerRepo.findByIds(customerIds),
      this.invoiceRepo.findByIds(invoiceIds),
    ]);

    return items.filter((item) => {
      if (matches(item.subject)) return true;
      const receivable = receivables.get(item.receivableId);
      if (!receivable) return false;
      return (
        matches(customers.get(receivable.customerId)?.name) ||
        matches(invoices.get(receivable.invoiceId ?? '')?.invoiceNumber)
      );
    });
  }
}
